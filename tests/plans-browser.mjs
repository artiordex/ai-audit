// =============================================================================
// 파일명: plans-browser.mjs
// 경로: tests/plans-browser.mjs
// 목적: 로컬 이전 화면과 계획서 작성, 저장 복구, 파일 출력을 합성 자료로 검증함
// 작성자: AI전략팀
// 작성일: 2026-12-26
// 수정일: 2026-12-26
// =============================================================================
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

export async function testPlans(browser, base, scratch) {
  const context = await browser.newContext({
    locale: 'ko-KR',
    acceptDownloads: true,
    viewport: { width: 1366, height: 900 },
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5500)
  await context.route('**/*', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if ((url.origin === base || url.protocol === 'file:') && req.method() === 'GET') return route.continue()
    errors.push('unexpected request')
    return route.abort()
  })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const field = (key) => page.locator('[data-answer="' + key + '"]')
  const pick = page.getByLabel('연결 공고', { exact: true })
  async function getFile(button) {
    const wait = page.waitForEvent('download')
    await button.click()
    return readFile(await (await wait).path(), 'utf8')
  }
  const old = join(scratch, 'index.html')
  execFileSync(process.execPath, ['scripts/seed-export.mjs', old])
  await page.goto(pathToFileURL(old).href)
  assert.ok(await btn('Kseed 이전 파일 저장').isDisabled())
  const legacy = {
    profile: { region: '서울', stage: '예비', opened: '' },
    extra: [],
    current: 'pre-startup-2026',
    plans: {
      'pre-startup-2026': {
        saved: true,
        checks: [true, false, true],
        answers: {
          title: '가상 이전 아이템',
          purpose: 'grant',
          stage: 'idea',
          focus: 'outline',
          customer: '<가상 고객>',
          ev0Evidence: '참고 2쪽',
          dgLead: '합성 근거',
        },
      },
    },
  }
  await page.evaluate((v) => localStorage.setItem('seed-plan-v1', JSON.stringify(v)), legacy)
  await page.reload()
  const backup = await getFile(btn('Kseed 이전 파일 저장'))
  assert.deepEqual(JSON.parse(backup), legacy)
  assert.equal(await page.evaluate(() => localStorage.getItem('seed-plan-v1')), backup)

  await page.goto(base + '/support/seoul-ir')
  await page.getByRole('link', { name: '사업계획서 작성' }).click()
  assert.equal(await pick.inputValue(), 'seoul-ir:1')
  for (const v of ['grant', 'idea', 'outline'])
    await page.locator('input[type=radio][value="' + v + '"]').check()
  await btn('맞춤 작성 시작').click()
  await field('title').fill('공고별 합성 자료')
  await btn('집행 계획').click()
  for (const [key, value] of Object.entries({
    grant: '5000',
    self: '1000',
    budgetAmount0: '6000',
    budgetBasis0: '시험용',
    budgetItem0: '개발비',
  }))
    await field(key).fill(value)
  await field('budgetStage0').selectOption('1')
  await page
    .locator('.plan-tip')
    .getByText(/합계 일치/)
    .waitFor()
  await page.reload()
  assert.equal(await field('title').inputValue(), '공고별 합성 자료')
  await page.getByLabel('기업 전환').selectOption('growth')
  assert.equal(await field('title').count(), 0)
  await page.getByLabel('기업 전환').selectOption('early')
  assert.equal(await field('title').inputValue(), '공고별 합성 자료')
  await page.getByText(/공고 등록 · Kpick 가져오기/).click()
  const input = page.getByLabel('Kseed 또는 Kguard 계획서 백업')
  const upload = (target, data) =>
    target.setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(data) })
  await upload(input, backup)
  await btn('새봄테크에 가져오기').click()
  assert.equal(await pick.inputValue(), 'pre-startup-2026:1')
  assert.equal(await field('title').inputValue(), '가상 이전 아이템')
  await field('title').fill('수정한 합성 초안')
  await upload(input, backup)
  await page.getByText(/덮어쓰지 않았습니다/).waitFor()
  assert.equal(await field('title').inputValue(), '수정한 합성 초안')
  const md = await getFile(btn('초안 저장 .md'))
  for (const term of [
    '수정한 합성 초안',
    '&lt;가상 고객&gt;',
    '확인일 · 2026-12-20',
    '참고 2쪽',
    '합성 근거',
    'PBLN_000000000119859',
  ])
    assert.ok(md.includes(term), term)
  const saved = JSON.parse(await getFile(btn('계획서 백업 저장')))
  assert.equal(Object.keys(saved.book.drafts).length, 2)
  await btn('요약·검토').click()
  await field('limit').fill('5')
  await field('pages').fill('6')
  await page
    .locator('.plan-tip')
    .getByText(/1쪽 초과/)
    .waitFor()
  await page.emulateMedia({ media: 'print' })
  assert.ok(await page.locator('.plan-paper').isVisible())
  assert.ok(!(await page.locator('.plan-title').isVisible()))
  await page.emulateMedia({ media: 'screen' })
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'plans overflow ' + width,
    )
  }
  const notice = {
    kind: 'support',
    source: 'K-Startup',
    notice_id: '179410',
    title: '가상 공고',
    checked_at: '2026-12-25',
    deadline: '2099-03-30',
    url: 'https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancSn=179410',
    attachment_text: '미보관 원문',
  }
  await upload(page.getByLabel('Kpick 공고 JSON'), JSON.stringify({ records: [notice] }))
  await btn('새봄테크에 가져오기').click()
  assert.equal(await pick.inputValue(), 'kpick-kstartup-179410:1')
  assert.ok((await getFile(btn('마감 일정 .ics'))).includes('DTSTART;VALUE=DATE:20990330'))
  await page.getByText('정책 문구 비교', { exact: true }).click()
  await btn('가상 예시').click()
  await page.getByLabel('검토 메모').fill('임시 메모')
  assert.ok((await getFile(btn('변경 메모 저장'))).includes('임시 메모'))
  await page.reload()
  const stored = await page.evaluate(() => JSON.stringify(localStorage))
  assert.doesNotMatch(stored, /미보관 원문|임시 메모/)
  assert.equal(await pick.inputValue(), 'kpick-kstartup-179410:1')
  await pick.selectOption('pre-startup-2026:1')
  assert.equal(await field('title').inputValue(), '수정한 합성 초안')
  await page.getByText(/공고 등록 · Kpick 가져오기/).click()
  await page.getByText('공고 직접 등록', { exact: true }).click()
  await page.getByLabel('공고명', { exact: true }).fill('가상 직접 등록')
  await btn('등록하고 작성하기').click()
  assert.match(await pick.inputValue(), /^local-\d+:1$/)
  await page.reload()
  assert.match(await pick.inputValue(), /^local-\d+:1$/)
  assert.deepEqual(errors, [])
  console.log('Kguard plan migration, export, isolation and mobile passed')
  await context.close()
}
