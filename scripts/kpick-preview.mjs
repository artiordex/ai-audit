import { isDeepStrictEqual } from 'node:util'
import { noticePeriodState, noticeSourceReview } from '../src/sourceDates.ts'

function emptyCounts() {
  return {
    affected:0,new:0,amended:0,withdrawn:0,republished:0,rechecked:0,unchanged:0,
    backfilled:0,historicalRechecked:0,periodChanged:0,currentCancelled:0,expired:0,needsRecheck:0,
  }
}

function current(editions,curated) {
  const result = new Map(curated.map(record=>[record.id,record]))
  for (const record of editions) result.set(record.id,record)
  return result
}

function period(record) {
  if (record.start && record.end) return {start:record.start,end:record.end}
  return {period:record.period ?? (record.kind==='benefit'?'이용기관에 확인':'개별 공고에서 확인')}
}

function publicFacts(record) {
  const guide=record.guide&&{...record.guide,purposes:[...record.guide.purposes].sort(),keywords:[...record.guide.keywords].sort()}
  return {
    title:record.title,agency:record.agency,summary:record.summary,guide,
    period:period(record),benefit:record.benefit,rules:record.rules,checklist:record.checklist,
  }
}

// All classification is based on validated, sorted editions. Only aggregates
// cross this boundary. A historical backfill does not update the current source.
export function programPreview(before,after,touched,curated,today) {
  const previous = current(before,curated)
  const latest = current(after,curated)
  const byKind = {support:emptyCounts(),benefit:emptyCounts(),policy:emptyCounts()}
  for (const id of touched) {
    const old = previous.get(id)
    const next = latest.get(id)
    const counts = byKind[next.kind]
    counts.affected++
    if (!old) counts.new++
    else if (old.status!=='cancelled' && next.status==='cancelled') counts.withdrawn++
    else if (old.status==='cancelled' && next.status!=='cancelled') counts.republished++
    else if (!isDeepStrictEqual(publicFacts(old),publicFacts(next))) counts.amended++
    else if (old.version===next.version && next.source.checked>old.source?.checked) counts.rechecked++
    else counts.unchanged++
    if (old && !isDeepStrictEqual(period(old),period(next))) counts.periodChanged++
    const periodState = noticePeriodState(next,today)
    if (periodState.state==='cancelled') counts.currentCancelled++
    else {
      if (periodState.state==='past') counts.expired++
      if (noticeSourceReview(next,today).status==='stale') counts.needsRecheck++
    }
  }
  const oldEditions = new Map(before.map(record=>[record.id+':'+record.version,record]))
  for (const record of after) {
    if (!touched.has(record.id) || record.version>=latest.get(record.id).version) continue
    const counts = byKind[record.kind]
    const old = oldEditions.get(record.id+':'+record.version)
    if (!old) counts.backfilled++
    else if (record.source.checked>old.source.checked) counts.historicalRechecked++
  }
  return {byKind}
}
