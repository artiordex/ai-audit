import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createWebOrigin, readWebManifest } from '../scripts/web-origin.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { accountService } from '../scripts/web-members.mjs'
import { dateToday, fmt } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'
import { child, intake, prepareClone, scratch } from './program-fixture.mjs'

const today=dateToday()
const day=offset=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10)
const fixedTime=new Date(today+'T03:00:00Z')
const publicId=record=>'kp-'+[...record.source.bizinfo.slice(5)].map(digit=>'abcdefghij'[Number(digit)]).join('')
function sample(kind,origin,title) {
  return {
    kind,title,agency:'가상 검증기관',summary:'공개 판본 연속성 검증을 위한 합성 안내입니다.',
    published:day(-3),source:{bizinfo:'PBLN_'+origin,checked:day(-1)},
    guide:{target:'서울 중소기업',method:'시험 이용 안내',purposes:['tech','startup'],keywords:['합성','검토'],
      details:[['절차','시험 절차 및 안내 내용 확인'],['조건','시험 조건 확인']]},
    ...(kind!=='policy'?{start:day(-4),end:day(2)}:{}),
    benefit:'최초 시험 안내',rules:{region:'서울',sector:'digital',size:'small',verify:['세부 조건 확인']},
    checklist:['초기 판본 확인 항목','다음 확인 항목'],version:1,status:'active',
  }
}
const support={...sample('support','999999999991301','합성 연속성 지원사업'),published:day(-40),
  source:{bizinfo:'PBLN_999999999991301',checked:day(-31)}}
const historyOnly={...sample('support','999999999991302','합성 과거판 보완 사업'),version:3,end:day(5)}
const benefit={...sample('benefit','999999999991303','합성 이용 기간 제도'),end:day(3)}
const policy=sample('policy','999999999991304','합성 연속성 정책 안내')
const supportId=publicId(support), historyId=publicId(historyOnly), benefitId=publicId(benefit), policyId=publicId(policy)
const supportPath='/support/'+supportId+'/', historyPath='/support/'+historyId+'/',
  benefitPath='/benefits/'+benefitId+'/', policyPath='/policy/'+policyId+'/'
