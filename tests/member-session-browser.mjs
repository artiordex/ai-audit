import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'

// Sessions are created exclusively by the isolated browser fixture. A second
// page without optional broadcast/cookie events exercises focus revalidation.
export async function verifyMemberSession({page,button,go,auth,logout,guestHeader}){
  const context=page.context()
  const first='idle_'+randomBytes(6).toString('hex')
  const other='next_'+randomBytes(6).toString('hex')
  const guestUntouched=async()=>assert.ok(await page.evaluate(()=>localStorage.getItem('kguard.web.v1')===null))
  const synced=target=>target.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  const expire=()=>page.locator('.member-state.expired').waitFor()
  await go('/support/seoul-ir/')
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  await auth(first,true)
  await button('관심 저장').click()
  await synced(page)
  await guestUntouched()
  await context.clearCookies({name:/^kg_(member|session)$/})
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await expire()
  await guestHeader()
  await button('관심 저장').click()
  assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'false')
  await guestUntouched()
  await button('비회원으로 계속').click()
  await page.locator('.member-state.expired').waitFor({state:'hidden'})
  await auth(first)
  assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'true')
  await go('/saved/')
  await synced(page)

  const tab=await context.newPage()
  tab.setDefaultTimeout(8000)
  await tab.addInitScript(()=>{
    Object.defineProperty(window,'BroadcastChannel',{value:undefined})
    Object.defineProperty(window,'cookieStore',{value:undefined})
  })
  await tab.goto(base+'/support/seoul-ir/')
  await synced(tab)
  const bookmark=tab.getByRole('button',{name:'관심 저장',exact:true})
  assert.equal(await bookmark.getAttribute('aria-pressed'),'true')
  let release,arrived
  const pending=new Promise(resolve=>release=resolve)
  const intercepted=new Promise(resolve=>arrived=resolve)
  await tab.route(base+'/member/desk',async route=>{
    arrived()
    await pending
    await route.fulfill({status:401,contentType:'application/json',body:'{}'})
  },{times:1})
  try{
    await bookmark.click()
    await tab.locator('header.home-top').getByText('내 기록 저장 중',{exact:true}).waitFor({state:'attached'})
    await intercepted
    await logout()
    await auth(other,true)
    const stale=tab.waitForResponse(r=>r.url()===base+'/member/desk'&&r.status()===401)
    release()
    await stale
    await tab.evaluate(()=>window.dispatchEvent(new Event('focus')))
    await synced(tab)
    assert.equal(await bookmark.getAttribute('aria-pressed'),'false')
    await page.reload()
    await synced(page)
    assert.equal(await page.locator('.find-card').count(),0)
    await guestUntouched()
  }finally{
    release()
    await tab.close()
  }
  await logout()
  await auth(first)
  assert.equal(await page.locator('.find-card').count(),1)
  // A server-side expiry while the UI marker is still present must hide the
  // stale desk and leave guest storage untouched.
  await context.clearCookies({name:'kg_session'})
  await button('최신 기록 불러오기').click()
  await expire()
  assert.equal(await page.locator('.find-card').count(),0)
  assert.ok(await page.evaluate(()=>!document.cookie.includes('kg_member=')))
  await guestUntouched()
  await auth(first)
  assert.equal(await page.locator('.find-card').count(),1)
}
