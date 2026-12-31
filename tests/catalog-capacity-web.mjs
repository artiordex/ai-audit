import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { performance } from 'node:perf_hooks'
import { chromium } from 'playwright'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { validateProgramArchive } from '../scripts/kpick-programs.mjs'
import { initialDesk } from '../src/deskBackup.ts'
import { curatedPublications } from '../src/curated-notices.ts'
import { dateToday } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'
import { child, prepareClone, scratch } from './program-fixture.mjs'
import { verifyCurrentEditionEditable, verifyNoticeEditionLinks, verifyReadOnlyNoticeEdition } from './notice-edition-browser.mjs'

const cases={'240x1':[240,1],'1000x5':[1000,5],'5000x1':[5000,1],'small-multi':[12,3]}
const choice=process.argv[2]??'240x1'
const flags=new Set(process.argv.slice(3))
if(!Object.hasOwn(cases,choice)||[...flags].some(flag=>!['--baseline','--fail-history'].includes(flag)))throw Error('합성 규모 옵션을 확인하세요.')
const [notices,versions]=cases[choice]
const baseline=flags.has('--baseline')
const failHistory=!baseline&&(choice==='small-multi'||flags.has('--fail-history'))
if(flags.has('--fail-history')&&(baseline||versions<3))throw Error('이전 판본 분리 실패 시험 옵션을 확인하세요.')
const measuredAtUtc=new Date().toISOString()
const today=dateToday()
const day=offset=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10)
const term='합성 규모 탐색'
const oldTask='최초 판본 전용 확인 항목'

function syntheticArchive() {
  const records=[]
  for(let index=0;index<notices;index++) {
    const digits=String(999999990000000+index)
    const id='kp-'+[...digits].map(digit=>'abcdefghij'[Number(digit)]).join('')
    for(let version=1;version<=versions;version++) {
      records.push({
        id,kind:'support',title:term+' '+String(index+1).padStart(4,'0'),agency:'가상 검증기관 '+(index%20),
        summary:'공개 자료 전송과 합성 판본의 연속성을 검증합니다.',published:day(-10+version),
        source:{bizinfo:'PBLN_'+digits,checked:day(-1)},
        guide:{target:'서울 중소기업',method:'합성 이용 안내',purposes:['tech'],keywords:['합성 검증'],
          details:[['판본 안내','별도 공개 판본의 시험 절차를 확인합니다.']]},
        start:day(-3),end:day(7),benefit:'합성 검증 지원',rules:{region:'서울',size:'small',verify:['세부 조건 확인']},
        checklist:[version===1?oldTask:'변경 판본 전용 확인 항목 '+version,'공통 확인 항목'],version,status:'active',
      })
    }
  }
  // Validate the entire generated archive under the normal source/identity,
  // chronology, per-record, record-count and encoded-file limits.
  return validateProgramArchive(records,{today})
}

async function originCapacity(root) {
  const manifest=JSON.parse(await readFile(join(root,'.web-manifest.json'),'utf8'))
  const files=[...manifest.pages.map(path=>path.slice(1)+'index.html'),...manifest.assets.map(path=>path.slice(1)),
    'robots.txt','licenses.txt','logo.svg','404.html']
  let originRawBytes=0,jsRawBytes=0,jsFiles=0
  for(const file of files) {
    const bytes=(await stat(join(root,file))).size
    originRawBytes+=bytes
    if(file.endsWith('.js')){jsRawBytes+=bytes;jsFiles++}
  }
  return {originRawBytes,originFiles:files.length,jsRawBytes,jsFiles,publicPages:manifest.pages.length}
}

