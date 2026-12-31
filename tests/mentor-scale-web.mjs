import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { performance } from 'node:perf_hooks'
import { chromium } from 'playwright'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { dateToday } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'
import { child, prepareClone, scratch } from './program-fixture.mjs'
import { mentorScaleCases, mentorScaleFixture } from './mentor-scale-fixture.mjs'

const smoke=process.argv.includes('--smoke')
const probe=process.argv.includes('--probe')
const interaction=process.argv.includes('--interaction')||probe
if(process.argv.slice(2).some(flag=>!['--smoke','--interaction','--probe'].includes(flag)))throw Error('멘토 규모 시험 옵션을 확인하세요.')
const count=smoke?24:5000
const samples=smoke?2:probe?1:interaction?8:20
const today=dateToday()
const measuredAtUtc=new Date().toISOString()

function summary(values){
  assert.ok(values.length>0&&values.every(Number.isFinite))
  const sorted=[...values].sort((a,b)=>a-b)
  const percentile=p=>Math.round(sorted[Math.ceil(sorted.length*p)-1]*10)/10
  return {p50:percentile(.5),p95:percentile(.95),max:percentile(1)}
}

function aggregate(rows){
  return {samples:rows.length,renderMs:summary(rows.map(row=>row.renderMs)),wallMs:summary(rows.map(row=>row.wallMs)),
    inputMs:summary(rows.map(row=>row.inputMs)),longestTaskMs:summary(rows.map(row=>row.longestTaskMs)),frameGapMs:summary(rows.map(row=>row.frameGapMs)),
    maxEvidence:Math.max(...rows.map(row=>row.evidence)),verifiedResponses:rows.filter(row=>row.sourceVerified).length,
    stageNodes:{min:Math.min(...rows.map(row=>row.stageNodes)),max:Math.max(...rows.map(row=>row.stageNodes))},
    documentNodes:{min:Math.min(...rows.map(row=>row.documentNodes)),max:Math.max(...rows.map(row=>row.documentNodes))}}
}

async function storageDigest(page){
  return page.evaluate(async()=>{
    const contents=store=>Object.keys(store).sort().map(key=>[key,store.getItem(key)])
    const databases=await indexedDB.databases()
    const cacheNames=await caches.keys()
    const payload=JSON.stringify([contents(localStorage),contents(sessionStorage),document.cookie,
      databases.map(entry=>[entry.name,entry.version]).sort(),cacheNames.sort()])
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))
    return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('')
  })
}

async function verifyNoStoredQuestions(page,before){
  assert.equal(await storageDigest(page),before,'mentor changed browser storage')
  assert.ok(await page.evaluate(questions=>{
    const values=[JSON.stringify(history.state),...Object.values(localStorage),...Object.values(sessionStorage),document.cookie]
    return questions.every(question=>values.every(value=>!value?.includes(question)))
  },mentorScaleCases.map(item=>item.question)),'question was retained outside the current reply')
}

function sourcePath(record){
  return 'https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+record.source.bizinfo
}

// The synthetic catalog, local origin, Playwright and timing results live
// in Node. These raw counts are separate from the Chromium target isolate.
function runnerMemory(){
  const {heapUsed,external}=process.memoryUsage()
  return {heapUsedBytes:heapUsed,externalBytes:external}
}

function installTiming(){
  window.__mentorLongTasks=[]
  const observer=window.__mentorLongTaskObserver=new PerformanceObserver(list=>
    window.__mentorLongTasks.push(...list.getEntries().map(({startTime,duration})=>({startTime,duration}))))
  observer.observe({type:'longtask',buffered:true})
  window.__mentorFrameGaps=[]
  let previous=0,frame=requestAnimationFrame(frames)
  function frames(timestamp){
    if(previous)window.__mentorFrameGaps.push({end:timestamp,duration:timestamp-previous})
    previous=timestamp
    frame=requestAnimationFrame(frames)
  }
  window.__mentorStopTiming=()=>{
    cancelAnimationFrame(frame)
    observer.disconnect()
    const counts={frames:window.__mentorFrameGaps.length,longTasks:window.__mentorLongTasks.length}
    delete window.__mentorLongTasks
    delete window.__mentorLongTaskObserver
    delete window.__mentorFrameGaps
    delete window.__mentorMeasureStart
    delete window.__mentorReadyAt
    delete window.__mentorStopTiming
    return counts
  }
}

