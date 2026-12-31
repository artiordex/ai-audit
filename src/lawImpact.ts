import type { Edition, PortalRecord } from './catalog.ts'
import type { Criterion, Service } from './model.ts'
import { fmt, priorities, tagMatch, tags } from './logic.ts'
import { validCalendarDate } from './sourceDates.ts'

interface Change {
  label: string
  before: string
  after: string
}

export interface LawImpact {
  previous?: Edition
  basis?: Edition
  changes: Change[]
  services: { service: Service; criteria: Criterion[] }[]
}

function hasDates(record: PortalRecord) {
  return validCalendarDate(record.effective)&&validCalendarDate(record.published)
}

function compareDates(a: PortalRecord, b: PortalRecord) {
  return a.effective.localeCompare(b.effective) || a.published.localeCompare(b.published)
}

function lawId(record: PortalRecord) {
  return /^\d{1,32}$/.test(record.law_id)?record.law_id.replace(/^0+/,''):''
}

function relatedEditions(editions: Edition[], current: Edition) {
  const id = lawId(current.record)
  const related = editions.filter(({record}) =>
    record.kind===current.record.kind&&record.serial!==current.record.serial&&
    (record.title===current.record.title||!!id&&lawId(record)===id))
  const knownIds = new Set([id, ...related.map(e => lawId(e.record))].filter(Boolean))
  const ambiguous = !id && knownIds.size > 1
  const matches = ambiguous ? [] : related.filter(({record}) => {
    const otherId = lawId(record)
    return otherId && id ? otherId === id : knownIds.size <= 1
  })
  return {matches,ambiguous}
}

function history(editions: Edition[], current: Edition) {
  if (!hasDates(current.record)) return []
  return relatedEditions(editions,current).matches
    .filter(({record})=>hasDates(record)&&compareDates(record,current.record)<0)
    .sort((a,b)=>compareDates(b.record,a.record))
}

export type LawEditionStatus = 'registered'|'upcoming'|'historical'|'ambiguous'
export const lawEditionLabels:Record<LawEditionStatus,string>={
  registered:'등록 범위 최신 판본',upcoming:'등록상 시행 예정',historical:'이전 등록 판본',ambiguous:'판본 관계 확인 필요',
}
// This describes chronology within the supplied catalogue only.
export function lawEditionStatus(editions:Edition[],current:Edition,today:string):LawEditionStatus {
  if(!validCalendarDate(today)||!hasDates(current.record))return 'ambiguous'
  const {matches,ambiguous}=relatedEditions(editions,current)
  const dated=matches.filter(({record})=>hasDates(record)&&record.published<=today)
  if(ambiguous||dated.some(({record})=>compareDates(record,current.record)===0))return 'ambiguous'
  if(current.record.effective>today||current.record.published>today)return 'upcoming'
  if(dated.some(({record})=>record.effective<=today&&compareDates(record,current.record)>0))return 'historical'
  return 'registered'
}

// Automatic navigation follows only an explicitly registered legal identity.
// A shared title or an ambiguous pair of dates cannot establish succession.
export function lawEditionSuccessors(editions:Edition[],current:Edition,today:string):Edition[] {
  const id=lawId(current.record)
  if(!id||!validCalendarDate(today)||!hasDates(current.record))return []
  const family=relatedEditions(editions,current).matches.filter(({record})=>lawId(record)===id&&hasDates(record)&&record.published<=today)
  if(family.some(({record})=>compareDates(record,current.record)===0))return []
  const later=family.filter(({record})=>compareDates(record,current.record)>0)
  return later.filter(edition=>family.filter(other=>compareDates(other.record,edition.record)===0).length===1)
    .sort((a,b)=>compareDates(b.record,a.record))
}

function metadataChanges(previous: Edition, current: Edition): Change[] {
  const before = previous.record
  const after = current.record
  const fields: Change[] = [
    {label:'법령명', before:before.title, after:after.title},
    {label:'일련번호', before:before.serial, after:after.serial},
    {label:'공포·발령번호', before:before.number, after:after.number},
    {label:'공포·발령일', before:fmt(before.published), after:fmt(after.published)},
    {label:'시행일', before:fmt(before.effective), after:fmt(after.effective)},
    {label:'소관 기관', before:before.agency, after:after.agency},
    {label:'제정·개정 구분', before:before.change, after:after.change},
  ]
  return fields.filter(field => field.before !== field.after).map(field => ({
    label:field.label, before:field.before || '미확인', after:field.after || '미확인',
  }))
}

function describeCriterion(c: Criterion) {
  return [c.article, tags[c.tag], c.question, c.action, `우선순위 ${priorities[c.priority]}`].join(' · ')
}

function criterionChanges(before: Criterion[], after: Criterion[]): Change[] {
  const newer = new Map(after.map(c => [c.id, c]))
  const older = new Map(before.map(c => [c.id, c]))
  const changes: Change[] = []
  for (const c of before) {
    const next = newer.get(c.id)
    if (!next) {
      changes.push({label:`삭제 기준 ${c.id}`, before:describeCriterion(c), after:'—'})
      continue
    }
    const fields = [
      {before:c.article, after:next.article},
      {before:tags[c.tag], after:tags[next.tag]},
      {before:c.question, after:next.question},
      {before:c.action, after:next.action},
      {before:`우선순위 ${priorities[c.priority]}`, after:`우선순위 ${priorities[next.priority]}`},
    ].filter(field => field.before !== field.after)
    if (fields.length) changes.push({
      label:`변경 기준 ${c.id}`,
      before:fields.map(f => f.before).join(' · '),
      after:fields.map(f => f.after).join(' · '),
    })
  }
  for (const c of after) {
    if (!older.has(c.id)) changes.push({label:`추가 기준 ${c.id}`, before:'—', after:describeCriterion(c)})
  }
  return changes
}

export function lawImpact(editions: Edition[], current: Edition, services: Service[]): LawImpact {
  const earlier = history(editions, current)
  // A serial or collection timestamp cannot resolve two equally dated editions.
  const uniqueDate = (edition: Edition) =>
    earlier.filter(other => compareDates(edition.record, other.record) === 0).length === 1
  const previous = earlier[0] && uniqueDate(earlier[0]) ? earlier[0] : undefined
  const basis = current.pack ? current : earlier.find(e => e.pack && uniqueDate(e))
  const changes = previous ? metadataChanges(previous, current) : []
  if (previous?.pack && current.pack) {
    changes.push(...criterionChanges(previous.pack.criteria, current.pack.criteria))
  }
  const criteria = basis?.pack?.criteria ?? []
  return {
    previous, basis, changes,
    services: services.map(service => ({service, criteria:criteria.filter(c => tagMatch(service, c.tag))}))
      .filter(entry => entry.criteria.length > 0),
  }
}
