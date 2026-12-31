import assert from 'node:assert/strict'

export async function verifyKoreanMidnight(page,base){
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  // Pause just before midnight in Korea. The context intentionally uses
  // another time zone so a local-client date calculation would fail.
  await page.clock.install({time:new Date('2027-01-03T14:58:00Z')})
  await page.clock.pauseAt(new Date('2027-01-03T14:59:40Z'))
  await page.goto(base+'/support/seoul-ir/')
  const edit=page.locator('.document-check[data-mode=editable]')
  await edit.waitFor()
  await edit.locator(':scope > summary').click()
  await edit.getByLabel('제출 서류 예시 선택',{exact:true}).selectOption('plan')
  await edit.getByRole('button',{name:'서류 추가',exact:true}).click()
  await edit.locator('[data-document=plan]').waitFor()
  const saved=()=>page.evaluate(()=>localStorage.getItem('kguard.web.v1'))
  const before=await saved()
  await page.clock.fastForward(21_000)
  await page.locator('.document-check[data-mode=readonly]').waitFor()
  assert.equal(await edit.count(),0)
  assert.ok(before!==null&&before===await saved(),'midnight refresh must preserve saved work')
  assert.equal(await page.locator('.document-check [data-document=plan]').count(),1)
}
