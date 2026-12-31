import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// An isolated member's saved plans and points stay in this browser. A pending
// edit in another tab is hidden when the authenticated session is terminated.
export async function verifyPasswordPlans(client){
  const {page,go,auth,guestHeader,password}=await client(390)
  const username='pwplan_'+randomBytes(5).toString('hex')
  const changed='changed_'+randomBytes(16).toString('hex')
  const marker='synthetic-plan-'+randomBytes(8).toString('hex')
  const values={checkpoint:marker+'-point',prior:marker+'-prior',current:marker+'-current',pending:marker+'-pending'}
  const planPath='/plans/?notice=seoul-ir&v=1'
  const context=page.context()
  let transmitted=false
  context.on('request',request=>{
    if([request.url(),request.postData()].some(value=>value?.includes(marker)))transmitted=true
  })
  const title=target=>target.locator('[data-answer="title"]')
  const source=target=>target.locator('.web-source-checks [data-plan-check="0"]')
  const recovery=target=>target.getByRole('region',{name:'초안 저장 및 복원',exact:true})
  const saved=target=>target.getByText('이 기기에 자동 저장됨',{exact:true}).waitFor()
  const point=target=>recovery(target).getByRole('button',{name:/^복원 지점 \d+ 비교$/})
  const prior=target=>recovery(target).getByRole('button',{name:'복원·재작성 직전 초안 비교',exact:true})
  const action=(target,name)=>recovery(target).getByRole('button',{name,exact:true})
  async function put(target,value){
    await title(target).fill(value)
    await saved(target)
  }
  async function restore(target){
    await action(target,'이 시점으로 되돌리기').click()
    await action(target,'되돌리기 확인').click()
    await recovery(target).getByText('선택한 시점으로 되돌렸습니다.',{exact:true}).waitFor()
  }
  async function compare(target,selection,storedValue,currentValue){
    await selection.click()
    const change=recovery(target).locator('[data-plan-change="title"][data-change-type="changed"]')
    await change.waitFor()
    await change.locator('summary').click()
    assert.ok(await change.locator('.recovery-values').evaluate((el,expected)=>
      expected.every(value=>el.textContent.includes(value)),[storedValue,currentValue]),'saved comparison differs')
  }
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
  await go(planPath)
  await auth(username,true)
  for(const option of ['grant','idea','outline'])await page.locator('input[type=radio][value="'+option+'"]').check()
  await page.getByRole('button',{name:'맞춤 작성 시작',exact:true}).click()
  await put(page,values.checkpoint)
  await source(page).check()
  await saved(page)
  await action(page,'복원 지점 저장').click()
  await recovery(page).getByText('복원 지점을 저장했습니다.',{exact:true}).waitFor()
  await put(page,values.prior)
  await source(page).uncheck()
  await saved(page)
  await point(page).click()
  await restore(page)
  assert.ok(await title(page).inputValue()===values.checkpoint)
  assert.ok(await source(page).isChecked())
  await put(page,values.current)
  await prior(page).waitFor()

  const tab=await context.newPage()
  tab.setDefaultTimeout(8000)
  try{
    await tab.goto(page.url())
    assert.ok(await title(tab).inputValue()===values.current)
    assert.equal(await recovery(tab).locator('[data-point-id]').count(),2)
    // Simulate one tab with a full device store while the account settings
    // are opened in another tab of the same browser.
    await tab.evaluate(()=>{
      const write=Storage.prototype.setItem
      Storage.prototype.setItem=function(key,value){
        if(key.startsWith('kguard.web.plans.v1.'))throw new DOMException('Synthetic quota','QuotaExceededError')
        return write.call(this,key,value)
      }
      window.addEventListener('synthetic-password-plan-restore',()=>{Storage.prototype.setItem=write},{once:true})
    })
    await title(tab).fill(values.pending)
    await tab.getByRole('alert').filter({hasText:'저장 공간을 사용할 수 없거나 용량이 부족합니다'}).waitFor()
    assert.ok(await title(tab).inputValue()===values.pending)

    await go('/mypage/')
    const device=page.getByRole('region',{name:'현재 기기 사업계획서',exact:true})
    await device.locator('[data-plan-device-state="draft"]').waitFor()
    await page.getByRole('button',{name:'로그인 관리',exact:true}).click()
    const manager=page.getByRole('dialog',{name:'로그인 관리',exact:true})
    await manager.getByRole('button',{name:'비밀번호 변경',exact:true}).click()
    const form=page.getByRole('dialog',{name:'비밀번호 변경',exact:true})
    await form.getByLabel('현재 비밀번호',{exact:true}).fill(password)
    await form.getByLabel('새 비밀번호',{exact:true}).fill(changed)
    await form.getByLabel('새 비밀번호 확인',{exact:true}).fill(changed)
    const reply=page.waitForResponse(response=>response.url().endsWith('/member/password'))
    await form.getByRole('button',{name:'변경하고 모두 로그아웃',exact:true}).click()
    assert.equal((await reply).status(),204)
    await guestHeader()
    await device.waitFor({state:'detached'})
    await tab.locator('.member-gate').waitFor()
    assert.equal(await title(tab).count(),0)
    assert.equal(await recovery(tab).count(),0)
    assert.ok(!await tab.locator('main').evaluate((el,value)=>el.textContent.includes(value),marker))

    await tab.evaluate(()=>window.dispatchEvent(new Event('synthetic-password-plan-restore')))
    await auth(username,false,undefined,changed)
    const summary=device.locator('[data-plan-device-state="draft"][data-plan-device-edition="1"]')
    await summary.waitFor()
    assert.match(await summary.locator('.device-plan-meta').textContent(),/복원 기록 2개/)
    assert.ok(!await device.evaluate((el,value)=>el.textContent.includes(value),marker))
    await summary.getByRole('link',{name:'초안 이어 작성',exact:true}).click()
    assert.ok(await title(page).inputValue()===values.current,'unsaved edit or lost current draft after password change')
    assert.ok(await source(page).isChecked())
    await point(page).waitFor()
    await prior(page).waitFor()
    await compare(page,point(page),values.checkpoint,values.current)
    await compare(page,prior(page),values.prior,values.current)
    await point(page).click()
    await restore(page)
    assert.ok(await title(page).inputValue()===values.checkpoint)
    await prior(page).click()
    await restore(page)
    assert.ok(await title(page).inputValue()===values.current)
    // The sibling also needs the reauthenticated owner and last saved snapshot.
    await tab.reload()
    assert.ok(await title(tab).inputValue()===values.current)
    assert.equal(await recovery(tab).locator('[data-point-id]').count(),2)
    assert.equal(transmitted,false,'draft content in an account request')
  }finally{
    await tab.evaluate(()=>window.dispatchEvent(new Event('synthetic-password-plan-restore')))
    await tab.close()
  }
}
