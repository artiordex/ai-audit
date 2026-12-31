import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { waitForSessionTime } from './member-expiry-clock.mjs'

// client() supplies a disposable loopback account service, a fresh context
// with downloads disabled, and the same form flows used by the member suite.
// Smoke exercises loss of cookies only. It cannot prove the eight-hour TTL.
export async function verifyBrowserExpiry(client,{smoke=false,signal,shorten}={}){
  const minute=60_000, lifetime=480*minute
  const mode=smoke?'cookie-loss-smoke':shorten?'browser-expiry-boundary':'browser-8h'
  const started=performance.now(),wallStart=Date.now()
  const totals={checks:0,refreshes:0,probes:0,deniedProbes:0,writes:0,failedEdits:0,idleRequests:0,errors:0,pauses:0,resumes:0}
  let context,phase='setup',frozen=false
  function report(event){
    console.log(JSON.stringify({mode,event,phase,wallSeconds:Math.floor((Date.now()-wallStart)/1000),
      elapsedSeconds:Math.floor((performance.now()-started)/1000),...totals}))
  }
  function check(ok){
    signal?.throwIfAborted()
    totals.checks++
    assert.ok(ok&&totals.errors===0&&totals.idleRequests===0)
  }
  const stop=()=>{void context?.close().catch(()=>{})}
  try{
    signal?.throwIfAborted()
    const active=await client(390)
    const {page,go,auth,button}=active
    context=page.context()
    signal?.addEventListener('abort',stop,{once:true})
    signal?.throwIfAborted()
    const member='life_'+randomBytes(6).toString('hex')
    const guestPath='/benefits/training-account/',memberPath='/support/seoul-ir/'
    const day=offset=>new Date(Date.now()+9*3600_000+offset*86400_000).toISOString().slice(0,10)
    const initial=day(2),updated=day(3)
    const stage=tab=>tab.getByLabel('신청 상태 기록',{exact:true})
    const next=tab=>tab.getByLabel('다음 확인일',{exact:true})
    const bookmark=tab=>tab.getByRole('button',{name:'관심 저장',exact:true})
    const synced=tab=>tab.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
    const card=path=>page.locator('.find-open[href="'+path+'"]')
    await go(guestPath)
    const base=new URL(page.url()).origin
    check(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
    await active.guestHeader()
    await bookmark(page).click()
    const guest=await page.evaluate(()=>localStorage.getItem('kguard.web.v1'))
    check(!!guest)
    const guestIntact=async()=>check(await page.evaluate(raw=>localStorage.getItem('kguard.web.v1')===raw,guest))
    await go()
    await card(guestPath).waitFor()
    page.on('response',res=>{
      if(res.url()===base+'/member/check'&&res.status()===204)totals.probes++
      if(res.url()===base+'/member/check'&&res.status()===401)totals.deniedProbes++
      if(res.url()===base+'/member/desk')totals.writes++
    })
    async function action(path,run){
      const [reply]=await Promise.all([page.waitForResponse(r=>r.url()===base+'/member/'+path),run()])
      check(reply.status()===200&&reply.headers()['cache-control']?.includes('no-store'))
      return reply
    }
    async function save(run){
      await action('desk',run)
      await synced(page)
    }
    async function saved(date){
      await page.locator('.member-state.saved').waitFor()
      await card(memberPath).waitFor()
      check(await page.locator('.find-card').count()===1&&await card(guestPath).count()===0)
      check(await page.locator('.agenda-row[data-agenda-kind="followup"] time').getAttribute('datetime')===date)
      await guestIntact()
    }
    async function refresh(date){
      await action('session',()=>button('최신 기록 불러오기').click())
      await saved(date)
      totals.refreshes++
    }
    phase='register'
    const earliest=Date.now()
    await auth(member,true)
    const latest=Date.now()
    const until=async offset=>{
      await waitForSessionTime(latest+offset,signal)
      check(Date.now()-latest-offset<minute)
    }
    await go('/mypage/')
    const info=await action('sessions',()=>button('로그인 관리').click())
    const issuedExpiry=(await info.json()).expiresAt*1000
    check(issuedExpiry>=earliest+lifetime-1000&&issuedExpiry<=latest+lifetime)
    await page.keyboard.press('Escape')
    const expiresAt=shorten?await shorten():issuedExpiry
    if(shorten)check(expiresAt>Date.now()+minute&&expiresAt<issuedExpiry)
    await go(memberPath)
    await synced(page)
    await save(()=>bookmark(page).click())
    await save(()=>stage(page).selectOption('preparing'))
    await save(()=>next(page).fill(initial))
    await go()
    await saved(initial)

    // The background tab has one optimistic change rejected before it
    // reaches the server. It must never be replayed under a new identity.
    phase='unsaved-edit'
    const idle=await context.newPage()
    idle.setDefaultTimeout(10_000)
    idle.on('pageerror',()=>totals.errors++)
    idle.on('download',()=>totals.errors++)
    idle.on('request',req=>{
      if(frozen&&req.url().startsWith(base+'/member/'))totals.idleRequests++
      if(req.url()===base+'/member/desk')totals.failedEdits++
    })
    await idle.goto(base+memberPath)
    await synced(idle)
    check(await stage(idle).inputValue()==='preparing'&&await next(idle).inputValue()===initial)
    await idle.route(base+'/member/desk',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}),{times:1})
    await stage(idle).selectOption('applied')
    const retry=idle.getByRole('button',{name:'저장 다시 시도',exact:true})
    await retry.waitFor()
    await page.bringToFront()
    await refresh(initial)
    check(await stage(idle).inputValue()==='applied'&&await retry.isVisible()&&totals.failedEdits===1)
    const cdp=await context.newCDPSession(idle)
    // The headless shell can acknowledge a lifecycle change while leaving
    // both pages visible and running. Suspend only this tab's JavaScript,
    // require a real pause event, and leave browser and server clocks alone.
    phase='pause'
    await cdp.send('Debugger.enable')
    const paused=Promise.withResolvers()
    cdp.on('Debugger.paused',()=>{totals.pauses++;paused.resolve()})
    cdp.on('Debugger.resumed',()=>{totals.resumes++;if(frozen)totals.errors++})
    await cdp.send('Debugger.pause')
    const deadline=setTimeout(()=>paused.reject(Error('pause timeout')),10_000)
    try{await paused.promise}finally{clearTimeout(deadline)}
    check(totals.pauses===1&&totals.resumes===0)
    frozen=true
    phase='active'
    report('started')
    if(shorten){
      await waitForSessionTime(expiresAt-minute,signal)
    }else if(!smoke){
      for(let elapsed=15;elapsed<480;elapsed+=15){
        const probes=totals.probes
        await until(elapsed*minute)
        await refresh(initial)
        check(totals.probes>probes&&totals.writes===3)
        report('checkpoint')
      }
      await until(lifetime-minute)
    }
    phase='last-save'
    await go(memberPath)
    await synced(page)
    check(await stage(page).inputValue()==='preparing'&&await next(page).inputValue()===initial)
    await save(()=>next(page).fill(updated))
    await go()
    await saved(updated)
    check(totals.writes===4&&Date.now()<expiresAt)
    report('saved')

    phase='expiry'
    if(smoke)await context.clearCookies({name:/^kg_(?:member|session)$/})
    // Observe the transition, rather than accepting a session which had
    // already disappeared during the final minute.
    // A shortened DB session keeps its original browser cookie. Require the
    // ordinary server probe to observe its rejection without manual refresh.
    const timeout=smoke?12_000:Math.max(0,expiresAt-Date.now())+(shorten?180_000:15_000)
    await page.locator('.member-state.expired').waitFor({timeout})
    if(!smoke){
      check(Date.now()>=expiresAt)
      if(shorten)check(totals.deniedProbes>0)
      else await until(lifetime)
    }
    await active.guestHeader()
    await card(guestPath).waitFor()
    check(await card(memberPath).count()===0&&await page.locator('.agenda-row').count()===0)
    await guestIntact()
    phase='resume'
    check(totals.pauses===1&&totals.resumes===0)
    frozen=false
    await cdp.send('Debugger.resume')
    await cdp.send('Debugger.disable')
    check(totals.resumes===1)
    await idle.bringToFront()
    await idle.locator('.member-state.expired').waitFor()
    const empty=async()=>{
      check(await stage(idle).inputValue()==='watch'&&await next(idle).inputValue()==='')
      check(await bookmark(idle).getAttribute('aria-pressed')==='false'&&await retry.count()===0)
    }
    await empty()
    await bookmark(idle).click()
    await empty()
    await guestIntact()
    await page.bringToFront()
    await button('비회원으로 계속').click()
    await page.locator('.member-state.expired').waitFor({state:'hidden'})
    check(await card(guestPath).count()===1&&await card(memberPath).count()===0)

    phase='account-switch'
    await auth('other_'+randomBytes(6).toString('hex'),true)
    await synced(idle)
    await empty()
    await go()
    await page.locator('.member-state.saved').waitFor()
    check(await page.locator('.find-card').count()===0)
    await active.logout()
    await idle.locator('header.home-top').getByRole('button',{name:'로그인',exact:true}).waitFor()
    phase='restore'
    await auth(member)
    await saved(updated)
    await synced(idle)
    check(await stage(idle).inputValue()==='preparing'&&await next(idle).inputValue()===updated)
    check(await bookmark(idle).getAttribute('aria-pressed')==='true'&&await retry.count()===0)
    await refresh(updated)
    check(totals.writes===4&&totals.failedEdits===1)
    report('passed')
  }catch{
    report(signal?.aborted?'interrupted':'failed')
    throw Error('회원 브라우저 만료 검증 중단')
  }finally{
    signal?.removeEventListener('abort',stop)
    await context?.close().catch(()=>{})
  }
}
