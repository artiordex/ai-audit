import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {executablePath} from './chromium.mjs'

export async function verifySocialBrowser(base){
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  const browser=await chromium.launch({executablePath:await executablePath()})
  try{
    const context=await browser.newContext({locale:'ko-KR',acceptDownloads:false,viewport:{width:320,height:760}})
    let starts=0,failures=0,destination='/mypage/'
    await context.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!==base){failures++;return route.abort()}
      if(url.pathname==='/member/social/start'){
        starts++
        const request=route.request()
        const ref=request.headers().referer
        if(request.postDataJSON().path!==destination||ref&&ref!==base+'/')failures++
      }
      return route.continue()
    })
    const page=await context.newPage()
    page.setDefaultTimeout(6500)
    page.on('download',()=>failures++)
    page.on('pageerror',()=>failures++)
    const button=name=>page.getByRole('button',{name,exact:true})
    const top=name=>page.locator('header.home-top').getByRole('button',{name,exact:true})
    const profile=page.locator('.member-panel .member-details h3')
    const dialog=page.getByRole('dialog')
    const choose=async (name,action)=>{
      await top(action==='가입'?'회원가입':'로그인').click()
      await button(name+' 모의 '+action).click()
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    }
    const continueWith=async(name,action)=>{
      await choose(name,action)
      await button(action+' 계속').click()
      if(action==='가입')await button('나중에 설정').click()
      await top('로그아웃').waitFor()
      await page.locator('.member-state.saved').waitFor()
      assert.ok(page.url()===base+'/mypage/')
      assert.ok(await page.evaluate(()=>!document.cookie.includes('kg_demo')&&!document.cookie.includes('kg_session')&&!document.cookie.includes('kg_flow')))
    }
    await page.goto(base+'/mypage/')
    await choose('카카오','가입')
    await button('돌아가기').click()
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert.equal(starts,0)
    await choose('카카오','로그인')
    await button('로그인 계속').click()
    await dialog.getByRole('alert').waitFor()
    await page.keyboard.press('Escape')
    const accounts=new Set()
    for(const name of ['카카오','네이버','Google']){
      await continueWith(name,'가입')
      const first=await profile.textContent()
      assert.ok(first&&!accounts.has(first))
      accounts.add(first)
      await button('로그인 관리').click()
      await dialog.locator('dd').last().waitFor()
      assert.equal(await button('비밀번호 변경').count(),0)
      await button('확인').click()
      await dialog.waitFor({state:'hidden'})
      await top('로그아웃').click()
      await continueWith(name,'로그인')
      assert.ok(await profile.textContent()===first)
      await top('로그아웃').click()
      await top('회원가입').waitFor()
    }
    assert.equal(starts,7)
    for(const target of ['/plans/?notice=seoul-ir&v=1','/support/seoul-ir/?work=1&version=1&focus=documents','/search/?source=law','/sources/']){
      destination=target
      await page.goto(base+target+(target.includes('?')?'&':'?')+'tracking=synthetic')
      await choose('카카오','로그인')
      await button('로그인 계속').click()
      await top('로그아웃').waitFor()
      await page.waitForURL(base+target)
      assert.equal(page.url(),base+target)
      if(target==='/search/?source=law')assert.equal(await page.getByLabel('원문 출처',{exact:true}).inputValue(),'law')
      if(target==='/sources/')await page.getByRole('table',{name:'출처별 공개 자료'}).waitFor()
      await top('로그아웃').click()
      await top('회원가입').waitFor()
    }
    assert.equal(starts,11)
    assert.equal(failures,0)
  }finally{await browser.close()}
}
