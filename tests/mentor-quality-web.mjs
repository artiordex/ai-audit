import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { dateToday } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'
import { prepareClone, child, intake, scratch } from './program-fixture.mjs'
import { verifyMentorQuality } from './mentor-quality-browser.mjs'

const today=dateToday()
const date=days=>new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10)
let serial=999999999980000
function record(kind,title,patch={}) {
  return {kind,title,agency:'합성 시험 기관',summary:'멘토 판본 및 출처 검증용 합성 자료',published:date(-3),
    source:{bizinfo:'PBLN_'+String(++serial),checked:date(-1)},guide:{target:'서울 중소기업',method:'합성 검증 지원',
      keywords:['합성 멘토 시험'],purposes:['tech'],details:[['시험 절차','합성 확인 항목을 검토합니다.']]},
    ...(kind==='support'?{start:date(-3),end:date(7)}:kind==='benefit'?{period:'이용기관에 확인'}:{}),
    benefit:'합성 지원 범위',rules:{region:'서울',size:'small',verify:['세부 조건 확인']},checklist:['합성 항목 확인'],version:1,status:'active',...patch}
}
const original=record('support','합성 멘토 판본 센서 실증 사업')
const revised={...original,title:'합성 멘토 판본 센서 실증 확대 사업',version:2,published:date(-1),source:{...original.source,checked:today},end:date(23),
  guide:{...original.guide,details:[['신청 서류','합성 지정 신청서와 사업계획서'],['신청 방법','합성 온라인 접수 창구'],['선정 결과 발표 일정','합성 심사 뒤 결과 안내']]}}
const benefit=record('benefit','합성 멘토 장비 이용 제도')
const policy=record('policy','합성 멘토 센서 산업 육성 정책')
const overlapFirst=record('support','합성 멘토 광학센서 실증 사업')
const overlapSecond=record('benefit','합성 멘토 차세대센서 이용 제도')
const staleOriginal=record('benefit','합성 멘토 지난 장비 이용 안내')
const stale={...staleOriginal,published:date(-45),source:{...staleOriginal.source,checked:date(-35)}}
const withdrawals=[record('support','합성 멘토 실증 취소 공고'),record('benefit','합성 멘토 장비 철회 안내'),record('policy','합성 멘토 산업 철회 정책')]
const withdrawn=withdrawals.map(item=>({...item,version:2,published:date(-1),source:{...item.source,checked:today},status:'cancelled'}))

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'mentor-quality-'))
let server,browser
try {
  await prepareClone(directory)
  assert.equal((await intake(directory,'initial.json',[original,benefit,policy,stale,overlapFirst,overlapSecond,...withdrawals],2)).added,9)
  assert.equal((await intake(directory,'revised.json',[revised,...withdrawn],2)).added,4)
  const archive=JSON.parse(await readFile(join(directory,'data','kpick-programs.json'),'utf8'))
  function published(record) {
    const edition=archive.find(item=>item.source.bizinfo===record.source.bizinfo&&item.version===record.version)
    assert.ok(edition)
    return {title:edition.title,path:'/'+(edition.kind==='benefit'?'benefits':edition.kind==='policy'?'policy':'support')+'/'+edition.id+'/'}
  }
  const fixture={revised:{...published(revised),oldEnd:original.end,end:revised.end},benefit:published(benefit),policy:published(policy),
    overlapFirst:published(overlapFirst),overlapSecond:published(overlapSecond),stale:published(stale),
    withdrawn:withdrawn.map(item=>({...published(item),label:item.kind==='support'?'모집 취소':item.kind==='benefit'?'제도 안내 철회':'정책 안내 철회'}))}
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
  const report=await verifyMentorQuality(page,base,fixture)
  assert.deepEqual(errors,[])
  console.log(JSON.stringify(report))
} finally {
  if(browser)await browser.close()
  if(server)await new Promise(resolve=>server.close(resolve))
  await rm(directory,{recursive:true,force:true})
}
