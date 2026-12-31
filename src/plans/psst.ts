// =============================================================================
// 파일명: psst.ts
// 경로: src/plans/psst.ts
// 목적: 용도별로 질문과 검토 항목을 배치하고 근거와 도식을 포함한 초안을 조립함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================
import type { Notice } from '../company.ts'
import { classic, stages, purposes, type Guide, type Purpose, type Section } from './guide.ts'
import { financeLines, financeFeedback } from './finance.ts'
import { budgetLines, evidenceLines, budgetFeedback, parseMoney, expectedTotal } from './evidence.ts'
import { diagramLines, type DiagramKind } from './diagram.ts'
import { checks, planSource, statusLabel } from './calendar.ts'

const psst = [
  {
    name: '문제 인식',
    en: 'Problem',
    items: [
      [
        'customer',
        '핵심 고객 (ICP)',
        '누가 어떤 일을 할 때 불편을 겪나요?',
        '예비 창업자 중 첫 사업계획서를 쓰는 1인 팀',
      ],
      [
        'problem',
        '고객 문제',
        '현재 대안의 한계와 손실을 수치나 사례로 설명한다면?',
        '공고와 서식을 오가며 같은 자격 조건을 여러 번 확인함',
      ],
      [
        'evidence',
        '수요 근거',
        '직접 확인한 사실과 출처는 무엇인가요?',
        '인터뷰 날짜·대상 수·관찰 결과 또는 공개 통계 출처',
      ],
    ],
  },
  {
    name: '실현 가능성',
    en: 'Solution',
    items: [
      [
        'solution',
        '구현 방법',
        '어떤 제품으로 문제를 풀 건가요?',
        '고객의 입력부터 결과까지 한 문장으로 작성',
      ],
      [
        'delivery',
        '일정과 검증',
        '언제 무엇을 만들어 어떻게 검증하나요?',
        '시제품 일정, 검증 대상, 성공 기준과 측정 방법',
      ],
      [
        'spend',
        '사업비 근거',
        '자금은 어디에, 어떤 근거로 쓸 건가요?',
        '사용 항목별 단가 × 수량과 확인한 견적 출처',
      ],
    ],
  },
  {
    name: '성장 전략',
    en: 'Scale-up',
    items: [
      [
        'difference',
        '경쟁과 차별성',
        '다른 방법과 비교해 무엇이 달라지나요?',
        '비교 대상, 시간·비용·품질 차이, 가격표 URL과 확인일',
      ],
      ['revenue', '수익 가설', '누가 얼마를 지불하나요?', '가격, 판매 수량, 원가 가설과 검증 방법'],
      [
        'channel',
        '시장 진입',
        '첫 고객에게 어떻게 도달하고 확장할 건가요?',
        '고객 확보 경로, 유료 전환 실험, 후속 자금 계획',
      ],
    ],
  },
  {
    name: '팀 구성',
    en: 'Team',
    items: [
      ['team', '책임과 역량', '누가 어떤 결과물을 책임지나요?', '역할별 보유 기술, 관련 경험과 담당 산출물'],
      [
        'proof',
        '역량 근거',
        '실제로 수행한 경험을 무엇으로 보여줄 수 있나요?',
        '실적 자료, 시연 가능한 시제품, 협약 이력 등',
      ],
      [
        'gap',
        '역량 보완',
        '부족한 역량을 언제 어떻게 채울 건가요?',
        '외부 협업, 채용 계획과 아직 협의 중인 항목 구분',
      ],
    ],
  },
] as const
const questions = psst.flatMap((s) => s.items.map((item) => item))
const answerCount = (plan: Plan) => questions.filter(([key]) => plan.answers[key]?.trim()).length

