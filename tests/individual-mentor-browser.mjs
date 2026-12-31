import assert from 'node:assert/strict'
import { individualBenefits } from '../src/individualBenefits.ts'
import { regionalPrograms } from '../src/regionalPrograms.ts'
import { curatedPublications } from '../src/curated-notices.ts'
import { formatCheckedDate } from '../src/sourceDates.ts'
import editions from '../data/official.json' with {type:'json'}

const recommendQuestion='내 조건에 맞는 지원사업과 지원제도를 추천해줘'
const benefits=new Map(individualBenefits.map(record=>[record.id,record]))
const publicRecords=new Map([...curatedPublications,...individualBenefits,...regionalPrograms].map(record=>[record.id,record]))
const labels={benefit:'지원제도',support:'지원사업',policy:'정책'}
const paths={benefit:'benefits',support:'support',policy:'policy'}
const pathFor=record=>`/${paths[record.kind]}/${record.id}/`
const profileCases=[
  {purpose:'취업·훈련',ids:['job-placement','job-support','training-account'],verify:/구직·고용 상태/},
  {purpose:'주거·생활',ids:['housing-benefit','school-expense'],verify:/개인·가구의 대상자 및 가구 구성/},
  {purpose:'교육·멘토링',ids:['training-account'],verify:/구직·고용 상태/},
]

