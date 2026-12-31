import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { appendFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { accountService } from '../scripts/web-members.mjs'
import { createWebOrigin, readWebManifest } from '../scripts/web-origin.mjs'
import { dateToday, fmt } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'
import { child, prepareClone, scratch } from './program-fixture.mjs'

const today=dateToday()
const nextDay=new Date(Date.parse(today)+86400000).toISOString().slice(0,10)
const priorCheck=new Date(Date.parse(today)-86400000).toISOString().slice(0,10)
const sourceId='PBLN_000000099998701'
const id='undated-benefit-sample'
const href='/benefits/'+id+'/'
const source=checked=>({bizinfo:sourceId,checked})
const versionOne={
  id,kind:'benefit',title:'합성 무게시일 이용 제도',agency:'가상 제도지원기관',published:'',source:source(priorCheck),
  summary:'판본과 이용 기록을 확인하는 합성 제도 안내입니다.',benefit:'합성 이용 상담',period:'이용기관에 확인',
  rules:{size:'small',verify:['이용 가능 조건을 기관에서 확인']},
  checklist:['첫 판본에서 저장한 확인 항목','추가 이용 조건 확인'],version:1,status:'active',
  guide:{target:'합성 중소기업',method:'기관에 문의',purposes:['startup','mentoring'],keywords:['합성 안내'],
    details:[['이용 안내','이용 가능 여부와 일정을 기관에 확인하세요.']]},
}
const versionTwo={...versionOne,version:2,previous:versionOne,summary:'정정된 합성 제도 안내입니다.',
  checklist:['정정 판본의 확인 항목','추가 이용 조건 확인'],source:source(priorCheck)}
const versionTwoRefresh={...versionTwo,source:source(today)}
const versionThree={...versionTwoRefresh,version:3,previous:versionTwoRefresh,status:'cancelled',
  summary:'철회된 합성 제도 안내입니다.'}

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'undated-benefit-web-'))
let server,accounts,browser
let phase='prepare'
try {
  await prepareClone(directory,{seeded:versionOne})
  const curatedFile=join(directory,'src','curated-notices.ts')
  async function publish(notice) {
    await appendFile(curatedFile,'\ncuratedPublications[curatedPublications.findIndex(item=>item.id==='+
      JSON.stringify(id)+')]='+JSON.stringify(notice)+'\n')
    await child(directory,'scripts/web-build.mjs')
    const {manifest}=await readWebManifest(join(directory,'dist-web'))
    if(server)assert.equal(await server.reloadWeb(),true)
    else {
      accounts=await accountService('sqlite://'+join(directory,'members.sqlite')+'?mode=rwc')
      server=await createWebOrigin({root:join(directory,'dist-web'),memberHandler:accounts.memberHandler})
      server.listen(0,'127.0.0.1')
      await once(server,'listening')
    }
    return manifest
  }
  const firstManifest=await publish(versionOne)
  assert.ok(firstManifest.assets.some(asset=>asset.endsWith('.js')))
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:await executablePath()})
  const context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:850},serviceWorkers:'block'})
  const blocked=[]
  await context.route('**/*',route=>{
    const request=route.request()
    if(new URL(request.url()).origin===base)return route.continue()
    blocked.push('external request')
    return route.abort()
  })
  const page=await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror',()=>blocked.push('page error'))
  page.on('download',()=>blocked.push('download'))
  const button=name=>page.getByRole('button',{name,exact:true})
  const header=page.locator('header.home-top')
  const synced=(target=page)=>target.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  const dateField=(target=page)=>target.getByLabel('제도 확인일',{exact:true})
  const workHref=version=>href+'?work=1&version='+version
  const changeRow=()=>page.locator('.alert-row[data-group="change"]').filter({has:page.locator('a[href="'+href+'"]')})
  async function openAlerts() {
    const response=await page.goto(base+'/notifications/')
    assert.equal(response.status(),200)
    await synced()
    await button('자료 변경').click()
  }
  async function saveState(removed=false) {
    const result=await page.evaluate(async ({id,nextDay,removed})=>{
      const response=await fetch('/member/session',{credentials:'same-origin',mode:'same-origin',cache:'no-store',
        headers:{'X-Kguard-Request':'1'},referrerPolicy:'origin'})
      if(!response.ok)return false
      const {record}=await response.json()
      const key='early:'+id+':1'
      const dateMatches=removed?!Object.hasOwn(record.applications,key):
        record?.applications[key]?.stage==='watch'&&record.applications[key].next===nextDay
      return dateMatches&&record.steps.includes(key+':0')&&record.saved.includes('early:'+id)
    },{id,nextDay,removed})
    assert.equal(result,true)
  }

  phase='register synthetic member and save edition 1'
  await page.goto(base+href)
  await header.getByRole('button',{name:'회원가입',exact:true}).click()
  const signup=page.getByRole('dialog',{name:'회원가입',exact:true})
  await signup.getByLabel('아이디',{exact:true}).fill('undated_'+randomBytes(5).toString('hex'))
  await signup.getByLabel('비밀번호',{exact:true}).fill(randomBytes(18).toString('hex'))
  await signup.getByLabel('가상 기업',{exact:true}).selectOption('early')
  await signup.getByRole('button',{name:'가입하기',exact:true}).click()
  await signup.waitFor({state:'hidden'})
  const setup=page.getByRole('dialog',{name:'맞춤 설정'})
  await setup.getByText('중소기업',{exact:true}).click()
  await button('다음').click()
  await button('기술개발').click()
  await setup.getByLabel('소재지',{exact:true}).selectOption('서울')
  await setup.getByLabel('업종',{exact:true}).selectOption('digital')
  await button('맞춤 설정 저장').click()
  await setup.waitFor({state:'hidden'})
  await synced()
  await button('관심 저장').click()
  await synced()
  await dateField().fill(nextDay)
  await synced()
  await page.locator('.checklist input').first().check()
  await synced()
  await saveState()

  phase='hold v1 tabs across publication'
  const stale=await context.newPage()
  stale.setDefaultTimeout(8000)
  stale.on('pageerror',()=>blocked.push('page error'))
  stale.on('download',()=>blocked.push('download'))
  await stale.goto(base+href)
  await synced(stale)
  assert.equal(await dateField(stale).inputValue(),nextDay)
  assert.equal(await stale.locator('.checklist input').first().isChecked(),true)
  await page.goto(base+'/saved/')
  await synced()
  await button('최신 기록 불러오기').waitFor()
  const catalogUpdate=page.locator('.catalog-update[role="status"]')
  assert.equal(await catalogUpdate.count(),0)
  let navigations=0
  const countNavigation=frame=>{if(frame===page.mainFrame())navigations++}
  page.on('framenavigated',countNavigation)

  phase='v2 is a warning after the member record reload'
  await publish(versionTwo)
  assert.equal(await catalogUpdate.count(),0)
  await button('최신 기록 불러오기').click()
  await synced()
  await catalogUpdate.waitFor()
  const changedMaterial=catalogUpdate.getByRole('button',{name:'변경된 자료 보기',exact:true})
  assert.ok(await changedMaterial.isEnabled())
  assert.equal(navigations,0)
  assert.equal(await page.getByRole('button',{name:'최신 기록 불러오기',exact:true}).count(),1)
  assert.equal(await dateField(stale).inputValue(),nextDay)
  assert.equal(await stale.locator('.checklist input').first().isChecked(),true)

  phase='explicit material refresh switches to v2 without changing the stored v1 date'
  await Promise.all([page.waitForEvent('domcontentloaded'),changedMaterial.click()])
  await synced()
  assert.equal(await catalogUpdate.count(),0)
  assert.equal(navigations,1)
  await page.goto(base+href)
  await synced()
  await page.getByText('안내 변경 내역 · v1 → v2',{exact:true}).waitFor()
  assert.equal(await dateField().inputValue(),'')
  assert.equal(await page.locator('.checklist input').first().isChecked(),false)
  await saveState()
  assert.equal(await dateField(stale).inputValue(),nextDay)
  assert.equal(await stale.locator('.checklist input').first().isChecked(),true)
  page.off('framenavigated',countNavigation)
  await stale.close()

  phase='edition 2 undated change and receipt'
  await openAlerts()
  const changed=changeRow()
  await changed.waitFor()
  assert.equal(await changed.locator('.alert-meta span').innerText(),'게시일 미표시')
  assert.match(await changed.locator('.alert-meta strong').innerText(),/등록 판본 v2/)
  const previous=changed.locator('.alert-previous')
  assert.equal(await previous.getAttribute('href'),workHref(1))
  await changed.getByRole('button',{name:'읽음 표시',exact:true}).click()
  await changed.getAttribute('data-read').then(value=>assert.equal(value,'true'))
  await page.reload()
  await synced()
  assert.equal(await changeRow().getAttribute('data-read'),'true')

  phase='same edition confirmation refresh keeps receipt'
  await publish(versionTwoRefresh)
  await openAlerts()
  assert.equal(await changeRow().getAttribute('data-read'),'true')
  assert.equal(await changeRow().locator('.alert-meta span').innerText(),'게시일 미표시')
  assert.match(await changeRow().locator('.alert-meta strong').innerText(),/등록 판본 v2/)

  phase='edition 3 withdrawal and read-only edition 1'
  await publish(versionThree)
  await openAlerts()
  const withdrawn=changeRow()
  await withdrawn.waitFor()
  assert.equal(await withdrawn.getAttribute('data-read'),'false')
  assert.equal(await withdrawn.locator('.alert-meta span').innerText(),'게시일 미표시')
  assert.equal(await withdrawn.locator('.alert-meta strong').innerText(),'제도 안내 철회 · 등록 판본 v3')
  assert.equal(await withdrawn.locator('.alert-previous').getAttribute('href'),workHref(1))
  await withdrawn.locator('.alert-previous').click()
  await page.locator('.archived-records #notice-record-v1').waitFor()
  const archived=page.locator('.archived-records #notice-record-v1')
  if(!await archived.evaluate(element=>element.open))await archived.locator('summary').click()
  await archived.locator('dl').waitFor({state:'visible'})
  assert.equal(await archived.locator('dl > div').filter({has:page.getByText('기록한 제도 확인일',{exact:true})}).locator('dd').innerText(),fmt(nextDay))
  await archived.locator('.version-checks li').filter({hasText:versionOne.checklist[0]}).getByText('확인 완료',{exact:true}).waitFor()
  assert.equal(await archived.locator('input,select,textarea,button').count(),0)
  assert.equal(await archived.getByText('신청 단계',{exact:true}).count(),0)
  await saveState()
  phase='remove only the previous reminder with explicit confirmation'
  await page.goto(base+'/saved/')
  await synced()
  await button('신청 기록 정리').click()
  const dialog=page.getByRole('dialog',{name:'신청 기록 정리'})
  const row=dialog.getByRole('button',{name:versionOne.title+' v1 정리',exact:true})
  await row.getByText(/이전 판본/).waitFor()
  await row.click()
  await dialog.getByText('제도 확인일 · '+fmt(nextDay),{exact:true}).waitFor()
  await button('이 기록만 삭제').click()
  await page.getByText('선택한 판본의 기록 1건을 삭제했습니다.',{exact:true}).waitFor()
  await saveState(true)
  await page.goto(base+workHref(1))
  await synced()
  await archived.waitFor()
  if(!await archived.evaluate(element=>element.open))await archived.locator('summary').click()
  await archived.locator('.version-checks li').filter({hasText:versionOne.checklist[0]}).getByText('확인 완료',{exact:true}).waitFor()
  assert.equal(await archived.getByText('기록한 제도 확인일',{exact:true}).count(),0)
  assert.equal(await archived.locator('input,select,textarea,button').count(),0)
  await saveState(true)
  assert.deepEqual(blocked,[])
  console.log('합성 무게시일 제도 판본·알림 연속성·이전 기록 읽기 전용·확인일 선택 삭제 검증 통과')
} catch(error) {
  const frame=error.stack?.match(/undated-benefit-web\.mjs:(\d+):\d+/)?.[1]
  console.error('합성 무게시일 제도 브라우저 검증 실패 · '+phase+' · '+error.name+(frame?' · line '+frame:''))
  process.exitCode=1
} finally {
  try {
    await browser?.close()
  } finally {
    try {
      if(server?.listening)await new Promise(resolve=>server.close(resolve))
      await accounts?.stop()
    } finally {await rm(directory,{recursive:true,force:true})}
  }
}
