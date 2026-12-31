import assert from 'node:assert/strict'

// Run on the isolated disclosure fixture. Each scope has a different month
// in 2024, and only the consolidated statement was corrected for 2025.
export async function verifyCompanyPeriodFallback(page,{june,december,correction,separate}){
  const main=page.locator('main')
  const scope=main.getByRole('combobox',{name:'재무제표 기준',exact:true})
  const period=main.getByRole('combobox',{name:'결산 연월',exact:true})
  const notice=main.locator('.ca-notice .ca-period-change')
  const primary=main.locator('.ca-metric-primary')
  async function selected(row,amount){
    assert.equal(await period.inputValue(),row.receipt)
    assert.equal(await primary.locator('.ca-metric-period').innerText(),row.year+'년 '+row.month+'월')
    assert.equal(await primary.locator('strong').innerText(),amount)
    assert.ok((await main.locator('.ca-external-link').getAttribute('href')).endsWith('rcpNo='+row.receipt))
  }
  await period.selectOption(june.receipt)
  await selected(june,'1.6억 원')
  await scope.selectOption('CFS')
  await selected(correction,'4.5억 원')
  assert.match(await notice.innerText(),/2024년 6월 연결 자료가 없어.*2025년 12월/)
  assert.match(await primary.locator('small').innerText(),/2024년 대비/)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))

  // Switching back keeps the newly displayed month, even with a different receipt.
  await scope.selectOption('OFS')
  await selected(separate,'2.8억 원')
  assert.equal(await notice.count(),0)
  assert.equal(await primary.locator('small').innerText(),'전년 동월 자료 없음')
  await scope.selectOption('CFS')
  await period.selectOption(december.receipt)
  await selected(december,'2.1억 원')
  await scope.selectOption('OFS')
  await selected(separate,'2.8억 원')
  assert.match(await notice.innerText(),/2024년 12월 별도 자료가 없어.*2025년 12월/)
  await period.selectOption(june.receipt)
  assert.equal(await notice.count(),0)
  await scope.selectOption('CFS')
  assert.ok(await notice.isVisible())
  await main.getByRole('combobox',{name:'분석 기업',exact:true}).selectOption('DEMO-002')
  assert.equal(await notice.count(),0)
  assert.equal(await scope.inputValue(),'OFS')
  assert.equal(await period.inputValue(),'DEMO-2010')
  assert.equal(await main.locator('a[href*="rcpNo="]').count(),0)
}

// The parent test blocks requests outside its local web origin. Inspect DART
// destinations in place, without sending a search or following an external link.
export async function verifyCompanyAnalysis(page,base){
  const original=page.viewportSize()
  const widths=[320,390,768,1280,1440]
  const main=page.locator('main')
  const select=name=>main.getByRole('combobox',{name,exact:true})
  const company=select('분석 기업'),scope=select('재무제표 기준'),period=select('결산 연월')
  const amount=()=>main.locator('.ca-metric strong').allTextContents()
  const reference=main.locator('.ca-external-link')
  async function report(receipt){
    assert.equal(await reference.getAttribute('href'),receipt?
      'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+receipt:'https://dart.fss.or.kr/')
    assert.ok(await reference.evaluate(el=>el.target==='_blank'&&el.referrerPolicy==='no-referrer'&&
      el.relList.contains('noopener')&&el.relList.contains('noreferrer')))
    assert.equal(page.url(),base+'/company/')
    assert.ok(await page.evaluate(async()=>{
      await document.fonts.ready
      return document.documentElement.scrollWidth<=innerWidth
    }))
  }
  try{
    await page.goto(base+'/support/')
    await main.getByRole('link',{name:/기업분석에서/}).click()
    await main.getByRole('heading',{level:1,name:'기업분석'}).waitFor()
    assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex')
    for(const width of widths){
      await page.setViewportSize({width,height:850})
      await company.selectOption('00126380')
      await scope.selectOption('CFS')
      await period.selectOption('20260310002820')
      await report('20260310002820')
      assert.deepEqual(await amount(),['333.61조 원','43.6조 원','566.94조 원','29.9%'])
      assert.match(await main.locator('.ca-notice').textContent(),/10\.9%/)
      await scope.selectOption('OFS')
      assert.equal((await amount())[0],'238.04조 원')
      assert.match(await main.locator('tbody tr').first().textContent(),/-11,526,297/)
      await period.selectOption('20250311001085')
      await report('20250311001085')
      assert.match(await main.locator('.ca-notice').textContent(),/흑자 전환/)
      await scope.selectOption('CFS')
      await report('20250311001085')
      assert.equal(await main.locator('.ca-metric-period').innerText(),'2024년 12월')
      assert.match(await main.locator('.ca-metric-primary small').innerText(),/2023년 대비/)
      await scope.selectOption('OFS')
      await report('20250311001085')
      assert.match(await main.locator('.ca-notice').textContent(),/2024년 12월 별도 기준/)
      assert.equal(await main.locator('.ca-period-change').count(),0)
      await period.selectOption('20240312000736')
      await report('20240312000736')
      assert.match(await main.locator('.ca-notice').textContent(),/생략/)
      assert.equal(await main.getByText('자료 없음',{exact:true}).count(),4)
      await scope.selectOption('CFS')
      await report('20240312000736')
      assert.equal(await main.locator('.ca-metric-period').innerText(),'2023년 12월')
      assert.equal(await main.locator('.ca-period-change').count(),0)
      await company.selectOption('DEMO-002')
      assert.equal(await scope.inputValue(),'OFS')
      assert.equal(await period.inputValue(),'DEMO-2010')
      assert.ok(await scope.locator('option[value=CFS]').evaluate(el=>el.disabled&&el.matches(':disabled')))
      await report()
      assert.deepEqual(await amount(),['6.1억 원','-1.25억 원','12.8억 원','산정 제외'])
      assert.match(await main.locator('.ca-source').textContent(),/정정 자료 반영/)
      assert.equal(await main.getByText('미확인',{exact:true}).count(),1)
      assert.equal(await main.locator('a[href*="rcpNo="]').count(),0)
      await main.locator('summary').press('Enter')
      assert.ok(await main.locator('details').evaluate(e=>e.open))
      await main.locator('summary').press('Enter')
      await company.selectOption('DEMO-001')
      assert.equal((await amount())[0],'32.5억 원')
      await scope.selectOption('CFS')
      assert.equal((await amount())[0],'36억 원')
    }
    await main.getByRole('link',{name:'지원사업 공고 찾기'}).click()
    await page.waitForURL(base+'/support/')
    return {widths,publicAnnualReports:3,syntheticCompanies:2}
  }finally{
    await page.setViewportSize(original)
    await page.goto(base+'/')
  }
}
