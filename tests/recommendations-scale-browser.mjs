import assert from 'node:assert/strict'
import { tabTo } from './keyboard-browser.mjs'

// Caller supplies an isolated authenticated synthetic account whose approved
// catalog and preferences yield more than 24 current recommendations.
export async function verifyRecommendationPagination(page,{required=[],excluded=[]}={}) {
  const base=new URL(page.url()).origin
  await page.setViewportSize({width:390,height:850})
  await page.goto(base+'/mypage/#recommendations')
  const section=page.locator('#recommendations')
  await section.waitFor({state:'visible'})
  const total=Number((await section.locator('.rec-heading h2 span').innerText()).replace(/[^0-9]/g,''))
  assert.ok(total>24)
  const cards=section.locator('.rec-card')
  const pages=section.getByRole('navigation',{name:'맞춤 추천 페이지'})
  const next=pages.getByRole('button',{name:'다음'})
  const previous=pages.getByRole('button',{name:'이전'})
  const firstHref=await cards.first().locator('h3 a').getAttribute('href')
  const links=()=>cards.locator('h3 a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
  const top=(await links()).slice(0,3)
  assert.equal(await cards.count(),24)
  assert.ok(await previous.isDisabled())
  assert.ok((await pages.innerText()).includes('1–24 / '+total+'건'))
  await tabTo(page,next)
  await page.keyboard.press('Enter')
  await page.locator('#recommendations .rec-grid:focus').waitFor({state:'visible'})
  const count=Math.min(24,total-24)
  assert.equal(await cards.count(),count)
  assert.ok((await pages.innerText()).includes('25–'+Math.min(48,total)+' / '+total+'건'))
  const secondHref=await cards.first().locator('h3 a').getAttribute('href')
  assert.ok(secondHref&&secondHref!==firstHref)
  await tabTo(page,cards.first().locator('h3 a'))
  await page.keyboard.press('Enter')
  await page.waitForURL(base+secondHref)
  await page.goBack()
  await section.waitFor({state:'visible'})
  await page.locator('#recommendations .rec-card h3 a:focus').waitFor({state:'visible'})
  assert.equal(await cards.first().locator('h3 a').getAttribute('href'),secondHref)
  assert.equal(await cards.count(),count)
  await tabTo(page,previous)
  await page.keyboard.press('Enter')
  await page.locator('#recommendations .rec-grid:focus').waitFor({state:'visible'})
  assert.equal(await cards.first().locator('h3 a').getAttribute('href'),firstHref)
  assert.equal(await cards.count(),24)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))

  if(required.length||excluded.length){
    const seen=new Set()
    for(let index=0;index<Math.ceil(total/24);index++){
      // The results must be complete and unique across page transitions.
      for(const href of await links()){
        assert.ok(!seen.has(href),'duplicate recommendation')
        seen.add(href)
      }
      if(index+1<Math.ceil(total/24)){
        await next.click()
        await page.locator('#recommendations .rec-grid').getByRole('article').first().waitFor({state:'visible'})
        await page.waitForFunction(start=>document.querySelector('#recommendations .rec-grid')?.getAttribute('aria-label')?.startsWith('맞춤 추천 '+start+'–'),25+index*24)
      }
    }
    assert.equal(seen.size,total)
    assert.ok(await next.isDisabled())
    for(const href of required)assert.ok(seen.has(href),'eligible synthetic record missing')
    for(const href of excluded)assert.ok(!seen.has(href),'explicit mismatch in recommendation')
  }

  await page.goto(base+'/')
  const compact=page.locator('.recommendations')
  await compact.waitFor({state:'visible'})
  assert.equal(await compact.locator('.rec-card').count(),3)
  assert.deepEqual(await compact.locator('.rec-card h3 a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href'))),top)
  assert.equal(await compact.getByRole('navigation',{name:'맞춤 추천 페이지'}).count(),0)
  return {total,renderedLimit:24,mobileWidth:390,returnFocus:true,top}
}
