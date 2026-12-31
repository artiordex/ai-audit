// =============================================================================
// 파일명: evidence.ts
// 경로: src/plans/evidence.ts
// 목적: PSST 평가 근거와 예산 집행 계획을 기록하고 누락·합계를 표시함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================

type Money = { state: 'missing' | 'invalid' | 'valid'; value: number }
type BudgetRow = {
  index: number
  stage: string
  stageName: string
  item: string
  rawAmount: string
  amount: Money
  basis: string
  empty: boolean
  missing: string[]
  invalid: string[]
}

const stageNames = ['문제 인식', '실현 가능성', '성장 전략', '팀 구성']
const lineKeys = (index: number) => ({
  criteria: 'ev' + index + 'Criteria',
  evidence: 'ev' + index + 'Evidence',
  schedule: 'ev' + index + 'Schedule',
})
const budgetKeys = (index: number) => ({
  stage: 'budgetStage' + index,
  item: 'budgetItem' + index,
  amount: 'budgetAmount' + index,
  basis: 'budgetBasis' + index,
})
const value = (answers: Record<string, string>, key: string) => (answers[key] ?? '').trim()
const oneLine = (text: string) => text.trim().replace(/\r\n?|\n/g, ' / ')
const sectionName = (index: number) => stageNames[index] ?? 'PSST ' + (index + 1)
const validIndex = (index: number) => Number.isInteger(index) && index >= 0 && index < stageNames.length

function evidenceLines(answers: Record<string, string>, index: number, government: boolean): string[] {
  if (!validIndex(index)) return []
  const keys = lineKeys(index)
  const criteria = value(answers, keys.criteria)
  const evidence = value(answers, keys.evidence)
  const schedule = value(answers, keys.schedule)
  if (!criteria && !evidence && !schedule) return []
  return [
    (government ? '공고 기준 메모' : '내부 검토 기준 메모') + ' · ' + sectionName(index),
    '- 요건·가점 · ' + (oneLine(criteria) || '[미기록]'),
    '- 증빙 · ' + (oneLine(evidence) || '[문서명·출처·쪽수 미기록]'),
    '- 일정 · ' + (oneLine(schedule) || '[미기록]'),
    '- 원문 대조 필요',
  ]
}

function parseMoney(raw: string): Money {
  const clean = raw.trim()
  if (!clean) return { state: 'missing', value: 0 }
  if (
    !/^(0|[1-9]\d*)$/.test(clean.replaceAll(',', '')) ||
    (clean.includes(',') && !/^[1-9]\d{0,2}(,\d{3})+$/.test(clean))
  ) {
    return { state: 'invalid', value: 0 }
  }
  const number = Number(clean.replaceAll(',', ''))
  if (!Number.isSafeInteger(number)) return { state: 'invalid', value: 0 }
  return { state: 'valid', value: number }
}

function budgetRows(answers: Record<string, string>): BudgetRow[] {
  return Array.from({ length: 4 }, (_, index) => {
    const keys = budgetKeys(index)
    const stage = value(answers, keys.stage)
    const item = value(answers, keys.item)
    const rawAmount = value(answers, keys.amount)
    const basis = value(answers, keys.basis)
    const amount = parseMoney(rawAmount)
    const empty = !stage && !item && !rawAmount && !basis
    const missing = [
      !stage ? 'PSST 단계' : '',
      !item ? '비목' : '',
      amount.state === 'missing' ? '금액' : '',
      !basis ? '산출 근거' : '',
    ].filter(Boolean)
    const invalid = stage && !/^[0-3]$/.test(stage) ? ['PSST 단계'] : []
    if (amount.state === 'invalid') invalid.push('금액')
    return {
      index,
      stage,
      stageName: /^[0-3]$/.test(stage) ? sectionName(Number(stage)) : '',
      item,
      rawAmount,
      amount,
      basis,
      empty,
      missing,
      invalid,
    }
  })
}

function moneyText(amount: Money): string {
  if (amount.state === 'missing') return '[미입력]'
  if (amount.state === 'invalid') return '[금액 형식 확인]'
  return amount.value.toLocaleString('ko-KR') + '만 원' + (amount.value === 0 ? ' (0 입력)' : '')
}

function expectedTotal(answers: Record<string, string>): {
  total: Money
  missing: string[]
  zero: string[]
  overflow: boolean
} {
  const grant = parseMoney(value(answers, 'grant'))
  const self = parseMoney(value(answers, 'self'))
  const missing = [
    grant.state === 'missing' ? '신청 희망액' : '',
    self.state === 'missing' ? '자부담' : '',
  ].filter(Boolean)
  const invalid = [
    grant.state === 'invalid' ? '신청 희망액' : '',
    self.state === 'invalid' ? '자부담' : '',
  ].filter(Boolean)
  const zero = [
    grant.state === 'valid' && grant.value === 0 ? '신청 희망액 0만 원 명시' : '',
    self.state === 'valid' && self.value === 0 ? '자부담 0만 원 명시' : '',
  ].filter(Boolean)
  if (invalid.length) return { total: { state: 'invalid', value: 0 }, missing, zero, overflow:false }
  if (missing.length) return { total: { state: 'missing', value: 0 }, missing, zero, overflow:false }
  const total=grant.value+self.value
  return Number.isSafeInteger(total)?
    {total:{state:'valid',value:total},missing,zero,overflow:false}:
    {total:{state:'invalid',value:0},missing,zero,overflow:true}
}

