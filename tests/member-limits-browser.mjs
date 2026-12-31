import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {initialDesk} from '../src/deskBackup.ts'
import {nearLimitRecord} from './member-write-fixture.mjs'

const detail='/support/seoul-ir/'
const check=page=>page.locator('input[data-work-target="check-0"]')
const stage=page=>page.getByLabel('신청 상태 기록',{exact:true})
const synced=page=>page.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
const warning=page=>page.getByRole('alert').filter({hasText:/신청 기록과 제도 확인일.*500건/})
const signup=auth=>auth('limit_'+randomBytes(5).toString('hex'),true)

async function verifyCount({page,auth,go,fit,button}){
  await go(detail)
  const base=new URL(page.url()).origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  const guest=initialDesk()
  guest.applications=Object.fromEntries(Array.from({length:499},(_,i)=>['early:prior:'+(i+1),{stage:'done',next:''}]))
  guest.applications['early:housing-benefit:1']={stage:'watch',next:'2026-12-27'}
  await page.evaluate(desk=>localStorage.setItem('kguard.web.v1',JSON.stringify(desk)),guest)
  await page.reload()
  await stage(page).selectOption('preparing')
  await warning(page).waitFor()
  assert.equal(await stage(page).inputValue(),'watch')
  await fit()
  await check(page).check()
  await warning(page).waitFor({state:'hidden'})
  const unchanged=()=>page.evaluate(desk=>localStorage.getItem('kguard.web.v1')===
    JSON.stringify({...desk,steps:['early:seoul-ir:1:0']}),guest)
  assert.ok(await unchanged())

  await go('/saved/')
  await signup(auth)
  await button('비회원 기록 복사').click()
  await button('복사하기').click()
  await button('비회원 기록 복사').waitFor({state:'hidden'})
  await synced(page)
  await go(detail)
  await synced(page)
  assert.ok(await check(page).isChecked())
  const tab=await page.context().newPage()
  tab.setDefaultTimeout(8000)
  const date=tab.getByLabel('제도 확인일',{exact:true})
  const release=Promise.withResolvers()
  try{
    await tab.goto(base+'/benefits/housing-benefit/')
    await synced(tab)
    await date.fill('2026-12-28')
    await synced(tab)
    // Hold the stale tab's first, valid write while the invalid second
    // edit is rejected. The first write must remain available to merge.
    await page.route(base+'/member/desk',async route=>{await release.promise;await route.continue()},{times:1})
    await check(page).uncheck()
    await page.locator('header.home-top').getByText('내 기록 저장 중',{exact:true}).waitFor({state:'attached'})
    await stage(page).selectOption('preparing')
    await warning(page).waitFor()
    assert.equal(await stage(page).inputValue(),'watch')
    release.resolve()
    await page.locator('.member-state.conflict').waitFor()
    await button('변경 비교').click()
    await button('변경 합쳐 저장').click()
    await synced(page)
    await page.reload()
    await synced(page)
    assert.equal(await check(page).isChecked(),false)
    await tab.reload()
    await synced(tab)
    assert.equal(await date.inputValue(),'2026-12-28')
    await date.fill('2026-12-29')
    await synced(tab)
    await tab.reload()
    await synced(tab)
    assert.equal(await date.inputValue(),'2026-12-29')
    assert.ok(await unchanged())
  }finally{release.resolve();await tab.close()}
}

async function verifyBytes({page,go,auth,button,fit}){
  await go(detail)
  await signup(auth)
  // Disposable account only. Return status codes, never the session or records.
  const statuses=await page.evaluate(async record=>{
    const options={headers:{'X-Kguard-Request':'1','Content-Type':'application/json'},
      mode:'same-origin',referrerPolicy:'origin',cache:'no-store',redirect:'error'}
    const {workspaceId,revision}=await (await fetch('/member/session',options)).json()
    const body=JSON.stringify({workspaceId,revision,record})
    const put=async text=>(await fetch('/member/desk',{...options,method:'PUT',body:text})).status
    return [await put(body+' '),await put(body)]
  },nearLimitRecord(0,0))
  assert.deepEqual(statuses,[413,200])
  await page.reload()
  await synced(page)
  let writes=0
  page.on('request',request=>{if(request.url().endsWith('/member/desk'))writes++})
  const save=button('관심 저장')
  await save.click()
  await page.getByRole('alert').filter({hasText:'회원 기록의 저장 용량'}).waitFor()
  assert.equal(writes,0)
  assert.equal(await save.getAttribute('aria-pressed'),'false')
  await fit()
  await check(page).uncheck()
  await synced(page)
  await save.click()
  await synced(page)
  await page.reload()
  await synced(page)
  assert.equal(writes,2)
  assert.equal(await save.getAttribute('aria-pressed'),'true')
  assert.equal(await check(page).isChecked(),false)
  assert.ok(await page.evaluate(()=>localStorage.getItem('kguard.web.v1')===null))
}

export async function verifyMemberLimits(client){
  await verifyCount(await client(320))
  await verifyBytes(await client(390))
}
