import assert from 'node:assert/strict'

const stageField=page=>page.getByLabel('신청 상태 기록',{exact:true})
const currentEditionLink=page=>page.getByRole('link',{name:'현재 판본 보기',exact:true})

export async function verifyCurrentEditionLocked(page) {
  const fields=page.locator('.notice-work-fields')
  const stage=stageField(page)
  await stage.waitFor()
  assert.ok(await stage.isDisabled())
  assert.ok(await fields.locator('input,select,textarea,button').evaluateAll(elements=>
    elements.length>0&&elements.every(element=>element.matches(':disabled'))))
  assert.equal(await page.locator('.read-button.original').innerText(),'현재 판본 원문 보기')
  assert.match(await page.locator('.read-edition').innerText(),/^현재 등록판 v[1-9]\d*$/)
  assert.equal(await currentEditionLink(page).count(),1)
}

export async function verifyCurrentEditionEditable(page) {
  const stage=stageField(page)
  await stage.waitFor()
  await page.waitForFunction(()=>document.querySelector('.notice-work-fields')?.disabled===false)
  assert.ok(await stage.isEnabled())
}

export async function verifyReadOnlyNoticeEdition({page,priorVersion,expectEmpty=false,expectFocus=false}) {
  const previous=page.locator('.archived-records #notice-record-v'+priorVersion+'[open]')
  await previous.waitFor()
  if(expectFocus)await previous.and(page.locator(':focus')).waitFor()
  await verifyCurrentEditionLocked(page)
  assert.match(await page.locator('.work-link-status').innerText(),/상단 제목과 일정, 원문 링크는 현재 등록판 v\d+ 기준/)
  assert.equal(await previous.locator('input,select,textarea,button').count(),0)
  if(expectEmpty)await previous.getByText('이 판본에 저장한 신청·확인 기록이 없습니다.',{exact:true}).waitFor()
  else assert.equal(await previous.getByText('이 판본에 저장한 신청·확인 기록이 없습니다.',{exact:true}).count(),0)
  return previous
}

// The caller supplies an isolated synthetic public support notice, optionally
// including a registered earlier version. Source links are never followed.
export async function verifyNoticeEditionLinks({page,visit,detailPath,currentVersion,priorVersion,expectEmpty=true,allMalformed=true}) {
  const fields=page.locator('.notice-work-fields')
  const stage=stageField(page)
  const currentLink=currentEditionLink(page)
  const status=page.locator('.work-link-status')
  const state=()=>fields.locator('input,select,textarea').evaluateAll(elements=>elements.map(element=>
    element.type==='checkbox'?[element.type,element.checked]:[element.type,element.value]))
  await visit(detailPath)
  await verifyCurrentEditionEditable(page)
  const title=await page.locator('.read-heading h1').innerText()
  const source=await page.locator('.read-button.original').getAttribute('href')
  assert.equal(await page.locator('.read-edition').innerText(),'등록판 v'+currentVersion)
  assert.match(await page.locator('.read-label').innerText(),/기업마당 게시일 \d{4}\.\d{2}\.\d{2}/)
  assert.match(await page.locator('.read-date-note').innerText(),/주관기관 공고일.*연령·업력 기준일/)
  assert.equal((await page.locator('.read-date-note').innerText()).includes('정정일'),currentVersion>1)
  assert.match(await page.locator('.read-schedule').innerText(),/접수 기간/)
  // Document checklist changes to a read-only view while locked, so compare
  // only the baseline after the deliberate transition back to the current UI.
  const before=JSON.stringify(await state())
  const unknown=[9999,9998,9997].find(version=>version!==currentVersion&&version!==priorVersion)
  const queries=[
    '?work=1&version='+unknown+'&focus=stage',
    `?work=1&version=${currentVersion}&version=${priorVersion??unknown}`,
  ]
  if(allMalformed)queries.push(
    '?work=1&version=0'+currentVersion,
    `?work=1&work=1&version=${currentVersion}`,
    '?version='+currentVersion,
  )
  for(const query of queries){
    await visit(detailPath+query)
    await status.filter({hasText:'선택한 판본의 기록을 확인할 수 없습니다'}).waitFor()
    await verifyCurrentEditionLocked(page)
    assert.equal(await page.locator('.archived-records .version-record[open]').count(),0)
    await currentLink.click()
    await verifyCurrentEditionEditable(page)
    assert.ok(JSON.stringify(await state())===before)
  }
  if(priorVersion!==undefined){
    await visit(detailPath+'?work=1&version='+priorVersion+'&focus=stage')
    await verifyReadOnlyNoticeEdition({page,priorVersion,expectEmpty,expectFocus:true})
    assert.equal(await page.locator('.read-heading h1').innerText(),title)
    assert.equal(await page.locator('.read-button.original').getAttribute('href'),source)
    assert.equal(await page.locator('.read-edition').innerText(),'현재 등록판 v'+currentVersion)
    await currentLink.click()
    await verifyCurrentEditionEditable(page)
    assert.ok(JSON.stringify(await state())===before)
  }
  await visit(detailPath+'?work=1&version='+currentVersion+'&focus=stage')
  await verifyCurrentEditionEditable(page)
  await stage.and(page.locator(':focus')).waitFor()
  assert.equal(await currentLink.count(),0)
  assert.ok(JSON.stringify(await state())===before)
  await visit(detailPath+'?work=1')
  await verifyCurrentEditionEditable(page)
}