export type Answers = Record<string, string>
export type Plan = { answers: Answers; checks: boolean[] }
export const emptyPlan = (): Plan => ({ answers: {}, checks: [false, false, false] })
function budget(a: Answers, gov: boolean) {
  const format=(key:string)=>{
    const amount=parseMoney(a[key]??'')
    return amount.state==='valid'?amount.value.toLocaleString('ko-KR')+'만 원':
      amount.state==='missing'?'미입력':'금액 형식 확인'
  }
  const expected=expectedTotal(a).total
  const total=expected.state==='valid'?expected.value.toLocaleString('ko-KR')+'만 원':'산출 보류'
  return `${gov ? '신청 희망액' : '요청 자금'} ${format('grant')} · ${gov ? '자부담' : '자체 자금'} ${format('self')} · 합계 ${total}`
}
function askKey(g: Guide) {
  return g.purpose === 'grant' ? 'ask' : 'ask-' + g.purpose
}
export function readPageCount(value:string|undefined) {
  const raw=(value??'').trim()
  if(!raw)return {state:'missing' as const,value:0}
  if(!/^\d{1,4}$/.test(raw)||Number(raw)<1)return {state:'invalid' as const,value:0}
  return {state:'valid' as const,value:Number(raw)}
}
function pageReview(a: Answers) {
  const limit=readPageCount(a.limit),pages=readPageCount(a.pages)
  if(limit.state==='invalid'||pages.state==='invalid')return '쪽수는 1 이상 4자리 이내 정수로 입력하세요'
  if(limit.state==='missing'||pages.state==='missing')return '공고 양식과 최종본의 쪽수를 확인하세요'
  const margin=limit.value-pages.value
  return margin < 0 ? `${-margin}쪽 초과 · 분량을 줄이세요` : `입력한 쪽수 기준 ${pages.value} / ${limit.value}쪽`
}
function ideaOutline(a: Answers) {
  return [
    ['고객', a.customer],
    ['문제', a.problem],
    ['해법', a.solution],
    ['수익', a.revenue],
    ['목표', a.delivery],
  ]
    .filter(([, v]) => v?.trim())
    .map(([k, v]) => k + ' · ' + v.trim().split('\n')[0])
    .join('\n')
    .slice(0, 1000)
}
function wantsFinance(a: Answers, g: Guide) {
  return (
    g.purpose !== 'grant' ||
    ['money', 'market'].includes(g.focus) ||
    Object.keys(a).some((k) => k.startsWith('fin') && a[k].trim())
  )
}
type Block = { heading: string; lines: string[]; diagram?: DiagramKind; cover?: boolean }
function draft(n: Notice | undefined, plan: Plan, g: Guide): Block[] {
  const a = plan.answers,
    gov = g.purpose === 'grant'
  const cover: Block = {
    heading: (a.title?.trim() || '아이템명 미정') + ' · ' + purposes[g.purpose][0],
    cover: true,
    diagram: 'bm',
    lines: [
      stages[g.stage][0] + ' · 검토용 초안',
      '**핵심 요약** ' + (a.summary?.trim() || '[본문 작성 후 보완]'),
      '**' +
        { grant: '공고 부합성', ir: '투자 요청', internal: '승인 요청', loan: '상환 계획' }[g.purpose] +
        '** ' +
        (a[askKey(g)]?.trim() || '[보완 필요]'),
    ],
  }
  if (n) {
    const link = planSource(n)
    cover.lines.push(
      '연결 공고 · ' + n.title + ' · v' + n.version,
      '확인일 · ' + (link?.checked || n.local?.checked || '미확인'),
      '접수 시작 · ' + (n.start || '미확인'),
      '기관 · ' + (n.agency || '미확인'),
      '마감 · ' + (n.end || '원문 확인') + ' (' + statusLabel(n) + ')',
    )
    if (link) cover.lines.push('원문 · ' + link.url)
    if (n.local?.revision) cover.lines.push('원본 차수 · ' + n.local.revision)
    if (!n.source && !n.local) cover.lines.push('가상 공고 · 연습용')
  }
  const core: Block[] = psst.map((s, i) => ({
    heading: gov
      ? `${i + 1}. ${s.name} (${s.en})`
      : ['고객과 문제', '제품과 검증', '경쟁 우위와 시장 진입', '실행 조직'][i],
    lines: [
      ...s.items.map(([key, label]) => '**' + label + '** ' + (a[key]?.trim() || '[보완 필요]')),
      ...evidenceLines(a, i, gov),
    ],
    diagram: i === 1 ? 'build' : undefined,
  }))
  const finance: Block = { heading: '시장과 3개년 재무 전망', lines: financeLines(a) }
  const allocation: Block = { heading: '자금 조달과 집행', lines: [budget(a, gov), ...budgetLines(a)] }
  const business: Record<Exclude<Purpose, 'grant'>, Block[]> = {
    ir: [core[2], finance, core[0], core[1], core[3], allocation],
    loan: [allocation, finance, core[2], core[0], core[1], core[3]],
    internal: [core[0], core[2], finance, allocation, core[1], core[3]],
  }
  const body =
    g.purpose === 'grant'
      ? [...core, allocation, ...(wantsFinance(a, g) ? [finance] : [])]
      : business[g.purpose]
  const notes = ['금액과 매출 전망은 입력한 가정임 · 증빙과 공식 서식 확인 필요']
  if (n) {
    const remainingChecks = checks.filter((_, i) => !plan.checks[i])
    notes.push(
      '공고 요건 · ' + (n.rules.verify?.join(' / ') || '원문에서 확인 필요'),
      remainingChecks.length
        ? '미확인 · ' + remainingChecks.join(' / ')
        : '원문 체크 목록 3항목 표시 완료 · 신청 자격은 별도 확인',
    )
  }
  notes.push('지정 서식 · ' + (a.format?.trim() || '미확인'), pageReview(a))
  if (a.photo) notes.push('산출물 이미지 · ' + (a.caption || '설명 보완 필요') + ' (인쇄본에 포함)')
  return [cover, ...body, { heading: '검토 기록', lines: notes }]
}
function markdown(blocks: Block[], a: Answers) {
  const safe = (s: string) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('](', ']\\(')
  return blocks
    .flatMap((b) => [
      safe((b.cover ? '# ' : '## ') + b.heading),
      '',
      ...b.lines.map(safe),
      ...(b.diagram ? diagramLines(a, b.diagram) : []),
      '',
    ])
    .join('\n\n')
}
function prompts(g: Guide) {
  const focus: Record<string, string> = { customer: stages[g.stage][2], solution: stages[g.stage][3] }
  if (g.focus === 'money') focus.revenue = '판매 단가, 월 고객 수, 재구매율과 원가를 어떻게 검증할 건가요?'
  if (g.focus === 'market') focus.difference = '초기 고객이 쓰는 경쟁 제품의 가격과 한계는 무엇인가요?'
  if (g.stage === 'mvp') focus.channel = '어떤 채널에서 첫 유료 전환을 확인했고 이탈을 어떻게 줄이나요?'
  if (g.stage === 'grow') focus.channel = '어느 협력사와 어떤 판로를 확대하고 월별 목표는 어떻게 잡나요?'
  return focus
}
function tips(a: Answers, g: Guide, section: Section) {
  if (section === 'budget') return budgetFeedback(a)
  if (section === 'finance') return financeFeedback(a)
  if (section === 'summary') return pageReview(a)
  if (section === 'problem' && !a.evidence?.trim())
    return '수요 근거가 비어 있어요 · 검증 전에는 가설로 다루세요'
  if (section === 'scale' && (!a.difference?.trim() || /경쟁사.{0,3}없/.test(a.difference)))
    return '직접 경쟁사 외에 수작업과 기존 대안의 한계도 비교하세요'
  if (section === 'team' && !a.proof?.trim()) return '팀 역량을 뒷받침할 수행 기록을 적어 보세요'
  return (
    stages[g.stage][1] +
    ' · ' +
    (g.purpose === 'grant' ? '심사 항목과 증빙 위치를 함께 기록하세요' : purposes[g.purpose][2])
  )
}

export function reviewIssues(a: Answers, g: Guide): [Section, string][] {
  const issues: [Section, string][] = []
  psst.forEach((s, i) => {
    const missing = s.items.filter(([k]) => !a[k]?.trim()).map(([, l]) => l)
    const topics: string[] = [...missing]
    if (g.purpose === 'grant') {
      for (const [suffix, label] of [
        ['Criteria', '공고 기준'],
        ['Evidence', '증빙 위치'],
        ['Schedule', '일정'],
      ])
        if (!a['ev' + i + suffix]?.trim()) topics.push(label)
    }
    if (topics.length) issues.push([classic[i], topics.join(', ') + ' 보완'])
  })
  if (wantsFinance(a, g)) {
    const alerts = financeFeedback(a)
      .split('\n')
      .filter((s) => !s.endsWith('· 없음') && !s.startsWith('LTV/CAC'))
    if (alerts.length || a.finCac === '0') issues.push(['finance', alerts.join(' · ') || 'CAC 0 · 산출 불가'])
  }
  issues.push(['budget', budgetFeedback(a)])
  return issues
}
export { psst, answerCount, budget, askKey, pageReview, ideaOutline, draft, markdown, prompts, tips, wantsFinance }
