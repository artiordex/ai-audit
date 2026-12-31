// =============================================================================
// 파일명: import.ts
// 경로: src/plans/import.ts
// 목적: Kpick 지원사업·IRIS 공고 JSON을 Kguard 공고 형식으로 변환함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================

export type Imported = {
  id: string
  title: string
  agency: string
  url: string
  start: string
  end: string
  checked: string
  region: string
  category: string
  summary: string
  terms: string
  amount: string
  status: string
  origin: 'official' | 'kpick' | 'manual'
  stage?: string
  revision?: string
  published?: string
  from?: string
  to?: string
}

type KpSource = '기업마당' | 'K-Startup' | 'IRIS'

export function parseKpick(raw: string): Imported[] {
  const KpImport = {
    maxBytes: 24_000_000,
    maxRows: 200,
    maxFieldLength: 100_000,
  } as const

  function kpText(value: unknown, field: string, required = false): string {
    if (value === undefined || value === '') {
      if (required) throw new Error(`Kpick 공고의 ${field} 값이 없습니다`)
      return ''
    }
    if (
      typeof value !== 'string' ||
      value.length > KpImport.maxFieldLength ||
      value.includes('\0') ||
      /(?:api[_-]?key|service[_-]?key|token|password|crtfcKey|secret)\s*=|Bearer\s+/i.test(value)
    ) {
      throw new Error(`Kpick 공고의 ${field} 형식을 확인해 주세요`)
    }
    if (required && !value.trim()) {
      throw new Error(`Kpick 공고의 ${field} 값이 없습니다`)
    }
    return value
  }

  function kpDate(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)$/.exec(
      value,
    )
    if (!match) return ''
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    const check = new Date(Date.UTC(year, month - 1, day))
    return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
      ? `${match[1]}-${match[2]}-${match[3]}`
      : ''
  }

  function kpNoticeSource(kind: string, source: string): KpSource | '' {
    if (kind === 'support' && (source === '기업마당' || source === 'K-Startup')) {
      return source
    }
    if (kind === 'rnd' && source === 'IRIS') return source
    return ''
  }

  function kpOfficialUrl(value: string, source: KpSource, noticeId: string): string {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      throw new Error('Kpick 공고의 공식 주소를 확인할 수 없습니다')
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
      throw new Error('Kpick 공고의 공식 HTTPS 주소만 가져올 수 있습니다')
    }

    const routes: Record<KpSource, { host: string; path: string; key: string }> = {
      기업마당: {
        host: 'www.bizinfo.go.kr',
        path: '/web/lay1/bbs/S1T122C128/AS/74/view.do',
        key: 'pblancId',
      },
      'K-Startup': {
        host: 'www.k-startup.go.kr',
        path: '/web/contents/bizpbanc-ongoing.do',
        key: 'pbancSn',
      },
      IRIS: {
        host: 'www.iris.go.kr',
        path: '/contents/retrieveBsnsAncmView.do',
        key: 'ancmId',
      },
    }
    const route = routes[source]
    const allowedKeys = source === 'K-Startup' ? ['schM', route.key] : [route.key]
    const query = [...url.searchParams.entries()]
    if (
      url.host !== route.host ||
      url.pathname !== route.path ||
      query.length !== allowedKeys.length ||
      query.some(([key]) => !allowedKeys.includes(key)) ||
      url.searchParams.getAll(route.key).length !== 1 ||
      url.searchParams.get(route.key) !== noticeId ||
      (source === 'K-Startup' && url.searchParams.get('schM') !== 'view')
    ) {
      throw new Error('Kpick 공고 주소가 출처 또는 공고 ID와 일치하지 않습니다')
    }
    return url.href
  }

  if (new TextEncoder().encode(raw).byteLength > KpImport.maxBytes) {
    throw new Error('Kpick JSON이 24MB 한도를 넘었습니다')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Kpick JSON 문법을 확인해 주세요')
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    !Array.isArray((parsed as { records?: unknown }).records)
  ) {
    throw new Error('Kpick 내보내기 JSON의 records 목록을 확인해 주세요')
  }

  const records = (parsed as { records: unknown[] }).records
  if (records.length > KpImport.maxRows) {
    throw new Error('Kpick 공고는 한 번에 최대 200건까지 가져올 수 있습니다')
  }

  const result: Imported[] = []
  const seen = new Set<string>()
  for (const [index, value] of records.entries()) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(`Kpick JSON ${index + 1}행의 형식을 확인해 주세요`)
    }
    const row = value as Record<string, unknown>
    const source = kpNoticeSource(kpText(row.kind, 'kind'), kpText(row.source, 'source'))
    if (!source) continue

    const title = kpText(row.title, 'title', true)
    const noticeId = kpText(row.notice_id, 'notice_id', true)
    const expectedId =
      source === '기업마당' ? /^PBLN_[0-9]{1,30}$/ : source === 'K-Startup' ? /^[0-9]{1,20}$/ : /^[0-9]{6}$/
    if (!expectedId.test(noticeId)) {
      throw new Error(`Kpick JSON ${index + 1}행의 공고 ID를 확인해 주세요`)
    }

    const id = `kpick-${source === 'K-Startup' ? 'kstartup' : source === '기업마당' ? 'bizinfo' : 'iris'}-${noticeId}`
    if (seen.has(id)) throw new Error('공고 ID가 중복됩니다. 판본별로 나눠서 가져오세요')

    const url = kpOfficialUrl(kpText(row.url, 'url', true), source, noticeId)
    const date = (field: string) => {
      const rawDate = kpText(row[field], field)
      const formatted = kpDate(rawDate)
      if (rawDate && !formatted) throw new Error('공고 날짜 형식을 확인하세요')
      return formatted
    }
    const summary = kpText(row.summary, 'summary')
    // Kguard에는 공고 원문과 첨부 파일 내용을 저장하지 않음
    result.push({
      id,
      title,
      agency: kpText(row.agency, 'agency'),
      url,
      start: '',
      end: date('deadline'),
      checked: date('checked_at'),
      region: kpText(row.target_region, 'target_region'),
      category: kpText(row.category, 'category'),
      summary,
      terms: '',
      published: date('published_date'),
      revision: kpText(row.revision_number, 'revision_number'),
      amount: kpText(row.amount, 'amount') || kpText(row.amount_label, 'amount_label'),
      status: kpText(row.notice_status, 'notice_status'),
      origin: 'kpick',
    })
    seen.add(id)
  }
  return result
}
