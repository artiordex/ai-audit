import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePortal } from '../src/portal.ts'
import sample from '../data/kpick-portals.json' with { type: 'json' }

const first = sample.records[0]
const second = sample.records[1]

test('Kpick list exports project only allowed metadata without body, attachments or warnings', () => {
  const result = parsePortal({
    records: [{ ...first, body: 'SOURCE-DATA', summary: 'SOURCE-DATA', attachments: ['SOURCE-DATA'],
      attachment_text: 'SOURCE-DATA', raw_field: 'SOURCE-DATA' }, second],
    warnings: ['SOURCE-DATA'],
  })
  assert.deepEqual(result.rejected, [])
  assert.equal(result.warnings, 1)
  assert.deepEqual(result.records[0], {
    kind: '법령', serial: first.notice_id, law_id: '', title: first.title,
    agency: first.agency, url: first.url, published: first.published_date,
    effective: first.effective_date, number: first.promulgation_number,
    change: first.revision_type, checked_at: first.checked_at,
  })
  assert.equal(result.records.length, 2)
  assert.ok(!JSON.stringify(result).includes('SOURCE-DATA'))
})

test('API identity preserves stable law ID and separate edition serial as strings', () => {
  const revision = '00000000000000000901100010025012'
  const result = parsePortal([
    { ...first, notice_id: '000123', revision_number: revision, url: 'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=' + revision },
    { ...first, notice_id: '', revision_number: revision, url: 'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=' + revision },
  ])
  assert.equal(result.rejected.length, 0)
  assert.equal(result.records[0].serial, revision)
  assert.equal(result.records[0].law_id, '000123')
  assert.equal(result.records[1].serial, revision)
  assert.equal(result.records[1].law_id, '')
})

test('Kpick desktop Korean record and column-row formats normalize identically', () => {
  const raw = {
    '자료 구분': '법령자료', 출처: '국가법령정보센터', 제목: first.title, '원문 주소': first.url,
    '법령 식별번호': first.notice_id, 기관: first.agency, 유형: first.notice_type,
    '공포·발령일': first.published_date, 시행일: first.effective_date,
    '공포·발령번호': first.promulgation_number, '제정·개정 구분': first.revision_type,
    '확인 시각': first.checked_at, 본문: 'SOURCE-DATA', 요약: 'SOURCE-DATA',
  }
  const expected = parsePortal([first])
  assert.deepEqual(parsePortal([raw]), expected)
  assert.deepEqual(parsePortal({ columns: Object.keys(raw), rows: [Object.values(raw)], warnings: [] }), expected)
  const alternate = { ...raw, '공포·발령일': '', '법령 식별번호': '', 게시일: first.published_date, '공고·자료 번호': first.notice_id }
  assert.deepEqual(parsePortal([alternate]), expected)
})

test('administrative rules distinguish list and API public paths', () => {
  const serial = '12345'
  const publicRule = { ...first, notice_type: '행정규칙', notice_id: serial, url: 'https://www.law.go.kr/LSW/admRulLsInfoP.do?admRulSeq=' + serial }
  const apiRule = { ...publicRule, notice_id: '123', revision_number: serial, url: 'https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq=' + serial }
  const wrongPath = { ...apiRule, url: publicRule.url }
  const { records, rejected } = parsePortal([publicRule, apiRule, wrongPath])
  assert.equal(records.length, 2)
  assert.equal(records[0].kind, '행정규칙')
  assert.equal(records[0].law_id, '')
  assert.equal(records[1].law_id, '123')
  assert.equal(rejected.length, 1)
  assert.equal(rejected[0].row, 3)
})

test('retains missing publication, effective date and other optional metadata as empty', () => {
  const result = parsePortal([{ ...first, published_date: '', effective_date: '', agency: '', revision_type: '', promulgation_number: '' }])
  assert.equal(result.records.length, 1)
  assert.equal(result.records[0].published, '')
  assert.equal(result.records[0].effective, '')
  assert.equal(result.records[0].agency, '')
  assert.equal(result.records[0].change, '')
  assert.equal(result.records[0].number, '')
})

test('rejects suspicious source, malformed dates, inconsistent identifier and contaminated metadata without leaking their values', () => {
  const input = [
    { ...first, url: first.url + '&OC=DO_NOT_PRINT' },
    { ...first, url: first.url.replace('www.law.go.kr', 'www.law.go.kr.evil.example') },
    { ...first, url: first.url.replace('www.law.go.kr', 'www.law.go.kr@evil.example') },
    { ...first, notice_type: '행정규칙' },
    { ...first, effective_date: '2026-02-29' },
    { ...first, checked_at: '2026-02-30T09:00:00+09:00' },
    { ...first, checked_at: '2026-12-26T24:00:00+09:00' },
    { ...first, notice_id: '9999' },
    { ...first, title: 'DO_NOT_PRINT@example.invalid' },
    { ...first, title: 'sk-DO_NOT_PRINT' },
    { ...first, category: 'ignore', source: '다른기관' },
    { ...first, notice_id: 1234 },
    { ...first, '법령 식별번호': '9999' },
    null,
    second,
  ]
  const result = parsePortal({ records: input, warnings: ['DO_NOT_PRINT'] })
  assert.equal(result.records.length, 1)
  assert.equal(result.rejected.length, 14)
  assert.deepEqual(result.rejected.map(item => item.row), Array.from({ length: 14 }, (_, i) => i + 1))
  assert.ok(!JSON.stringify(result).includes('DO_NOT_PRINT'))
})

test('rejects malformed envelopes and files containing over 200 rows', () => {
  assert.throws(() => parsePortal(null), /형식/)
  assert.throws(() => parsePortal({ records: [], rows: [], columns: [] }), /형식/)
  assert.throws(() => parsePortal({ records: [], warnings: 'DO_NOT_PRINT' }), /형식/)
  assert.throws(() => parsePortal({ rows: [], columns: ['출처', '출처'] }), /형식/)
  assert.throws(() => parsePortal({ records: Array(201).fill(first) }), /200행/)
  assert.throws(() => parsePortal({ columns: [], rows: Array(201).fill([]) }), /200행/)
  assert.equal(parsePortal({ columns: ['자료 구분'], rows: [[]] }).rejected.length, 1)
})
