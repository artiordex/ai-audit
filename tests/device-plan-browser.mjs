import assert from 'node:assert/strict'

const detailPath='/support/seoul-ir/'
const planPath='/plans/?notice=seoul-ir&v=1'
function status(page){return page.getByRole('region',{name:'현재 기기 초안',exact:true})}
function list(page){return page.getByRole('region',{name:'현재 기기 사업계획서',exact:true})}
function title(page){return page.locator('[data-answer="title"]')}
async function fits(page){
  await page.evaluate(()=>document.fonts.ready)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'device draft summary mobile overflow')
}
const containsDraft=(locator,value)=>locator.evaluate((el,marker)=>el.textContent.includes(marker),value)

// The caller uses an isolated member, a public Seoul notice, and a synthetic
// title saved in the current browser. No draft data is printed.
export async function verifyDevicePlanSummary(page,{draftText,remaining=38}){
  const origin=new URL(page.url()).origin
  await page.goto(origin+detailPath)
  const detail=status(page)
  const record=detail.locator('[data-plan-device-state="draft"][data-plan-device-edition="1"]')
  await record.waitFor()
  assert.equal(await record.getAttribute('data-plan-device-readonly'),'false')
  assert.equal(await detail.getByRole('link',{name:'초안 이어 작성',exact:true}).getAttribute('href'),planPath)
  assert.ok(await record.locator('time').getAttribute('datetime'))
  assert.match(await record.locator('.device-plan-meta').textContent(),new RegExp('핵심 검토 잔여\\s*'+remaining+'개'))
  assert.ok(!await containsDraft(detail,draftText),'draft title exposed in application summary')
  // The member feature scenario removes this example before creating a draft.
  // A local plan must neither add a required document nor mark it prepared.
  const document=page.locator('.document-check [data-document="plan"]')
  assert.equal(await document.count(),0,'draft changed manual submission documents')
  await fits(page)

  await page.goto(origin+'/mypage/')
  const overview=list(page)
  await overview.locator('[data-plan-device-state="draft"][data-plan-device-edition="1"]').waitFor()
  assert.ok(!await containsDraft(overview,draftText),'draft title exposed in member overview')
  const reopen=overview.getByRole('link',{name:'초안 이어 작성',exact:true})
  assert.equal(await reopen.getAttribute('href'),planPath)
  await fits(page)
  await reopen.click()
  await title(page).waitFor()
  assert.ok(await title(page).inputValue()===draftText,'incorrect draft reopened')
}

// A different test member may see their empty device state; a visitor must
// see neither summary. The original test page is restored on return.
export async function verifyDevicePlanIsolation(page,{member,draftText}){
  const original=page.url()
  const origin=new URL(original).origin
  await page.goto(origin+detailPath)
  await page.locator('.read-heading h1').waitFor()
  if(member){
    await status(page).locator('[data-plan-device-state="empty"]').waitFor()
    assert.ok(!await containsDraft(status(page),draftText),'draft title exposed to another member')
  }else assert.equal(await status(page).count(),0,'guest device summary displayed')
  await page.goto(origin+'/mypage/')
  if(member){
    const overview=list(page)
    await overview.waitFor()
    assert.equal(await overview.locator('[data-plan-device-state]').count(),0)
    assert.ok(!await containsDraft(overview,draftText),'draft title exposed in another member overview')
  }else{
    await page.getByRole('heading',{name:'마이페이지',exact:true}).waitFor()
    assert.equal(await list(page).count(),0,'guest device plan list displayed')
  }
  await page.goto(original)
}
