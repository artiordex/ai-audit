import assert from 'node:assert/strict'

const nextQuestion='내가 해야 할 정책 검토'
const deadlineQuestion='검토 기한'
const basisQuestion='근거 다시 확인'
const lawQuestion='무슨 법이 적용되나요'
const generalQuestion='개인정보 보호법 제30조'
const blockedQuestion='sample@example.invalid 검토 기한'

// Called after the synthetic member has one current, reviewing law record
// with the fixed today/tomorrow dates in impact-review-browser.mjs.
export async function verifyReviewMentor({page,auth,fit},member) {
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  assert.equal((await page.goto(base+'/mentor/')).status(),200)
  const control=page.getByRole('switch',{name:'내 검토 기록 참조',exact:true})
  const answer=page.locator('.mentor-review-answer')
  const tasks=answer.locator('.mentor-review-task')
  const question=page.getByLabel('멘토에게 질문',{exact:true})
  const submit=page.getByRole('button',{name:'질문 보내기',exact:true})
  const quick=page.locator('.mentor-review-controls').getByRole('button',{name:nextQuestion,exact:true})
  await control.waitFor()
  assert.equal(await control.getAttribute('aria-checked'),'false')
  assert.equal(await quick.count(),0)

  async function ask(text) {
    await question.fill(text)
    await submit.click()
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="멘토에게 질문"]')?.value==='')
  }
  async function storageDigest() {
    return page.evaluate(async()=>{
      const snapshot=store=>Object.keys(store).sort().map(key=>[key,store.getItem(key)])
      const data=new TextEncoder().encode(JSON.stringify([snapshot(localStorage),snapshot(sessionStorage)]))
      const digest=await crypto.subtle.digest('SHA-256',data)
      return Array.from(new Uint8Array(digest)).join(',')
    })
  }
  const initialStorage=await storageDigest()
  let unexpectedRequests=0
  function observe(request) {
    const url=new URL(request.url())
    if(url.origin!==base||!['GET','HEAD'].includes(request.method())||url.search||
      url.pathname.startsWith('/api/')||url.pathname.startsWith('/member/')&&url.pathname!=='/member/session')unexpectedRequests++
  }
  function socket(){unexpectedRequests++}
  page.on('request',observe)
  page.on('websocket',socket)
  try {
    await ask(nextQuestion)
    await answer.getByText(/내 검토 기록 참조/).waitFor()
    assert.equal(await tasks.count(),0)
    await control.click()
    assert.equal(await control.getAttribute('aria-checked'),'true')
    await quick.click()
    await answer.getByRole('heading',{name:'내 정책·법령 검토 기록',exact:true}).waitFor()
    await tasks.first().waitFor()
    assert.equal(await tasks.count(),1)
    assert.equal(await tasks.first().getAttribute('data-stage'),'reviewing')
    await tasks.first().getByText('AIA-3101',{exact:true}).waitFor()
    assert.equal(await tasks.first().locator('time[datetime="2026-12-27"]').count(),1)
    assert.equal(await tasks.first().locator('time[datetime="2026-12-28"]').count(),1)
    await answer.getByText(/실제 적용 대상·법적 의무·준수 여부는 미검증/).waitFor()
    const source=answer.getByRole('link',{name:'국가법령정보센터 원문',exact:true})
    assert.match(await source.getAttribute('href'),/^https:\/\/www\.law\.go\.kr\/LSW\/lsInfoP\.do\?lsiSeq=282791$/)
    await fit()

    await ask(deadlineQuestion)
    await answer.getByRole('heading',{name:'내 검토 기한과 후속 일정',exact:true}).waitFor()
    await ask(basisQuestion)
    await answer.getByRole('heading',{name:'검토 근거 다시 확인',exact:true}).waitFor()
    await ask(lawQuestion)
    await answer.getByRole('heading',{name:'검토할 법령 후보',exact:true}).waitFor()
    await ask(generalQuestion)
    await page.locator('.mentor-clause').getByText(/제30조/).waitFor()
    assert.equal(await answer.count(),0)
    await quick.click()
    await tasks.first().waitFor()
    await ask(blockedQuestion)
    await page.locator('.mentor-empty').filter({hasText:/민감한 정보/}).waitFor()
    assert.equal(await answer.count(),0)
    await quick.click()
    await tasks.first().waitFor()
    await control.click()
    assert.equal(await answer.count(),0)
    assert.equal(await control.getAttribute('aria-checked'),'false')
    assert.equal(await quick.count(),0)
    await control.click()
    await quick.click()
    await tasks.first().waitFor()
    assert.equal(page.url(),base+'/mentor/')
    const noQuestionInHistory=await page.evaluate(phrases=>{
      const state=JSON.stringify(history.state)
      return phrases.every(phrase=>!state?.includes(phrase))
    },[nextQuestion,deadlineQuestion,basisQuestion,lawQuestion,generalQuestion,blockedQuestion])
    assert.ok(noQuestionInHistory)
    assert.equal(await storageDigest(),initialStorage,'review mentoring must not write browser storage')
    assert.equal(unexpectedRequests,0,'review mentoring must not send questions or records')
  }finally{
    page.off('request',observe)
    page.off('websocket',socket)
  }

  // Legitimate logout in another tab clears the answer and the unsent question.
  // A fresh session for the same member also requires a new explicit opt-in.
  await question.fill('합성 검토 문의')
  const tab=await page.context().newPage()
  try {
    await tab.goto(base+'/mentor/')
    await tab.locator('header.home-top').getByRole('button',{name:'로그아웃',exact:true}).click()
    await page.locator('header.home-top').getByRole('button',{name:'로그인',exact:true}).waitFor()
    assert.equal(await answer.count(),0)
    assert.equal(await control.count(),0)
    assert.equal(await question.inputValue(),'')
  }finally{await tab.close()}
  await auth(member)
  await control.waitFor()
  assert.equal(await control.getAttribute('aria-checked'),'false')
  assert.equal(await answer.count(),0)
  await control.click()
  await quick.click()
  await tasks.first().waitFor()
  await answer.getByRole('link',{name:'마이페이지 검토 기록 관리',exact:true}).click()
  await page.locator('#impact-review-title:focus').waitFor()
  assert.equal(new URL(page.url()).hash,'#impact-reviews')
  assert.equal(new URL(page.url()).search,'')
}
