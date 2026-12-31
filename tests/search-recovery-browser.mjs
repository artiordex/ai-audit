import assert from 'node:assert/strict'

// The caller supplies an isolated loopback page with network routing enabled.
export async function verifySearchRecovery(page) {
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
  await page.setViewportSize({width:390,height:850})
  assert.equal((await page.goto(base+'/search/')).status(),200)
  const field=page.getByLabel('정책 검색',{exact:true})
  const button=name=>page.getByRole('button',{name,exact:true})
  const label=name=>page.getByLabel(name,{exact:true})
  const result=page.locator('.find-card')
  const title=page.locator('.home-title h2')
  const empty=page.locator('.search-empty')
  const relax=key=>empty.locator('.search-relax-options button[data-filter="'+key+'"]')
  await title.waitFor()

  async function search(term){
    await field.fill(term)
    await button('검색하기').click()
    await title.filter({hasText:term}).waitFor()
    assert.equal(await field.inputValue(),term)
  }
  async function expectCount(){
    const count=await result.count()
    assert.equal(await title.locator('small').innerText(),count+'건')
    return count
  }
  async function apply(fieldKey,term){
    const option=relax(fieldKey)
    await option.waitFor()
    const expected=Number(await option.getAttribute('data-count'))
    assert.ok(expected>0)
    await option.click()
    await result.first().waitFor()
    await page.locator('.home-title h2:focus').waitFor()
    assert.equal(await expectCount(),expected)
    assert.equal(await field.inputValue(),term)
  }
  async function fit(){
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile search overflow')
  }

  let unexpectedRequests=0
  const recordRequest=request=>{
    const url=new URL(request.url())
    if(url.origin!==base||!['GET','HEAD'].includes(request.method())||url.search||
      url.pathname.startsWith('/api/')||url.pathname.startsWith('/member/')&&url.pathname!=='/member/session')unexpectedRequests++
  }
  page.on('request',recordRequest)
  try {
    await search('창업자금')
    const compactCount=await expectCount()
    assert.ok(compactCount>0)
    await search('창업 자금')
    assert.equal(await expectCount(),compactCount)

    const term='청년창업 신촌'
    await search(term)
    assert.ok(await expectCount()>0)
    await label('지역 선택').selectOption('서울')
    await label('지역 검색 기준').selectOption('condition')
    await empty.waitFor()
    assert.equal(await expectCount(),0)
    await relax('regionMode').waitFor()
    await relax('region').waitFor()
    assert.equal(await empty.locator('.search-portals').count(),0)
    await fit()
    await apply('regionMode',term)
    assert.equal(await label('지역 선택').inputValue(),'서울')
    assert.equal(await label('지역 검색 기준').inputValue(),'mention')
    await result.locator('.find-open[href="/support/sinchon-youth-store/"]').click()
    await page.locator('.reading-page').waitFor()
    await page.goBack()
    await result.first().waitFor()
    assert.equal(await field.inputValue(),term)
    assert.equal(await label('지역 선택').inputValue(),'서울')
    assert.equal(await label('지역 검색 기준').inputValue(),'mention')

    await label('목적 필터').selectOption('global')
    await empty.waitFor()
    assert.equal(await expectCount(),0)
    await apply('purpose',term)
    assert.equal(await label('목적 필터').inputValue(),'all')
    assert.equal(await label('지역 선택').inputValue(),'서울')
    await label('주관기관').selectOption('산업통상부')
    await empty.waitFor()
    await apply('agency',term)
    assert.equal(await label('주관기관').inputValue(),'all')
    assert.equal(await label('지역 선택').inputValue(),'서울')

    await label('자료 유형 필터').selectOption('benefit')
    await empty.waitFor()
    await apply('kind',term)
    assert.equal(await label('자료 유형 필터').inputValue(),'all')
    assert.equal(await label('지역 검색 기준').inputValue(),'mention')

    // Search for a clearly synthetic unavailable term with an ordinary welfare
    // word. The empty page must show coverage, never unrelated broad matches.
    const missing='합성미수록 청년월세'
    await search(missing)
    await empty.waitFor()
    assert.equal(await expectCount(),0)
    assert.match(await empty.locator('.search-empty-coverage').innerText(),/일치하는 항목이 0건/)
    assert.equal(await empty.locator('.search-relax-options button').count(),0)
    const portals=empty.locator('.search-portals a')
    const hrefs=await portals.evaluateAll(links=>links.map(link=>link.href))
    assert.deepEqual(hrefs,['https://www.youthcenter.go.kr/','https://youth.seoul.go.kr/','https://www.bokjiro.go.kr/'])
    assert.ok(await portals.evaluateAll(links=>links.every(link=>link.target==='_blank'&&link.relList.contains('noreferrer')&&
      link.relList.contains('noopener')&&link.referrerPolicy==='no-referrer')))
    await fit()
    const privateTerm='합성문의 demo@example.invalid'
    await field.fill(privateTerm)
    await button('검색하기').click()
    await page.locator('#search-privacy[role="alert"]').waitFor()
    assert.ok(await field.evaluate(input=>document.activeElement===input&&input.getAttribute('aria-invalid')==='true'))
    assert.ok(!await page.evaluate(term=>JSON.stringify(history.state).includes(term),privateTerm))
    assert.equal(await title.filter({hasText:privateTerm}).count(),0)
    await fit()
    await search('예비창업교육 창업에듀')
    await empty.waitFor()
    await apply('region','예비창업교육 창업에듀')
    assert.equal(await label('지역 선택').inputValue(),'all')
    assert.ok(await result.locator('.find-open[href="/benefits/startup-education/"]').count())
    const noStorage=await page.evaluate(terms=>[localStorage,sessionStorage].every(store=>
      Object.keys(store).every(key=>terms.every(term=>!(store.getItem(key)??'').includes(term)))),
    [missing,'청년창업 신촌','예비창업교육 창업에듀',privateTerm])
    assert.ok(noStorage)
    assert.equal(new URL(page.url()).search,'')
    assert.equal(unexpectedRequests,0,'search must use local browser data')
    await fit()
  } finally {
    page.off('request',recordRequest)
  }
  await button('초기화').click()
  assert.equal(await field.inputValue(),'')
}
