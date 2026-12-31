// =============================================================================
// 파일명: store.ts
// 경로: src/plans/store.ts
// 목적: 기업·공고·판본별 초안과 Kpick 및 이전 Kseed 입력을 검증함
// 작성자: AI전략팀
// 작성일: 2026-12-26
// 수정일: 2026-12-26
// =============================================================================
import { regions, type Company, type Notice } from '../company.ts'
import { notices } from '../notices.ts'
import { checks } from './calendar.ts'
import { catalog } from './catalog.ts'
import { parseKpick, type Imported } from './import.ts'
import { readGuide } from './guide.ts'
import { type Plan, type Answers } from './psst.ts'

export type Entry = Imported & { version: number }
export type Book = { extra: Entry[]; drafts: Record<string, Plan>; saved: string[]; current: string }
export const blank = (): Book => ({ extra: [], drafts: {}, saved: [], current: 'free' })
export const storageKey = (company: Company) => 'kguard.plans.v1.' + company
export const planKey = (n?: Pick<Notice, 'id' | 'version'>) => (n ? n.id + ':' + n.version : 'free')
export const supports = (simulation: boolean) => notices(simulation).filter((n) => n.kind === 'support')
const legacy = catalog.map((n) => ({ ...n, version: 1 }))
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
function requireValue(ok: unknown, message = '사업계획서 파일 형식을 확인하세요'): asserts ok {
  if (!ok) throw new Error(message)
}

function validDate(value: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    value >= '0001-01-01' &&
    value < '9999-12-31' &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
}

export function readEntry(input: unknown, version = 1): Entry {
  requireValue(record(input) && Number.isInteger(version) && version > 0 && version <= 9999)
  function field(key: string, max = 4000) {
    const value = (input as Record<string, unknown>)[key] ?? ''
    requireValue(
      typeof value === 'string' &&
        value.length <= max &&
        !value.includes('\0') &&
        !/(?:api[_-]?key|service[_-]?key|token|password|crtfcKey|secret)\s*=|Bearer\s+/i.test(value),
      '공고 항목의 길이와 인증 정보 포함 여부를 확인하세요',
    )
    return value.trim()
  }
  function date(key: string) {
    const value = field(key, 10)
    requireValue(!value || validDate(value), '공고 날짜를 확인하세요')
    return value
  }
  const title = field('title', 500),
    id = field('id', 80),
    origin = field('origin'),
    url = field('url', 1200)
  requireValue(
    title && (origin === 'manual' || origin === 'kpick'),
    '직접 등록하거나 Kpick에서 받은 공고를 선택하세요',
  )
  if (origin === 'kpick') {
    const parts = /^kpick-(bizinfo|kstartup|iris)-(.+)$/.exec(id)
    requireValue(parts)
    const source = parts[1] === 'bizinfo' ? '기업마당' : parts[1] === 'kstartup' ? 'K-Startup' : 'IRIS'
    // 백업 파일의 출처도 신규 수집본과 같은 공식 주소·공고 ID 규칙으로 검사함
    parseKpick(
      JSON.stringify({
        records: [{ kind: source === 'IRIS' ? 'rnd' : 'support', source, title, notice_id: parts[2], url }],
      }),
    )
  } else {
    requireValue(/^local-\d{1,17}$/.test(id))
    if (url) {
      const message = '인증 정보가 없는 HTTPS 주소를 입력하세요'
      let link: URL
      try {
        link = new URL(url)
      } catch {
        throw new Error(message)
      }
      requireValue(
        link.protocol === 'https:' &&
          !link.username &&
          !link.password &&
          !link.hash &&
          !/[\s\\]/.test(url) &&
          ![...link.searchParams.keys()].some((k) => /key|token|secret|passw|auth|session|redirect/i.test(k)),
        message,
      )
    }
  }
  const stage = field('stage'),
    status = field('status', 80)
  requireValue(['', '예비', '기창업'].includes(stage))
  // Kpick 원문·첨부·인증 정보는 보존하지 않음 확인일을 시작일로 사용하지 않음
  return {
    id,
    version,
    origin,
    title,
    url,
    agency: field('agency', 250),
    stage,
    region: field('region', 200),
    start: '',
    end: date('end'),
    checked: date('checked'),
    published: date('published'),
    revision: field('revision', 100),
    category: field('category', 250),
    summary: field('summary', 100000),
    terms: origin === 'manual' ? field('terms') : '',
    status,
    amount: field('amount', 1000),
  }
}

export function asNotice(row: Entry): Notice {
  const region =
    row.region !== 'unknown' && Object.hasOwn(regions, row.region)
      ? (row.region as Exclude<keyof typeof regions, 'unknown'>)
      : undefined
  return {
    id: row.id,
    kind: 'support',
    version: row.version,
    local: row,
    title: row.title,
    agency: row.agency,
    benefit: row.amount,
    summary: row.summary,
    published: row.published || '',
    start: row.start || undefined,
    end: row.end || undefined,
    rules: {
      region,
      size: row.stage === '예비' ? 'planned' : row.stage === '기창업' ? 'operating' : undefined,
      since: row.from,
      asOf: row.to,
      verify: [
        ...(!region && row.region !== '전국' ? ['소재지 확인'] : []),
        ...(!row.stage ? ['창업 단계 확인'] : []),
        row.terms || '신청 대상과 제외 조건을 공식 공고에서 확인하세요',
      ],
    },
    checklist: checks,
  }
}

