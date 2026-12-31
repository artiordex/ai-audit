import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// Simulate a reply lost after the disposable service committed the write.
// No response bodies, cookies or local records are included in the output.
export async function verifyWriteReceipt({page,go,auth,button,fit}){
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
  await go('/support/seoul-ir/')
  await auth('write_'+randomBytes(5).toString('hex'),true)
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  const stage=p=>p.getByLabel('신청 상태 기록',{exact:true})
  const synced=p=>p.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  const retry=button('저장 다시 시도')
  let writes=0,reads=0,faults=0
  page.on('request',request=>{
    if(request.url()===base+'/member/desk')writes++
    if(request.url()===base+'/member/session')reads++
  })
  async function dropResponse(hold){
    await page.route(base+'/member/desk',async route=>{
      try{
        const reply=await route.fetch({maxRedirects:0,maxRetries:0,timeout:6500})
        if(reply.status()!==200)faults++
        await reply.dispose()
        if(hold)await hold()
      }catch{faults++}
      await route.fulfill({status:503,contentType:'application/json',body:'{}'})
    },{times:1})
  }
  await dropResponse()
  await button('관심 저장').click()
  await retry.waitFor()
  assert.equal(writes,1)
  assert.equal(reads,0)
  await fit()
  // Even a failed status check must not enqueue a second write.
  await page.route(base+'/member/session',route=>route.fulfill({status:503,body:'{}'}),{times:1})
  await retry.click()
  await retry.waitFor()
  await page.locator('.member-state.error').waitFor()
  assert.equal(reads,1)
  assert.equal(writes,1)
  await retry.click()
  await synced(page)
  assert.equal(reads,2)
  assert.equal(writes,1)
  assert.equal(await button('관심 저장').getAttribute('aria-pressed'),'true')
  // The original edit was saved. Apply the subsequent local edit once,
  // against the newly confirmed revision.
  const release=Promise.withResolvers()
  await dropResponse(()=>release.promise)
  try{
    await stage(page).selectOption('preparing')
    await page.locator('header.home-top').getByText('내 기록 저장 중',{exact:true}).waitFor({state:'attached'})
    await page.getByLabel('다음 확인일',{exact:true}).fill('2026-12-29')
  }finally{release.resolve()}
  await retry.waitFor()
  await retry.click()
  await synced(page)
  assert.equal(reads,3)
  assert.equal(writes,3)
  await page.reload()
  await synced(page)
  assert.equal(await stage(page).inputValue(),'preparing')
  assert.equal(await page.getByLabel('다음 확인일',{exact:true}).inputValue(),'2026-12-29')
  // If another tab actually changed the record, present the comparison and
  // leave the other tab's result alone. No automatic merge or replay.
  await dropResponse()
  await stage(page).selectOption('applied')
  await retry.waitFor()
  const other=await page.context().newPage()
  try{
    await other.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
    await other.goto(base+'/support/seoul-ir/')
    await synced(other)
    assert.equal(await stage(other).inputValue(),'applied')
    await stage(other).selectOption('awarded')
    await synced(other)
    await retry.click()
    await page.locator('.member-state.conflict').waitFor()
    assert.equal(writes,4)
    assert.equal(await stage(page).inputValue(),'applied')
    await button('최신 기록 불러오기').click()
    await button('불러오기').click()
    await synced(page)
    assert.equal(await stage(page).inputValue(),'awarded')
    assert.equal(faults,0)
    assert.ok(await page.evaluate(()=>localStorage.getItem('kguard.web.v1')===null))
  }finally{await other.close()}
}
