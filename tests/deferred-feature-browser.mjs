import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// A service worker or deployment may leave a browser with an outdated asset
// name. Simulate one missing module per document, without external IO.
export async function verifyFeatureRecovery({page,go,auth,fit,button}){
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
  await go()
  await auth('parts_'+randomBytes(6).toString('hex'),true)
  const origin=new URL(page.url()).origin
  let blocked=''
  let intercepted=0
  let navigations=0
  page.on('request',req=>{if(req.isNavigationRequest()&&req.frame()===page.mainFrame())navigations++})
  const route=async request=>{
    const url=new URL(request.request().url())
    if(url.origin===origin&&blocked&&url.pathname.startsWith('/assets/'+blocked+'-')&&url.pathname.endsWith('.js')){
      intercepted++
      return request.abort('failed')
    }
    return request.fallback()
  }
  await page.route('**/assets/*',route)
  const cases=[
    {chunk:'DevicePlanSummary',path:'/support/seoul-ir/',loaded:page.getByRole('link',{name:'사업계획서 작성',exact:true})},
    {chunk:'WebPlans',path:'/plans/?notice=seoul-ir&v=1',loaded:page.getByLabel('연결 공고',{exact:true})},
    {chunk:'Mentor',path:'/mentor/',loaded:page.getByLabel('멘토에게 질문',{exact:true})},
    {chunk:'DevicePlanSummary',path:'/mypage/',loaded:page.locator('.my-page')},
    {chunk:'MyPage',path:'/mypage/',loaded:page.locator('.my-page')},
    {chunk:'SavedOverview',path:'/saved/',loaded:page.getByRole('group',{name:'기한별 일정'})},
  ]
  try {
    for(const {chunk,path,loaded} of cases){
      const before=navigations
      const failures=intercepted
      blocked=chunk
      await go(path)
      const notice=page.locator('.feature-unavailable[role="alert"]')
      try {await notice.waitFor()} catch {
        throw Error('부가 화면 오류 안내 누락 · '+chunk+' · 차단한 요청 '+(intercepted-failures)+'건')
      }
      // A modulepreload and the subsequent import may request the same URL.
      blocked=''
      await fit()
      assert.ok(intercepted>failures&&intercepted-failures<=3)
      assert.equal(navigations,before+1,'no automatic reload')
      assert.doesNotMatch(await notice.innerText(),/\/assets\/|http:|stack|TypeError/)
      await page.locator('header.home-top').getByRole('button',{name:'로그아웃',exact:true}).waitFor()
      if(chunk==='SavedOverview'){
        await page.locator('.find-open[href="/support/seoul-ir/"]').waitFor()
        await page.locator('.member-state.saved').waitFor()
      }
      if(path.startsWith('/support/')){
        await button('관심 저장').click()
        await page.locator('header').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
      }
      await Promise.all([page.waitForEvent('load'),button('페이지 새로고침').click()])
      await loaded.waitFor()
      assert.equal(navigations,before+2)
      assert.equal(page.url(),origin+path)
      assert.equal(await notice.count(),0)
      if(path.startsWith('/support/'))assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'true')
      if(path.startsWith('/plans/'))assert.equal(await loaded.inputValue(),'seoul-ir:1')
      await fit()
    }
  } finally {await page.unroute('**/assets/*',route)}
}
