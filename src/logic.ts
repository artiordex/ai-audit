import type { Activity, EvidenceKind, Policy, Review, Service, Stage, Tag, Team, Topic, Workspace } from './model.ts'

export const teams: Record<Team, string> = {
  product: '서비스기획팀', engineering: '개발팀', security: '정보보호팀', legal: '법무팀', operations: '운영팀',
}
export const topics: Record<Topic, string> = {
  ai: 'AI 거버넌스', privacy: '개인정보보호', security: '정보보안', public: '공공사업',
}
export const tags: Record<Tag, string> = {
  ai_use: 'AI 활용', generative: '생성형 AI', decision: '자동화된 의사결정', personal: '개인정보 처리', cloud: '클라우드', public: '공공기관 제공',
}
export const evidenceKinds: Record<EvidenceKind, string> = {
  notice: '고지 화면', procedure: '운영 절차서', record: '점검 기록', assessment: '평가 결과서',
}
export const stages: Record<Stage, string> = { todo: '대기', doing: '진행 중', done: '완료' }
export const priorities = { high: '높음', medium: '보통', low: '낮음' }
export const changes = { created: '신규', updated: '개정', deleted: '삭제' }
export const keys = <T extends object>(obj: T) => Object.keys(obj) as (keyof T & string)[]

export const dateToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
export const fmt = (date: string) => date.slice(0, 10).replaceAll('-', '.')
export const daysLeft = (date: string, today = dateToday()) =>
  (Date.parse(date) - Date.parse(today)) / 86400000
export function deadline(date: string) {
  const d = daysLeft(date)
  return d < 0 ? `${-d}일 초과` : d === 0 ? 'D-Day' : `D-${d}`
}
export const isSoon = (r: Review) => r.stage !== 'done' && daysLeft(r.due) >= 0 && daysLeft(r.due) <= 7
export const overdue = (r: Review) => r.stage !== 'done' && daysLeft(r.due) < 0
export function matches(q: string, ...text: string[]) {
  const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()
  return !q.trim() || text.some(s => norm(s).includes(norm(q)))
}
export function policyMatch(q: string, p: Policy) {
  return matches(q, p.event.title, p.event.organization, p.event.document_id, topics[p.topic],
    p.event.content_ref, p.event.promulgation_number ?? '', p.summary, ...p.criteria.flatMap(c => [c.id, c.article, c.action, c.question]))
}
export function related(data: Workspace, r: Review) {
  const policy = data.policies.find(p => p.event.document_id === r.document)!
  const service = data.services.find(s => s.id === r.service)!
  const criterion = policy.criteria.find(c => c.id === r.criterion)!
  return { policy, service, criterion }
}
export function reviewMatch(data: Workspace, r: Review, query: string) {
  const { policy, service, criterion } = related(data, r)
  return matches(query, r.id, r.criterion, policy.event.title, service.name, teams[r.team],
    criterion.question, criterion.action, ...r.evidence.map(e => e.id))
}
export const byDue = (a: Review, b: Review) =>
  Number(a.stage === 'done') - Number(b.stage === 'done') || a.due.localeCompare(b.due) || a.id.localeCompare(b.id)
export const byRecent = (a: Policy, b: Policy) =>
  Date.parse(b.event.collected_at) - Date.parse(a.event.collected_at)
export const completion = (rows: Review[]) =>
  rows.length ? Math.round(rows.filter(r => r.stage === 'done').length * 100 / rows.length) : 0
export function tagMatch(s: Service, t: Tag) {
  return s.tags.includes(t) || (t === 'ai_use' && (s.tags.includes('generative') || s.tags.includes('decision')))
}
export const serviceMatch = (s: Service, p: Policy) => p.criteria.filter(c => tagMatch(s,c.tag))

export function activitySeries(activities: Activity[], period: number, today = dateToday()) {
  const count = period === 14 ? 14 : period / 7
  const span = period / count
  const buckets = Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.parse(today) - (count - 1 - i) * span * 86400000).toISOString().slice(0, 10)
    return { date, review: 0, evidence: 0 }
  })
  for (const event of activities) {
    const age = -daysLeft(event.date, today)
    if (age < 0 || age >= period) continue
    const point = buckets[count - 1 - Math.floor(age / span)]
    if (event.kind === 'review') point.review++
    if (event.kind === 'evidence') point.evidence++
  }
  return buckets
}