const reviewed=record=>({...record,source:{...record.source,checked:today}})
const revision=(record,version,patch={})=>({...reviewed(record),version,published:today,...patch})
const prior={...historyOnly,version:2,published:day(-4),benefit:'보완된 이전 판본 시험 안내'}
const supportV2=revision(support,2,{end:day(6)})
const expiredBenefit=revision(benefit,2,{end:day(-1)})
const policyV2=revision(policy,2,{guide:{...policy.guide,purposes:[...policy.guide.purposes].reverse(),keywords:[...policy.guide.keywords].reverse()}})
const withdrawnSupport=revision(supportV2,3,{status:'cancelled'})
const withdrawnBenefit=revision(expiredBenefit,3,{status:'cancelled'})
const withdrawnPolicy=revision(policyV2,3,{status:'cancelled'})
const restoredSupport=revision(supportV2,4,{end:day(1)})
const restoredBenefit=revision(expiredBenefit,4,{end:day(4),checklist:['재게시된 제도 이용 확인','재게시된 제도 조건 확인']})
const restoredPolicy=revision(policyV2,4,{summary:'재게시된 합성 정책 안내입니다.',checklist:['재게시 판본 확인 항목','현재 조건 확인']})

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'program-history-web-'))
let server, accounts, browser
let base, current, oldScript, switchedAt, sequence=0
const retired=new Map()
let phase='prepare'
try {
  await prepareClone(directory)
  accounts=await accountService('sqlite://'+join(directory,'history.sqlite')+'?mode=rwc')
  async function checkStatic(path,expected=200) {
    const result=await fetch(base+path,{method:'HEAD',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(5000)})
    assert.equal(result.status,expected)
    assert.equal(result.headers.get('x-kguard-release'),current.release)
    assert.equal(result.headers.has('set-cookie'),false)
  }
  async function publish(records) {
    const summary=await intake(directory,'history-'+(++sequence)+'.json',records,2)
    assert.ok(summary.applied)
    await child(directory,'scripts/web-build.mjs')
    const root=join(directory,'dist-web')
    const {manifest}=await readWebManifest(root)
    const framework=manifest.assets.filter(path=>path.startsWith('/assets/react-runtime-')&&path.endsWith('.js'))
    assert.equal(framework.length,1)
    if(server) {
      await checkStatic('/')
      assert.ok(current.assets.includes(framework[0]),'공개 공고 변경으로 React 캐시가 무효화되었습니다.')
      oldScript=current.assets.find(name=>name.endsWith('.js')&&!manifest.assets.includes(name))
      assert.ok(oldScript)
      assert.equal(await server.reloadWeb(),true)
      switchedAt=performance.now()
      current=manifest
      for(const path of current.assets)retired.delete(path)
      retired.set(oldScript,switchedAt)
      for(const [path,since] of retired)if(switchedAt-since<350_000)await checkStatic(path)
    } else {
      current=manifest
      server=await createWebOrigin({root,memberHandler:accounts.memberHandler})
      server.listen(0,'127.0.0.1')
      await once(server,'listening')
      base='http://127.0.0.1:'+server.address().port
    }
    await checkStatic('/')
    return summary
  }
  await publish([support,historyOnly,benefit,policy])
  browser=await chromium.launch({executablePath:await executablePath()})
  const context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:850},acceptDownloads:false,serviceWorkers:'block'})
  const errors=[]
  await context.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url())
    if(url.origin===base&&!url.pathname.startsWith('/api/')&&['GET','HEAD','POST','PATCH','PUT','DELETE'].includes(request.method()))return route.continue()
    errors.push('external request')
    return route.abort()
  })
  const page=await context.newPage()
  page.setDefaultTimeout(8000)
  await page.clock.setFixedTime(fixedTime)
  page.on('pageerror',()=>errors.push('page error'))
  page.on('download',()=>errors.push('download'))
  const button=name=>page.getByRole('button',{name,exact:true})
  const header=page.locator('header.home-top')
  const saved=()=>header.getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  const board=()=>page.getByRole('region',{name:'검토 기록 관리',exact:true})
  const policyKey=version=>'early:policy:'+policyId+':'+version+':0'
  const policyRow=version=>board().locator('.impact-review-row[data-review-key="'+policyKey(version)+'"]')
  const archivedReview=version=>board().locator('.impact-review-archived[data-review-key="'+policyKey(version)+'"]')
  const rec=path=>page.locator('.rec-card').filter({has:page.locator('h3 a[href="'+path+'"]')})
  const card=path=>page.locator('.find-card').filter({has:page.locator('.find-open[href="'+path+'"]')})
  const alert=(group,path)=>page.locator('.alert-row[data-group="'+group+'"]').filter({has:page.locator('a[href="'+path+'"]')})
  const reviewAlert=()=>page.locator('.alert-row[data-group="review"]').filter({hasText:policy.title})
  const stage=()=>page.getByLabel('신청 상태 기록',{exact:true})
  const benefitDate=()=>page.getByLabel('제도 확인일',{exact:true})
  const initialBenefitDate=day(2),newBenefitDate=day(1)
  const benefitWork=(version,archived=false)=>benefitPath+'?work=1&version='+version+(archived?'':'&focus=next')
  const stale=()=>page.locator('.read-source-review .source-review-badge[data-review="stale"]')
  async function fit() {
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow')
  }
  async function go(path,member=true) {
    const response=await page.goto(base+path)
    assert.equal(response.status(),200)
    await page.locator('main h1').waitFor()
    if(member)await saved()
  }
  async function bookmark(path) {
    await go(path)
    await button('관심 저장').click()
    await saved()
    assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'true')
  }
  async function benefitOnly() {
    assert.equal(await stage().count(),0)
    assert.equal(await page.locator('.document-check,.device-plan-status,[data-work-target="stage"],[data-work-target^="due-"]').count(),0)
    assert.equal(await page.getByRole('button',{name:/신청|제출/}).count(),0)
  }
  async function benefitStored(dates,checks) {
    // Read only the synthetic member's matching keys, return one boolean.
    const matches=await page.evaluate(async ({id,dates,checks})=>{
      const response=await fetch('/member/session',{credentials:'same-origin',mode:'same-origin',cache:'no-store',
        headers:{'X-Kguard-Request':'1'},referrerPolicy:'origin'})
      if(!response.ok)return false
      const {record}=await response.json()
      if(!record)return false
      const prefix='early:'+id+':'
      const applications=Object.entries(record.applications).filter(([key])=>key.startsWith(prefix))
      const steps=record.steps.filter(key=>key.startsWith(prefix))
      return applications.length===dates.length&&dates.every(([version,date])=>{
        const entry=record.applications[prefix+version]
        return entry?.stage==='watch'&&entry.next===date&&Object.keys(entry).sort().join(':')==='next:stage'
      })&&steps.length===checks.length&&checks.every(([version,index])=>steps.includes(prefix+version+':'+index))
    },{id:benefitId,dates,checks})
    assert.ok(matches)
  }
  async function focusedBenefitDate(date) {
    await benefitDate().and(page.locator(':focus')).waitFor()
    assert.equal(await benefitDate().getAttribute('data-work-target'),'next')
    assert.equal(await benefitDate().inputValue(),date)
    assert.ok(await benefitDate().isEnabled())
    await benefitOnly()
  }
  async function openBenefitArchive(focused=false) {
    const previous=page.locator('.archived-records #notice-record-v1')
    await previous.waitFor()
    if(focused)await previous.and(page.locator(':focus')).waitFor()
    else if(!await previous.evaluate(element=>element.open))await previous.locator('summary').click()
    await previous.locator('dl').waitFor({state:'visible'})
    const dateRow=previous.locator('dl > div').filter({has:page.getByText('기록한 제도 확인일',{exact:true})})
    assert.equal(await dateRow.locator('dd').innerText(),fmt(initialBenefitDate))
    await previous.locator('.version-checks li').filter({hasText:benefit.checklist[0]}).getByText('확인 완료',{exact:true}).waitFor()
    await previous.locator('.version-checks li').filter({hasText:benefit.checklist[1]}).getByText('미확인',{exact:true}).waitFor()
    assert.equal(await previous.locator('input,select,textarea,button').count(),0)
    assert.equal(await previous.getByText('신청 단계',{exact:true}).count(),0)
    await benefitOnly()
  }
  function benefitAgenda(href) {
    return page.locator('.agenda-row').filter({has:page.locator('.agenda-link[href="'+href+'"]')})
  }
  async function benefitAgendaDate(href,date) {
    const row=benefitAgenda(href)
    await row.waitFor()
    assert.equal(await row.locator('time').getAttribute('datetime'),date)
    assert.match(await row.innerText(),/제도 확인일/)
    return row
  }
  async function benefitAlertDate(href,date) {
    await go('/notifications/')
    await button('마감·일정').click()
    const row=alert('due',href)
    await row.waitFor()
    assert.equal(await row.locator('time').getAttribute('datetime'),date)
    assert.match(await row.innerText(),/제도 확인일/)
    return row
  }
  async function goPolicyBoard(version) {
    await go('/mypage/')
    await board().getByLabel('검토 유형',{exact:true}).selectOption('policy')
    await board().getByLabel('검토 자료',{exact:true}).selectOption(policyPath)
    await policyRow(version).waitFor()
    return policyRow(version)
  }
  async function writeReview(version,state,due,next='') {
    const row=await goPolicyBoard(version)
    await row.locator('summary').click()
    await row.getByLabel('검토 상태',{exact:true}).selectOption(state)
    await row.getByLabel('검토 기한',{exact:true}).fill(due)
    if(next){
      await row.getByLabel('후속 확인',{exact:true}).selectOption('source')
      await row.getByLabel('후속 확인일',{exact:true}).fill(next)
    }
    await row.getByRole('button',{name:'검토 기록 저장',exact:true}).click()
    await row.getByRole('status').filter({hasText:'회원 기록 저장 완료'}).waitFor()
    await saved()
  }
  async function showArchive() {
    const archive=board().locator('.impact-review-archive')
    await archive.locator('summary').click()
    await archive.getByLabel('보관 기록 유형',{exact:true}).selectOption('policy')
  }
  async function markRead(row) {
    await row.waitFor()
    assert.equal(await row.getAttribute('data-read'),'false')
    await row.getByRole('button',{name:'읽음 표시',exact:true}).click()
    await row.locator('button').getByText('안 읽음으로',{exact:true}).waitFor()
    await saved()
    assert.equal(await row.getAttribute('data-read'),'true')
  }
  async function recommendations({support:showSupport,benefit:showBenefit}) {
    await go('/mypage/')
    await page.locator('#recommendations').waitFor()
    assert.equal(await rec(supportPath).count(),Number(showSupport))
    assert.equal(await rec(benefitPath).count(),Number(showBenefit))
  }
  async function mentor(showSupport) {
    await go('/mentor/')
    const question=page.getByLabel('멘토에게 질문',{exact:true})
    await question.fill('내 조건에 맞는 지원사업을 추천해줘')
    await button('질문 보내기').click()
    const answer=page.locator('.mentor-personal-answer')
    await answer.getByRole('heading',{name:'내 조건에 맞는 추천',exact:true}).waitFor()
    assert.equal(await answer.locator('h3 a[href="'+supportPath+'"]').count(),Number(showSupport))
    await fit()
  }

  phase='initial member'
  await go(supportPath,false)
  await header.getByRole('button',{name:'회원가입',exact:true}).click()
  const signup=page.getByRole('dialog',{name:'회원가입',exact:true})
  await signup.getByLabel('아이디',{exact:true}).fill('history_'+randomBytes(5).toString('hex'))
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
  await saved()
  await stale().waitFor()
  await button('관심 저장').click()
  await saved()
  await stage().selectOption('preparing')
  await saved()
  await page.getByLabel('다음 확인일',{exact:true}).fill(day(1))
  await saved()
  await page.locator('.checklist input').first().check()
  await saved()
  await bookmark(historyPath)
  await bookmark(benefitPath)
  phase='initial benefit follow-up'
  await benefitOnly()
  assert.equal(await benefitDate().inputValue(),'')
  await benefitDate().fill(initialBenefitDate)
  await saved()
  await page.locator('.checklist input').first().check()
  await saved()
  await benefitStored([[1,initialBenefitDate]],[[1,0]])
  await go('/saved/')
  await card(benefitPath).waitFor()
  const benefitWorkRow=page.locator('.saved-work-row[data-work-id="'+benefitId+'"][data-version="1"]')
  await benefitWorkRow.waitFor()
  const directBenefitWork=benefitWorkRow.locator('a[href="'+benefitWork(1)+'"]')
  if(!await directBenefitWork.isVisible())await benefitWorkRow.locator('.saved-work-more summary').click()
  await directBenefitWork.click()
  await focusedBenefitDate(initialBenefitDate)
  await go('/saved/')
  const agenda=page.locator('.saved-agenda')
  await benefitAgendaDate(benefitWork(1),initialBenefitDate)
  await agenda.getByRole('button',{name:'달력 보기',exact:true}).click()
  await agenda.getByLabel('일정 월',{exact:true}).selectOption(initialBenefitDate.slice(0,7))
  await agenda.locator('.agenda-days button[aria-label^="'+fmt(initialBenefitDate)+' 일정 "]').click()
  await (await benefitAgendaDate(benefitWork(1),initialBenefitDate)).locator('.agenda-link').click()
  await focusedBenefitDate(initialBenefitDate)
  await (await benefitAlertDate(benefitWork(1),initialBenefitDate)).locator('a[href="'+benefitWork(1)+'"]').click()
  await focusedBenefitDate(initialBenefitDate)
  await fit()

  phase='initial policy review'
  await bookmark(policyPath)
  await writeReview(1,'reviewing',today,day(1))
  await recommendations({support:false,benefit:true})
  await mentor(false)
  await go('/notifications/')
  await button('자료 변경').click()
  assert.match(await alert('change',historyPath).innerText(),/등록 판본 v3.*이전 내용 미수록/s)
  await markRead(alert('change',historyPath))
  assert.equal(await alert('change',supportPath).count(),0)
  await button('검토 일정').click()
  assert.equal(await reviewAlert().count(),2)

  phase='source refresh and history backfill'
  const refresh=await publish([reviewed(support),reviewed(policy),prior])
  assert.equal(refresh.added,1)
  assert.equal(refresh.refreshed,2)
  await go(supportPath)
  assert.equal(await stale().count(),0)
  assert.equal(await stage().inputValue(),'preparing')
  assert.equal(await page.locator('.checklist input:checked').count(),1)
  await go(benefitPath)
  assert.equal(await benefitDate().inputValue(),initialBenefitDate)
  assert.equal(await page.locator('.checklist input:checked').count(),1)
  await benefitStored([[1,initialBenefitDate]],[[1,0]])
  await recommendations({support:true,benefit:true})
  await mentor(true)
  await go('/notifications/')
  await button('자료 변경').click()
  assert.equal(await alert('change',historyPath).getAttribute('data-read'),'true')
  assert.equal(await alert('change',supportPath).count(),0)
  assert.equal(await alert('change',policyPath).count(),0)
  await button('검토 일정').click()
  assert.equal(await reviewAlert().count(),2)
  assert.equal(await (await goPolicyBoard(1)).getAttribute('data-stage'),'reviewing')

  phase='revisions and deadline'
  const updated=await publish([supportV2,expiredBenefit,policyV2,reviewed(prior)])
  assert.equal(updated.added,3)
  assert.equal(updated.refreshed,1)
  await go(supportPath)
  await page.locator('.diff-block').getByText(fmt(supportV2.end),{exact:true}).waitFor()
  assert.equal(await stage().inputValue(),'watch')
  assert.equal(await page.locator('.checklist input:checked').count(),0)
  const old=page.locator('#notice-record-v1')
  await old.locator('summary').click()
  assert.match(await old.innerText(),/신청 준비 중/)
  await old.getByText('확인 완료',{exact:true}).waitFor()
  phase='benefit correction and archived follow-up'
  await go(benefitPath)
  assert.equal(await benefitDate().inputValue(),'')
  assert.equal(await page.locator('.checklist input:checked').count(),0)
  await openBenefitArchive()
  await benefitStored([[1,initialBenefitDate]],[[1,0]])
  await go('/saved/')
  await (await benefitAgendaDate(benefitWork(1,true),initialBenefitDate)).locator('.agenda-link').click()
  await openBenefitArchive(true)
  assert.ok(await benefitDate().isDisabled())
  assert.equal(await benefitDate().inputValue(),'')
  await (await benefitAlertDate(benefitWork(1,true),initialBenefitDate)).locator('a[href="'+benefitWork(1,true)+'"]').click()
  await openBenefitArchive(true)
  await go('/notifications/')
  await button('마감·일정').click()
  const deadline=alert('due',supportPath)
  assert.equal(await deadline.count(),1)
  assert.equal(await deadline.locator('time').getAttribute('datetime'),supportV2.end)
  await button('자료 변경').click()
  assert.equal(await alert('change',historyPath).getAttribute('data-read'),'true')
  assert.match(await alert('change',policyPath).innerText(),/등록 판본 v2.*표시할 변경 항목이 없습니다/s)
  const previousBenefit=alert('change',benefitPath).locator('.alert-previous')
  assert.equal(await previousBenefit.getAttribute('href'),benefitWork(1,true))
  assert.equal(await alert('change',supportPath).locator('.alert-previous').getAttribute('href'),supportPath+'?work=1&version=1')
  assert.equal(await alert('change',historyPath).locator('.alert-previous').count(),0)
  await fit()
  await previousBenefit.click()
  await openBenefitArchive(true)
  assert.ok(await benefitDate().isDisabled())
  await page.getByRole('link',{name:'현재 판본 보기',exact:true}).click()
  await saved()
  assert.ok(await benefitDate().isEnabled())
  assert.equal(await benefitDate().inputValue(),'')
  await go('/notifications/')
  await button('자료 변경').click()
  assert.equal(await alert('change',benefitPath).getAttribute('data-read'),'true')
  await button('검토 일정').click()
  assert.equal(await reviewAlert().count(),0)
  await go(policyPath)
  await page.locator('.diff-block').getByText('등록된 비교 범위에서 표시할 변경 항목이 없습니다.',{exact:true}).waitFor()
  await fit()
  await recommendations({support:true,benefit:false})
  const versionTwo=await goPolicyBoard(2)
  assert.equal(await versionTwo.getAttribute('data-stage'),'unstarted')
  await showArchive()
  assert.match(await archivedReview(1).innerText(),/초기 판본 확인 항목.*검토 중/s)
  await writeReview(2,'planned',day(2))

  phase='withdrawal'
  await publish([withdrawnSupport,withdrawnPolicy,withdrawnBenefit])
  await go(supportPath)
  await page.locator('.read-cancelled').waitFor()
  assert.equal(await stage().count(),0)
  assert.equal(await page.locator('.checklist input').count(),0)
  assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'true')
  await go(policyPath)
  await page.locator('.read-cancelled').waitFor()
  assert.equal(await page.getByRole('link',{name:'AI 멘토에게 질문',exact:true}).count(),0)
  await go(benefitPath)
  await page.locator('.read-cancelled').waitFor()
  assert.equal(await benefitDate().count(),0)
  assert.equal(await page.locator('.checklist input').count(),0)
  await openBenefitArchive()
  await benefitStored([[1,initialBenefitDate]],[[1,0]])
  await (await benefitAlertDate(benefitWork(1,true),initialBenefitDate)).locator('a[href="'+benefitWork(1,true)+'"]').click()
  await openBenefitArchive(true)
  assert.equal(await benefitDate().count(),0)
  await recommendations({support:false,benefit:false})
  assert.equal(await board().locator('.impact-review-row[data-review-key^="early:policy:'+policyId+':"]').count(),0)
  await showArchive()
  for(const version of [1,2])assert.match(await archivedReview(version).innerText(),/초기 판본 확인 항목/)
  await mentor(false)
  await go('/saved/')
  await card(supportPath).waitFor()
  await card(policyPath).waitFor()
  assert.equal(await page.locator('.agenda-row[data-agenda-kind="deadline"]').filter({hasText:support.title}).count(),0)
  await go('/notifications/')
  await button('자료 변경').click()
  assert.match(await alert('change',supportPath).innerText(),/모집 취소/)
  assert.match(await alert('change',policyPath).innerText(),/정책 안내 철회/)
  assert.match(await alert('change',benefitPath).innerText(),/제도 안내 철회/)
  await markRead(alert('change',policyPath))
  await button('검토 일정').click()
  assert.equal(await reviewAlert().count(),0)

  phase='republication'
  await publish([restoredSupport,restoredBenefit,restoredPolicy])
  await go(supportPath)
  assert.equal(await stage().inputValue(),'watch')
  assert.equal(await page.locator('.checklist input:checked').count(),0)
  assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'true')
  await page.locator('#notice-record-v1 summary').click()
  assert.match(await page.locator('#notice-record-v1').innerText(),/신청 준비 중/)
  phase='benefit republication and separate dates'
  await go(benefitPath)
  assert.equal(await benefitDate().inputValue(),'')
  assert.equal(await page.locator('.checklist input:checked').count(),0)
  await openBenefitArchive()
  await benefitStored([[1,initialBenefitDate]],[[1,0]])
  await benefitDate().fill(newBenefitDate)
  await saved()
  await button('제도 확인일 지우기').click()
  await saved()
  assert.equal(await benefitDate().inputValue(),'')
  await benefitDate().fill(newBenefitDate)
  await saved()
  await page.locator('.checklist input').last().check()
  await saved()
  await benefitStored([[1,initialBenefitDate],[4,newBenefitDate]],[[1,0],[4,1]])
  await go('/saved/')
  await benefitAgendaDate(benefitWork(4),newBenefitDate)
  await benefitAgendaDate(benefitWork(1,true),initialBenefitDate)
  await (await benefitAlertDate(benefitWork(4),newBenefitDate)).locator('a[href="'+benefitWork(4)+'"]').click()
  await focusedBenefitDate(newBenefitDate)
  await (await benefitAlertDate(benefitWork(1,true),initialBenefitDate)).locator('a[href="'+benefitWork(1,true)+'"]').click()
  await openBenefitArchive(true)
  assert.ok(await benefitDate().isDisabled())
  assert.equal(await benefitDate().inputValue(),newBenefitDate)
  await page.getByRole('link',{name:'현재 판본 보기',exact:true}).click()
  await benefitDate().waitFor()
  assert.ok(await benefitDate().isEnabled())
  assert.equal(await benefitDate().inputValue(),newBenefitDate)
  await benefitStored([[1,initialBenefitDate],[4,newBenefitDate]],[[1,0],[4,1]])
  await fit()
  await recommendations({support:true,benefit:true})
  await mentor(true)
  await go('/notifications/')
  await button('자료 변경').click()
  assert.equal(await alert('change',policyPath).getAttribute('data-read'),'false')
  await button('마감·일정').click()
  assert.equal(await alert('due',supportPath).locator('time').getAttribute('datetime'),restoredSupport.end)
  await button('검토 일정').click()
  assert.equal(await reviewAlert().count(),0)
  assert.equal(await (await goPolicyBoard(4)).getAttribute('data-stage'),'unstarted')
  await showArchive()
  assert.match(await archivedReview(1).innerText(),/초기 판본 확인 항목.*검토 중/s)
  assert.match(await archivedReview(2).innerText(),/초기 판본 확인 항목.*확인 예정/s)
  await fit()
  assert.ok(await page.evaluate(()=>localStorage.getItem('kguard.web.v1')===null))
  if(process.argv.includes('--grace')) {
    phase='asset grace period'
    for(const at of [60,120,180,240,300,350,363]){
      await delay(Math.max(0,at*1000-(performance.now()-switchedAt)))
      await checkStatic(oldScript,at<360?200:404)
      for(const [path,since] of retired){
        const elapsed=performance.now()-since
        if(elapsed<357_000||elapsed>363_000)await checkStatic(path,elapsed<360_000?200:404)
      }
      await checkStatic(current.assets.find(path=>path.endsWith('.js')))
      await checkStatic('/healthz')
      await go('/mypage/')
      await showArchive()
      assert.equal(await archivedReview(1).count(),1)
      console.log('이전 정적 자산과 로그인 기록 확인 ·',at,'초')
    }
  }
  assert.deepEqual(errors,[])
  console.log('Kpick 다섯 공개 판본 스냅샷 · 동일 회원 기록·알림·추천 연속성 검증 통과')
} catch(error) {
  const frame=error.stack?.match(/program-history-web\.mjs:(\d+):\d+/)?.[1]
  console.error('Kpick 공개 판본 연속성 검증 실패 · '+phase+' · '+error.name+(frame?' · line '+frame:''))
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
