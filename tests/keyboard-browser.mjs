import assert from 'node:assert/strict'

async function active(locator) {
  return await locator.count()===1&&locator.evaluate(element=>element===document.activeElement)
}

export async function tabTo(page,locator,limit=150) {
  for(let attempt=0;attempt<limit;attempt++) {
    if(await active(locator))return
    await page.keyboard.press('Tab')
  }
  throw new Error('Keyboard target was not reachable in reading order')
}

async function press(page,locator,key='Enter') {
  await tabTo(page,locator)
  await page.keyboard.press(key)
}

async function visibleFocus(page) {
  assert.ok(await page.evaluate(()=>{
    const element=document.activeElement
    if(!(element instanceof HTMLElement)||element===document.body)return false
    const box=element.getBoundingClientRect()
    const indicator=element.matches('input[type="search"]')?element.closest('form'):element
    const style=indicator&&getComputedStyle(indicator)
    const outline=style&&style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>=2
    return box.bottom>0&&box.top<innerHeight&&box.right>0&&box.left<innerWidth&&outline
  }))
}

async function enterSearch(page,value) {
  const input=page.getByRole('searchbox',{name:'정책 검색'})
  await tabTo(page,input)
  await page.keyboard.press('Control+A')
  await page.keyboard.insertText(value)
  await page.keyboard.press('Enter')
  await page.locator('.home-title h2:focus').waitFor({state:'visible'})
  await visibleFocus(page)
}

async function skipMain(page) {
  const skip=page.getByRole('link',{name:'본문 바로가기',exact:true})
  await page.keyboard.press('Tab')
  assert.ok(await active(skip))
  await visibleFocus(page)
  await page.keyboard.press('Enter')
  await page.locator('main#main-content:focus').waitFor({state:'visible'})
}

export async function verifyKeyboardGuest(page,base,viewport) {
  await page.setViewportSize(viewport)
  await page.goto(base+'/search/')
  await page.getByRole('searchbox',{name:'정책 검색'}).waitFor()
  await skipMain(page)
  await page.keyboard.press('Tab')
  assert.ok(await active(page.getByRole('searchbox',{name:'정책 검색'})))
  await visibleFocus(page)
  await enterSearch(page,'청년창업 신촌')
  const region=page.getByLabel('지역 선택',{exact:true})
  await press(page,region,'ArrowDown')
  assert.equal(await region.inputValue(),'서울')
  assert.ok(await active(region))
  const mode=page.getByLabel('지역 검색 기준',{exact:true})
  await press(page,mode,'ArrowDown')
  assert.equal(await mode.inputValue(),'condition')
  await page.locator('.search-empty').waitFor({state:'visible'})
  assert.ok(await active(mode))
  await visibleFocus(page)
  await press(page,page.getByRole('button',{name:/지역 언급도 포함/}))
  await page.locator('.home-title h2:focus').waitFor({state:'visible'})
  const card=page.locator('.find-card').filter({has:page.locator('.find-open[href="/support/sinchon-youth-store/"]')})
  assert.equal(await card.count(),1)
  await press(page,card.locator('.find-meta button'),'Space')
  assert.equal(await card.locator('.find-meta button').getAttribute('aria-pressed'),'true')
  await press(page,card.locator('.find-open'))
  await page.waitForURL(base+'/support/sinchon-youth-store/')
  await page.locator('main h1').waitFor({state:'visible'})
  await page.goBack()
  await card.waitFor({state:'visible'})
  assert.equal(await region.inputValue(),'서울')
  assert.equal(await mode.inputValue(),'mention')
  await page.locator('.find-open[href="/support/sinchon-youth-store/"]:focus').waitFor({state:'visible'})
  assert.ok(await active(card.locator('.find-open')))
  const detailReturnFocus=true

  await enterSearch(page,'합성미수록 청년월세')
  await page.locator('.search-empty').waitFor({state:'visible'})
  const reset=page.locator('.search-empty-actions button')
  await press(page,reset)
  await page.locator('input[aria-label="정책 검색"]:focus').waitFor({state:'visible'})
  assert.equal(await page.getByRole('searchbox',{name:'정책 검색'}).inputValue(),'')

  await press(page,page.getByRole('link',{name:'내 보관함',exact:true}))
  await page.waitForURL(base+'/saved/')
  await card.waitFor({state:'visible'})
  await press(page,card.locator('.find-meta button'),'Space')
  await page.locator('.home-title h2:focus').waitFor({state:'visible'})
  assert.equal(await page.locator('.find-card').count(),0)
  await visibleFocus(page)

  await press(page,page.getByRole('button',{name:'이용 안내',exact:true}))
  const dialog=page.getByRole('dialog',{name:'Kguard 이용 안내'})
  await dialog.waitFor({state:'visible'})
  assert.ok(await dialog.evaluate(element=>element.contains(document.activeElement)))
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert.ok(await active(page.getByRole('button',{name:'이용 안내',exact:true})))
  await visibleFocus(page)

  await page.goto(base+'/mypage/')
  await page.locator('main h1').waitFor({state:'visible'})
  await skipMain(page)
  await press(page,page.locator('main').getByRole('link',{name:'내 보관함',exact:true}))
  await page.waitForURL(base+'/saved/')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  return {viewport:viewport.width,detailReturnFocus}
}

// The caller provides a verified synthetic signed-in session; this helper
// makes no account changes and dismisses its preference dialog without saving.
export async function verifyKeyboardMember(page) {
  const base=new URL(page.url()).origin
  await page.goto(base+'/mypage/')
  await page.locator('.my-page').waitFor({state:'visible'})
  await skipMain(page)
  const edit=page.locator('main').getByRole('button',{name:/조건 변경|맞춤 설정 시작/}).first()
  await press(page,edit)
  const dialog=page.getByRole('dialog',{name:'맞춤 설정'})
  await dialog.waitFor({state:'visible'})
  assert.ok(await dialog.evaluate(element=>element.contains(document.activeElement)))
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert.ok(await active(edit))
  await press(page,page.locator('.my-links').getByRole('link',{name:'내 보관함',exact:true}))
  await page.waitForURL(base+'/saved/')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
}
