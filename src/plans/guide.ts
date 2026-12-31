// =============================================================================
// 파일명: guide.ts
// 경로: src/plans/guide.ts
// 목적: 사업계획서의 용도·단계·고민별 첫 질문과 작성 순서를 선택함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================

const purposes = {
  grant: ['정부지원사업', '공고 기준과 PSST', '사업 목적에 맞는 성과와 가점 증빙은 무엇인가요?'],
  ir: ['투자 유치(IR)', '시장과 성장 지표', '필요한 투자액과 투자 후 달성할 다음 지표는 무엇인가요?'],
  internal: ['사내 신규사업·제안', '기대 효과와 승인 범위', '승인받을 예산·인력과 중단 기준은 무엇인가요?'],
  loan: [
    '대출·보증 심사',
    '자금 용도와 상환 여력',
    '신청액과 상환 재원, 현금 흐름 악화 시 대책은 무엇인가요?',
  ],
} as const
const stages = {
  idea: [
    '예비 창업·아이디어',
    '문제와 구현 가능성',
    '어떤 고객이 얼마나 자주 겪는 문제인가요?',
    '가장 작은 시제품으로 어떤 가설을 확인하나요?',
  ],
  mvp: [
    'MVP·초기 매출',
    '유료 전환과 채널 실험',
    '누가 실제로 결제하거나 시범 사용했나요?',
    '사용자가 결제까지 도달하는 핵심 기능은 무엇인가요?',
  ],
  grow: [
    '성장·확장(3년 이상)',
    '규모화와 제휴·판로',
    '기존 고객과 다음 시장의 고객은 어떻게 다른가요?',
    '물량 확대에 따른 병목을 어떤 구조로 해결하나요?',
  ],
} as const
const obstacles = {
  problem: '문제·차별점 정의',
  market: '시장 규모·경쟁 분석',
  money: '수익모델·재무 추정',
  evidence: '예산·일정·증빙 설계',
  outline: '맞춤 초안 잡기',
} as const
type Purpose = keyof typeof purposes
type Stage = keyof typeof stages
type Obstacle = keyof typeof obstacles
type Section = 'problem' | 'solution' | 'scale' | 'team' | 'finance' | 'budget' | 'summary'
const classic: Section[] = ['problem', 'solution', 'scale', 'team']
const names: Record<Section, string> = {
  problem: '문제 인식',
  solution: '실현 가능성',
  scale: '성장 전략',
  team: '팀 구성',
  finance: '시장·재무',
  budget: '집행 계획',
  summary: '요약·검토',
}
type Guide = { purpose: Purpose; stage: Stage; focus: Obstacle }
function readGuide(a: Record<string, string>): Guide | undefined {
  const { purpose, stage, focus } = a
  if (!Object.hasOwn(purposes, purpose) || !Object.hasOwn(stages, stage) || !Object.hasOwn(obstacles, focus))
    return
  return { purpose: purpose as Purpose, stage: stage as Stage, focus: focus as Obstacle }
}
function writingOrder(g: Guide): Section[] {
  const base: Section[] =
    g.purpose === 'grant'
      ? [...classic, 'budget', 'finance']
      : g.purpose === 'ir'
        ? ['finance', 'scale', 'problem', 'solution', 'team', 'budget']
        : g.purpose === 'loan'
          ? ['budget', 'finance', 'scale', 'problem', 'solution', 'team']
          : ['problem', 'solution', 'finance', 'budget', 'scale', 'team']
  const lead: Record<Obstacle, Section[]> = {
    problem: ['problem', 'scale'],
    market: ['finance', 'scale'],
    money: ['scale', 'finance'],
    evidence: ['budget', 'solution'],
    outline: g.purpose === 'grant' ? [] : [base[0]],
  }
  return [...new Set([...lead[g.focus], ...base]), 'summary']
}
export { purposes, stages, obstacles, classic, names, readGuide, writingOrder }
export type { Purpose, Stage, Obstacle, Section, Guide }
