import assert from 'node:assert/strict'

// The caller has opened an isolated member draft and completed the guide.
export async function verifyPlanReview(page){
  const panel=page.getByRole('region',{name:'사업계획서 완성도 분석',exact:true})
  const group=id=>panel.locator('[data-review-group="'+id+'"]')
  const field=key=>page.locator('[data-answer="'+key+'"]')
  const stored=()=>page.getByText('이 기기에 자동 저장됨',{exact:true}).waitFor()
  async function count(id,value,total){
    await group(id).locator('[data-review-count]')
      .filter({hasText:new RegExp('^'+value+'/'+total+'$')}).waitFor()
  }
  async function jump(id,key){
    const details=group(id).locator('details')
    if(!await details.evaluate(el=>el.open))await details.locator('summary').click()
    await details.locator('[data-review-check="'+key+'"] button').click()
  }
  async function fits(){
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'plan review mobile overflow')
  }
  await panel.locator('[data-review-next]').waitFor()
  await count('psst',0,12)
  assert.equal(await panel.getByLabel('핵심 점검 항목 진행도').getAttribute('max'),'39')

  // Footer navigation starts the new section's tab order at its heading.
  const editor=page.locator('.plan-columns .plan-fields')
  async function sectionStart(number){
    await editor.locator('h2:focus').filter({hasText:new RegExp('^'+number+'\\.')}).waitFor()
    await page.keyboard.press('Tab')
    await editor.locator('[data-answer="title"]:focus').waitFor()
  }
  await editor.getByRole('button',{name:/^다음 · /}).press('Enter')
  await sectionStart(2)
  await editor.getByRole('button',{name:'이전',exact:true}).press('Space')
  await sectionStart(1)
  await page.locator('.plan-steps').getByRole('button',{name:'요약·검토',exact:true}).press('Enter')
  await editor.getByRole('button',{name:'첫 장 검토',exact:true}).press('Enter')
  await page.locator('.plan-paper:focus').waitFor()
  assert.ok(await page.locator('.plan-paper').evaluate(el=>el.scrollTop===0))

  await panel.locator('[data-review-next]').click()
  await page.locator('[data-answer="customer"]:focus').waitFor()
  await field('customer').fill('합성 고객 응답')
  await count('psst',1,12)
  await stored()
  await fits()
  await field('customer').fill('')
  await count('psst',0,12)
  await stored()

  // The evidence jump opens the nested evidence section and focuses its field.
  await jump('evidence','ev0Evidence')
  await page.locator('.plan-evidence[open] [data-answer="ev0Evidence"]:focus').waitFor()
  await field('ev0Evidence').fill('가상 증빙 위치')
  await count('evidence',1,8)
  await stored()
  await field('ev0Evidence').fill('')
  await count('evidence',0,8)
  await stored()

  // Explicit zero is a recorded budget value, while a blank amount is missing.
  await jump('budget','grant')
  await page.locator('[data-answer="grant"]:focus').waitFor()
  await field('grant').fill('0')
  await count('budget',1,4)
  await stored()
  await field('grant').fill('')
  await count('budget',0,4)
  await stored()

  await jump('source','source-0')
  const source=page.locator('.web-source-checks [data-plan-check="0"]')
  await page.locator('.web-source-checks [data-plan-check="0"]:focus').waitFor()
  await source.check()
  await count('source',1,7)
  await stored()
  await source.uncheck()
  await count('source',0,7)
  await stored()

  // Restore the initial editing area and all entered fields for the caller.
  await panel.locator('[data-review-next]').click()
  await page.locator('[data-answer="customer"]:focus').waitFor()
  assert.equal(await panel.getByLabel('핵심 점검 항목 진행도').getAttribute('value'),'0')
  await fits()
}
