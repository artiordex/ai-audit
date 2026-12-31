import type { PortalRecord } from './catalog.ts'

// Kpick PortalRecord and table.present export labels (docs/law.md).
const fields = {
  kind: ['kind', '자료 구분'],
  source: ['source', '출처'],
  title: ['title', '제목'],
  url: ['url', '원문 주소'],
  notice_id: ['notice_id', '법령 식별번호', '공고·자료 번호'],
  agency: ['agency', '기관'],
  notice_type: ['notice_type', '유형'],
  published_date: ['published_date', '공포·발령일', '게시일'],
  checked_at: ['checked_at', '확인 시각'],
  revision_number: ['revision_number', '일련번호', '차수'],
  effective_date: ['effective_date', '시행일'],
  promulgation_number: ['promulgation_number', '공포·발령번호'],
  revision_type: ['revision_type', '제정·개정 구분'],
} as const

const allowedColumns = new Set<string>(Object.values(fields).flat())
const sourceBase = 'https://www.law.go.kr/LSW/'
const maxRows = 200
type RawRow = Record<string, unknown>
class PortalFormatError extends Error {}

interface ParseResult {
  records: PortalRecord[]
  rejected: { row: number; reason: string }[]
  warnings: number
}

function isObject(value: unknown): value is RawRow {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readString(row: RawRow, key: keyof typeof fields): string {
  let result = ''
  for (const label of fields[key]) {
    if (!Object.hasOwn(row, label)) continue
    const value = row[label]
    if (typeof value !== 'string' || (result && value && result !== value)) {
      throw new PortalFormatError('메타데이터 열 형식 또는 값이 일치하지 않습니다.')
    }
    if (value) result = value
  }
  return result
}

function validText(value: string, limit: number, required = false): boolean {
  if (!value) return !required
  return value === value.trim() && Array.from(value).length <= limit
    && !/[\p{Cc}\p{Cf}<>@\\`]/u.test(value)
    && !/(?:https?:|:\/\/|sk-|Bearer\s|\b(?:OC|api[_-]?key|service[_-]?key|token)\s*=)/i.test(value)
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
}

function validTimestamp(value: string): boolean {
  return value.length <= 40 && validDate(value.slice(0, 10))
    && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
    && Number.isFinite(Date.parse(value))
}

function normalizeRow(row: unknown): PortalRecord {
  if (!isObject(row)) throw new PortalFormatError('레코드 형식을 확인하세요.')
  const get = (key: keyof typeof fields) => readString(row, key)
  if (!['law', '법령자료'].includes(get('kind')) || get('source') !== '국가법령정보센터') {
    throw new PortalFormatError('국가법령정보센터의 법령자료만 가져올 수 있습니다.')
  }

  const kind = get('notice_type')
  if (kind !== '법령' && kind !== '행정규칙') throw new PortalFormatError('법령 또는 행정규칙 유형이 필요합니다.')
  const url = get('url')
  const noticeId = get('notice_id')
  const revision = get('revision_number')
  // List exports use notice_id as the serial. API exports provide separate
  // revision_number (serial) and notice_id (stable identifier, possibly empty).
  const serial = revision || noticeId
  if (!(revision ? /^\d{1,32}$/ : /^\d{1,20}$/).test(serial)
      || /^0+$/.test(serial) || (revision && !/^\d{0,32}$/.test(noticeId))) {
    throw new PortalFormatError('판본 일련번호 또는 법령 식별번호를 확인하세요.')
  }
  const lawId = revision ? noticeId : ''
  const path = kind === '법령' ? 'lsInfoP.do?lsiSeq='
    : revision ? 'admRulInfoP.do?admRulSeq=' : 'admRulLsInfoP.do?admRulSeq='
  if (url !== sourceBase + path + serial) throw new PortalFormatError('공개 원문 주소와 판본 일련번호 또는 유형이 일치하지 않습니다.')

  const title = get('title')
  const agency = get('agency')
  const number = get('promulgation_number')
  const change = get('revision_type')
  if (!validText(title, 240, true) || !validText(agency, 120)
      || !validText(number, 80) || !validText(change, 80)) {
    throw new PortalFormatError('제목, 기관, 공포·발령번호 또는 개정 구분의 형식을 확인하세요.')
  }
  const published = get('published_date')
  const effective = get('effective_date')
  const checkedAt = get('checked_at')
  if ((published && !validDate(published)) || (effective && !validDate(effective)) || !validTimestamp(checkedAt)) {
    throw new PortalFormatError('공포·발령일, 시행일 또는 확인 시각의 형식을 확인하세요.')
  }

  return { kind, serial, law_id: lawId, title, agency, url, published, effective, number, change, checked_at: checkedAt }
}

function rowsFromTable(input: RawRow): unknown[] {
  const { columns, rows } = input
  if (!Array.isArray(columns) || columns.length > 100
      || !columns.every(column => typeof column === 'string')
      || new Set(columns).size !== columns.length || !Array.isArray(rows)) {
    throw new PortalFormatError('Kpick 표의 열 또는 행 형식을 확인하세요.')
  }
  if (rows.length > maxRows) throw new PortalFormatError('Kpick JSON은 한 번에 최대 200행까지 가져올 수 있습니다.')
  return rows.map(row => {
    if (!Array.isArray(row) || row.length !== columns.length) return null
    const metadata: RawRow = Object.create(null)
    columns.forEach((column, i) => {
      if (allowedColumns.has(column)) metadata[column] = row[i]
    })
    return metadata
  })
}

// This local parser only projects public source metadata. Body, summary,
// attachment URLs and texts, warnings, and other fields never enter a record.
export function parsePortal(input: unknown): ParseResult {
  let rows: unknown[]
  let warnings = 0
  if (Array.isArray(input)) {
    rows = input
  } else if (isObject(input)) {
    // Kpick normally includes a warning array. Keep only its count.
    if (Object.hasOwn(input, 'warnings')) {
      if (!Array.isArray(input.warnings)) throw new PortalFormatError('Kpick 수집 경고 형식을 확인하세요.')
      warnings = input.warnings.length
    }
    if (Array.isArray(input.records) && !Object.hasOwn(input, 'rows') && !Object.hasOwn(input, 'columns')) {
      rows = input.records
    } else if (!Object.hasOwn(input, 'records') && Object.hasOwn(input, 'columns') && Object.hasOwn(input, 'rows')) {
      rows = rowsFromTable(input)
    } else {
      throw new PortalFormatError('Kpick 법령 JSON의 레코드 또는 표 형식을 확인하세요.')
    }
  } else {
    throw new PortalFormatError('Kpick 법령 JSON의 레코드 또는 표 형식을 확인하세요.')
  }
  if (rows.length > maxRows) throw new PortalFormatError('Kpick JSON은 한 번에 최대 200행까지 가져올 수 있습니다.')
  const result: ParseResult = { records: [], rejected: [], warnings }
  for (const [index, row] of rows.entries()) {
    try {
      result.records.push(normalizeRow(row))
    } catch (err) {
      result.rejected.push({ row: index + 1, reason: err instanceof PortalFormatError ? err.message : '메타데이터 형식을 확인하세요.' })
    }
  }
  return result
}
