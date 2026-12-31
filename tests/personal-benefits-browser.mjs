import assert from 'node:assert/strict'

// The caller supplies a new browser profile, fixed KST calendar day and a
// local GET-only route. Inspect official URLs without following any of them.
export async function verifyPersonalBenefits(page,base){
  await page.goto(base+'/')
  const purposes=page.getByRole('group',{name:'지원 목적'})
  await purposes.waitFor()
  const button=name=>page.getByRole('button',{name,exact:true})
  const label=name=>page.getByLabel(name,{exact:true})
  const fit=async()=>{
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  const widths=[1440,1024,981,980,820,651,650,430,390,360,320]
  for(const width of widths){
    await page.setViewportSize({width,height:854})
    await fit()
    const layout=await purposes.locator('button').evaluateAll(buttons=>{
      const boxes=buttons.map(b=>b.getBoundingClientRect())
      return {
        count:boxes.length,rows:new Set(boxes.map(b=>b.top)).size,
        clipped:buttons.filter(b=>b.scrollWidth>b.clientWidth+1).length,
        tooSmall:boxes.filter(b=>Math.min(b.width,b.height)<44).length,
      }
    })
    assert.deepEqual(layout,{count:10,rows:width<=980?2:1,clipped:0,tooSmall:0},'지원 목적 '+width)
  }
  for(const [purpose,option,id,code] of [
    ['취업·훈련','employment','training-account','14920000078'],
    ['주거·생활','living','housing-benefit','16130000040'],
  ]){
    await button(purpose).click()
    const href='/benefits/'+id+'/'
    const entry=page.locator('.find-open[href="'+href+'"]')
    await entry.waitFor()
    assert.equal(await label('목적 필터').inputValue(),option)
    await fit()
    await entry.click()
    await page.locator('.read-personal-note').waitFor()
    assert.equal(new URL(page.url()).pathname,href)
    const original=page.locator('.read-button.original')
    assert.equal(await original.getAttribute('href'),'https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD='+code)
    assert.equal(await original.getAttribute('target'),'_blank')
    assert.equal(await original.getAttribute('rel'),'noopener noreferrer')
    const labelText=await page.locator('.read-label').innerText()
    assert.match(labelText,/게시일 미표시/)
    assert.doesNotMatch(labelText,/\d{4}[.-]\d{2}[.-]\d{2}/)
    assert.equal(await page.locator('.read-label time').count(),0)
    assert.match(await page.locator('.read-credit').innerText(),/정부24 · Kguard 확인일 \d{4}\.\d{2}\.\d{2}/)
    assert.match(await page.locator('.read-schedule').innerText(),/이용 기간\s*신청 일정은 담당 기관에 확인/)
    assert.equal(await label('기업 전환').count(),0)
    assert.equal(await page.locator('.read-work input:not([type=checkbox],[type=date]), .read-work .application').count(),0)
    assert.equal(await page.locator('.read-work input[type=date]').count(),1)
    const reminder=label('제도 확인일')
    const selectedDay=option==='living'?'2026-12-28':'2026-12-29'
    await reminder.fill(selectedDay)
    await page.getByRole('heading',{name:'신청 전 확인할 조건'}).waitFor()
    await button('관심 저장').click()
    const task=page.locator('input[data-work-target="check-0"]')
    await task.check()
    await fit()
    await page.reload()
    await task.waitFor()
    assert.equal(await reminder.inputValue(),selectedDay)
    assert.equal(await task.isChecked(),true)
    assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'true')
    await page.goBack()
    await entry.waitFor()
    assert.equal(await label('목적 필터').inputValue(),option)
    assert.equal(await button(purpose).getAttribute('aria-pressed'),'true')
  }
  await page.goto(base+'/saved/')
  for(const id of ['housing-benefit','training-account']){
    await page.locator('.find-open[href="/benefits/'+id+'/"]').waitFor()
  }
  await button('비교 열기').click()
  await page.locator('.compare-profile').getByText('개인·가구 지원제도',{exact:true}).waitFor()
  assert.equal(await label('비교 대상 가상 기업').count(),0)
  const options=page.locator('.compare-option input')
  assert.equal(await options.count(),2)
  for(const option of await options.all())await option.check()
  assert.equal(await page.locator('.compare-result').count(),2)
  assert.equal(await page.locator('.compare-result .compare-label.miss').count(),0)
  await fit()
  const reminders=page.locator('.agenda-row[data-agenda-kind="followup"]')
  assert.equal(await reminders.count(),2)
  assert.equal(await reminders.filter({hasText:'제도 확인일'}).count(),2)
  assert.equal(await page.locator('.agenda-row[data-agenda-kind="deadline"]').count(),0)
  await reminders.first().locator('a.agenda-link').click()
  await page.locator('input[data-work-target="next"]:focus').waitFor()
  assert.equal(new URL(page.url()).pathname,'/benefits/housing-benefit/')
  assert.equal(await label('제도 확인일').inputValue(),'2026-12-28')
  await button('제도 확인일 지우기').click()
  assert.equal(await label('제도 확인일').inputValue(),'')
  await page.reload()
  await label('제도 확인일').waitFor()
  assert.equal(await label('제도 확인일').inputValue(),'')
  assert.ok(await page.locator('input[data-work-target="check-0"]').isChecked())
  await page.goto(base+'/saved/')
  await reminders.first().waitFor()
  assert.equal(await reminders.count(),1)
  assert.equal(await page.locator('.find-card').count(),2)
  // Agency guidance without a Bizinfo intermediary has a publication date
  // and independent schedules for the underlying calls for applications.
  await page.goto(base+'/policy/modoo-year/')
  await page.locator('.read-label time').waitFor()
  const publication=await page.locator('.read-label').innerText()
  assert.match(publication,/게시일 2026\.12\.23/)
  assert.doesNotMatch(publication,/기업마당|정정일/)
  assert.match(await page.locator('.read-credit').innerText(),/중소벤처기업부 · Kguard 확인일/)
  assert.match(await page.locator('.read-schedule').innerText(),/사업별 일정\s*사업별 모집 공고 확인/)
  await fit()
  return {widths,guides:2,saved:2}
}