// 같은 ID의 기존 판본은 남겨 두고, 확인일만 바뀌면 초안과 확인 기록을 유지함
export function addEntries(book: Book, rows: Imported[]): Book {
  requireValue(rows.length, '가져올 지원사업 또는 R&D 공고가 없습니다')
  const extra = [...book.extra]
  let current = ''
  for (const row of rows) {
    let next = readEntry(row)
    const index = extra.findIndex((n) => n.id === next.id)
    if (index >= 0) {
      const old = extra[index]
      requireValue(old.checked <= next.checked, '더 최근에 확인한 공고가 있어 가져오기를 중단했습니다')
      next.version = old.version
      if (JSON.stringify({ ...old, checked: next.checked }) === JSON.stringify(next)) extra[index] = next
      else {
        requireValue(next.version < 9999)
        next.version++
        extra.unshift(next)
      }
    } else extra.unshift(next)
    current ||= planKey(next)
  }
  requireValue(
    extra.length <= 1000 && JSON.stringify(extra).length <= 2_000_000,
    '로컬 공고 저장 한도를 넘었습니다',
  )
  return { ...book, extra, current }
}

export function options(book: Book, simulation: boolean) {
  const active = supports(simulation)
  const previous = supports(!simulation).filter(
    (n) =>
      !active.some((a) => planKey(n) === planKey(a)) &&
      (book.drafts[planKey(n)] || book.saved.includes(planKey(n))),
  )
  return [...active, ...previous, ...book.extra.map(asNotice), ...legacy.map(asNotice)]
}

function readPlan(value: unknown): Plan {
  requireValue(
    record(value) &&
      record(value.answers) &&
      Array.isArray(value.checks) &&
      value.checks.length === checks.length &&
      value.checks.every((x) => typeof x === 'boolean'),
  )
  const answers: Answers = {}
  for (const [key, text] of Object.entries(value.answers)) {
    requireValue(
      /^[a-z][a-zA-Z0-9-]{0,49}$/.test(key) &&
        !Object.hasOwn(Object.prototype, key) &&
        typeof text === 'string' &&
        !text.includes('\0') &&
        text.length <= (key === 'photo' ? 800_030 : 4000),
    )
    if (key === 'photo' && text)
      requireValue(
        /^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(text),
        'PNG 또는 JPEG만 가져올 수 있습니다',
      )
    if (['grant', 'self', 'limit', 'pages'].includes(key)) requireValue(/^\d{0,8}$/.test(text))
    answers[key] = text
  }
  requireValue(!Object.keys(answers).length || readGuide(answers), '작성 용도와 단계를 확인하세요')
  return { answers, checks: value.checks }
}

function known(extra: Entry[]) {
  return new Set(['free', ...[...legacy, ...extra, ...supports(false), ...supports(true)].map(planKey)])
}

export function parseBook(value: unknown): Book {
  requireValue(
    record(value) &&
      Array.isArray(value.extra) &&
      value.extra.length <= 1000 &&
      Array.isArray(value.saved) &&
      record(value.drafts) &&
      typeof value.current === 'string',
  )
  const extra = value.extra.map((e) => {
    requireValue(record(e) && typeof e.version === 'number')
    return readEntry(e, e.version)
  })
  requireValue(new Set(extra.map(planKey)).size === extra.length)
  const ids = known(extra)
  requireValue(ids.has(value.current) && value.saved.every((k) => typeof k === 'string' && ids.has(k)))
  const drafts: Book['drafts'] = {}
  for (const [id, entry] of Object.entries(value.drafts)) {
    requireValue(ids.has(id))
    drafts[id] = readPlan(entry)
  }
  return { extra, drafts, current: value.current, saved: [...new Set<string>(value.saved)] }
}

export function readLegacy(input: unknown): Book {
  requireValue(
    record(input) &&
      Array.isArray(input.extra) &&
      input.extra.length <= 1000 &&
      record(input.plans) &&
      typeof input.current === 'string' &&
      record(input.profile),
    'Kseed 내보내기 파일을 선택하세요',
  )
  const book = blank()
  book.extra = input.extra.map((row) => readEntry(row))
  const key = (id: string) => (!id || id === 'free' ? 'free' : id + ':1')
  book.current = key(input.current)
  for (const [id, plan] of Object.entries(input.plans)) {
    requireValue(record(plan) && typeof plan.saved === 'boolean' && id)
    book.drafts[key(id)] = readPlan(plan)
    if (plan.saved) book.saved.push(key(id))
  }
  return parseBook(book)
}

// 전체 백업과 Kseed 파일 모두 충돌 없이 병합할 수 있을 때만 반영함
export function merge(book: Book, incoming: Book): Book {
  const extra = [...book.extra]
  const drafts = { ...book.drafts }
  for (const entry of incoming.extra) {
    const match = extra.find((row) => planKey(row) === planKey(entry))
    requireValue(
      !match || JSON.stringify(match) === JSON.stringify(entry),
      '같은 공고 판본의 내용이 다릅니다. 다른 기업에서 가져오세요',
    )
    if (!match) extra.push(entry)
  }
  for (const [id, plan] of Object.entries(incoming.drafts)) {
    requireValue(
      !drafts[id] || JSON.stringify(plan) === JSON.stringify(drafts[id]),
      '같은 공고의 초안이 있어 덮어쓰지 않았습니다. 다른 기업에서 가져오세요',
    )
    drafts[id] = plan
  }
  extra.sort((a, b) => b.version - a.version)
  return parseBook({ extra, drafts, saved: [...book.saved, ...incoming.saved], current: incoming.current })
}

export function saveBook(storage: Storage, key: string, prior: string | null, book: Book) {
  const raw = JSON.stringify(book)
  if (storage.getItem(key) !== prior) throw new Error('다른 탭에서 변경했습니다. 백업 후 새로고침하세요')
  storage.setItem(key, raw)
  return raw
}
