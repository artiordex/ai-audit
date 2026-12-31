import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

export async function verifyCatalogUpdate(client){
  const {page,button,fit,go,auth}=await client(320)
  await go('/support/seoul-ir/')
  const base=new URL(page.url()).origin
  const info=page.getByRole('dialog',{name:'Kguard 이용 안내'})
  const check=info.getByRole('button',{name:'등록 자료 변경 확인',exact:true})
  const notice=page.locator('.catalog-update')
  const refresh=notice.getByRole('button',{name:'변경된 자료 보기',exact:true})
  const stage=page.getByLabel('신청 상태 기록',{exact:true})
  const header=page.locator('header.home-top')
  const help=header.getByRole('button',{name:'이용 안내'})
  let heads=0,privateHeaders=false,navigations=0
  page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigations++})
  await page.route(base+'/',async route=>{
    const request=route.request()
    if(request.method()!=='HEAD')return route.continue()
    const fields=await request.allHeaders()
    if(fields.cookie||fields.authorization||fields.referer||request.postData())privateHeaders=true
    heads++
    if(heads===1)return route.continue()
    if(heads===2)return route.fulfill({status:503})
    return route.fulfill({status:200,headers:{'x-kguard-catalog':'A'.repeat(43)}})
  })
  await help.click()
  await check.click()
  await info.getByText(/이 화면과 Kguard에 등록된 자료가 같습니다/).waitFor()
  await page.keyboard.press('Escape')
  await auth('updates_'+randomBytes(6).toString('hex'),true)
  assert.equal(heads,1,'no extra polling on sign-in')
  assert.equal(await notice.count(),0)

  // Make an unacknowledged edit. A different catalog is only a notification.
  await page.route(base+'/member/desk',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}),{times:1})
  await stage.selectOption('preparing')
  const retry=button('저장 다시 시도')
  await retry.waitFor()
  await help.click()
  await check.click()
  await info.getByText(/변경 여부를 확인하지 못했습니다/).waitFor()
  assert.equal(await notice.count(),0)
  await check.click()
  await info.getByText(/등록 자료가 변경됐습니다/).waitFor()
  await fit()
  await page.keyboard.press('Escape')
  await refresh.waitFor()
  assert.ok(await refresh.isDisabled())
  assert.equal(await stage.inputValue(),'preparing')
  assert.equal(navigations,0)
  await retry.click()
  await header.getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  // A later response with the old version must not dismiss the warning.
  assert.ok(await refresh.isEnabled())
  await fit()
  await Promise.all([page.waitForEvent('domcontentloaded'),refresh.click()])
  await header.getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  assert.equal(await notice.count(),0)
  assert.equal(await stage.inputValue(),'preparing')
  assert.equal(navigations,1)
  assert.equal(heads,3)
  assert.equal(privateHeaders,false)
}
