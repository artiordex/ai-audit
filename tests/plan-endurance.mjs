import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { appendFile, chmod, cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { executablePath } from './chromium.mjs'
import { launchMembers } from '../scripts/web-members.mjs'

// Run only on a detached copy of the existing build and a new synthetic DB.
// The optional smoke executes every complex scenario with no timed idle period.
const smoke=process.argv.includes('--smoke')
const interval=5*60_000
const duration=330*60_000
const scheduledRounds=smoke?3:duration/interval+1
const untilArg=process.argv.find(arg=>arg.startsWith('--until='))
const until=untilArg?Date.parse(untilArg.slice('--until='.length)):Infinity
if(process.argv.slice(2).some(arg=>arg!=='--smoke'&&!arg.startsWith('--until='))||
  Number.isNaN(until)||(!smoke&&Date.now()+duration+120_000>until)){
  console.error('The requested test window cannot fit the endurance duration.')
  process.exit(1)
}

const project=process.cwd()
const root=join(project,'.local','plan-endurance')
await mkdir(root,{recursive:true,mode:0o700})
const run=await mkdtemp(join(root,smoke?'smoke-':'run-'))
const sandbox=join(run,'isolated')
const logPath=join(run,'metrics.jsonl')
const started=performance.now()
const abort=new AbortController()
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>abort.abort())
const counts={rounds:0,checks:0,saves:0,restores:0,otherTabReads:0,conflicts:0,
  alternateNotices:0,identitySwitches:0,reconnects:0,deadlineChecks:0,editionChecks:0,
  deniedRequests:0,transmissions:0,pageErrors:0,downloads:0,failures:0}
const memory={samples:0,browserHeapFirstMiB:0,browserHeapLastMiB:0,browserHeapMaxMiB:0,
  nodesFirst:0,nodesLast:0,nodesMax:0,runnerRssMaxMiB:0}
let phase='setup'
let failureCode=null
let server,browser,context,base,primary,cdp
let lastRoundMs=0
let expected
const credentials={password:randomBytes(16).toString('hex'),users:[
  {id:'test_'+randomBytes(8).toString('hex'),company:'early'},
  {id:'test_'+randomBytes(8).toString('hex'),company:'early'},
  {id:'test_'+randomBytes(8).toString('hex'),company:'growth'},
  {id:'test_'+randomBytes(8).toString('hex'),company:'early'},
]}
const canary='synthetic-plan-'+randomBytes(10).toString('hex')
const synthetic=(kind,round)=>canary+'-'+kind+'-'+round
const recordedUsers=new Set()
const userDrafts=new Map()
const homeEdition='seoul-ir:1'
const otherEdition='gangwon-ir:1'
const homePath='/plans/?notice=seoul-ir&v=1'
const titleSelector='[data-answer="title"]'
const customerSelector='[data-answer="customer"]'

