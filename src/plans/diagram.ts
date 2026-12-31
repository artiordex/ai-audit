// =============================================================================
// 파일명: diagram.ts
// 경로: src/plans/diagram.ts
// 목적: 사업계획서의 제품·수익 흐름을 짧은 입력과 도식으로 표현함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================

type DiagramKind = 'build' | 'bm'
type DiagramField = {
  key: string
  label: string
  question: string
  placeholder: string
}
type DiagramGroup = { title: string; nodes: DiagramField[] }
type DiagramModel = {
  title: string
  groups: { title: string; nodes: { label: string; value: string }[] }[]
}

const diagramFields: Record<DiagramKind, { title: string; groups: DiagramGroup[] }> = {
  build: {
    title: '구현·검증 흐름',
    groups: [
      {
        title: '핵심 산출물',
        nodes: [
          {
            key: 'dgArtifact',
            label: '산출물',
            question: '무엇을 만들고 내나요?',
            placeholder: '예 · 검증 결과와 제품 시제품',
          },
        ],
      },
      {
        title: '제품 흐름',
        nodes: [
          {
            key: 'dgInput',
            label: '입력',
            question: '무엇을 받아 시작하나요?',
            placeholder: '예 · 사용자 자료·공개 공고',
          },
          {
            key: 'dgProcess',
            label: '처리',
            question: '무엇을 처리하나요?',
            placeholder: '예 · 요건 비교·수요 검증',
          },
          {
            key: 'dgOutput',
            label: '결과',
            question: '무엇을 돌려주나요?',
            placeholder: '예 · 근거 연결 PSST 초안',
          },
        ],
      },
      {
        title: '시험·통과 기준',
        nodes: [
          {
            key: 'dgTest',
            label: '시험',
            question: '누가 어떻게 시험하나요?',
            placeholder: '예 · 창업자 5명 시범 사용',
          },
          {
            key: 'dgPass',
            label: '통과 기준',
            question: '성공을 어떻게 판정하나요?',
            placeholder: '예 · 5명 중 4명 등록 완료',
          },
        ],
      },
    ],
  },
  bm: {
    title: '유입·수익·유지 흐름',
    groups: [
      {
        title: '사업 흐름',
        nodes: [
          {
            key: 'dgLead',
            label: '유입',
            question: '고객은 어디서 오나요?',
            placeholder: '예 · 창업지원기관 추천',
          },
          {
            key: 'dgConvert',
            label: '전환·지불',
            question: '무엇을 받고 얼마를 내나요?',
            placeholder: '예 · 초안 검토 후 월 3만원',
          },
          {
            key: 'dgRetain',
            label: '유지',
            question: '왜 다시 사용하나요?',
            placeholder: '예 · 새 공고 알림과 이력 관리',
          },
        ],
      },
    ],
  },
}

function diagramModel(a: Record<string, string>, kind: DiagramKind): DiagramModel {
  const schema = diagramFields[kind]
  return {
    title: schema.title,
    groups: schema.groups.map((group) => ({
      title: group.title,
      nodes: group.nodes.map((node) => ({
        label: node.label,
        value: a[node.key]?.trim() || '미입력',
      })),
    })),
  }
}

function diagramLines(a: Record<string, string>, kind: 'build' | 'bm'): string[] {
  const schema = diagramFields[kind]
  const fields = schema.groups.flatMap((group) => group.nodes)
  if (!fields.some((node) => a[node.key]?.trim())) return []

  const model = diagramModel(a, kind)
  const plain = (value: string) => value.replace(/[\r\n]+/g, ' ').replace(/[\\`*_{}\[\]<>#|]/g, '\\$&')
  const lines = [`### ${model.title}`, '']
  for (const group of model.groups) {
    lines.push(`**${group.title}**`)
    lines.push(group.nodes.map((node) => `${node.label} ${plain(node.value)}`).join(' → '))
    lines.push('')
  }
  return lines
}

export { diagramModel, diagramFields, diagramLines }
export type { DiagramKind }
