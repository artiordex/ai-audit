import assert from 'node:assert/strict'
export { verifyBenefitReminderMentor, verifyIndividualMentor } from './individual-mentor-browser.mjs'

const recommendationQuestion='내 조건에 맞는 지원사업과 지원제도를 추천해줘'
const nextQuestion='내 신청 준비 기록에서 다음 할 일을 알려줘'
const typedQuestion='내 조건으로 추천해줘'
const lawQuestion='개인정보 보호법 제30조'
const blockedQuestion='sample@example.invalid 지원사업 추천해줘'

// The caller owns the isolated member server, browser and request routing.
// Only request counts and checks of synthetic input are retained here.
export async function verifyPersonalMentor(page) {
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  await page.setViewportSize({width:390,height:844})
  assert.equal((await page.goto(base+'/mentor/')).status(),200)
  const controls=page.locator('.mentor-personal-controls')
  const personal=page.getByRole('switch',{name:'AI 멘토 개인화',exact:true})
  const question=page.getByLabel('멘토에게 질문',{exact:true})
  const submit=page.getByRole('button',{name:'질문 보내기',exact:true})
  const answer=page.locator('.mentor-personal-answer')
  const seoul=answer.locator('.mentor-personal-item').filter({has:page.locator('h3 a[href="/support/seoul-ir/"]')})
  const recommend=controls.getByRole('button',{name:recommendationQuestion,exact:true})
  const next=controls.getByRole('button',{name:nextQuestion,exact:true})
  await personal.waitFor()
  assert.equal(await personal.getAttribute('aria-checked'),'true')
  await recommend.waitFor()

  async function fit() {
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mentor mobile overflow')
  }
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
  const storageBefore=await storageDigest()
  let invalidRequests=0
  function recordRequest(request) {
    const url=new URL(request.url())
    if (url.origin!==base || !['GET','HEAD'].includes(request.method()) ||
      url.search || url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/member/')&&url.pathname!=='/member/session') invalidRequests++
  }
  function recordSocket(){invalidRequests++}
  page.on('request',recordRequest)
  page.on('websocket',recordSocket)
  try {
    await recommend.click()
    await answer.getByRole('heading',{name:'내 조건에 맞는 추천',exact:true}).waitFor()
    await seoul.locator('.mentor-personal-why').getByText(/해외 진출/).waitFor()
    await seoul.locator('.mentor-personal-verify').getByRole('heading',{name:'추가 확인',exact:true}).waitFor()
    const source=seoul.getByRole('link',{name:'기업마당 원문',exact:true})
    assert.ok((await source.getAttribute('href'))?.startsWith('https://www.bizinfo.go.kr/'),'public source reference')
    const progress=seoul.locator('.mentor-work-progress')
    assert.match(await progress.innerText(),/확인\s*1\s*\/\s*3/)
    await progress.getByText(/투자 계획 또는 이력 정리/).waitFor()
    await fit()

    await next.click()
    await answer.getByRole('heading',{name:'내 신청 준비 기록에서 다음 할 일',exact:true}).waitFor()
    await progress.getByText(/투자 계획 또는 이력 정리/).waitFor()
    assert.equal(await progress.getByText(/공고에서 창업일 기준과 제외 요건 확인/).count(),0)
    assert.match(await progress.innerText(),/신청 준비 중/)
    assert.match(await progress.innerText(),/직접 선택한 미준비 서류 · 사업계획서/)
    const nextDay=await page.evaluate(()=>new Date(Date.now()+9*3600000+2*86400000).toISOString().slice(0,10).replaceAll('-','.'))
    await progress.getByText('기록한 다음 확인일 · '+nextDay,{exact:true}).waitFor()

    await ask(typedQuestion)
    await answer.getByRole('heading',{name:'내 조건에 맞는 추천',exact:true}).waitFor()
    await ask(blockedQuestion)
    await page.locator('.mentor-empty').filter({hasText:/민감한 정보/}).waitFor()
    assert.equal(await answer.count(),0)
    await ask(lawQuestion)
    await page.locator('.mentor-clause').getByText(/제30조/).waitFor()
    assert.equal(await answer.count(),0)

    await personal.click()
    assert.equal(await personal.getAttribute('aria-checked'),'false')
    assert.equal(await recommend.count(),0)
    await page.locator('.mentor-clause').getByText(/제30조/).waitFor()
    await ask(recommendationQuestion)
    await page.locator('.mentor-answer').waitFor()
    assert.equal(await answer.count(),0)
    await personal.click()
    assert.equal(await personal.getAttribute('aria-checked'),'true')
    await next.click()
    await answer.getByRole('heading',{name:'내 신청 준비 기록에서 다음 할 일',exact:true}).waitFor()
    await fit()

    assert.equal(page.url(),base+'/mentor/')
    assert.equal(await storageDigest(),storageBefore,'mentor questions must not write browser storage')
    const noQuestionInHistory=await page.evaluate(phrases=>{
      const historyState=JSON.stringify(history.state)
      return phrases.every(phrase=>!historyState?.includes(phrase))
    },[recommendationQuestion,nextQuestion,typedQuestion,lawQuestion,blockedQuestion])
    assert.ok(noQuestionInHistory)
    assert.equal(invalidRequests,0,'mentor must not send questions or responses')
  } finally {
    page.off('request',recordRequest)
    page.off('websocket',recordSocket)
  }

  await seoul.locator('.mentor-continue').click()
  await page.locator('.read-work').waitFor()
  const path=new URL(page.url())
  assert.equal(path.pathname,'/support/seoul-ir/')
  assert.equal(path.searchParams.get('work'),'1')
  assert.ok(/^\d+$/.test(path.searchParams.get('version')??''))
  assert.equal(path.searchParams.get('focus'),'documents')
  assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).inputValue(),'preparing')
  assert.equal(await page.locator('.checklist input:checked').count(),1)
  await fit()
}