class CheckFailure extends Error{
  constructor(code){super('Endurance check failed');this.code=code}
}
function check(condition,code){
  counts.checks++
  if(!condition)throw new CheckFailure(code)
}
async function report(event,terminal=false){
  const value={event,elapsedSeconds:Math.floor((performance.now()-started)/1000),
    phase,scheduledRounds,lastRoundMs,counts:{...counts},memory:{...memory},failureCode}
  await appendFile(logPath,JSON.stringify(value)+'\n',{mode:0o600})
  if(terminal)console.log(JSON.stringify(value))
}
function button(page,name){return page.getByRole('button',{name,exact:true})}
function header(page,name){return page.locator('header.home-top').getByRole('button',{name,exact:true})}
function answer(page,selector=titleSelector){return page.locator(selector)}
function region(page){return page.getByRole('region',{name:'초안 저장 및 복원',exact:true})}
function saved(page){return page.getByText('이 기기에 자동 저장됨',{exact:true}).waitFor()}
async function expectValue(page,value,selector=titleSelector){
  check(await answer(page,selector).inputValue()===value,'draft_value')
}
async function put(page,value,selector=titleSelector){
  await answer(page,selector).fill(value)
  await saved(page)
  await expectValue(page,value,selector)
  counts.saves++
}
async function problem(page){
  await page.locator('.plan-steps').getByRole('button',{name:'문제 인식',exact:true}).click()
  await answer(page).waitFor()
}
async function choose(page,edition){
  await page.getByLabel('연결 공고',{exact:true}).selectOption(edition)
  check(await page.getByLabel('연결 공고',{exact:true}).inputValue()===edition,'notice_selection')
}
async function openHome(page){
  const response=await page.goto(base+homePath)
  check(!!response&&response.status()===200,'origin_response')
}
async function guide(page){
  for(const value of ['grant','idea','outline'])await page.locator('input[type=radio][value="'+value+'"]').check()
  await button(page,'맞춤 작성 시작').click()
  await answer(page).waitFor()
}
async function authenticate(page,index){
  const user=credentials.users[index]
  const signup=!recordedUsers.has(index)
  const action=signup?'회원가입':'로그인'
  await header(page,action).click()
  const dialog=page.getByRole('dialog',{name:action,exact:true})
  await dialog.getByLabel('아이디',{exact:true}).fill(user.id)
  await dialog.getByLabel('비밀번호',{exact:true}).fill(credentials.password)
  if(signup)await dialog.getByLabel('가상 기업',{exact:true}).selectOption(user.company)
  await dialog.getByRole('button',{name:signup?'가입하기':'로그인',exact:true}).click()
  if(signup){
    await button(page,'나중에 설정').click()
    recordedUsers.add(index)
  }
  await header(page,'로그아웃').waitFor()
}
async function logout(page){
  await header(page,'로그아웃').click()
  await page.locator('.member-gate').waitFor()
  check(await answer(page).count()===0,'guest_editor_hidden')
}
async function createContext(){
  const client=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:880},acceptDownloads:false,serviceWorkers:'block'})
  await client.route('**/*',route=>{
    const request=route.request()
    if(new URL(request.url()).origin!==base){counts.deniedRequests++;return route.abort()}
    if([request.url(),request.postData()].some(value=>value?.includes(canary))){
      counts.transmissions++;return route.abort()
    }
    return route.continue()
  })
  await client.routeWebSocket('**/*',socket=>{counts.deniedRequests++;socket.close()})
  client.on('page',page=>{
    page.on('pageerror',()=>counts.pageErrors++)
    page.on('download',()=>counts.downloads++)
  })
  return client
}
async function newTab(client=context){
  const page=await client.newPage()
  page.setDefaultTimeout(10_000)
  return page
}

async function recover(page,initial,round){
  const panel=region(page)
  const panelButton=name=>panel.getByRole('button',{name,exact:true})
  const manualPoint=panel.getByRole('button',{name:/^복원 지점 \d+ 비교$/})
  const prior=panelButton('복원·재작성 직전 초안 비교')
  check(await manualPoint.count()===0,'checkpoint_baseline')
  await panelButton('복원 지점 저장').click()
  await panel.getByText('복원 지점을 저장했습니다.',{exact:true}).waitFor()
  await put(page,synthetic('revision',round))
  await manualPoint.click()
  await panel.locator('[data-plan-change="title"][data-change-type="changed"]').waitFor()
  await panelButton('이 시점으로 되돌리기').click()
  await panelButton('되돌리기 확인').click()
  await panel.getByText('선택한 시점으로 되돌렸습니다.',{exact:true}).waitFor()
  await expectValue(page,initial)
  counts.restores++
  await manualPoint.click()
  await panelButton('선택한 복원 지점 삭제').click()
  await panelButton('복원 지점 삭제 확인').click()
  await manualPoint.waitFor({state:'detached'})
  await prior.click()
  await panelButton('선택한 복원 지점 삭제').click()
  await panelButton('복원 지점 삭제 확인').click()
  await prior.waitFor({state:'detached'})
  await expectValue(page,initial)
}

async function crossTab(round,conflict){
  const tab=await newTab()
  try{
    await openHome(tab)
    await problem(tab)
    await expectValue(tab,expected)
    counts.otherTabReads++
    if(conflict){
      const remote=synthetic('cross-tab',round)
      await put(tab,remote)
      const alert=primary.getByRole('alert').filter({hasText:'다른 탭에서 초안을 변경했습니다'})
      await alert.waitFor()
      check(await answer(primary).count()===0,'stale_editor_blocked')
      await button(primary,'저장된 초안 다시 불러오기').click()
      await problem(primary)
      await expectValue(primary,remote)
      expected=remote
      counts.conflicts++
    }
  }finally{await tab.close()}
  await primary.bringToFront()
  await expectValue(primary,expected)
}