function budgetFeedback(answers: Record<string, string>): string {
  const entries = budgetRows(answers).filter((row) => !row.empty)
  const expected = expectedTotal(answers)
  const notes: string[] = []
  if (!entries.length) notes.push('집행 계획 미작성 · 입력된 예산 행 없음')
  for (const row of entries) {
    const label = row.index + 1 + '행'
    if (row.missing.length) notes.push(label + ' 보완 필요 · ' + row.missing.join('·') + ' 미입력')
    if (row.invalid.length) notes.push(label + ' 형식 확인 · ' + row.invalid.join('·') + ' 값 오류')
    if (row.amount.state === 'valid' && row.amount.value === 0) notes.push(label + ' 금액 0만 원 명시')
  }
  const invalidAmounts = entries.some((row) => row.amount.state === 'invalid')
  const missingAmounts = entries.some((row) => row.amount.state === 'missing')
  if (invalidAmounts) notes.push('예산 행 합계 계산 보류 · 숫자 형식을 확인하세요')
  else if (missingAmounts) notes.push('입력 금액 소계만 확인 가능 · 금액 미입력 행이 있어 합계 비교 보류')
  else if (entries.length) {
    const planned = entries.reduce((sum, row) => sum + row.amount.value, 0)
    if (!Number.isSafeInteger(planned)) notes.push('예산 행 합계 계산 보류 · 계산 가능한 정수 범위를 넘었습니다')
    else if (expected.total.state === 'valid') {
      const gap = planned - expected.total.value
      if (gap === 0) notes.push('예산 행 합계와 신청액+자부담 합계 일치 · 공고 비목·산출 근거는 원문 확인')
      else
        notes.push(
          '예산 행 합계 ' +
            planned.toLocaleString('ko-KR') +
            '만 원 · 신청액+자부담 ' +
            expected.total.value.toLocaleString('ko-KR') +
            '만 원 · 차이 ' +
            Math.abs(gap).toLocaleString('ko-KR') +
            '만 원 (' +
            (gap > 0 ? '배분 초과' : '배분 부족') +
            ')',
        )
    } else {
      notes.push('예산 행 합계 ' + planned.toLocaleString('ko-KR') + '만 원 · 신청액+자부담 합계 비교 보류')
    }
  }
  if (expected.missing.length) notes.push(expected.missing.join('·') + ' 미입력')
  if (expected.overflow) notes.push('신청액+자부담 합계가 계산 가능한 정수 범위를 넘었습니다')
  else if (expected.total.state === 'invalid') notes.push('신청액 또는 자부담은 만 원 단위 정수로 입력하세요')
  notes.push(...expected.zero)
  return notes.join(' · ')
}

function budgetLines(answers: Record<string, string>): string[] {
  const rows = budgetRows(answers)
  const entries = rows.filter((row) => !row.empty)
  const grant = parseMoney(value(answers, 'grant'))
  const self = parseMoney(value(answers, 'self'))
  if (!entries.length && grant.state === 'missing' && self.state === 'missing') return []
  const lines = ['집행 계획']
  for (const row of entries) {
    const stage = row.stageName || (row.stage ? '[PSST 단계 확인]' : '[PSST 단계 미입력]')
    const item = oneLine(row.item) || '[비목 미입력]'
    const amount =
      row.amount.state === 'invalid'
        ? '[금액 형식 확인: ' + oneLine(row.rawAmount) + ']'
        : moneyText(row.amount)
    const basis = oneLine(row.basis) || '[산출 근거 미입력]'
    lines.push(
      '- ' + (row.index + 1) + '행 · ' + stage + ' · ' + item + ' · ' + amount + ' · 근거 · ' + basis,
    )
  }
  if (!entries.length) lines.push('- 입력된 예산 행 없음')
  const invalidAmount = entries.some((row) => row.amount.state === 'invalid')
  const missingAmount = entries.some((row) => row.amount.state === 'missing')
  const subtotal = entries.reduce(
    (sum, row) => sum + (row.amount.state === 'valid' ? row.amount.value : 0),
    0,
  )
  if (invalidAmount) lines.push('- 예산 행 합계 · 계산 보류 (금액 형식 오류)')
  else if (!Number.isSafeInteger(subtotal)) lines.push('- 예산 행 합계 · 계산 보류 (정수 범위 초과)')
  else if (missingAmount)
    lines.push('- 입력 금액 소계 · ' + subtotal.toLocaleString('ko-KR') + '만 원 (금액 미입력 행 제외)')
  else if (entries.length) lines.push('- 예산 행 합계 · ' + subtotal.toLocaleString('ko-KR') + '만 원')
  else lines.push('- 예산 행 합계 · 미작성')
  lines.push('- 신청 희망액 · ' + moneyText(grant))
  lines.push('- 자부담 · ' + moneyText(self))
  lines.push('- 검토 · ' + budgetFeedback(answers))
  return lines
}

export { lineKeys, budgetKeys, stageNames, evidenceLines, budgetLines, budgetFeedback, parseMoney, budgetRows, expectedTotal }
