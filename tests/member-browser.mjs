import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {executablePath} from './chromium.mjs'
import {verifyMemberFeatures} from './member-features.mjs'
import {verifyImpactReviewBrowser} from './impact-review-browser.mjs'
import {verifyReviewEditBrowser} from './review-edit-browser.mjs'
import {verifyNextWork} from './next-work-browser.mjs'
import {verifyMemberSession} from './member-session-browser.mjs'
import {verifyChangePreview} from './member-changes-browser.mjs'
import {verifyFeatureRecovery} from './deferred-feature-browser.mjs'
import {verifyKeyboardMember} from './keyboard-browser.mjs'
import {verifySessionManager} from './session-manager-browser.mjs'
import {verifyWriteReceipt} from './member-receipt-browser.mjs'
import {verifyPasswordChange} from './member-password-browser.mjs'
import {verifyPasswordPlans} from './password-plan-browser.mjs'
import {verifyIndividualMentor} from './individual-mentor-browser.mjs'
import {verifyBenefitReminders} from './benefit-reminder-member-browser.mjs'
import {verifyMemberLimits} from './member-limits-browser.mjs'
import {verifyRecordCleanup} from './member-cleanup-browser.mjs'
import {verifyCatalogUpdate} from './catalog-update-browser.mjs'

// Only synthetic identities on this test's loopback origin. No trace, credentials or record dumps.
export async function verifyMemberBrowser(base,only=[],expiry){
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  const errors=[]
  const browser=await chromium.launch({executablePath:await executablePath(),args:[
    '--disable-background-networking','--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ]})
  const one='one_'+randomBytes(6).toString('hex')
  const two='two_'+randomBytes(6).toString('hex')
  const password=randomBytes(18).toString('hex')
  async function client(width){
    const context=await browser.newContext({locale:'ko-KR',viewport:{width,height:880},acceptDownloads:false})
    await context.route('**/*',route=>{
      const request=route.request()
      const url=new URL(request.url())
      const referrer=request.headers().referer
      if(url.pathname.startsWith('/member/')&&referrer&&referrer!==base+'/')
        errors.push('member request carried a page path')
      if(url.origin===base&&!url.pathname.startsWith('/api/'))return route.continue()
      errors.push('unexpected request')
      return route.abort()
    })
    context.on('page',opened=>{
      opened.on('pageerror',()=>errors.push('page error'))
      opened.on('download',()=>errors.push('download'))
    })
    const page=await context.newPage()
    page.setDefaultTimeout(8000)
    const button=name=>page.getByRole('button',{name,exact:true})
    const headerButton=name=>page.locator('header.home-top').getByRole('button',{name,exact:true})
    async function fit(){
      await page.evaluate(()=>document.fonts.ready)
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow')
    }
    async function guestHeader(){
      await fit()
      for(const name of ['로그인','회원가입']){
        const control=headerButton(name)
        await control.waitFor()
        const box=await control.boundingBox()
        assert.ok(box&&box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=880,'account control outside viewport')
        assert.equal(await page.locator('main').getByRole('button',{name,exact:true}).count(),0)
      }
      assert.equal(await headerButton('로그아웃').count(),0)
    }
    async function go(path='/saved/'){
      const response=await page.goto(base+path)
      assert.equal(response.status(),200)
      assert.ok(response.headers()['content-security-policy'].includes("connect-src 'self'"))
      await page.waitForSelector('main h1')
    }
    async function cancelAuth(name){
      const currentUrl=page.url()
      await headerButton(name).click()
      const dialog=page.getByRole('dialog',{name,exact:true})
      await dialog.waitFor()
      await fit()
      assert.ok(await dialog.getByLabel('아이디',{exact:true}).evaluate(el=>el===document.activeElement))
      if(name==='로그인')await page.keyboard.press('Escape')
      else await dialog.getByRole('button',{name:'취소',exact:true}).click()
      await dialog.waitFor({state:'hidden'})
      assert.ok(await headerButton(name).evaluate(el=>el===document.activeElement),'focus returns to account button')
      assert.equal(page.url(),currentUrl)
      await guestHeader()
    }
    async function auth(username,signup=false,configure,credential=password){
      const currentUrl=page.url()
      await headerButton(signup?'회원가입':'로그인').click()
      const dialog=page.getByRole('dialog',{name:signup?'회원가입':'로그인',exact:true})
      await dialog.waitFor()
      await fit()
      await dialog.getByLabel('아이디',{exact:true}).fill(username)
      await dialog.getByLabel('비밀번호',{exact:true}).fill(credential)
      if(signup)await dialog.getByLabel('가상 기업',{exact:true}).selectOption('early')
      const pending=page.waitForResponse(r=>r.url().endsWith(signup?'/member/register':'/member/login'))
      await dialog.getByRole('button',{name:signup?'가입하기':'로그인',exact:true}).click()
      const reply=await pending
      assert.ok(reply.ok(),'account form status '+reply.status())
      await dialog.waitFor({state:'hidden'})
      if(signup){
        const setup=page.getByRole('dialog',{name:'맞춤 설정'})
        await setup.waitFor()
        await fit()
        assert.ok(await button('다음').isDisabled())
        if(configure)await configure(setup)
        else await button('나중에 설정').click()
        await setup.waitFor({state:'hidden'})
      }
      await headerButton('로그아웃').waitFor()
      assert.equal(page.url(),currentUrl)
      assert.equal(await headerButton('로그인').count(),0)
      assert.equal(await headerButton('회원가입').count(),0)
      if(new URL(currentUrl).pathname==='/saved/')await page.locator('.member-state.saved').waitFor()
      assert.equal(await page.getByLabel('기업 전환').count(),0)
      assert.equal(await page.locator('.desk-backup').count(),0)
      assert.equal(await page.evaluate(()=>document.cookie.includes('kg_session=')),false)
      await fit()
    }
    async function logout(){
      const currentUrl=page.url()
      await headerButton('로그아웃').click()
      await guestHeader()
      assert.equal(page.url(),currentUrl)
    }
    return {page,button,fit,go,auth,logout,guestHeader,cancelAuth,password}
  }
  async function accounts(){
    const first=await client(320)
    const {page,button,go,auth,fit}=first
    for(const path of ['/','/support/','/benefits/','/policy/','/laws/','/mentor/','/search/','/saved/','/mypage/']){
      await go(path)
      await first.guestHeader()
    }
    await go('/support/seoul-ir/')
    await first.guestHeader()
    await first.cancelAuth('로그인')
    await first.cancelAuth('회원가입')
    await button('관심 저장').click()
    await page.getByLabel('신청 상태 기록',{exact:true}).selectOption('preparing')
    await page.locator('.checklist input').first().check()
    const guestRecord=await page.evaluate(()=>localStorage.getItem('kguard.web.v1'))
    assert.ok(guestRecord)
    await auth(one,true)
    await page.getByRole('link',{name:'마이페이지',exact:true}).click()
    await page.locator('.my-page').waitFor()
    assert.equal(new URL(page.url()).pathname,'/mypage/')
    await page.locator('.member-state.saved').waitFor()
    await button('맞춤 설정 시작').waitFor()
    await fit()
    await button('비회원 기록 복사').click()
    await button('복사하기').click()
    await page.locator('.my-activity .my-row').first().waitFor()
    await page.locator('.member-state.saved').waitFor()
    assert.equal(await button('비회원 기록 복사').count(),0)
    await button('맞춤 설정 시작').click()
    await page.getByText('초기창업기업',{exact:true}).click()
    await button('다음').click()
    await button('해외 진출').click()
    await page.getByLabel('소재지',{exact:true}).selectOption('서울')
    await fit()
    await button('맞춤 설정 저장').click()
    await page.locator('.member-state.saved').waitFor()
    await page.locator('.rec-card').first().waitFor()
    await fit()
    await go()
    await fit()
    await page.locator('.saved-resume').click()
    await page.locator('.read-work:focus').waitFor()
    assert.ok(await page.locator('.checklist input').first().isChecked())
    await page.getByLabel('신청 상태 기록',{exact:true}).selectOption('awarded')
    await page.getByLabel('비용 집행 기한',{exact:true}).fill('2027-01-14')
    await page.getByLabel('협약·보고 기한',{exact:true}).fill('2027-01-10')
    await page.locator('.home-tools a').click()
    await page.locator('.member-state.saved').waitFor()
    assert.equal(await page.locator('.agenda-row').count(),2)
    await page.reload()
    await page.locator('.member-state.saved').waitFor()
    assert.equal(await page.locator('.agenda-row').count(),2)
    assert.ok(await page.evaluate(raw=>localStorage.getItem('kguard.web.v1')===raw,guestRecord))
    const second=await client(1366)
    await second.go('/')
    await second.guestHeader()
    await second.cancelAuth('로그인')
    // A failed sign-in is local to the dialog and leaves the original page usable.
    await second.page.route(base+'/member/login',r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}),{times:1})
    await second.button('로그인').click()
    const login=second.page.getByRole('dialog',{name:'로그인'})
    await login.getByLabel('아이디',{exact:true}).fill(one)
    await login.getByLabel('비밀번호',{exact:true}).fill(password)
    await login.getByRole('button',{name:'로그인',exact:true}).click()
    await login.getByRole('alert').waitFor()
    assert.ok(await login.getByLabel('비밀번호',{exact:true}).evaluate(el=>!el.value))
    await second.page.keyboard.press('Escape')
    await login.waitFor({state:'hidden'})
    assert.equal(await second.page.getByRole('alert').count(),0)
    await second.auth(one)
    await second.page.locator('.rec-summary').filter({hasText:'초기창업기업 · 해외 진출'}).waitFor()
    assert.ok(await second.page.locator('.rec-card').count()<=3)
    await second.fit()
    await second.go()
    await second.page.locator('.member-state.saved').waitFor()
    assert.equal(await second.page.locator('.agenda-row').count(),2)
    // Second browser has an older revision. Its update must not replace the first browser's work.
    await page.locator('.find-meta button').click()
    await page.locator('.member-state.saved').waitFor()
    await second.page.locator('.find-meta button').click()
    await second.page.locator('.member-state.conflict').waitFor()
    await second.page.locator('header.home-top').getByRole('button',{name:'로그아웃'}).click()
    await second.page.getByRole('dialog',{name:'로그아웃'}).getByRole('button',{name:'취소'}).click()
    await second.page.locator('.member-state.conflict').waitFor()
    await second.button('최신 기록 불러오기').click()
    await second.button('불러오기').click()
    await second.page.locator('.member-state.saved').waitFor()
    assert.equal(await second.page.locator('.find-meta button').getAttribute('aria-pressed'),'false')
    // A connection problem must leave the optimistic change retryable, never written to guest storage.
    await second.page.route(base+'/member/desk',r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}),{times:1})
    await second.page.locator('.find-meta button').click()
    await second.page.locator('.member-state.error').waitFor()
    assert.ok(await second.page.evaluate(()=>localStorage.getItem('kguard.web.v1')===null))
    await second.button('저장 다시 시도').click()
    await second.page.locator('.member-state.saved').waitFor()
    await second.page.reload()
    await second.page.locator('.member-state.saved').waitFor()
    assert.equal(await second.page.locator('.find-meta button').getAttribute('aria-pressed'),'true')
    await second.page.getByLabel('정책 검색').fill('4YFN')
    await second.button('검색하기').click()
    await second.page.locator('.home-title h2:focus').waitFor()
    await second.logout()
    assert.equal(await second.page.getByLabel('정책 검색').inputValue(),'')
    assert.equal(await second.page.locator('.find-card').count(),0)
    await second.auth(two,true,async setup=>{
      await setup.getByText('일반 개인',{exact:true}).click()
      await second.button('다음').click()
      assert.equal(await setup.getByLabel('기업 유형').count(),0)
      await second.button('교육·멘토링').click()
      await second.button('취업·훈련').click()
      await second.button('주거·생활').click()
      await second.button('맞춤 설정 저장').click()
    })
    assert.equal(await second.page.getByLabel('정책 검색').inputValue(),'')
    assert.equal(await second.page.locator('.find-card').count(),0)
    await second.go('/mypage/')
    await second.page.locator('.rec-summary').filter({hasText:'일반 개인 · 교육·멘토링, 취업·훈련, 주거·생활'}).waitFor()
    await second.button('조건 변경').click()
    await second.page.getByRole('radio',{name:'일반 개인',checked:true}).waitFor()
    await second.button('다음').click()
    for(const name of ['취업·훈련','주거·생활'])
      assert.equal(await second.button(name).getAttribute('aria-pressed'),'true')
    await second.page.keyboard.press('Escape')
    await second.go('/')
    await second.page.locator('.home-hero h1').filter({hasText:'나에게 맞는'}).waitFor()
    await second.button('국민내일배움카드').click()
    await second.page.locator('.find-open[href="/benefits/training-account/"]').click()
    await second.page.locator('.read-personal-note a').filter({hasText:'내 보관함'}).waitFor()
    await second.button('관심 저장').click()
    await second.page.getByText('내 기록 동기화됨',{exact:true}).waitFor()
    await second.go()
    assert.equal(await second.page.locator('.find-card').getAttribute('data-kind'),'benefit')
    await second.go('/benefits/training-account/')
    await second.logout()
    await second.auth(one)
    await second.go('/mypage/')
    await second.page.locator('.rec-summary').filter({hasText:'초기창업기업 · 해외 진출'}).waitFor()
    await second.go()
    await second.page.locator('.member-state.saved').waitFor()
    assert.equal(await second.page.locator('.find-card').getAttribute('data-kind'),'support')
    assert.equal(await second.page.locator('.agenda-row').count(),2)
    const tab=await page.context().newPage()
    await tab.goto(base+'/saved/')
    await tab.locator('.member-state.saved').waitFor()
    await first.logout()
    await tab.locator('header.home-top').getByRole('button',{name:'로그인',exact:true}).waitFor()
    await tab.locator('header.home-top').getByRole('button',{name:'회원가입',exact:true}).waitFor()
    assert.equal(await page.locator('.agenda-row[data-agenda-kind="agreement"]').count(),0)
    assert.equal(await page.locator('.find-card').count(),1)
    assert.ok(await page.evaluate(raw=>localStorage.getItem('kguard.web.v1')===raw,guestRecord))
    assert.equal(await page.evaluate(()=>document.cookie.includes('kg_member=')),false)
    await auth('copy_'+randomBytes(6).toString('hex'),true,async setup=>{
      const copy=setup.getByRole('checkbox',{name:/비회원 기록도 복사/})
      assert.equal(await copy.isChecked(),false)
      await copy.check()
      await setup.getByText('소상공인',{exact:true}).click()
      await button('다음').click()
      await button('맞춤 설정 저장').click()
    })
    assert.equal(await page.locator('.find-card').count(),1)
    await go('/mypage/')
    await page.locator('.rec-summary').filter({hasText:'소상공인'}).waitFor()
    assert.ok(await page.evaluate(raw=>localStorage.getItem('kguard.web.v1')===raw,guestRecord))
  }
  async function nextWork(){
    for(const member of [false,true]){
      const fresh=await client(390)
      await fresh.go()
      if(member)await fresh.auth('work_'+randomBytes(6).toString('hex'),true)
      await verifyNextWork(fresh.page)
    }
  }
  const checks={
    accounts,
    individual:async()=>{
      const fresh=await client(390)
      await fresh.go('/mypage/')
      await fresh.auth('guide_'+randomBytes(5).toString('hex'),true)
      await verifyIndividualMentor(fresh.page)
    },
    keyboard:async()=>{
      for(const width of [390,1280]){
        const member=await client(width)
        await member.go()
        await member.auth('keyboard_'+randomBytes(5).toString('hex'),true)
        await verifyKeyboardMember(member.page)
      }
    },
    manager:async()=>verifySessionManager(client),
    password:async()=>verifyPasswordChange(client),
    'password-plans':async()=>verifyPasswordPlans(client),
    benefit:async()=>verifyBenefitReminders(client),
    recovery:async()=>verifyFeatureRecovery(await client(320)),
    session:async()=>verifyMemberSession(await client(360)),
    changes:async()=>verifyChangePreview(await client(320)),
    limits:async()=>verifyMemberLimits(client),
    catalog:async()=>verifyCatalogUpdate(client),
    cleanup:async()=>{
      try{await verifyRecordCleanup(client)}
      catch(error){
        const line=error.stack?.match(/member-cleanup-browser\.mjs:(\d+):\d+/)?.[1]
        throw Error('신청 기록 정리 검증 실패 · '+error.name+(line?' · line '+line:''))
      }
    },
    receipt:async()=>verifyWriteReceipt(await client(320)),
    plans:async()=>verifyMemberFeatures(await client(390)),
    reviews:async()=>verifyImpactReviewBrowser(await client(390)),
    'review-edit':async()=>verifyReviewEditBrowser(await client(390)),
    work:nextWork,
  }
  try{
    if(expiry){
      const {verifyBrowserExpiry}=await import('./member-browser-expiry.mjs')
      await verifyBrowserExpiry(client,expiry)
      assert.deepEqual(errors,[])
      return
    }
    for(const key of only.length?only:Object.keys(checks)){
      assert.ok(Object.hasOwn(checks,key),'알 수 없는 회원 웹 시험')
      await checks[key]()
      console.log('회원 웹 검증 통과 · '+key)
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