let otherValue
async function noticeIsolation(round){
  await choose(primary,otherEdition)
  if(otherValue===undefined){
    await button(primary,'맞춤 작성 시작').waitFor()
    check(await answer(primary).count()===0,'new_notice_empty')
    await guide(primary)
    otherValue=synthetic('alternative',round)
    await put(primary,otherValue)
  }else{
    await problem(primary)
    await expectValue(primary,otherValue)
  }
  check(!await primary.locator('main').evaluate((el,text)=>el.textContent.includes(text),expected),'notice_draft_isolation')
  await choose(primary,homeEdition)
  await problem(primary)
  await expectValue(primary,expected)
  counts.alternateNotices++
}

async function identityIsolation(index,round){
  const oldTab=await newTab()
  try{
    await openHome(oldTab)
    await problem(oldTab)
    await expectValue(oldTab,expected)
    await logout(primary)
    await oldTab.locator('.member-gate').waitFor()
    check(await answer(oldTab).count()===0,'old_member_editor_hidden')
    await authenticate(primary,index)
    const prior=userDrafts.get(index)
    if(prior===undefined){
      await button(primary,'맞춤 작성 시작').waitFor()
      check(await answer(primary).count()===0,'new_member_empty')
      await guide(primary)
    }else{
      await problem(primary)
      await expectValue(primary,prior)
    }
    check(!await primary.locator('main').evaluate((el,text)=>el.textContent.includes(text),expected),'member_draft_isolation')
    const alternate=synthetic('identity-'+index,round)
    await put(primary,alternate)
    userDrafts.set(index,alternate)
    await logout(primary)
    await authenticate(primary,0)
    await problem(primary)
    await expectValue(primary,expected)
    check(!await primary.locator('main').evaluate((el,text)=>el.textContent.includes(text),alternate),'returning_member_isolation')
    counts.identitySwitches++
  }finally{await oldTab.close()}
}

async function reconnect(round){
  try{
    await context.setOffline(true)
    expected=synthetic('offline',round)
    await put(primary,expected)
  }finally{await context.setOffline(false)}
  await primary.reload()
  await problem(primary)
  await expectValue(primary,expected)
  counts.reconnects++
}

async function editionIsolation(){
  await primary.evaluate(()=>{
    history.pushState(history.state,'',location.pathname+'?notice=seoul-ir&v=9999')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await primary.getByText('공고 또는 판본 주소를 확인할 수 없습니다. 정확한 공고를 선택해 주세요.',{exact:true}).waitFor()
  check(await answer(primary).count()===0,'unavailable_edition_editor_hidden')
  await primary.evaluate(()=>history.back())
  await problem(primary)
  await expectValue(primary,expected)
  counts.editionChecks++
}

async function deadline(){
  // Playwright's browser clock is context-wide. Preserve the sustained tab's
  // actual elapsed time by testing the boundary with an independent account and context.
  const client=await createContext()
  try{
    const tab=await newTab(client)
    await tab.clock.setFixedTime(new Date('2027-01-03T14:59:59Z'))
    await openHome(tab)
    await authenticate(tab,3)
    await guide(tab)
    const accepted=synthetic('before-close',counts.rounds)
    await put(tab,accepted)
    await problem(tab)
    await expectValue(tab,accepted)
    const refused=synthetic('closed',counts.rounds)
    await tab.clock.setFixedTime(new Date('2027-01-03T15:00:01Z'))
    await answer(tab).evaluate((el,value)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value)
      el.dispatchEvent(new Event('input',{bubbles:true}))
    },refused)
    await tab.getByText('이 판본의 저장된 초안을 읽기 전용으로 확인하세요.',{exact:true}).waitFor()
    check(await answer(tab).count()===0,'deadline_editor_hidden')
    check(await tab.locator('.plan-paper').evaluate((el,values)=>
      el.textContent.includes(values[0])&&!el.textContent.includes(values[1]),[accepted,refused]),'deadline_preserves_snapshot')
    check(await button(tab,'복원 지점 저장').count()===0,'deadline_restore_disabled')
    counts.deadlineChecks++
  }finally{await client.close()}
  await primary.bringToFront()
  await expectValue(primary,expected)
}

