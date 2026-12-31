// =============================================================================
// 파일명: plans.test.mjs
// 경로: tests/plans.test.mjs
// 목적: 사업계획서 작성 순서와 예산 검토, 이전 파일과 판본 분리를 검증함
// 작성자: AI전략팀
// 작성일: 2026-12-26
// 수정일: 2026-12-26
// =============================================================================
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  storageKey,
  merge,
  parseBook,
  blank,
  addEntries,
  readLegacy,
  options,
  planKey,
  saveBook,
} from '../src/plans/store.ts'
import { catalog } from '../src/plans/catalog.ts'
import { compare, note, sampleBefore, sampleAfter } from '../src/plans/compare.ts'
import { calendar } from '../src/plans/calendar.ts'
import { parseKpick } from '../src/plans/import.ts'
import { writingOrder, purposes, stages, obstacles, classic } from '../src/plans/guide.ts'
import { emptyPlan, draft, markdown, pageReview, reviewIssues } from '../src/plans/psst.ts'
import { budgetFeedback } from '../src/plans/evidence.ts'
import { financeLines, financeFeedback } from '../src/plans/finance.ts'

const g = { purpose: 'grant', stage: 'idea', focus: 'outline' }
const row = {
  kind: 'support',
  source: 'K-Startup',
  notice_id: '179410',
  title: '합성 실증 공고',
  url: 'https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancSn=179410',
  checked_at: '2026-12-21T09:00:00+09:00',
  deadline: '2099-05-06',
  body: '원문 제거',
  attachment_text: '첨부 제거',
}
const read = (patch = {}) => parseKpick(JSON.stringify({ records: [{ ...row, ...patch }] }))
test('plan paths retain 60 guides with independent first steps, summary, evidence and sections', () => {
  let count = 0
  for (const purpose in purposes)
    for (const stage in stages)
      for (const focus in obstacles) {
        const guide = { purpose, stage, focus },
          order = writingOrder(guide)
        assert.equal(new Set(order).size, 7)
        assert.equal(order.at(-1), 'summary')
        const first = { problem: 'problem', market: 'finance', money: 'scale', evidence: 'budget' }
        assert.equal(
          order[0],
          first[focus] || { grant: 'problem', ir: 'finance', internal: 'problem', loan: 'budget' }[purpose],
        )
        const plan = emptyPlan()
        const blocks = draft(undefined, plan, guide)
        assert.equal(blocks[0].cover, true)
        assert.ok(classic.every((k) => reviewIssues({}, guide).some(([s]) => s === k)))
        assert.match(markdown(blocks, {}), /보완 필요/)
        count++
      }
  assert.equal(count, 60)
})
test('budget and assumptions distinguish empty, zero, malformed and mismatched entries', () => {
  const a = {
    grant: '5000',
    self: '1000',
    budgetAmount0: '6000',
    budgetStage0: '0',
    budgetItem0: '연구',
    budgetBasis0: '가상',
  }
  assert.match(budgetFeedback(a), /합계 일치/)
  assert.match(budgetFeedback({ ...a, self: '' }), /자부담 미입력/)
  assert.match(budgetFeedback({ ...a, self: '0' }), /차이 1,000만 원/)
  assert.match(budgetFeedback({ ...a, budgetAmount0: '1,,2' }), /계산 보류/)
  assert.match(budgetFeedback({ ...a, budgetAmount0: '' }), /비교 보류/)
  assert.match(financeLines({ finLtv: '5', finCac: '0' }).join(' '), /CAC 0/)
  assert.match(financeFeedback({ finTam: '1', finSam: '2' }), /SAM이 TAM보다 큼/)
  assert.match(pageReview({ limit: '3', pages: '4' }), /1쪽 초과/)
})
test('Kpick strips source text and keeps deadlines, revisions, checks and old drafts separate', () => {
  const first = addEntries(blank(), read())
  assert.equal(first.extra[0].start, '')
  assert.doesNotMatch(JSON.stringify(first), /제거/)
  const id = first.current
  first.drafts[id] = { answers: g, checks: [true, true, true] }
  const rechecked = addEntries(first, read({ checked_at: '2026-12-22' }))
  assert.equal(rechecked.current, id)
  assert.equal(rechecked.extra.length, 1)
  const revised = addEntries(
    rechecked,
    read({ checked_at: '2026-12-23', revision_number: '2', deadline: '2099-05-07' }),
  )
  assert.equal(revised.extra.length, 2)
  assert.equal(revised.drafts[revised.current], undefined)
  assert.equal(parseBook(revised).drafts[id].checks[0], true)
  assert.throws(() => addEntries(revised, read()), /최근/)
  const n = options(revised, false).find((n) => planKey(n) === revised.current)
  const ics = calendar(n)
  assert.match(ics, /TRIGGER:-P1D/)
  assert.match(ics, /DTSTART;VALUE=DATE:20990507/)
  assert.ok(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75))
  assert.equal(calendar({ ...n, local: { ...n.local, status: 'cancelled' } }), undefined)
  const md = markdown(draft(n, emptyPlan(), g), {})
  assert.match(md, /원본 차수 · 2/)
  assert.match(md, /확인일 · 2026-12-23/)
  assert.match(md, /접수 시작 · 미확인/)
  assert.throws(() => read({ deadline: '2099-02-29' }))
  assert.throws(() => read({ url: row.url + '&key=unsafe' }))
  assert.throws(() => read({ notice_id: '29' }))
  assert.throws(() => parseKpick(JSON.stringify({ records: Array(201).fill(row) })))
})
test('Kseed import retains fixed IDs, generic and per-notice work, rejects conflicting drafts and unsafe records', () => {
  const id = catalog[0].id
  const entry = {
    answers: { ...g, title: '검토 초안', dgLead: '자료' },
    checks: [true, false, false],
    saved: true,
  }
  const old = {
    profile: {},
    extra: [],
    plans: { [id]: entry, free: { ...entry, saved: false } },
    current: id,
  }
  const book = readLegacy(old)
  assert.equal(book.current, id + ':1')
  assert.equal(book.drafts.free.answers.title, entry.answers.title)
  assert.deepEqual(book.saved, [book.current])
  assert.equal(options(book, false).filter((n) => n.local?.origin === 'official').length, 10)
  assert.deepEqual(merge(book, book), book)
  const conflict = structuredClone(book)
  conflict.drafts.free.answers.title = '다른 값'
  assert.throws(() => merge(book, conflict), /덮어쓰지/)
  assert.throws(() =>
    readLegacy({
      ...old,
      plans: { free: { ...entry, answers: { ...g, photo: 'https://example.invalid' } } },
    }),
  )
  assert.throws(() =>
    readLegacy({
      ...old,
      extra: [{ origin: 'manual', title: '가상', id: 'local-1', url: 'javascript:alert(1)' }],
    }),
  )
  assert.throws(() => readLegacy({ ...old, extra: [{ ...read()[0], url: 'https://www.example.invalid/' }] }))
  assert.throws(() => readLegacy({ ...old, current: 'unlisted' }))
  assert.notEqual(storageKey('early'), storageKey('growth'))
  assert.throws(() => saveBook({ getItem: () => 'different' }, 'key', null, book), /다른 탭/)
})
test('policy diff is limited, classifies changes and escapes user notes', () => {
  const result = compare(sampleBefore, sampleAfter)
  assert.deepEqual(result.signals, ['지원 대상', '금액', '일정', '증빙'])
  assert.match(note({ ...result, example: true, memo: '<가상>' }), /&lt;가상&gt;/)
  assert.throws(() => compare('x\n'.repeat(401), 'x'), /400행/)
  assert.throws(() => compare('a', 'x'.repeat(20001)), /20,000자/)
})
