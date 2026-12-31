import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// The caller owns the isolated member server, browser context and routes.
// Only synthetic dates and public review identifiers are used by this check.
export async function verifyReviewEditBrowser({page,button,fit,go,auth,logout}) {
  const member='edit_'+randomBytes(5).toString('hex')
  const other='edit_'+randomBytes(5).toString('hex')
  const fixed=new Date('2026-12-27T03:00:00Z')
  const lawKey='early:law:법령:282791:AIA-3101:SVC-001'
  const lawPath='/laws/law-282791/'
  const policyKey='early:policy:finance-plan:1:0'
  const policyPath='/policy/finance-plan/'
  const editedDue='2026-12-30',editedNext='2027-01-05',remoteDue='2027-01-15'
  const header=target=>target.locator('header.home-top')
  const saved=target=>header(target).getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  const board=target=>target.getByRole('region',{name:'검토 기록 관리',exact:true})
  const lawBoard=target=>target.getByRole('region',{name:'이 판본 검토 기록',exact:true})
  const row=(panel,key)=>panel.locator('.impact-review-row[data-review-key="'+key+'"]')
  const field=(target,name)=>target.getByLabel(name,{exact:true})
  const draftSummary=panel=>panel.locator('.impact-review-draft-summary')
  async function chooseStartup(setup) {
    await setup.getByText('초기창업기업',{exact:true}).click()
    await button('다음').click()
    await button('창업 준비').click()
    await button('맞춤 설정 저장').click()
  }
  async function reveal(panel,key) {
    const target=row(panel,key)
    while(!await target.count()){
      const more=panel.getByRole('button',{name:/^검토 항목 더 보기/})
      assert.ok(await more.count(),'review row must be reachable')
      await more.click()
    }
    if(!await target.evaluate(element=>element.open))await target.locator('summary').click()
    await target.locator('.impact-review-editor').waitFor()
    return target
  }
  async function choose(target,kind,path,key) {
    const panel=board(target)
    await panel.getByLabel('검토 유형',{exact:true}).selectOption(kind)
    await panel.getByLabel('검토 기록 상태 필터',{exact:true}).selectOption('all')
    await panel.getByLabel('검토 자료',{exact:true}).selectOption(path)
    return reveal(panel,key)
  }
  async function openLawDraft() {
    const panel=board(page)
    await panel.getByRole('button',{name:'미저장 편집안 보기',exact:true}).click()
    const target=row(panel,lawKey)
    await target.locator('summary:focus').waitFor()
    await target.locator('.impact-review-editor').waitFor()
    return target
  }
  async function checkEdited(target) {
    assert.equal(await field(target,'검토 상태').inputValue(),'reviewing')
    assert.equal(await field(target,'검토 기한').inputValue(),editedDue)
    assert.equal(await field(target,'후속 확인').inputValue(),'source')
    assert.equal(await field(target,'후속 확인일').inputValue(),editedNext)
  }
  async function submit(target,client=page) {
    await target.getByRole('button',{name:'검토 기록 저장',exact:true}).click()
    await target.getByRole('status').filter({hasText:'회원 기록 저장 완료'}).waitFor()
    await saved(client)
  }
  async function reloadRecord(target,conflicted=false) {
    await target.getByRole('button',{name:'최신 기록 불러오기',exact:true}).click()
    if(conflicted){
      const dialog=target.getByRole('dialog',{name:'최신 기록 불러오기',exact:true})
      await dialog.getByRole('button',{name:'불러오기',exact:true}).click()
      await dialog.waitFor({state:'hidden'})
    }
    await saved(target)
  }

  await page.clock.setFixedTime(fixed)
  await go('/mypage/')
  await auth(member,true,chooseStartup)
  await saved(page)
  let deskWrites=0,earlyTransmission=false,allowLaw=false
  function inspectRequest(request) {
    if(request.method()!=='PUT'||!request.url().endsWith('/member/desk'))return
    deskWrites++
    if(!allowLaw){
      const record=request.postDataJSON()?.record
      if(Object.hasOwn(record?.impactReviews??{},lawKey))earlyTransmission=true
    }
  }
  page.on('request',inspectRequest)
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  const tab=await page.context().newPage()
  tab.setDefaultTimeout(8000)
  await tab.clock.setFixedTime(fixed)
  let tabErrors=0
  tab.on('pageerror',()=>tabErrors++)
  async function tabGo(path) {
    assert.equal((await tab.goto(base+path)).status(),200)
    await saved(tab)
  }
  async function setService(included) {
    await tabGo('/saved/')
    await tab.getByRole('button',{name:'기업 설정',exact:true}).click()
    const dialog=tab.getByRole('dialog',{name:'새봄테크 설정'})
    const box=dialog.getByRole('checkbox',{name:/AI 고객상담 챗봇/})
    if(included)await box.check()
    else await box.uncheck()
    await dialog.getByRole('button',{name:'조건 적용',exact:true}).click()
    await dialog.waitFor({state:'hidden'})
    await saved(tab)
  }
  try {
    let law=await choose(page,'law',lawPath,lawKey)
    const before=deskWrites
    await field(law,'검토 상태').selectOption('reviewing')
    await field(law,'검토 기한').fill(editedDue)
    await field(law,'후속 확인').selectOption('source')
    await field(law,'후속 확인일').fill(editedNext)
    await draftSummary(board(page)).getByText('미저장 편집안 1건',{exact:true}).waitFor()
    await board(page).getByLabel('검토 기록 상태 필터',{exact:true}).selectOption('recorded')
    assert.equal(await row(board(page),lawKey).count(),0)
    await board(page).getByLabel('검토 유형',{exact:true}).selectOption('policy')
    await board(page).getByLabel('검토 항목 정렬',{exact:true}).selectOption('document')
    law=await openLawDraft()
    await checkEdited(law)
    assert.equal(deskWrites,before)
    const leaked=await page.evaluate(values=>[...Object.values(localStorage),...Object.values(sessionStorage),JSON.stringify(history.state)].some(text=>
      typeof text==='string'&&values.some(value=>text.includes(value))),[lawKey,editedDue,editedNext])
    assert.ok(!leaked,'drafts remain outside browser storage and history')

    let policy=await choose(page,'policy',policyPath,policyKey)
    await field(policy,'검토 기한').fill('2027-01-02')
    await policy.getByRole('button',{name:'편집 취소',exact:true}).click()
    await policy.locator('summary:focus').waitFor()
    assert.equal(await field(policy,'검토 기한').inputValue(),'')
    await field(policy,'검토 기한').fill('2027-01-03')
    await submit(policy)
    assert.ok(!earlyTransmission,'saving another item must not submit the law draft')

    // The header keeps the sync indicator and a compact separate draft cue
    // on a read-only policy detail, even in a 320px viewport.
    const policyOrigin=await page.evaluate(()=>performance.timeOrigin)
    await policy.getByRole('link',{name:'현재 자료 상세',exact:true}).click()
    await page.locator('main h1').waitFor()
    assert.equal(new URL(page.url()).pathname,policyPath)
    assert.equal(await page.evaluate(()=>performance.timeOrigin),policyOrigin)
    await page.setViewportSize({width:320,height:850})
    const memberLink=header(page).getByRole('link',{name:'마이페이지',exact:true})
    await memberLink.locator('.member-review-draft').waitFor()
    assert.equal(await memberLink.getAttribute('aria-description'),'미저장 검토 편집안으로 돌아가기')
    assert.equal(await memberLink.getAttribute('href'),'/mypage/#impact-reviews')
    await fit()
    await memberLink.click()
    await page.locator('#impact-review-title:focus').waitFor()
    assert.equal(await page.evaluate(()=>performance.timeOrigin),policyOrigin)
    law=await openLawDraft()
    await checkEdited(law)
    await fit()
    await page.setViewportSize({width:390,height:850})

    // Review links within this document preserve drafts without URL handoffs.
    const timeOrigin=await page.evaluate(()=>performance.timeOrigin)
    await law.getByRole('link',{name:'현재 자료 상세',exact:true}).click()
    await lawBoard(page).waitFor()
    assert.equal(new URL(page.url()).pathname,lawPath)
    assert.equal(await page.evaluate(()=>performance.timeOrigin),timeOrigin)
    await lawBoard(page).getByRole('button',{name:'이 판본 편집안 열기',exact:true}).click()
    law=await reveal(lawBoard(page),lawKey)
    await checkEdited(law)
    await lawBoard(page).getByRole('link',{name:'전체 검토 관리',exact:true}).click()
    await page.locator('#impact-review-title:focus').waitFor()
    assert.equal(await page.evaluate(()=>performance.timeOrigin),timeOrigin)
    law=await openLawDraft()
    await checkEdited(law)
    await fit()

    // A real cross-document navigation uses the browser's unsaved warning.
    const originalURL=page.url()
    const leaving=page.waitForEvent('dialog')
    const navigation=page.locator('header.home-top').getByRole('link',{name:'내 보관함',exact:true}).click({noWaitAfter:true})
    const warning=await leaving
    assert.equal(warning.type(),'beforeunload')
    await warning.dismiss()
    await navigation
    assert.equal(page.url(),originalURL)
    await checkEdited(law)

    // A second tab changes the selected service. Fresh account snapshots do
    // not discard unsaved drafts, including those outside the current scope.
    await setService(false)
    await reloadRecord(page)
    assert.equal(await row(board(page),lawKey).count(),0)
    const unavailable=board(page).locator('.impact-review-unavailable-drafts')
    await unavailable.locator('summary').click()
    await unavailable.getByText('선택 서비스 범위 밖',{exact:true}).waitFor()
    await setService(true)
    await reloadRecord(page)
    law=await openLawDraft()
    await checkEdited(law)

    // Save the same record in the other tab, then force an actual revision
    // conflict. Reopening the latest snapshot retains the original edit.
    await tabGo('/mypage/')
    const remote=await choose(tab,'law',lawPath,lawKey)
    await field(remote,'검토 상태').selectOption('planned')
    await field(remote,'검토 기한').fill(remoteDue)
    await submit(remote,tab)
    law=await choose(page,'law',lawPath,lawKey)
    await checkEdited(law)
    allowLaw=true
    await law.getByRole('button',{name:'검토 기록 저장',exact:true}).click()
    await page.locator('.member-state.conflict').waitFor()
    await reloadRecord(page,true)
    law=await choose(page,'law',lawPath,lawKey)
    await checkEdited(law)
    await law.locator('.impact-review-draft-conflict').getByText('2027.01.15',{exact:true}).waitFor()
    assert.ok(await law.getByRole('button',{name:'검토 기록 저장',exact:true}).isDisabled())
    await law.getByRole('button',{name:'현재 기록 확인 후 편집안 유지',exact:true}).click()
    assert.ok(await law.getByRole('button',{name:'검토 기록 저장',exact:true}).isEnabled())
    await law.locator('button[type=submit]:focus').waitFor()
    await submit(law)
    assert.equal(await draftSummary(board(page)).count(),0)
    assert.equal(await header(page).locator('.member-review-draft').count(),0)
    await reloadRecord(tab)
    await checkEdited(await choose(tab,'law',lawPath,lawKey))

    // Logout cancellation preserves edits. Confirmation retires them before
    // a different account, or a later login to the original, can see them.
    law=await choose(page,'law',lawPath,lawKey)
    await field(law,'검토 기한').fill('2027-01-31')
    law=await openLawDraft()
    await law.getByRole('button',{name:'편집 취소',exact:true}).click()
    await page.locator('#impact-review-title:focus').waitFor()
    assert.equal(await draftSummary(board(page)).count(),0)
    law=await choose(page,'law',lawPath,lawKey)
    await field(law,'검토 기한').fill('2027-02-01')
    const logoutDialog=page.getByRole('dialog',{name:'로그아웃',exact:true})
    await header(page).getByRole('button',{name:'로그아웃',exact:true}).click()
    await logoutDialog.getByText(/저장하지 않은 정책·법령 검토 변경/).waitFor()
    await logoutDialog.getByRole('button',{name:'취소',exact:true}).click()
    await logoutDialog.waitFor({state:'hidden'})
    assert.equal(await field(law,'검토 기한').inputValue(),'2027-02-01')
    await header(page).getByRole('button',{name:'로그아웃',exact:true}).click()
    await logoutDialog.getByRole('button',{name:'로그아웃',exact:true}).click()
    await logoutDialog.waitFor({state:'hidden'})
    await auth(other,true,chooseStartup)
    await saved(page)
    law=await choose(page,'law',lawPath,lawKey)
    assert.equal(await field(law,'검토 기한').inputValue(),'')
    assert.equal(await draftSummary(board(page)).count(),0)
    await logout()
    await auth(member)
    await saved(page)
    law=await choose(page,'law',lawPath,lawKey)
    await checkEdited(law)
    assert.equal(await draftSummary(board(page)).count(),0)

    // A cross-tab sign-out also retires the current document's owner.
    await field(law,'검토 기한').fill('2027-02-02')
    await tabGo('/mypage/')
    await header(tab).getByRole('button',{name:'로그아웃',exact:true}).click()
    await header(page).getByRole('button',{name:'로그인',exact:true}).waitFor()
    await auth(member)
    await saved(page)
    await checkEdited(await choose(page,'law',lawPath,lawKey))
    assert.equal(await draftSummary(board(page)).count(),0)

    // Confirming a full page departure discards the document's drafts even
    // when browser back later restores the member's previous public route.
    law=await choose(page,'law',lawPath,lawKey)
    await field(law,'검토 기한').fill('2027-02-03')
    const departure=page.waitForEvent('dialog')
    const depart=header(page).getByRole('link',{name:'내 보관함',exact:true}).click({noWaitAfter:true})
    const confirm=await departure
    assert.equal(confirm.type(),'beforeunload')
    await confirm.accept()
    await depart
    await page.waitForURL(base+'/saved/')
    await saved(page)
    await page.goBack()
    await board(page).waitFor()
    await saved(page)
    await checkEdited(await choose(page,'law',lawPath,lawKey))
    assert.equal(await draftSummary(board(page)).count(),0)
    assert.ok(await page.evaluate(()=>localStorage.getItem('kguard.web.v1')===null))
    assert.equal(tabErrors,0)
    await fit()
  } finally {
    page.off('request',inspectRequest)
    await tab.close()
  }
}