function sourceFor(record){
  const source=record.source
  return 'bizinfo' in source?{url:'https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+source.bizinfo,label:'기업마당',checked:source.checked}:
    {url:source.url,label:source.label,checked:source.checked}
}

// Call with a separate authenticated synthetic account (fresh or already
// configured for a personal audience). The caller blocks all external traffic.
export async function verifyIndividualMentor(page){
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
  await page.setViewportSize({width:390,height:850})
  const inputs=[]
  let queryCount=0
  const publicChecks=new Set()

  async function fit(){
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'individual mentor mobile overflow')
  }
  async function digest(){
    return page.evaluate(async()=>{
      const snapshot=store=>Object.keys(store).sort().map(key=>[key,store.getItem(key)])
      const data=new TextEncoder().encode(JSON.stringify([snapshot(localStorage),snapshot(sessionStorage)]))
      const hash=await crypto.subtle.digest('SHA-256',data)
      return Array.from(new Uint8Array(hash)).join(',')
    })
  }
  async function configure(purpose,initial){
    assert.equal((await page.goto(base+'/mypage/')).status(),200)
    await page.locator('.member-state.saved').waitFor({state:'attached'})
    const start=page.getByRole('button',{name:'맞춤 설정 시작',exact:true})
    const edit=page.getByRole('button',{name:'조건 변경',exact:true})
    if(initial&&!await start.isVisible()){
      assert.ok((await page.locator('.my-heading p').innerText()).includes('일반 개인'),'use a dedicated personal test account')
    }
    await (await start.isVisible()?start:edit).click()
    const dialog=page.getByRole('dialog',{name:'맞춤 설정'})
    await dialog.getByText('일반 개인',{exact:true}).click()
    await dialog.getByRole('button',{name:'다음',exact:true}).click()
    for(const label of ['교육·멘토링','취업·훈련','주거·생활'])await dialog.getByRole('button',{name:label,exact:true}).waitFor()
    const chips=dialog.locator('.interest-chips button')
    for(const chip of await chips.all()){
      const shouldSelect=(await chip.innerText()).trim()===purpose
      if((await chip.getAttribute('aria-pressed')==='true')!==shouldSelect)await chip.click()
    }
    assert.equal(await dialog.getByLabel('소재지',{exact:true}).count(),0)
    await dialog.getByRole('button',{name:'맞춤 설정 저장',exact:true}).click()
    await dialog.waitFor({state:'hidden'})
    await page.locator('.member-state.saved').waitFor({state:'attached'})
    const recommendations=page.locator('#recommendations')
    await recommendations.locator('.rec-card').first().waitFor()
    assert.equal(await recommendations.locator('.rec-profile').count(),0)
    await fit()
    return recommendations.locator('.rec-card h3 a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
  }
  async function verifySource(scope,record){
    const expected=sourceFor(record)
    const source=scope.locator('.mentor-source')
    const link=source.getByRole('link',{name:expected.label+' 원문',exact:true})
    await link.waitFor({state:'visible'})
    assert.ok(await link.getAttribute('href')===expected.url,'public source does not match the registered entry')
    await source.getByText(formatCheckedDate(expected.checked)+' 확인',{exact:true}).waitFor()
    publicChecks.add(record.id)
  }
  async function mentorPhase(callback){
    assert.equal((await page.goto(base+'/mentor/')).status(),200)
    const personal=page.getByRole('switch',{name:'AI 멘토 개인화',exact:true})
    await personal.waitFor()
    assert.equal(await personal.getAttribute('aria-checked'),'true')
    const before=await digest()
    let unexpected=0
    const request=entry=>{
      const url=new URL(entry.url())
      if(url.origin!==base||entry.method()!=='GET'||url.search||url.pathname.startsWith('/api/')||
        url.pathname.startsWith('/member/')&&url.pathname!=='/member/session')unexpected++
    }
    const socket=()=>unexpected++
    page.on('request',request)
    page.on('websocket',socket)
    try{
      await callback()
      assert.ok(await digest()===before,'mentor questions changed browser storage')
      assert.ok(await page.evaluate(phrases=>{
        const values=[JSON.stringify(history.state),...Object.values(localStorage),...Object.values(sessionStorage)]
        return phrases.every(phrase=>values.every(value=>!value?.includes(phrase)))
      },inputs))
      assert.equal(new URL(page.url()).search,'')
      assert.equal(unexpected,0,'mentor questions must not be sent')
    }finally{
      page.off('request',request)
      page.off('websocket',socket)
    }
  }
  async function ask(text){
    inputs.push(text);queryCount++
    await page.getByLabel('멘토에게 질문',{exact:true}).fill(text)
    await page.getByRole('button',{name:'질문 보내기',exact:true}).click()
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="멘토에게 질문"]')?.value==='')
    await page.locator('.mentor-answer').waitFor({state:'visible'})
  }
  async function named(text,id){
    await ask(text)
    const record=publicRecords.get(id)
    assert.ok(record)
    const response=page.locator('.mentor-response')
    await response.locator('h2 a[href="'+pathFor(record)+'"]').waitFor({state:'visible'})
    assert.equal(await page.locator('.mentor-personal-answer').count(),0,'named request was intercepted by the profile')
    await response.locator('.mentor-note').filter({hasText:/등록판 v1/}).waitFor()
    assert.match(await response.locator('.answer-tag').innerText(),new RegExp(labels[record.kind]))
    await verifySource(response,record)
    assert.ok(await page.locator('.mentor-answer .read-more > a').count()<=2)
    await fit()
    return response
  }
  async function noMatch(text){
    await ask(text)
    const empty=page.locator('.mentor-answer.mentor-empty')
    await empty.waitFor({state:'visible'})
    assert.equal(await empty.locator('a').count(),0)
    assert.equal(await page.locator('.mentor-context').count(),0)
  }

  async function personalized(profile,webLinks){
    const expected=profile.ids.map(id=>pathFor(benefits.get(id)))
    assert.deepEqual(webLinks,expected)
    inputs.push(recommendQuestion);queryCount++
    await page.getByRole('button',{name:recommendQuestion,exact:true}).click()
    const answer=page.locator('.mentor-personal-answer')
    await answer.getByRole('heading',{name:'내 조건에 맞는 추천',exact:true}).waitFor()
    const links=await answer.locator('.mentor-personal-item h3 a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
    assert.deepEqual(links,expected)
    for(const id of profile.ids){
      const card=answer.locator('.mentor-personal-item').filter({has:page.locator('h3 a[href="'+pathFor(benefits.get(id))+'"]')})
      await card.locator('.mentor-personal-why').getByText(new RegExp(profile.purpose)).waitFor()
      await card.locator('.mentor-personal-verify').getByText(profile.verify).waitFor()
      await verifySource(card,benefits.get(id))
    }
    await fit()
  }

  const first=profileCases[0]
  const firstLinks=await configure(first.purpose,true)
  await mentorPhase(async()=>{
    await personalized(first,firstLinks)
    await named('개인 구직자 국민취업지원제도 신청 방법','job-support')
    await named('그럼 혜택은 어떻게 돼요?','job-support')
    await page.locator('.mentor-response').getByText(/실제 개인별 지급 금액과 선정 여부/).waitFor()
    await named('구직 신청과 직업소개','job-placement')
    await named('재직자 국민내일배움카드 신청 방법','training-account')
    await named('자영업자 직업훈련 내일배움카드','training-account')
    const housing=await named('주거급여 신청 대상은?','housing-benefit')
    await housing.getByText(/가구 구성과 소득·재산에 따른 지원 기준/).waitFor()
    await named('초중고 학생 교육비 지원 신청','school-expense')
    await named('대학생 국가근로장학금 신청','student-work-scholarship')

    const nowon=await named('서울 노원 청년 카페 창업 신청 자격','nowon-cafe')
    await nowon.getByText(/계약 후 6개월 안에 팀 구성원 모두 노원구로 주소지를 이전/).waitFor()
    await nowon.getByText(/질문 지역 서울.*소재지 또는 거주지/).waitFor()
    const gyeongju=await named('경북 경주 예비창업자 신골든 신청 자격','gyeongju-golden')
    await gyeongju.getByText(/주민등록 주소가 경주시인지 확인/).waitFor()
    await gyeongju.getByText(/질문 지역 경북.*소재지 또는 거주지/).waitFor()
    const gangwon=await named('강원 폐광지역 주민창업 지원 자격','gangwon-coal-transition')
    await gangwon.getByText(/공고가 정한 석탄산업전환지역과 신청 분야/).waitFor()
    await named('2027 스마트공장 구축지원사업 수정 공고','smart-manufacturing')

    await noMatch('예비창업자 스마트공장 구축지원사업')
    await noMatch('부산 경주 예비창업자 신골든 신청')
    await noMatch('부산 개인 구직자 국민취업지원제도')
    await noMatch('구직자 교육비 지원제도')
    await noMatch('언제까지야?')
    await named('예비창업자 창업 교육','startup-education')
    const policy=await named('중앙부처 지방정부 창업지원 통합공고','startup-policy')
    await policy.getByText(/정책 안내 자료입니다/).waitFor()
    await ask('개인정보 보호법 제30조')
    const law=page.locator('.mentor-response')
    await law.locator('h2 a[href="/laws/law-283839/"]').waitFor()
    await law.locator('.mentor-clause').getByText(/제30조/).waitFor()
    const reference=editions.find(edition=>edition.record.serial==='283839').record
    const original=law.locator('.mentor-source').getByRole('link',{name:'국가법령정보센터 원문',exact:true})
    assert.ok(await original.getAttribute('href')===reference.url)
    await law.locator('.mentor-source').getByText(formatCheckedDate(reference.checked_at)+' 확인',{exact:true}).waitFor()
    await named('국민내일배움카드 신청 방법','training-account')
    assert.equal(await page.locator('.mentor-clause').count(),0)
  })

  for(const profile of profileCases.slice(1)){
    const links=await configure(profile.purpose,false)
    await mentorPhase(()=>personalized(profile,links))
  }
  assert.ok([...individualBenefits,...regionalPrograms].every(record=>publicChecks.has(record.id)))
  const reminder=await verifyBenefitReminderMentor(page)
  return {questions:queryCount,profiles:profileCases.length,individualBenefits:individualBenefits.length,regionalPrograms:regionalPrograms.length,verifiedSources:publicChecks.size+1,reminder}
}

// After the isolated personal profile scenario, record an independent date
// for a standing guide and verify that completing its checklist preserves it.
export async function verifyBenefitReminderMentor(page){
  const base=new URL(page.url()).origin
  const path='/benefits/training-account/'
  const date='2027-01-09'
  const label=page.getByLabel('제도 확인일',{exact:true})
  const next=page.getByRole('button',{name:'내 신청 준비 기록에서 다음 할 일을 알려줘',exact:true})
  const saved=()=>page.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  await page.goto(base+path)
  await label.waitFor()
  await saved()
  await label.fill(date)
  await saved()
  const tasks=page.locator('input[data-work-target^="check-"]')
  const count=await tasks.count()
  assert.ok(count>0)
  for(const task of await tasks.all()){
    await task.check()
    await saved()
  }
  await page.reload()
  await label.waitFor()
  assert.equal(await label.inputValue(),date)
  assert.equal(await page.locator('input[data-work-target^="check-"]:checked').count(),count)
  await page.goto(base+'/mentor/')
  await next.waitFor()
  const answer=page.locator('.mentor-personal-answer')
  await next.click()
  const row=answer.locator('.mentor-personal-item').filter({has:page.locator('h3 a[href="'+path+'"]')})
  await row.getByText(/공식 이용 일정.*신청 일정은 담당 기관에 확인/).waitFor()
  const progress=row.locator('.mentor-work-progress')
  await progress.getByRole('heading',{name:'제도 확인 기록'}).waitFor()
  await progress.getByText('확인 '+count+' / '+count,{exact:true}).waitFor()
  await progress.getByText(/직접 기록한 제도 확인일에 최신 안내/).waitFor()
  await progress.locator('time[datetime="'+date+'"]').waitFor()
  assert.ok((await progress.innerText()).includes('제도 확인일'))
  assert.ok(!(await progress.innerText()).includes('신청 준비 중'))
  const resume=progress.locator('.mentor-continue')
  const href=new URL(await resume.getAttribute('href'),base)
  assert.equal(href.pathname,path)
  assert.equal(href.searchParams.get('version'),'1')
  assert.equal(href.searchParams.get('focus'),'next')
  await resume.click()
  await page.locator('input[data-work-target="next"]:focus').waitFor()
  assert.equal(await label.inputValue(),date)
  assert.equal(await page.locator('input[data-work-target^="check-"]:checked').count(),count)
  await page.getByRole('button',{name:'제도 확인일 지우기',exact:true}).click()
  await saved()
  assert.equal(await label.inputValue(),'')
  await page.goto(base+'/mentor/')
  await next.waitFor()
  await next.click()
  await answer.getByRole('heading',{name:'내 신청 준비 기록에서 다음 할 일',exact:true}).waitFor()
  assert.equal(await answer.locator('.mentor-personal-item h3 a[href="'+path+'"]').count(),0)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  return {checks:count,reminderRetained:true,focusedCurrentEdition:true,cleared:true}
}
