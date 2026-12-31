import assert from 'node:assert/strict'
import { fmt } from '../src/logic.ts'

// Only synthetic questions and fixture IDs are used. The caller blocks all
// external requests and provides the isolated catalog built from Kpick intake.
export async function verifyMentorQuality(page,base,fixture) {
  await page.setViewportSize({width:390,height:850})
  assert.equal((await page.goto(base+'/mentor/')).status(),200)
  const question=page.getByLabel('멘토에게 질문',{exact:true})
  const answer=page.locator('.mentor-answer')
  const context=page.locator('.mentor-context')
  const inputs=[]
  async function ask(text) {
    inputs.push(text)
    await question.fill(text)
    await question.press('Enter')
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="멘토에게 질문"]')?.value==='')
    await answer.waitFor({state:'visible'})
  }
  async function first(path) {
    await answer.locator('.mentor-response h2 a[href="'+path+'"]').waitFor({state:'visible'})
  }
  const before=await page.evaluate(()=>JSON.stringify([Object.keys(localStorage).sort(),Object.keys(sessionStorage).sort()]))
  let requests=0
  const request=entry=>{
    const url=new URL(entry.url())
    if(url.origin!==base||entry.method()!=='GET'||url.search||url.pathname.startsWith('/api/'))requests++
  }
  const socket=()=>requests++
  page.on('request',request)
  page.on('websocket',socket)
  try {
    await ask(fixture.revised.title+' 마감일')
    await first(fixture.revised.path)
    await answer.getByText(/등록판 v2 · 공고 정정/).waitFor()
    await answer.getByText(new RegExp(fmt(fixture.revised.end).replaceAll('.','\\.'))).first().waitFor()
    assert.ok(!(await answer.locator('.mentor-response').innerText()).includes(fmt(fixture.revised.oldEnd)))
    await ask('그럼 혜택은 어떻게 돼요?')
    await first(fixture.revised.path)
    await answer.getByText(/실제 개인별 지급 금액과 선정 여부/).waitFor()
    await ask('필요 서류는?')
    await first(fixture.revised.path)
    await answer.getByText('신청 서류',{exact:true}).waitFor()
    await answer.getByText('합성 지정 신청서와 사업계획서',{exact:true}).waitFor()
    await ask('어디서 접수해?')
    await first(fixture.revised.path)
    await answer.getByText('신청 방법',{exact:true}).waitFor()
    await answer.getByText('합성 온라인 접수 창구',{exact:true}).waitFor()
    await ask('결과 일정은?')
    await first(fixture.revised.path)
    await answer.getByText('선정 결과 발표 일정',{exact:true}).waitFor()
    await answer.getByText('합성 심사 뒤 결과 안내',{exact:true}).waitFor()
    await answer.getByText(/공고상 접수 기간·마감일/).waitFor()
    await answer.getByText(/결과 발표 일정과 사용자가 기록한 다음 확인일은 서로 다른 정보/).waitFor()

    await ask(fixture.benefit.title+' 알려줘')
    await first(fixture.benefit.path)
    await answer.getByText(/지원제도/).first().waitFor()
    await ask('필요 서류는?')
    await first(fixture.benefit.path)
    await answer.getByText(/필수 제출 서류 목록이 없습니다/).waitFor()
    await answer.getByText(/준비 체크 · 필수 제출 서류 목록 아님/).waitFor()
    await answer.getByText(/준비 체크와 실제 필수 제출서류·접수 경로는 다를 수 있습니다/).waitFor()
    await ask(fixture.policy.title+' 알려줘')
    await first(fixture.policy.path)
    await answer.getByText(/정책 안내 자료입니다/).waitFor()

    await ask(fixture.overlapFirst.title+'와 '+fixture.overlapSecond.title+' 중복 지원 가능한가요?')
    await answer.getByText(/등록 자료만으로 중복 수혜나 동시 이용 자격을 판단하지 않습니다/).waitFor()
    const overlap=answer.locator('.mentor-overlap-sources li')
    assert.equal(await overlap.count(),2)
    await overlap.getByText(fixture.overlapFirst.title,{exact:true}).waitFor()
    await overlap.getByText(fixture.overlapSecond.title,{exact:true}).waitFor()
    assert.equal(await answer.locator('.mentor-overlap-sources a[href^="https://www.bizinfo.go.kr/"]').count(),2)
    assert.equal(await answer.locator('a[href="'+fixture.stale.path+'"]').count(),0)
    await ask('필요 서류는?')
    await first(fixture.overlapSecond.path)
    await answer.getByText(/필수 제출 서류 목록이 없습니다/).waitFor()

    await ask(fixture.stale.title+' 혜택은?')
    await first(fixture.stale.path)
    await answer.getByText(/원문 재확인 필요/).first().waitFor()
    await ask('지원제도 추천해줘')
    assert.equal(await answer.locator('a[href="'+fixture.stale.path+'"]').count(),0)

    for(const item of fixture.withdrawn) {
      await ask(item.title+' 알려줘')
      await first(item.path)
      await answer.locator('.mentor-ended').filter({hasText:item.label+' · 등록판 v2'}).waitFor()
      assert.equal(await answer.locator('.mentor-follow').count(),0)
      if(item.label!=='모집 취소')assert.equal((await answer.innerText()).includes('모집 취소'),false)
    }

    await ask('개인정보 보호법 제30조')
    await answer.locator('.mentor-clause').getByText(/제30조/).waitFor()
    await ask('무엇을 점검해?')
    assert.equal(await answer.locator('.mentor-clause').count(),1)
    await answer.locator('.mentor-clause').getByText(/제30조/).waitFor()
    await ask('제999조')
    await answer.getByText(/제999조 검토 질문/).waitFor()
    assert.equal(await answer.locator('.mentor-clause').count(),0)
    await ask('무엇을 점검해?')
    await answer.getByText(/제999조 검토 질문/).waitFor()
    assert.equal(await answer.locator('.mentor-clause').count(),0)

    // A missed new subject ends the previous public context, so a short
    // question afterwards cannot jump back to an unrelated program or law.
    await ask('청년 대학생 월세 지원')
    await page.locator('.mentor-empty').waitFor({state:'visible'})
    assert.equal(await context.count(),0)
    await ask('언제까지야?')
    await page.locator('.mentor-empty').waitFor({state:'visible'})
    assert.equal(await answer.locator('a').count(),0)
    await ask('부산 청년 창업지원과 AI 기본법 조항')
    await answer.getByText(/각각 질문해 주세요/).waitFor()
    await ask('선정 확률이 얼마나 돼?')
    await answer.getByText(/기관의 검토 결과에서 확인/).waitFor()

    for(const phrase of ['사업자등록번호 0000000000','비밀번호는 합성예시입니다','제 이름은 예시이름입니다']) {
      await ask(phrase)
      await answer.getByText(/민감한 정보로 보이는 내용/).waitFor()
      assert.equal(await answer.locator('a').count(),0)
    }
    assert.equal(await question.inputValue(),'')
    assert.equal(await page.evaluate(()=>JSON.stringify([Object.keys(localStorage).sort(),Object.keys(sessionStorage).sort()])),before)
    assert.ok(await page.evaluate(phrases=>{
      const entries=[JSON.stringify(history.state),...Object.values(localStorage),...Object.values(sessionStorage)]
      return phrases.every(phrase=>entries.every(entry=>!entry?.includes(phrase)))
    },inputs))
    assert.equal(new URL(page.url()).search,'')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.equal(requests,0)
    return {questions:inputs.length,viewport:390}
  } finally {
    page.off('request',request)
    page.off('websocket',socket)
  }
}
