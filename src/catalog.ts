import type { Criterion, Topic } from './model.ts'

export interface PortalRecord {
  kind: '법령' | '행정규칙'
  serial: string
  law_id: string
  title: string
  agency: string
  url: string
  published: string
  effective: string
  number: string
  change: string
  checked_at: string
}
export interface CriteriaPack {
  topic: Topic
  summary: string
  criteria: Criterion[]
}
export interface Edition {
  record: PortalRecord
  origin: 'reference' | 'kpick'
  pack: CriteriaPack | null
}
export interface Catalog {
  revision: number
  editions: Edition[]
}

// Editorial labels for groups of questions in the curated reference packs.
// The article numbers and substantive content come from the selected pack.
export const articleTitles: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '282791': {
    '제31조': 'AI 이용 안내와 생성 결과 표시',
    '제33조': '고영향 AI 해당성 검토',
    '제34조': '위험 대응과 이용자 보호',
    '제35조': '기본권 영향평가',
  },
  '288781': {
    '제23조': '고지·표시 방법과 예외',
    '제25조': '고영향 AI 확인 요청',
  },
  '283839': {
    '제15조 · 제16조': '수집·이용 근거와 최소 수집',
    '제21조': '개인정보 파기와 분리 보존',
    '제26조': '개인정보 처리 업무의 위탁',
    '제30조': '개인정보 처리방침',
    '제34조': '사고 통지·신고와 대응 절차',
    '제37조의2': '자동화된 결정과 정보주체의 권리',
  },
  '291731': {
    '제30조': '안전성 확보 조치',
    '제31조': '처리방침 기재 사항과 공개',
    '제39조': '개인정보 사고 통지',
    '제39조의2': '사고 가능성 통지 대상',
    '제39조의3': '사고 가능성 통지 절차',
    '제40조': '개인정보 사고 신고',
  },
}

export function officialLink(record: PortalRecord): string | undefined {
  if (!/^\d{1,32}$/.test(record.serial) || !record.serial.replace(/^0+/, '')) return
  const base = 'https://www.law.go.kr/LSW/'
  const allowed = record.kind === '법령'
    ? [base + 'lsInfoP.do?lsiSeq=' + record.serial]
    : ['admRulInfoP', 'admRulLsInfoP'].map(path => base + path + '.do?admRulSeq=' + record.serial)
  if (allowed.includes(record.url)) return record.url
}

export function articleLabel(article:string) {
  const refs = Array.from(article.matchAll(/제\s*\d+\s*조(?:\s*의\s*\d+)?/g), match => match[0].replace(/\s/g, ''))
  return [...new Set(refs)].join(' · ') || article
}