async function targetMemory(cdp){
  const {usedSize}=await cdp.send('Runtime.getHeapUsage')
  const {documents,nodes,jsEventListeners}=await cdp.send('Memory.getDOMCounters')
  assert.ok([usedSize,documents,nodes,jsEventListeners].every(Number.isFinite))
  return {usedBytes:Math.round(usedSize),documents,nodes,jsEventListeners}
}

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'mentor-scale-'))
let server,browser,context
let phase='prepare'
const beforeFixture=interaction?runnerMemory():undefined
try{
  const {records,needlePath}=mentorScaleFixture(count,today)
  assert.equal(records.length,count)
  const fixtures=new Map(records.map(record=>['/support/'+record.id+'/',record]))
  await prepareClone(directory)
  await writeFile(join(directory,'data','kpick-programs.json'),JSON.stringify(records,null,2)+'\n')
  phase='build'
  const buildStarted=performance.now()
  await child(directory,'scripts/web-build.mjs')
  const buildMs=Math.round(performance.now()-buildStarted)
  server=await createWebOrigin({root:join(directory,'dist-web')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:await executablePath()})
  const errors=[]
  let observingQuestions=false,questionRequests=0,backgroundReads=0
  let page,question,submit,clear,mentorLoads
  function guardRequest(route){
    const request=route.request(),url=new URL(request.url())
    if(url.origin!==base||!['GET','HEAD'].includes(request.method())||url.pathname.startsWith('/api/')){
      errors.push('unexpected request')
      return route.abort()
    }
    if(observingQuestions){
      if(url.pathname==='/member/session'&&!url.search&&!request.postData())backgroundReads++
      else{
        questionRequests++
        errors.push('mentor request')
        return route.abort()
      }
    }
    return route.continue()
  }
  async function isolatedTab(){
    context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:850},acceptDownloads:false,serviceWorkers:'block'})
    await context.addInitScript(installTiming)
    await context.route('**/*',guardRequest)
    await context.routeWebSocket('**/*',socket=>{errors.push('websocket');return socket.close()})
    page=await context.newPage()
    page.setDefaultTimeout(30_000)
    page.on('pageerror',()=>errors.push('page error'))
    page.on('download',()=>errors.push('unexpected download'))
    await page.clock.setFixedTime(new Date(today+'T12:00:00+09:00'))
    question=page.getByLabel('멘토에게 질문',{exact:true})
    submit=page.getByRole('button',{name:'질문 보내기',exact:true})
    clear=page.getByRole('button',{name:'새 질문',exact:true})
    mentorLoads=0
  }
  await isolatedTab()
  const signatures=new Map(),evidencePaths=new Set()

  async function openMentor(){
    observingQuestions=false
    mentorLoads++
    const started=performance.now()
    assert.equal((await page.goto(base+'/mentor/')).status(),200)
    await question.waitFor({state:'visible'})
    await page.waitForLoadState('load')
    await page.evaluate(()=>document.fonts.ready)
    assert.equal(await page.locator('.mentor-answer').count(),0)
    const readyMs=performance.now()-started
    await page.evaluate(()=>{window.__mentorReadyAt=performance.now()})
    observingQuestions=true
    return {readyMs,before:await storageDigest(page)}
  }

  async function measure(item,{fromReady=false}={}){
    if(await clear.isVisible())await clear.click()
    await page.evaluate(fromReady=>{
      window.__mentorMeasureStart=fromReady?window.__mentorReadyAt:performance.now()
      window.__mentorFrameGaps=window.__mentorFrameGaps.filter(entry=>entry.end>=window.__mentorMeasureStart)
    },fromReady)
    const inputStarted=performance.now()
    await question.fill(item.question)
    const inputMs=performance.now()-inputStarted
    // Measure from the browser's captured submit event to the next frame
    // after the real React response and cleared textarea are observable.
    await page.evaluate(()=>{
      const form=document.querySelector('.mentor-stage form')
      const input=form.querySelector('textarea')
      window.__kguardMentorProbe=null
      form.addEventListener('submit',()=>{
        const started=performance.now()
        function afterFrame(){
          if(input.value===''&&document.querySelector('.mentor-answer'))window.__kguardMentorProbe=performance.now()-started
          else requestAnimationFrame(afterFrame)
        }
        requestAnimationFrame(afterFrame)
      },{capture:true,once:true})
    })
    const start=performance.now()
    await submit.click()
    const rendered=await page.waitForFunction(()=>typeof window.__kguardMentorProbe==='number')
    const wallMs=performance.now()-start
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
    const view=await page.evaluate(()=>{
      const answer=document.querySelector('.mentor-answer')
      const paths=[...answer.querySelectorAll('.mentor-response h2 a,.read-more > a')].map(link=>link.getAttribute('href'))
      const tasks=[...window.__mentorLongTasks,...window.__mentorLongTaskObserver.takeRecords()].filter(entry=>entry.startTime>=window.__mentorMeasureStart)
      const frameGaps=window.__mentorFrameGaps.filter(entry=>entry.end>=window.__mentorMeasureStart)
      const info={renderMs:window.__kguardMentorProbe,longestTaskMs:Math.max(0,...tasks.map(entry=>entry.duration)),frameGapMs:Math.max(0,...frameGaps.map(entry=>entry.duration)),paths,
        original:answer.querySelector('.mentor-source a')?.getAttribute('href'),
        checked:answer.querySelector('.mentor-source span')?.textContent,
        version:[...answer.querySelectorAll('.mentor-note')].some(node=>node.textContent.includes('등록판 v1')),
        answers:document.querySelectorAll('.mentor-answer').length,contexts:document.querySelectorAll('.mentor-context').length,
        empty:answer.classList.contains('mentor-empty'),stageNodes:document.querySelector('.mentor-stage').querySelectorAll('*').length,
        documentNodes:document.querySelectorAll('*').length,overflow:document.documentElement.scrollWidth>innerWidth}
      delete window.__kguardMentorProbe
      return info
    })
    await rendered.dispose()
    assert.equal(view.answers,1)
    assert.equal(view.contexts,item.expected?1:0)
    assert.equal(view.empty,item.expected===0)
    assert.equal(view.paths.length,item.expected,'unexpected evidence count in '+item.key)
    assert.ok(view.paths.length<=3&&!view.overflow)
    assert.equal(new Set(view.paths).size,view.paths.length)
    if(item.key==='specific')assert.ok(view.paths[0]===needlePath,'specific evidence was not retained')
    const signature=view.paths.join('|')
    if(signatures.has(item.key))assert.ok(signatures.get(item.key)===signature,'result order changed between samples')
    else signatures.set(item.key,signature)
    for(const path of view.paths){
      assert.ok(fixtures.has(path),'result outside the synthetic subject')
      evidencePaths.add(path)
    }
    const first=fixtures.get(view.paths[0])
    if(first){
      assert.ok(view.original===sourcePath(first)&&view.version&&view.checked===first.source.checked.replaceAll('-','.')+' 확인',
        'source, edition or confirmation date mismatch')
    }else assert.equal(view.original,undefined)
    return {renderMs:view.renderMs,wallMs,inputMs,longestTaskMs:view.longestTaskMs,frameGapMs:view.frameGapMs,evidence:view.paths.length,sourceVerified:!!first,
      stageNodes:view.stageNodes,documentNodes:view.documentNodes}
  }

  const first=Object.fromEntries(mentorScaleCases.map(item=>[item.key,[]]))
  const warm=Object.fromEntries(mentorScaleCases.map(item=>[item.key,[]]))
  const delayed=Object.fromEntries(mentorScaleCases.map(item=>[item.key,[]]))
  const ready=[]
  phase='first responses'
  for(let iteration=0;iteration<samples;iteration++){
    for(let index=0;index<mentorScaleCases.length;index++){
      const item=mentorScaleCases[(iteration+index)%mentorScaleCases.length]
      const opened=await openMentor()
      ready.push(opened.readyMs)
      first[item.key].push(await measure(item,{fromReady:true}))
      await verifyNoStoredQuestions(page,opened.before)
    }
  }
  if(interaction){
    phase='first responses after one second'
    for(let iteration=0;iteration<samples;iteration++){
      for(let index=0;index<mentorScaleCases.length;index++){
        const item=mentorScaleCases[(iteration+index)%mentorScaleCases.length]
        const opened=await openMentor()
        await page.waitForTimeout(1000)
        delayed[item.key].push(await measure(item,{fromReady:true}))
        await verifyNoStoredQuestions(page,opened.before)
      }
    }
  }
  phase='warm responses'
  const opened=await openMentor()
  // Populate all support-catalog features once, including records without a
  // matching subject. This sample is intentionally excluded from timings.
  await measure(mentorScaleCases.find(item=>item.key==='broad'))
  for(let iteration=0;iteration<samples;iteration++){
    for(let index=0;index<mentorScaleCases.length;index++){
      const item=mentorScaleCases[(iteration+index)%mentorScaleCases.length]
      warm[item.key].push(await measure(item))
    }
  }
  await verifyNoStoredQuestions(page,opened.before)
  observingQuestions=false
  for(const rows of Object.values(warm)){
    assert.equal(new Set(rows.map(row=>row.stageNodes)).size,1,'mentor stage DOM grew between equivalent answers')
    assert.equal(new Set(rows.map(row=>row.documentNodes)).size,1,'document DOM grew between equivalent answers')
  }

  // All response timings above finish before either diagnostic load or GC.
  // Capture the same question in both tabs, with no collection between
  // readiness, one second of idle time and the rendered answer.
  async function sampleHeap(){
    assert.equal(context.pages().length,1)
    const opened=await openMentor()
    const cdp=await context.newCDPSession(page)
    try{
      const ready=await targetMemory(cdp)
      await page.waitForTimeout(1000)
      const afterOneSecond=await targetMemory(cdp)
      await measure(mentorScaleCases.find(item=>item.key==='broad'))
      const afterQuestion=await targetMemory(cdp)
      await verifyNoStoredQuestions(page,opened.before)
      await cdp.send('HeapProfiler.collectGarbage')
      const afterGC=await targetMemory(cdp)
      const timingEntries=await page.evaluate(()=>window.__mentorStopTiming())
      await cdp.send('HeapProfiler.collectGarbage')
      const afterTimingCleanupGC=await targetMemory(cdp)
      // Signed deltas can include ongoing browser work. The answer stays
      // mounted through both collections, and no heap snapshot is exported.
      return {mentorLoads,ready,afterOneSecond,afterQuestion,afterGC,afterTimingCleanupGC,timingEntries,
        collectedDeltaBytes:afterQuestion.usedBytes-afterGC.usedBytes,
        timingCleanupDeltaBytes:afterGC.usedBytes-afterTimingCleanupGC.usedBytes}
    }finally{await cdp.detach()}
  }
  let heap
  if(interaction){
    const afterTimings=runnerMemory()
    phase='repeated tab heap'
    const repeated=await sampleHeap()
    assert.equal(repeated.mentorLoads,2*samples*mentorScaleCases.length+2)
    const deviceMemory=await page.evaluate(()=>navigator.deviceMemory??null)
    // Closing the original context first prevents an old page sharing the
    // renderer with the one-load control. Apply the same guards to both.
    await context.close()
    observingQuestions=false
    phase='single load heap'
    await isolatedTab()
    const fresh=await sampleHeap()
    assert.equal(fresh.mentorLoads,1)
    observingQuestions=false
    heap={
      // Preserve the original uncollected values for existing consumers.
      readyBytes:repeated.ready.usedBytes,afterOneSecondBytes:repeated.afterOneSecond.usedBytes,
      afterQuestionBytes:repeated.afterQuestion.usedBytes,deviceMemory,
      repeated,fresh,
      repeatedMinusFreshAfterGCBytes:repeated.afterTimingCleanupGC.usedBytes-fresh.afterTimingCleanupGC.usedBytes,
      nodeRunnerAndOrigin:{beforeFixture,afterTimings,afterFresh:runnerMemory()},
    }
  }

  phase='evidence detail links'
  for(const path of evidencePaths){
    const record=fixtures.get(path)
    assert.equal((await page.goto(base+path)).status(),200)
    await page.locator('main h1').waitFor()
    assert.ok(await page.locator('.read-button.original').getAttribute('href')===sourcePath(record))
    await page.locator('.read-credit').getByText('기업마당 · Kguard 확인일 '+record.source.checked.replaceAll('-','.'),{exact:true}).waitFor()
    assert.equal(await page.locator('.read-label time').getAttribute('datetime'),record.published)
    assert.equal(await page.locator('.read-credit time').getAttribute('datetime'),record.source.checked)
  }
  assert.equal(questionRequests,0)
  assert.deepEqual(errors,[])
  const result={measuredAtUtc,today,syntheticNotices:count,samplesPerCase:samples,mode:smoke?'smoke':probe?'probe':interaction?'interaction':'capacity',buildMs,
    device:{viewport:[390,850],browser:'Chromium',headless:true},readyMs:summary(ready),questionRequests,backgroundReads,
    verifiedEvidenceDetails:evidencePaths.size,storageChanges:0,maxEvidencePerReply:Math.max(...Object.values(first).flat().map(row=>row.evidence),...Object.values(warm).flat().map(row=>row.evidence)),
    first:Object.fromEntries(Object.entries(first).map(([key,rows])=>[key,aggregate(rows)])),
    ...(interaction?{heap,afterOneSecond:Object.fromEntries(Object.entries(delayed).map(([key,rows])=>[key,aggregate(rows)]))}:{}),
    warm:Object.fromEntries(Object.entries(warm).map(([key,rows])=>[key,aggregate(rows)]))}
  console.log(JSON.stringify(result))
}catch{
  // Browser errors can contain individual URLs, source text or questions.
  console.error('mentor scale phase: '+phase)
  process.exitCode=1
}finally{
  await context?.close()
  await browser?.close()
  if(server?.listening)await new Promise(resolve=>server.close(resolve))
  await rm(directory,{recursive:true,force:true})
}
