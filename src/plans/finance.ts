// =============================================================================
// 파일명: finance.ts
// 경로: src/plans/finance.ts
// 목적: 시장규모·단위경제성·3개년 단순 재무전망을 입력하고 산식과 근거를 정리함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================

const financeMarkets = [
  { key: 'finTam', name: 'TAM', formula: 'finTamFormula', source: 'finTamSource' },
  { key: 'finSam', name: 'SAM', formula: 'finSamFormula', source: 'finSamSource' },
  { key: 'finSom', name: 'SOM', formula: 'finSomFormula', source: 'finSomSource' },
] as const

const financeYears = [
  { name: '1년 차', revenue: 'finY1Revenue', cost: 'finY1Cost', basis: 'finY1Basis' },
  { name: '2년 차', revenue: 'finY2Revenue', cost: 'finY2Cost', basis: 'finY2Basis' },
  { name: '3년 차', revenue: 'finY3Revenue', cost: 'finY3Cost', basis: 'finY3Basis' },
] as const

type FinanceAmount = { state: 'missing' | 'error' } | { state: 'zero' | 'value'; value: number }

function financeAmount(a: Record<string, string>, key: string): FinanceAmount {
  const raw = (a[key] || '').trim()
  if (!raw) return { state: 'missing' }
  if (!/^\d{1,12}$/.test(raw)) return { state: 'error' }
  const value = Number(raw)
  if (!Number.isSafeInteger(value)) return { state: 'error' }
  return value === 0 ? { state: 'zero', value } : { state: 'value', value }
}

function financeAmountText(amount: FinanceAmount): string {
  if (amount.state === 'missing') return '미입력'
  if (amount.state === 'error') return '형식 오류'
  if (amount.state === 'zero' || amount.state === 'value')
    return `${amount.value.toLocaleString('ko-KR')}만 원`
  return '형식 오류'
}

function financeDifference(revenue: FinanceAmount, cost: FinanceAmount): number | undefined {
  if (
    (revenue.state !== 'zero' && revenue.state !== 'value') ||
    (cost.state !== 'zero' && cost.state !== 'value')
  )
    return undefined
  return revenue.value - cost.value
}

function financeLines(a: Record<string, string>): string[] {
  const lines = ['시장·재무 입력 초안', '금액 단위 · 만 원 정수', '']
  for (const { key, name, formula, source } of financeMarkets) {
    lines.push(`${name} · ${financeAmountText(financeAmount(a, key))}`)
    lines.push(`산식 · ${(a[formula] || '').trim() || '미입력'}`)
    lines.push(`출처·기준일 · ${(a[source] || '').trim() || '미입력'}`, '')
  }
  const ltv = financeAmount(a, 'finLtv')
  const cac = financeAmount(a, 'finCac')
  const ratio =
    ltv.state === 'zero' || ltv.state === 'value'
      ? cac.state === 'value'
        ? `${(ltv.value / cac.value).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}배`
        : cac.state === 'zero'
          ? '계산 불가 · CAC 0'
          : '산출 보류'
      : '산출 보류'
  lines.push(`LTV · ${financeAmountText(ltv)}`)
  lines.push(`LTV 근거 · ${(a.finLtvBasis || '').trim() || '미입력'}`)
  lines.push(`CAC · ${financeAmountText(cac)}`)
  lines.push(`CAC 근거 · ${(a.finCacBasis || '').trim() || '미입력'}`)
  lines.push(`LTV/CAC · ${ratio}`, '', '3개년 단순 전망 · 차액 = 매출 − 비용')
  for (const { name, revenue: revenueKey, cost: costKey, basis } of financeYears) {
    const revenue = financeAmount(a, revenueKey)
    const cost = financeAmount(a, costKey)
    const difference = financeDifference(revenue, cost)
    lines.push(
      `${name} · 매출 ${financeAmountText(revenue)} · 비용 ${financeAmountText(cost)} · 차액 ${difference === undefined ? '산출 보류' : `${difference.toLocaleString('ko-KR')}만 원`}`,
    )
    lines.push(`근거 · ${(a[basis] || '').trim() || '미입력'}`)
  }
  lines.push('', `주요 위험 · ${(a.finRisk || '').trim() || '미입력'}`)
  lines.push(`대응 방안 · ${(a.finResponse || '').trim() || '미입력'}`)
  return lines
}

function financeFeedback(a: Record<string, string>): string {
  const errors: string[] = []
  const missing: string[] = []
  const anomalies: string[] = []
  const amounts = new Map<string, FinanceAmount>()
  const read = (key: string, label: string) => {
    const amount = financeAmount(a, key)
    amounts.set(key, amount)
    if (amount.state === 'error') errors.push(`${label} 숫자 형식`)
    return amount
  }

  for (const { key, name, formula, source } of financeMarkets) {
    const amount = read(key, name)
    if (amount.state === 'missing') missing.push(`${name} 규모`)
    if (!a[formula]?.trim()) missing.push(`${name} 산식`)
    if (!a[source]?.trim()) missing.push(`${name} 출처·기준일`)
  }
  const tam = amounts.get('finTam')!
  const sam = amounts.get('finSam')!
  const som = amounts.get('finSom')!
  if (
    (tam.state === 'zero' || tam.state === 'value') &&
    (sam.state === 'zero' || sam.state === 'value') &&
    sam.value > tam.value
  ) {
    anomalies.push('SAM이 TAM보다 큼 · 범위와 산식 확인')
  }
  if (
    (sam.state === 'zero' || sam.state === 'value') &&
    (som.state === 'zero' || som.state === 'value') &&
    som.value > sam.value
  ) {
    anomalies.push('SOM이 SAM보다 큼 · 범위와 산식 확인')
  }

  const ltv = read('finLtv', 'LTV')
  const cac = read('finCac', 'CAC')
  if (!a.finLtvBasis?.trim()) missing.push('LTV 단위·기간·산식·출처')
  if (!a.finCacBasis?.trim()) missing.push('CAC 단위·기간·산식·출처')
  const ratio =
    ltv.state === 'zero' || ltv.state === 'value'
      ? cac.state === 'value'
        ? `${(ltv.value / cac.value).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}배`
        : cac.state === 'zero'
          ? '산출 불가 · CAC 0'
          : '산출 보류'
      : '산출 보류'

  for (const { name, revenue, cost, basis } of financeYears) {
    const sales = read(revenue, `${name} 매출`)
    const spend = read(cost, `${name} 비용`)
    if (sales.state === 'missing') missing.push(`${name} 매출`)
    if (spend.state === 'missing') missing.push(`${name} 비용`)
    if (!a[basis]?.trim()) missing.push(`${name} 매출·비용 근거`)
    const difference = financeDifference(sales, spend)
    if (difference !== undefined && difference < 0) {
      anomalies.push(`${name} 매출−비용 차액 음수 ${difference.toLocaleString('ko-KR')}만 원`)
    }
  }
  if (!a.finRisk?.trim()) missing.push('주요 위험')
  if (!a.finResponse?.trim()) missing.push('위험 대응')

  return [
    `수치 이상 · ${anomalies.join(' / ') || '없음'}`,
    `입력 형식 오류 · ${errors.join(' / ') || '없음'}`,
    `보완 ${missing.length}건 · ${missing.slice(0, 2).join(' / ') || '없음'}${missing.length > 2 ? ' 외 ' + (missing.length - 2) + '건' : ''}`,
    `LTV/CAC · ${ratio} · 산술 비교만 표시함`,
  ].join('\n')
}

export { financeMarkets, financeYears, financeLines, financeFeedback, financeAmount, financeDifference }
