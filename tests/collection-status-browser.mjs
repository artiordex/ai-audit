import assert from 'node:assert/strict'
import { formatCheckedDate, sourceReview } from '../src/sourceDates.ts'
import { lawEditionLabels, lawEditionStatus } from '../src/lawImpact.ts'
import { tabTo } from './keyboard-browser.mjs'

export async function verifyCollectionStatus(page,base,fixture,today,editions) {
  await page.setViewportSize({width:390,height:850})
  const cards=page.locator('.find-card')
  const source=page.getByLabel('원문 확인 상태',{exact:true})
  const order=page.getByLabel('정렬',{exact:true})
  async function search() {
    const input=page.getByRole('searchbox',{name:'정책 검색'})
    await input.fill(fixture.query)
    await input.press('Enter')
    await page.locator('.home-title h2:focus').waitFor({state:'visible'})
  }
  async function paths(expected) {
    const actual=await cards.locator('.find-open').evaluateAll(links=>links.map(link=>link.getAttribute('href')))
    assert.deepEqual(actual,expected)
  }
  async function fit(){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
  await page.goto(base+'/benefits/')
  await search()
  const benefit=page.getByLabel('이용 상태',{exact:true})
  await benefit.selectOption('available')
  await order.selectOption('deadline')
  await paths([fixture.near,fixture.far])
  await source.selectOption('stale')
  await page.locator('.search-empty').waitFor({state:'visible'})
  const relax=page.locator('.search-relax-options button[data-filter="sourceStatus"]')
  assert.equal(await relax.getAttribute('data-count'),'2')
  await relax.click()
  await page.locator('.home-title h2:focus').waitFor({state:'visible'})
  await paths([fixture.near,fixture.far])
  await benefit.selectOption('all')
  await source.selectOption('stale')
  await paths([fixture.stale])
  await cards.first().locator('.source-review-badge').waitFor({state:'visible'})
  await tabTo(page,cards.first().locator('.find-open'))
  await page.keyboard.press('Enter')
  await page.waitForURL(base+fixture.stale)
  await page.locator('.read-source-review').waitFor({state:'visible'})
  await page.goBack()
  await cards.first().waitFor({state:'visible'})
  assert.equal(await source.inputValue(),'stale')
  assert.equal(await order.inputValue(),'deadline')
  await paths([fixture.stale])
  await page.locator('.find-open:focus').waitFor({state:'visible'}).catch(async error=>{
    const state=await page.evaluate(()=>({active:document.activeElement?.tagName,activeClass:document.activeElement?.className,
      navigation:performance.getEntriesByType('navigation')[0]?.type,returnFocus:!!history.state?.['kguard.discovery.v1']?.fields?.['return-focus']}))
    throw new Error(JSON.stringify(state),{cause:error})
  })
  await source.selectOption('all')
  await benefit.selectOption('standing')
  await paths([fixture.standing])
  await benefit.selectOption('cancelled')
  await paths([fixture.withdrawnBenefit])
  assert.match(await cards.first().innerText(),/제도 안내 철회/)
  await fit()

  await page.goto(base+'/policy/')
  await search()
  const policy=page.getByLabel('정책 상태',{exact:true})
  await policy.selectOption('changed')
  await paths([fixture.changedPolicy])
  await policy.selectOption('cancelled')
  await paths([fixture.withdrawnPolicy])
  assert.match(await cards.first().innerText(),/정책 안내 철회/)
  await fit()

  await page.goto(base+'/laws/')
  const edition=editions[0],review=sourceReview(edition.record.checked_at,today,edition.record.published)
  const status=lawEditionStatus(editions,edition,today)
  await source.selectOption(review.status)
  await page.getByLabel('판본 필터',{exact:true}).selectOption(status==='upcoming'?'future':status)
  const href='/laws/'+(edition.record.kind==='법령'?'law-':'rule-')+edition.record.serial+'/'
  await cards.locator('.find-open[href="'+href+'"]').click()
  await page.locator('.law-reader-status').getByText(lawEditionLabels[status],{exact:true}).waitFor({state:'visible'})
  await page.locator('.law-reader-facts').getByText(formatCheckedDate(edition.record.checked_at),{exact:true}).waitFor({state:'visible'})
  await fit()
  await page.setViewportSize({width:1280,height:850})
  await fit()
  return {benefitFilters:5,policyFilters:2,lawCheck:true,mobileWidth:390}
}
