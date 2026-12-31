import { screen, type Notice, type Profile } from './company.ts'
import { describe } from './discovery.ts'
import type { Item } from './library.ts'
import { dateToday, fmt } from './logic.ts'
import type { Service } from './model.ts'
import { noticePeriod, noticeSource } from './notices.ts'
import { cancelledNotice } from './agenda.ts'
import { validCalendarDate } from './sourceDates.ts'
import { withdrawalLabel } from './noticeLabels.ts'

type ComparableItem = Extract<Item, {n: Notice}> & {kind:'support'|'benefit'}
export type ComparisonTiming = 'open'|'soon'|'undated'|'closed'|'cancelled'
export const comparisonLimit = 3
export const comparisonVerdicts = {match:'구조화된 조건 일치', unknown:'조건 추가 확인', miss:'조건 불일치'}
export const comparisonTimings = {open:'공고상 기간 내', soon:'공고상 시작 예정', undated:'일정 확인 필요', closed:'기간 종료', cancelled:'모집 취소'}

function comparable(item:Item):item is ComparableItem {
  return item.kind==='support' || item.kind==='benefit'
}

export function comparisonKeys(items:Item[]) {
  return new Set(items.filter(comparable).map(item=>item.id+':'+item.n.version))
}

export type Comparison = {
  item:ComparableItem
  key:string
  result:ReturnType<typeof screen>
  timing:ComparisonTiming
  priority:number
  target:string
  period:string
  source:ReturnType<typeof noticeSource>
}

function compareNotice(item:ComparableItem, profile:Profile, services:Service[], today:string):Comparison {
  const {n}=item
  const result=screen(n,profile,services,today)
  // screen distinguishes benefits from recruitment notices. Compare their known
  // dates too, retaining an explicit uncertainty if no end date is available.
  const timing:ComparisonTiming = cancelledNotice(n) ? 'cancelled' :
    result.timing==='closed' || result.days!==undefined && result.days<0 ? 'closed' :
    result.timing==='soon' ? 'soon' :
      result.timing==='undated'||!validCalendarDate(n.start)||!validCalendarDate(n.end)||result.days===undefined ? 'undated' : 'open'
  const priority=timing==='cancelled' ? 5 : timing==='closed' ? 4 : result.verdict==='miss' ? 3 :
    result.sourceReview&&result.sourceReview.status!=='fresh'?2:
    timing==='open' ? 0 : timing==='soon' ? 1 : 2
  const period=timing==='cancelled' ? withdrawalLabel(n) : n.period || (validCalendarDate(n.start) && !n.end ? fmt(n.start)+' 시작 · 종료일 확인' :
    validCalendarDate(n.end) && !n.start ? fmt(n.end)+' 마감 · 시작일 확인' : noticePeriod(n))
  return {
    item,key:item.id+':'+n.version,result,timing,priority,
    target:describe(n).target,period,source:noticeSource(n),
  }
}

export function compareItems(items:Item[], profile:Profile, services:Service[], today=dateToday()) {
  const seen=new Set<string>()
  const candidates:Comparison[]=[]
  for (const item of items) {
    if (!comparable(item)) continue
    const candidate=compareNotice(item,profile,services,today)
    if (seen.has(candidate.key)) continue
    seen.add(candidate.key)
    candidates.push(candidate)
  }
  const rank = {match:0,unknown:1,miss:2}
  const deadlines=new Map(candidates.map(candidate=>[candidate,validCalendarDate(candidate.item.n.end)?candidate.item.n.end:'9999-12-31']))
  return candidates.sort((a,b)=>a.priority-b.priority ||
    rank[a.result.verdict]-rank[b.result.verdict] ||
    deadlines.get(a)!.localeCompare(deadlines.get(b)!) ||
    a.item.title.localeCompare(b.item.title,'ko') ||
    a.key.localeCompare(b.key))
}

export function retainedSelection(candidates:Comparison[], selected:string[]) {
  return retainedKeys(new Set(candidates.map(candidate=>candidate.key)),selected)
}

export function retainedKeys(available:Set<string>,selected:string[]) {
  return [...new Set(selected)].filter(key=>available.has(key)).slice(0,comparisonLimit)
}

export function toggleComparison(candidates:Comparison[], selected:string[], key:string) {
  const retained=retainedSelection(candidates,selected)
  if (retained.includes(key)) return retained.filter(value=>value!==key)
  if (retained.length>=comparisonLimit || !candidates.some(candidate=>candidate.key===key)) return retained
  return [...retained,key]
}