async function measurePage(page,context,encodings) {
  await page.waitForLoadState('load')
  await page.evaluate(()=>document.fonts.ready)
  const timing=await page.evaluate(()=> {
    const nav=performance.getEntriesByType('navigation')[0]
    const entries=performance.getEntriesByType('resource')
    const scripts=entries.filter(entry=>new URL(entry.name).pathname.endsWith('.js')).map(entry=>({
      path:new URL(entry.name).pathname,encoded:entry.encodedBodySize,decoded:entry.decodedBodySize,transfer:entry.transferSize,
    }))
    return {readyMs:Math.round(performance.now()),domContentLoadedMs:Math.round(nav?.domContentLoadedEventEnd??0),
      htmlEncodedBytes:nav?.encodedBodySize??0,htmlDecodedBytes:nav?.decodedBodySize??0,
      allEncodedBytes:(nav?.encodedBodySize??0)+entries.reduce((sum,entry)=>sum+entry.encodedBodySize,0),scripts}
  })
  const session=await context.newCDPSession(page)
  let heap
  try {heap=await session.send('Runtime.getHeapUsage')}
  finally {await session.detach()}
  const {scripts,...aggregate}=timing
  const jsEncodedBytes=scripts.reduce((sum,item)=>sum+item.encoded,0)
  const jsDecodedBytes=scripts.reduce((sum,item)=>sum+item.decoded,0)
  const jsTransferBytes=scripts.reduce((sum,item)=>sum+item.transfer,0)
  const compressed=scripts.filter(item=>encodings.get(item.path)==='br')
  assert.ok(scripts.length>0&&jsDecodedBytes>0&&jsEncodedBytes>0)
  assert.ok(Number.isFinite(heap.usedSize)&&Number.isFinite(heap.totalSize))
  return {metrics:{...aggregate,jsFiles:scripts.length,jsEncodedBytes,jsDecodedBytes,jsTransferBytes,
    jsBrotliFiles:compressed.length,jsBrotliBytes:compressed.reduce((sum,item)=>sum+item.encoded,0),
    jsGzipFiles:scripts.filter(item=>encodings.get(item.path)==='gzip').length,
    jsHeapUsedBytes:Math.round(heap.usedSize),jsHeapTotalBytes:Math.round(heap.totalSize)},scripts}
}

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'catalog-capacity-'))
let browser,server
let phase='prepare'
try {
  phase='synthetic archive validation'
  const archive=syntheticArchive()
  const archiveText=JSON.stringify(archive,null,2)+'\n'
  assert.equal(archive.length,notices*versions)
  phase='isolated workspace preparation'
  await prepareClone(directory)
  await writeFile(join(directory,'data','kpick-programs.json'),archiveText)
  if(baseline)await writeFile(join(directory,'scripts','web-history.mjs'),
    "export function webHistory(){return {name:'kguard-capacity-inline-baseline'}}\n")
  phase='isolated public web build'
  const startBuild=performance.now()
  await child(directory,'scripts/web-build.mjs')
  const buildMs=Math.round(performance.now()-startBuild)
  const root=join(directory,'dist-web')
  const capacity=await originCapacity(root)
  phase='origin initialization'
  const startOrigin=performance.now()
  server=await createWebOrigin({root})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const originReadyMs=Math.round(performance.now()-startOrigin)
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:await executablePath()})
  const notice=archive[0]
  const detailPath='/support/'+notice.id+'/'
  const unrelatedPath='/support/'+archive.find(entry=>entry.id!==notice.id).id+'/'
  const priorKey='early:'+notice.id+':1'
  const desk=initialDesk()
  desk.saved=['early:'+notice.id]
  desk.applications[priorKey]={stage:'preparing',next:day(2)}
  desk.steps=[priorKey+':0']
  const storedDesk=JSON.stringify(desk)
  const currentKey='early:'+notice.id+':'+versions
  const currentDesk=JSON.stringify({...desk,applications:{[currentKey]:desk.applications[priorKey]},steps:[currentKey+':0']})
  const observed=new Map()

  async function browserPage(withRecord=false,historyAssets=new Set()) {
    const context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:850},acceptDownloads:false,serviceWorkers:'block',
      ...(withRecord?{storageState:{cookies:[],origins:[{origin:base,localStorage:[
        {name:'kguard.web.v1',value:withRecord==='current'?currentDesk:typeof withRecord==='string'?withRecord:storedDesk},
      ]}]}}:{})})
    const errors=[],encodings=new Map()
    let blocking=historyAssets.size>0,blocked=0
    await context.addInitScript(()=>performance.setResourceTimingBufferSize(10000))
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url())
      if(url.origin===base&&['GET','HEAD'].includes(request.method())&&!url.pathname.startsWith('/api/')){
        if(blocking&&historyAssets.has(url.pathname)){blocked++;return route.abort()}
        return route.continue()
      }
      errors.push('unexpected request')
      return route.abort()
    })
    const page=await context.newPage()
    page.setDefaultTimeout(25_000)
    page.on('pageerror',()=>errors.push('page error'))
    page.on('download',()=>errors.push('download'))
    page.on('response',response=>{
      const path=new URL(response.url()).pathname
      if(path.endsWith('.js'))encodings.set(path,response.headers()['content-encoding']??'identity')
    })
    return {context,page,errors,encodings,unblock:()=>{blocking=false},blockedCount:()=>blocked}
  }
  async function cold(view,path,ready,{withRecord=false,after}={}) {
    const {context,page,errors,encodings}=await browserPage(withRecord)
    try {
      const start=performance.now()
      assert.equal((await page.goto(base+path)).status(),200)
      await ready(page)
      const {metrics:result,scripts}=await measurePage(page,context,encodings)
      observed.set(view,new Map(scripts.map(item=>[item.path,item])))
      result.wallReadyMs=Math.round(performance.now()-start)
      if(after)await after(page)
      assert.deepEqual(errors,[])
      return result
    }finally{await context.close()}
  }

  phase='home and search'
  let searchMs,searchPagingVerified=false
  const home=await cold('home','/',async page=>{
    await page.locator('.home-hero h1').waitFor()
    await page.locator('.find-card').first().waitFor()
  },{after:async page=>{
    await page.getByLabel('정책 검색',{exact:true}).fill(term)
    const start=performance.now()
    await page.getByRole('button',{name:'검색하기',exact:true}).click()
    await page.waitForFunction(count=>document.querySelector('.home-title h2 small')?.textContent===count+'건',notices)
    const cards=page.locator('.find-card')
    await cards.nth(Math.min(24,notices)-1).waitFor()
    assert.equal(await cards.count(),Math.min(24,notices))
    searchMs=Math.round(performance.now()-start)
    if(notices>24){
      const links=()=>cards.locator('.find-open').evaluateAll(elements=>elements.map(element=>element.getAttribute('href')))
      const first=await links()
      const paging=page.getByRole('navigation',{name:'검색 결과 페이지'})
      await paging.getByRole('button',{name:'다음',exact:true}).click()
      await paging.getByRole('status').filter({hasText:/\(2\//}).waitFor()
      const second=await links()
      assert.equal(second.length,Math.min(24,notices-24))
      assert.ok(second.every(link=>!first.includes(link)))
      await paging.getByRole('button',{name:'이전',exact:true}).click()
      await paging.getByRole('status').filter({hasText:/\(1\//}).waitFor()
      assert.ok(JSON.stringify(await links())===JSON.stringify(first))
      searchPagingVerified=true
    }
  }})
  phase='source directory and current edition counts'
  const businessTotal=notices+curatedPublications.filter(item=>item.source&&('bizinfo' in item.source||
    ['www.bizinfo.go.kr','bizinfo.go.kr'].includes(new URL(item.source.url).hostname))).length
  const sourceTarget='기업마당 자료 '+businessTotal.toLocaleString('ko-KR')+'건 보기'
  const sources=await cold('sources','/sources/',async page=>{
    await page.getByRole('link',{name:sourceTarget,exact:true}).waitFor()
    assert.equal(await page.locator('.sd-list tbody tr').count(),5)
    assert.equal(await page.locator('.find-card').count(),0)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  },{after:async page=>{
    await page.getByRole('link',{name:sourceTarget,exact:true}).click()
    await page.waitForURL(base+'/search/?source=bizinfo')
    assert.equal(await page.locator('.home-title h2 small').innerText(),businessTotal+'건')
    assert.equal(await page.locator('.find-card').count(),Math.min(businessTotal,24))
    await page.getByLabel('정책 검색',{exact:true}).fill(term)
    await page.getByRole('button',{name:'검색하기',exact:true}).click()
    await page.waitForFunction(count=>document.querySelector('.home-title h2 small')?.textContent===count+'건',notices)
    assert.equal(await page.getByLabel('원문 출처',{exact:true}).inputValue(),'bizinfo')
  }})
  phase='detail'
  const detail=await cold('detail',detailPath,async page=>{
    await page.locator('main h1').waitFor()
    await page.locator('.checklist input').first().waitFor()
    assert.equal(await page.locator('.checklist input:checked').count(),0)
  })
  phase='saved record'
  // SavedOverview is loaded separately from the home page. Compare two
  // identical views with activity from different editions to isolate history.
  const currentSaved=await cold('currentSaved','/saved/',async page=>{
    await page.locator('.agenda-row[data-agenda-kind="followup"]').waitFor()
    const target=await page.locator('.agenda-row[data-agenda-kind="followup"] .agenda-link').getAttribute('href')
    assert.equal(new URL(target,base).searchParams.get('version'),String(versions))
    assert.equal(await page.locator('.find-card').count(),1)
  },{withRecord:'current'})
  const saved=await cold('saved','/saved/',async page=>{
    const card=page.locator('.find-card').filter({has:page.locator('.find-open[href="'+detailPath+'"]')})
    await card.waitFor()
    if(versions>1)await card.getByText('이전 판본 기록 1건',{exact:true}).waitFor()
    const row=page.locator('.agenda-row[data-agenda-kind="followup"]')
    await row.waitFor()
    const href=await row.locator('.agenda-link').getAttribute('href')
    const address=new URL(href,base)
    assert.equal(address.pathname,detailPath)
    assert.equal(address.searchParams.get('version'),'1')
    assert.equal(await row.locator('time').getAttribute('datetime'),day(2))
  },{withRecord:true})
  phase='record detail'
  async function verifyRecord(page) {
    await page.locator('main h1').waitFor()
    if(versions>1){
      const previous=await verifyReadOnlyNoticeEdition({page,priorVersion:1,expectFocus:true})
      await previous.locator('dl > div').filter({has:page.getByText('신청 단계',{exact:true})})
        .getByText('신청 준비 중',{exact:true}).waitFor()
      await previous.locator('.version-checks li').filter({hasText:oldTask}).getByText('확인 완료',{exact:true}).waitFor()
      assert.equal(await page.locator('.checklist input:checked').count(),0)
      assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).inputValue(),'watch')
    }else{
      await verifyCurrentEditionEditable(page)
      await page.getByRole('checkbox',{name:oldTask,exact:true}).waitFor()
      assert.ok(await page.getByRole('checkbox',{name:oldTask,exact:true}).isChecked())
      assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).inputValue(),'preparing')
    }
  }
  const record=await cold('record',detailPath+'?work=1&version=1',verifyRecord,{withRecord:true})
  if(versions>1){
    phase='check-only prior edition record'
    const checkOnlyDesk=initialDesk()
    checkOnlyDesk.steps=[priorKey+':0']
    const {context,page,errors}=await browserPage(JSON.stringify(checkOnlyDesk))
    try{
      assert.equal((await page.goto(base+detailPath+'?work=1&version=1')).status(),200)
      const previous=await verifyReadOnlyNoticeEdition({page,priorVersion:1})
      await previous.locator('summary').filter({hasText:/1 \/ 2 확인/}).waitFor()
      assert.equal(await previous.locator('dl > div').filter({has:page.getByText('신청 단계',{exact:true})}).count(),0)
      assert.equal(await previous.getByText('이 판본에 저장한 신청·확인 기록이 없습니다.',{exact:true}).count(),0)
      await previous.locator('.version-checks li').filter({hasText:oldTask}).getByText('확인 완료',{exact:true}).waitFor()
      assert.equal(await previous.locator('input,select,textarea,button').count(),0)
      assert.deepEqual(errors,[])
    }finally{await context.close()}
  }
  phase='history transfer'
  const guestAssets=new Set([...observed.get('home').keys(),...observed.get('detail').keys(),...observed.get('currentSaved').keys()])
  const historyAssets=new Set([...observed.get('saved').keys()].filter(path=>observed.get('record').has(path)&&!guestAssets.has(path)))
  for(const path of historyAssets)assert.equal(observed.get('sources').has(path),false)
  const historyOnlyJsDecodedBytes=[...historyAssets].reduce((sum,path)=>sum+observed.get('saved').get(path).decoded,0)
  const historyOnlyJsEncodedBytes=[...historyAssets].reduce((sum,path)=>sum+observed.get('saved').get(path).encoded,0)
  if(versions>2&&!baseline){
    assert.equal(historyAssets.size,1,'older material must be excluded from every current-only view')
    assert.equal(saved.jsFiles,currentSaved.jsFiles+1)
    assert.equal(record.jsFiles,detail.jsFiles+1)
    for(const [recent,previous] of [['currentSaved','saved'],['detail','record']]){
      assert.deepEqual(new Set(observed.get(previous).keys()),new Set([...observed.get(recent).keys(),...historyAssets]))
    }
    assert.ok(historyOnlyJsDecodedBytes>0&&historyOnlyJsEncodedBytes>0)
  }

  // Exercise link semantics after all cold measurements, in a fresh context
  // with no saved records. In particular, a known deep older edition must be
  // available in read-only mode even when the visitor never worked on it.
  phase='public edition link verification'
  const editionContext=await browserPage()
  try{
    const {page,errors}=editionContext
    const visit=async path=>{
      assert.equal((await page.goto(base+path)).status(),200)
      await page.locator('main h1').waitFor()
    }
    await verifyNoticeEditionLinks({page,visit,detailPath,currentVersion:versions,
      priorVersion:versions>1?1:undefined,allMalformed:notices<=240})
    assert.deepEqual(errors,[])
  }finally{await editionContext.context.close()}
  const noticeEditionLinksVerified=true

  let historyFailureVerified=false,unrelatedNavigationVerified=false,historyRetryVerified=false
  if(failHistory){
    phase='history failure and recovery'
    const {context,page,errors,unblock,blockedCount}=await browserPage(true,historyAssets)
    try {
      const oldAddress=detailPath+'?work=1&version=1'
      const verifyPreserved=()=>page.evaluate(raw=>localStorage.getItem('kguard.web.v1')===raw,storedDesk)
      async function verifyFailure(){
        await page.getByRole('heading',{name:'이전 판본을 불러오지 못했습니다',exact:true}).waitFor()
        assert.equal(await page.locator('#notice-record-v1').count(),0)
        assert.equal(await page.locator('.checklist input:enabled,.application select:enabled').count(),0)
        const original=page.getByRole('link',{name:'현재 공고 원문',exact:true})
        assert.equal(await original.count(),1)
        assert.equal(await original.getAttribute('target'),'_blank')
        assert.ok(await verifyPreserved())
      }
      assert.equal((await page.goto(base+oldAddress)).status(),200)
      await verifyFailure()
      assert.equal(blockedCount(),1)

      // The affected edition's failure cannot block a public search or an
      // unrelated current detail, even with the old activity still stored.
      phase='unrelated navigation while history is unavailable'
      await page.getByRole('link',{name:'공개 자료 찾기',exact:true}).click()
      await page.getByRole('heading',{name:'통합 검색',exact:true}).waitFor()
      await page.getByLabel('정책 검색',{exact:true}).fill(term)
      await page.getByRole('button',{name:'검색하기',exact:true}).click()
      await page.waitForFunction(count=>document.querySelector('.home-title h2 small')?.textContent===count+'건',notices)
      await page.locator('.find-open[href="'+unrelatedPath+'"]').click()
      assert.ok(new URL(page.url()).pathname===unrelatedPath)
      await verifyCurrentEditionEditable(page)
      assert.equal(blockedCount(),1)
      assert.ok(await verifyPreserved())
      unrelatedNavigationVerified=true

      phase='history retry and exact edition recovery'
      assert.equal((await page.goto(base+oldAddress)).status(),200)
      await verifyFailure()
      assert.equal(blockedCount(),2)
      unblock()
      await page.getByRole('button',{name:'이전 판본 다시 확인',exact:true}).click()
      await verifyRecord(page)
      assert.ok(await verifyPreserved())
      historyRetryVerified=true
      await page.getByRole('link',{name:'현재 판본 보기',exact:true}).click()
      await verifyCurrentEditionEditable(page)
      assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).inputValue(),'watch')
      assert.equal(await page.locator('.checklist input:checked').count(),0)
      assert.ok(await verifyPreserved())
      assert.equal((await page.goto(base+oldAddress)).status(),200)
      await verifyRecord(page)
      assert.ok(await verifyPreserved())
      assert.deepEqual(errors,[])
      historyFailureVerified=true
    }finally{await context.close()}
  }
  console.log(JSON.stringify({measuredAtUtc,finishedAtUtc:new Date().toISOString(),syntheticNotices:notices,syntheticEditions:archive.length,archiveBytes:Buffer.byteLength(archiveText),
    baseline,buildMs,originReadyMs,...capacity,searchResults:notices,searchMs,searchPagingVerified,priorRecordVerified:versions>1,
    historyOnlyJsFiles:historyAssets.size,historyOnlyJsDecodedBytes,historyOnlyJsEncodedBytes,noticeEditionLinksVerified,
    historyFailureVerified,unrelatedNavigationVerified,historyRetryVerified,home,sources,businessTotal,detail,currentSaved,saved,record}))
}catch(error) {
  const frame=error.stack?.match(/catalog-capacity-web\.mjs:(\d+):\d+/)?.[1]
  const editionFrame=error.stack?.match(/notice-edition-browser\.mjs:(\d+):\d+/)?.[1]
  console.error('합성 카탈로그 전송 검증 실패 · '+phase+' · '+error.name+(frame?' · line '+frame:'')+
    (editionFrame?' · edition check '+editionFrame:''))
  process.exitCode=1
}finally{
  try {await browser?.close()}
  finally {
    try {if(server?.listening)await new Promise(resolve=>server.close(resolve))}
    finally {await rm(directory,{recursive:true,force:true})}
  }
}
