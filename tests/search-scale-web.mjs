import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { dateToday } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'
import { prepareClone, child, intake, scratch } from './program-fixture.mjs'
import { verifySearchScale } from './search-scale-browser.mjs'

const today=dateToday()
const date=days=>new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10)
const query='합성 대량 검증'
const records=Array.from({length:240},(_,i)=>({
  kind:'support',title:query+' '+String(i+1).padStart(3,'0'),agency:'가상 기관 '+(i%20),
  summary:'대량 합성 브라우저 검증 안내입니다.',published:date(-2),
  source:{bizinfo:'PBLN_'+String(999999999970000+i),checked:date(-1)},
  guide:{target:'서울 중소기업',method:'합성 검증 지원',purposes:['tech'],keywords:['합성 검증'],
    details:[['안내','시험 절차를 확인합니다.']]},
  start:date(-2),end:date(7),benefit:'합성 지원 범위',rules:{region:'서울',size:'small',verify:['세부 조건 확인']},
  checklist:['확인 항목','공고 조건 확인'],version:1,status:'active',
}))
// Preserve dates and the catalog population used by the search and alert
// tests while creating explicit public recommendation exclusion cases.
const exclusions=[
  {index:0,target:'부산 소재 중소기업',rules:{region:'부산',size:'small',verify:['세부 조건 확인']}},
  {index:1,target:'대학생 개인 전용',rules:{verify:['세부 조건 확인']}},
  {index:2,target:'예비창업자만 신청 가능',rules:{size:'planned',verify:['세부 조건 확인']}},
  {index:3,target:'부산 소재 기업 전용',rules:{size:'small',verify:['세부 조건 확인']}},
]
for(const {index,target,rules} of exclusions){
  records[index].guide.target=target
  records[index].rules=rules
}

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'search-scale-'))
let server,browser
try {
  await prepareClone(directory)
  const first=await intake(directory,'first.json',records.slice(0,200))
  const second=await intake(directory,'second.json',records.slice(200))
  assert.equal(first.applied,true)
  assert.equal(first.added,200)
  assert.equal(second.applied,true)
  assert.equal(second.added,40)
  const archive=JSON.parse(await readFile(join(directory,'data','kpick-programs.json'),'utf8'))
  const ids=archive.map(record=>record.id)
  assert.equal(ids.length,240)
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
  page.on('pageerror',()=>errors.push('page error'))
  page.on('download',()=>errors.push('unexpected download'))
  const report=await verifySearchScale(page,base,ids,query)
  assert.deepEqual(errors,[])
  console.log(JSON.stringify(report))
  if(process.argv.includes('--alerts')||process.argv.includes('--recommendations')){
    await context.close()
    const {verifyAlertScale,verifyRecommendationScale}=await import('./alert-scale-browser.mjs')
    if(process.argv.includes('--alerts'))await verifyAlertScale(browser,directory,ids,today)
    const excluded=exclusions.map(({index})=>{
      const entry=archive.find(record=>record.source.bizinfo===records[index].source.bizinfo)
      assert.ok(entry)
      return '/support/'+entry.id+'/'
    })
    const required=ids.map(id=>'/support/'+id+'/').filter(path=>!excluded.includes(path))
    await verifyRecommendationScale(browser,directory,{excluded,required},today)
  }
} finally {
  if(browser)await browser.close()
  if(server)await new Promise(resolve=>server.close(resolve))
  await rm(directory,{recursive:true,force:true})
}