function toMiB(bytes){return Math.round(bytes/1024/1024*100)/100}
async function sample(){
  const result=await cdp.send('Performance.getMetrics')
  const heap=toMiB(result.metrics.find(item=>item.name==='JSHeapUsedSize')?.value??0)
  const nodes=result.metrics.find(item=>item.name==='Nodes')?.value??0
  if(!memory.samples){
    memory.browserHeapFirstMiB=heap
    memory.nodesFirst=nodes
  }
  memory.samples++
  memory.browserHeapLastMiB=heap
  memory.browserHeapMaxMiB=Math.max(memory.browserHeapMaxMiB,heap)
  memory.nodesLast=nodes
  memory.nodesMax=Math.max(memory.nodesMax,nodes)
  memory.runnerRssMaxMiB=Math.max(memory.runnerRssMaxMiB,toMiB(process.memoryUsage().rss))
}
function verifyBarriers(){
  check(counts.deniedRequests===0,'non_loopback_request')
  check(counts.transmissions===0,'draft_transmission')
  check(counts.pageErrors===0,'page_error')
  check(counts.downloads===0,'unexpected_download')
}

console.log('Plan endurance aggregate log: '+logPath)
await report('start')
try{
  await mkdir(join(sandbox,'accounts','target','debug'),{recursive:true,mode:0o700})
  await cp(join(project,'dist-web'),join(sandbox,'dist-web'),{recursive:true})
  const isolatedBinary=join(sandbox,'accounts','target','debug','kguard-accounts')
  await cp(join(project,'accounts','target','debug','kguard-accounts'),isolatedBinary)
  await chmod(isolatedBinary,0o700)
  process.chdir(sandbox)
  server=await launchMembers({database:'sqlite://'+join(sandbox,'test.sqlite')+'?mode=rwc'})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  base='http://127.0.0.1:'+server.address().port

  browser=await chromium.launch({executablePath:await executablePath(),args:[
    '--disable-background-networking','--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ]})
  context=await createContext()
  primary=await newTab()
  cdp=await context.newCDPSession(primary)
  await cdp.send('Performance.enable')
  await openHome(primary)
  await authenticate(primary,0)
  await guide(primary)
  expected=synthetic('initial',0)
  await put(primary,expected)
  phase='running'
  await report('ready',true)

  const roundStart=performance.now()
  for(let round=1;round<=scheduledRounds;round++){
    if(abort.signal.aborted||Date.now()>until)throw new CheckFailure('time_or_stop')
    if(round>1&&!smoke)await delay(Math.max(0,roundStart+(round-1)*interval-performance.now()),undefined,{signal:abort.signal})
    const began=performance.now()
    phase='primary_edit'
    await expectValue(primary,expected)
    expected=synthetic('current',round)
    await put(primary,expected)
    await put(primary,synthetic('customer',round),customerSelector)
    phase='recovery'
    await recover(primary,expected,round)
    phase='cross_tab'
    await crossTab(round,smoke||round%3===1)
    phase='notice_isolation'
    await noticeIsolation(round)
    if(smoke||round%12===1){
      phase='identity_isolation'
      await identityIsolation(round%24===1?1:2,round)
    }
    if(smoke||round%6===1){
      phase='reconnect'
      await reconnect(round)
      phase='edition_isolation'
      await editionIsolation()
    }
    if(smoke||round===1||round===scheduledRounds){
      phase='deadline'
      await deadline()
    }
    phase='metrics'
    await sample()
    verifyBarriers()
    check(await primary.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile_layout')
    lastRoundMs=Math.round(performance.now()-began)
    counts.rounds++
    phase='running'
    await report('round',round===1||round%12===0||round===scheduledRounds)
  }
  phase='complete'
}catch(error){
  counts.failures++
  failureCode=error instanceof CheckFailure?error.code:abort.signal.aborted?'time_or_stop':'operation_failed'
  process.exitCode=1
}finally{
  try{if(browser)await browser.close()}catch{counts.failures++;failureCode??='browser_cleanup'}
  try{if(server)await new Promise(resolve=>server.close(resolve))}catch{counts.failures++;failureCode??='server_cleanup'}
  process.chdir(project)
  try{await rm(sandbox,{recursive:true,force:true})}catch{counts.failures++;failureCode??='sandbox_cleanup'}
  if(counts.failures)process.exitCode=1
  await report('finish',true)
}
