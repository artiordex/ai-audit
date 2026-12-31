import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'

// Use the isolated member fixture only. Browser failures are described by
// phase so neither form fields nor session headers enter the test report.
export async function verifyPasswordChange(client){
  const owner=await client(320)
  const other=await client(1280)
  const {page,button,password}=owner
  const username='rotate_'+randomBytes(6).toString('hex')
  const credential=()=>randomBytes(12).toString('hex')
  const replacement='🗓'.repeat(104)+credential()
  const final=credential()
  const wrong=credential()
  const dialog=page.getByRole('dialog',{name:'비밀번호 변경',exact:true})
  const current=dialog.getByLabel('현재 비밀번호',{exact:true})
  const next=dialog.getByLabel('새 비밀번호',{exact:true})
  const confirmation=dialog.getByLabel('새 비밀번호 확인',{exact:true})
  const submit=dialog.getByRole('button',{name:'변경하고 모두 로그아웃',exact:true})
  const change=button('비밀번호 변경')
  let phase='setup',writes=0,invalid=0
  async function open(){
    await button('로그인 관리').click()
    await change.click()
    await current.waitFor()
    assert.ok(await current.evaluate(el=>el===document.activeElement))
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await owner.fit()
  }
  async function fill(old,value,repeat=value){
    await current.fill(old)
    await next.fill(value)
    await confirmation.fill(repeat)
  }
  async function failure(text){
    await submit.click()
    await dialog.getByRole('alert').filter({hasText:text}).waitFor()
    assert.ok(await dialog.locator('input').evaluateAll(controls=>controls.every(input=>!input.value)))
    assert.ok(await current.evaluate(el=>el===document.activeElement))
    await owner.fit()
  }
  try{
    await owner.go('/support/seoul-ir/')
    const origin=new URL(page.url()).origin
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
    const endpoint=origin+'/member/password'
    page.on('request',request=>{
      if(request.url()!==endpoint)return
      writes++
      const data=request.postDataJSON()
      if(request.method()!=='POST'||Object.keys(data).sort().join(',')!=='currentPassword,newPassword,workspaceId')invalid++
    })
    await owner.auth(username,true)
    await button('관심 저장').click()
    await page.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
    await owner.go('/mypage/')
    await other.page.clock.install()
    await other.go()
    await other.auth(username)
    await other.page.locator('.find-card').waitFor()
    phase='cancel'
    await open()
    await fill(password,replacement)
    await dialog.getByRole('button',{name:'취소',exact:true}).click()
    await change.waitFor()
    assert.ok(await change.evaluate(el=>el===document.activeElement))
    await change.click()
    assert.ok(await dialog.locator('input').evaluateAll(fields=>fields.length===3&&fields.every(input=>!input.value)))
    phase='local checks'
    await fill(password,password)
    await failure('다른 새 비밀번호')
    await fill(password,replacement,wrong)
    await failure('확인 값')
    await fill(password,replacement+'가')
    await failure('12~128')
    assert.equal(writes,0)
    phase='reauthentication'
    await fill(wrong,replacement)
    await failure('현재 비밀번호를 확인')
    assert.equal(writes,1)
    await page.route(endpoint,route=>route.fulfill({status:429,contentType:'application/json',body:'{}'}),{times:1})
    await fill(password,replacement)
    await failure('요청이 많습니다')
    assert.equal(writes,2)
    phase='replace once'
    await fill(password,replacement)
    const saved=page.waitForResponse(res=>res.url()===endpoint&&res.status()===204)
    await dialog.locator('form').evaluate(form=>{form.requestSubmit();form.requestSubmit()})
    await saved
    await owner.guestHeader()
    await page.getByRole('status').filter({hasText:'모든 로그인을 종료했습니다'}).waitFor()
    assert.equal(writes,3)
    assert.equal(await page.locator('.my-page').count(),0)
    phase='other session'
    await other.page.bringToFront()
    const ended=other.page.waitForResponse(res=>res.url()===origin+'/member/check'&&res.status()===401)
    await other.page.clock.fastForward(160000)
    await ended
    await other.page.locator('.member-state.expired').waitFor()
    assert.equal(await other.page.locator('.find-card').count(),0)
    phase='restore saved record'
    await page.bringToFront()
    await owner.auth(username,false,undefined,replacement)
    await owner.go()
    assert.equal(await page.locator('.find-card').count(),1)
    await owner.go('/mypage/')
    phase='lost acknowledgement'
    await open()
    await page.route(endpoint,async route=>{
      const reply=await route.fetch()
      if(reply.status()!==204)invalid++
      await reply.dispose()
      await route.fulfill({status:503,body:'{}',contentType:'application/json'})
    },{times:1})
    await fill(replacement,final)
    await submit.click()
    await owner.guestHeader()
    await page.getByRole('status').filter({hasText:'변경 결과를 확인할 수 없어'}).waitFor()
    assert.equal(writes,4)
    await owner.auth(username,false,undefined,final)
    assert.equal(invalid,0)
    phase='private data handling'
    assert.ok(await page.evaluate(values=>{
      const data=[JSON.stringify(history.state),location.href,document.body.innerText,
        ...[sessionStorage,localStorage].flatMap(storage=>Object.keys(storage).map(k=>storage.getItem(k)??''))]
      return values.every(value=>data.every(text=>!String(text).includes(value)))
    },[password,replacement,wrong,final]))
    await owner.logout()
  }catch{
    throw new Error('비밀번호 변경 브라우저 검증 실패 · '+phase+' · 요청 '+writes+'회')
  }
}
