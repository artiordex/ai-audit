import assert from 'node:assert/strict'
import {catalog} from '../scripts/web-catalog.mjs'
import {sourceHosts,sourceNames,receivers} from '../src/sourceRegistry.ts'
import {sourceInventory} from '../scripts/kpick-sources.mjs'

// The parent uses a loopback public origin, blocks downloads and rejects all
// external requests. No portal or disclosure link is activated by this test.
export async function verifySourceDirectory(page,base){
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  const original=page.viewportSize()
  const label=name=>page.getByLabel(name,{exact:true})
  const link=name=>page.getByRole('link',{name,exact:true})
  const button=name=>page.getByRole('button',{name,exact:true})
  const source=label('원문 출처')
  const cardLinks=page.locator('.find-card .find-open')
  const results=page.locator('.find-results .home-title small')
  const table=page.getByRole('table',{name:'출처별 공개 자료'})
  const report=sourceInventory()
  const widths=[320,390,768,1280,1440]
  const fit=async()=>{
    assert.ok(await page.evaluate(async()=>{
      await document.fonts.ready
      return document.documentElement.scrollWidth<=innerWidth
    }),'출처 또는 검색 화면 가로 넘침')
  }
  const pageUrl=key=>base+'/search/'+(key?'?source='+key:'')
  try{
    await page.goto(base+'/')
    await page.locator('footer').getByRole('link',{name:'자료 출처',exact:true}).press('Enter')
    await page.waitForURL(base+'/sources/')
    await table.waitFor()
    assert.equal(await page.locator('main h1').innerText(),'자료 출처')
    assert.equal(await table.locator('tbody tr').count(),report.web.sources.length)
    assert.equal(await page.locator('.sd-reports strong').innerText(),report.company.companies+'개사 · 사업보고서 '+report.company.reports+'건')
    await page.locator('.sd-scope summary').press('Enter')
    assert.equal(await page.locator('.sd-scope dl dt').count(),receivers.length)
    assert.match(await page.locator('.sd-scope').textContent(),/실제 수집 여부는 확인되지 않았습니다/)
    assert.equal(await page.locator('.source-directory a[target="_blank"]').count(),0)
    for(const width of widths){
      await page.setViewportSize({width,height:890})
      await fit()
      const data=await table.evaluate(el=>[...el.querySelectorAll('tbody tr')].map(tr=>{
        const a=tr.querySelector('a'),box=a.getBoundingClientRect()
        const th=tr.querySelector('th').getBoundingClientRect()
        return box.left>=th.right-1&&box.height>=40&&box.right<=innerWidth&&a.scrollWidth<=a.clientWidth+1
      }))
      assert.ok(data.every(Boolean),'출처 검색 버튼 가려짐')
    }
    await page.setViewportSize({width:390,height:850})
    for(const row of report.web.sources){
      const key=Object.keys(sourceHosts).find(key=>sourceHosts[key]===row.host)
      assert.ok(key)
      const go=link(sourceNames[key]+' 자료 '+row.total.toLocaleString('ko-KR')+'건 보기')
      assert.equal(await go.getAttribute('href'),'/search/?source='+key)
      await go.press('Enter')
      await page.waitForURL(pageUrl(key))
      assert.equal(await source.inputValue(),key)
      assert.equal(await results.innerText(),row.total+'건')
      await fit()
      const expected=catalog.filter(entry=>new URL(entry.source.url).hostname.replace(/^www\./,'')===row.host.replace(/^www\./,''))
        .map(entry=>entry.href+'/').sort()
      const found=[]
      for(;;){
        found.push(...await cardLinks.evaluateAll(links=>links.map(link=>link.pathname)))
        const next=page.getByRole('navigation',{name:'검색 결과 페이지'}).getByRole('button',{name:'다음'})
        if(!await next.count()||await next.isDisabled())break
        assert.ok(found.length<row.total)
        await next.click()
      }
      assert.deepEqual(found.sort(),expected)
      await link('자료 출처와 확인일 보기').click()
      await table.waitFor()
    }
    await link('기업분석 보기').click()
    await page.locator('.company-analysis').waitFor()
    assert.equal(page.url(),base+'/company/')
    await page.goto(pageUrl('bizinfo'))
    await label('주관기관').selectOption('서울특별시')
    await label('정렬').selectOption('title')
    await label('정책 검색').fill('신촌')
    await button('검색하기').click()
    const result=page.locator('.find-open[href="/support/sinchon-youth-store/"]')
    await result.waitFor()
    assert.equal(page.url(),pageUrl('bizinfo'))
    await page.reload()
    assert.equal(await source.inputValue(),'bizinfo')
    assert.equal(await label('정책 검색').inputValue(),'신촌')
    await result.press('Enter')
    await page.locator('.reading-page').waitFor()
    assert.equal(await link('검색 결과로').getAttribute('href'),'/search/?source=bizinfo')
    await link('검색 결과로').press('Enter')
    await page.waitForURL(pageUrl('bizinfo'))
    await page.locator('.find-open[href="/support/sinchon-youth-store/"]:focus').waitFor()
    assert.equal(await label('주관기관').inputValue(),'서울특별시')
    assert.equal(await label('정렬').inputValue(),'title')
    assert.equal(await label('정책 검색').inputValue(),'신촌')
    await button('초기화').click()
    assert.equal(await source.inputValue(),'all')
    assert.equal(page.url(),pageUrl())
    await source.selectOption('law')
    await label('정책 검색').fill('청년창업 신촌')
    await button('검색하기').click()
    const relax=page.locator('.search-empty button[data-filter="source"]')
    await relax.waitFor()
    assert.equal(page.url(),pageUrl('law'))
    await relax.click()
    await result.waitFor()
    assert.equal(await source.inputValue(),'all')
    assert.equal(page.url(),pageUrl())
    assert.equal(await label('정책 검색').inputValue(),'청년창업 신촌')
    await label('정책 검색').fill('DART')
    await button('검색하기').click()
    const company=link('기업분석으로 이동')
    assert.equal(await company.getAttribute('href'),'/company/')
    assert.deepEqual(await page.locator('.search-portals a').evaluateAll(links=>links.map(a=>a.href)),['https://dart.fss.or.kr/'])
    await company.click()
    await page.locator('.company-analysis').waitFor()
    for(const query of ['?source=law&source=gov','?source=constructor','?source=iris']){
      await page.goto(pageUrl()+query)
      assert.equal(await source.inputValue(),'all')
      assert.equal(page.url(),pageUrl())
    }
    return {widths,sources:report.web.sources.length,items:report.web.total,restored:true,company:true}
  }finally{
    await page.setViewportSize(original)
    await page.goto(base+'/')
  }
}
