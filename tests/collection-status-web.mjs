import assert from 'node:assert/strict'
import { mkdir,mkdtemp,readFile,rm } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { dateToday } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'
import { prepareClone,child,intake,scratch } from './program-fixture.mjs'
import { verifyCollectionStatus } from './collection-status-browser.mjs'
import editions from '../data/official.json' with {type:'json'}

const today=dateToday()
const date=days=>new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10)
const query='합성 날짜 탐색'
let serial=999999999985000
function sample(kind,name,dates) {
  return {kind,title:query+' '+name,agency:'합성 시험 기관',summary:'상태별 탐색 검증용 합성 자료',published:date(-5),
    source:{bizinfo:'PBLN_'+String(++serial),checked:date(-1)},guide:{target:'중소기업',method:'합성 안내',purposes:['tech'],
      keywords:['합성 날짜 탐색'],details:[['안내','합성 절차 확인']]},benefit:'합성 지원 범위',rules:{verify:['조건 확인']},
    checklist:['합성 확인 항목'],version:1,status:'active',...(kind==='benefit'&&!dates?{period:'이용기관에 확인'}:dates??{})}
}
const near=sample('benefit','하하 제도',{start:date(-4),end:date(2)})
const far=sample('benefit','가가 제도',{start:date(-4),end:date(15)})
const standing=sample('benefit','상시 문의 제도')
const staleBase=sample('benefit','이전 원문 제도',{start:date(-4),end:date(6)})
const stale={...staleBase,published:date(-45),source:{...staleBase.source,checked:date(-35)}}
const benefit=sample('benefit','철회 대상 제도')
const policy=sample('policy','변경 대상 정책')
const withdrawnPolicy=sample('policy','철회 대상 정책')
const revise=(record,patch)=>({...record,version:2,published:date(-1),source:{...record.source,checked:today},...patch})
const benefit2=revise(benefit,{status:'cancelled'})
const policy2=revise(policy,{summary:'합성 정책 변경 안내'})
const withdrawnPolicy2=revise(withdrawnPolicy,{status:'cancelled'})

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'collection-status-'))
let server,browser
try{
  await prepareClone(directory)
  assert.equal((await intake(directory,'initial.json',[near,far,standing,stale,benefit,policy,withdrawnPolicy],2)).added,7)
  assert.equal((await intake(directory,'revised.json',[benefit2,policy2,withdrawnPolicy2],2)).added,3)
  const archive=JSON.parse(await readFile(join(directory,'data','kpick-programs.json'),'utf8'))
  const path=record=>{
    const edition=archive.find(item=>item.source.bizinfo===record.source.bizinfo&&item.version===record.version)
    assert.ok(edition)
    return '/'+(record.kind==='benefit'?'benefits':'policy')+'/'+edition.id+'/'
  }
  const fixture={query,near:path(near),far:path(far),standing:path(standing),stale:path(stale),withdrawnBenefit:path(benefit2),
    changedPolicy:path(policy2),withdrawnPolicy:path(withdrawnPolicy2)}
  await child(directory,'scripts/web-build.mjs')
  server=await createWebOrigin({root:join(directory,'dist-web')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:await executablePath()})
  const context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:850},acceptDownloads:false,serviceWorkers:'block'})
  const errors=[]
  await context.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url())
    if(url.origin===base&&request.method()==='GET'&&!url.pathname.startsWith('/api/'))return route.continue()
    errors.push('unexpected request');return route.abort()
  })
  const page=await context.newPage()
  page.setDefaultTimeout(10000)
  await page.clock.setFixedTime(new Date(today+'T03:00:00Z'))
  page.on('pageerror',()=>errors.push('page error'))
  page.on('download',()=>errors.push('unexpected download'))
  const report=await verifyCollectionStatus(page,base,fixture,today,editions)
  assert.deepEqual(errors,[])
  console.log(JSON.stringify(report))
}finally{
  if(browser)await browser.close()
  if(server)await new Promise(resolve=>server.close(resolve))
  await rm(directory,{recursive:true,force:true})
}
