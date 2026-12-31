// =============================================================================
// 파일명: compare.ts
// 경로: src/plans/compare.ts
// 목적: 사용자가 붙여넣은 두 정책 문구의 행 차이와 확인 키워드를 표시함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================

type Kind = '변경' | '추가' | '삭제'
type Change = {
  kind: Kind
  before: string
  after: string
  beforeLine: number | null
  afterLine: number | null
}
type Signal = { label: string; pattern: RegExp }
const maxCharacters = 20000
const maxLines = 400
const signals: Signal[] = [
  { label: '지원 대상', pattern: /지원\s*대상|신청\s*자격|자격|제외|업력|소재지|예비\s*창업|기창업/ },
  {
    label: '금액',
    pattern: /지원금|지원\s*한도|사업비|자부담|보조금|금액|최대\s*[\d,]|[\d,]+\s*만\s*원|[\d,]+\s*원/,
  },
  {
    label: '일정',
    pattern: /접수|신청\s*기간|모집\s*기간|마감|일정|협약\s*기간|제출\s*기한|발표\s*일/,
  },
  { label: '증빙', pattern: /증빙|제출\s*서류|구비\s*서류|첨부|서식|증명서|사업계획서|견적서/ },
]
const sampleBefore = [
  '가상 공고 A',
  '지원 대상 · 예비 창업자',
  '지원금 · 최대 500만 원',
  '접수 기간 · 1월 1일 ~ 1월 31일',
  '제출 서류 · 사업계획서',
].join('\n')
const sampleAfter = [
  '가상 공고 A',
  '지원 대상 · 예비 창업자와 창업 3년 이내 기업',
  '지원금 · 최대 800만 원',
  '접수 기간 · 1월 1일 ~ 2월 15일',
  '제출 서류 · 사업계획서, 견적서',
].join('\n')

function rows(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n')
}

function diff(beforeText: string, afterText: string): Change[] {
  const before = rows(beforeText)
  const after = rows(afterText)
  const width = after.length + 1
  const table = new Uint16Array((before.length + 1) * width)

  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      const at = i * width + j
      table[at] =
        before[i] === after[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }

  const changes: Change[] = []
  let removed: { text: string; line: number }[] = []
  let added: { text: string; line: number }[] = []
  let i = 0
  let j = 0

  function flush() {
    const count = Math.max(removed.length, added.length)
    for (let k = 0; k < count; k++) {
      const oldRow = removed[k]
      const newRow = added[k]
      changes.push({
        kind: oldRow && newRow ? '변경' : oldRow ? '삭제' : '추가',
        before: oldRow?.text ?? '',
        after: newRow?.text ?? '',
        beforeLine: oldRow?.line ?? null,
        afterLine: newRow?.line ?? null,
      })
    }
    removed = []
    added = []
  }

  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      flush()
      i++
      j++
    } else if (
      j < after.length &&
      (i === before.length || table[i * width + j + 1] >= table[(i + 1) * width + j])
    ) {
      added.push({ text: after[j], line: j + 1 })
      j++
    } else {
      removed.push({ text: before[i], line: i + 1 })
      i++
    }
  }
  flush()
  return changes
}

function detect(changes: Change[]): string[] {
  const changedText = changes.map((change) => change.before + '\n' + change.after).join('\n')
  return signals.filter((signal) => signal.pattern.test(changedText)).map((signal) => signal.label)
}

function validate(session: { before: string; after: string }): string {
  if (!session.before.trim() || !session.after.trim()) return '변경 전·후 문구를 모두 입력하세요'
  if (session.before.length > maxCharacters || session.after.length > maxCharacters) {
    return '각 문구는 20,000자까지 비교할 수 있습니다'
  }
  if (rows(session.before).length > maxLines || rows(session.after).length > maxLines) {
    return '각 문구는 400행까지 비교할 수 있습니다'
  }
  return ''
}

function escapeMarkdown(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('](', ']\\(')
    .replaceAll('|', '\\|')
    .replace(/\r\n?/g, '\n')
    .replaceAll('\n', '<br>')
}

function timestamp(): string {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date())
}

function note(session: { changes: Change[]; signals: string[]; memo: string; example: boolean }): string {
  const changes = session.changes ?? []
  const tags = session.signals.length
    ? session.signals.map((tag) => `- ${tag} 키워드 포함`).join('\n')
    : '- 변경 문구에서 지정 키워드가 발견되지 않음'
  const table = changes.length
    ? [
        '| 구분 | 변경 전 행 | 변경 전 문구 | 변경 후 행 | 변경 후 문구 |',
        '|---|---:|---|---:|---|',
        ...changes.map(
          (change) =>
            `| ${change.kind} | ${change.beforeLine ?? '—'} | ${escapeMarkdown(change.before) || '—'} | ${change.afterLine ?? '—'} | ${escapeMarkdown(change.after) || '—'} |`,
        ),
      ].join('\n')
    : '변경 행 없음'
  const memo = session.memo.trim() || '작성된 메모 없음'
  return [
    '# 정책 변경 검토 메모',
    '',
    `- 작성 시각: ${timestamp()} KST`,
    '- 용도: 붙여넣은 정책 문구의 변경점 검토 보조',
    '- 판정: 키워드 표시만 제공함 · 자격·수혜 가능성은 판정하지 않음',
    session.example ? '- 입력: 가상 예시' : '- 입력: 사용자 제공 문구',
    '',
    '## 키워드 알림',
    '',
    tags,
    '',
    '## 행 단위 변경',
    '',
    table,
    '',
    '## 검토 메모',
    '',
    escapeMarkdown(memo),
    '',
    '공식 공고와 정정 공고 원문에서 대상 조건, 금액, 일정, 제출 서류를 확인하세요',
    '',
  ].join('\n')
}

export function compare(before: string, after: string) {
  const issue = validate({ before, after })
  if (issue) throw new Error(issue)
  const changes = diff(before, after)
  return { changes, signals: detect(changes) }
}
export { sampleBefore, sampleAfter, note }
