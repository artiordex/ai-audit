import type { Notice } from './company.ts'
import { dateToday, daysLeft } from './logic.ts'

export const SOURCE_REVIEW_DAYS=30

export function validCalendarDate(value:unknown):value is string {
  return typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value
}

// Check timestamps are compared by Korean calendar date, independent of the browser zone.
export function checkedDate(value:string|undefined):string|undefined {
  if(!value)return undefined
  if(/^\d{4}-\d\d-\d\d$/.test(value))return validCalendarDate(value)?value:undefined
  if(!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)||
    !validCalendarDate(value.slice(0,10))||!Number.isFinite(Date.parse(value)))return undefined
  const day=new Date(Date.parse(value)+9*3600000).toISOString().slice(0,10)
  return validCalendarDate(day)?day:undefined
}

export function formatCheckedDate(value?:string) {
  return checkedDate(value)?.replaceAll('-','.')??'미확인'
}

export type SourceReview={
  status:'fresh'|'stale'|'unverified'
  checked?:string
  age?:number
  reason?:'missing'|'invalid'|'future'|'chronology'
}

export function sourceReview(checked:string|undefined,today=dateToday(),published?:string):SourceReview {
  const day=checkedDate(checked)
  if(!checked)return {status:'unverified',reason:'missing'}
  if(!day||!validCalendarDate(today)||published&&!validCalendarDate(published))
    return {status:'unverified',reason:'invalid',...(day?{checked:day}:{})}
  if(day>today||published&&published>today)return {status:'unverified',reason:'future',checked:day}
  if(published&&published>day)return {status:'unverified',reason:'chronology',checked:day}
  const age=daysLeft(today,day)
  return {status:age>SOURCE_REVIEW_DAYS?'stale':'fresh',checked:day,age}
}

export function noticeSourceReview(n:Notice,today=dateToday()):SourceReview {
  const result=sourceReview(n.source?.checked,today,n.published)
  if(n.kind==='support'&&!n.published)return {status:'unverified',reason:'missing',...(result.checked?{checked:result.checked}:{})}
  return result
}

export type NoticePeriodState={
  state:'open'|'upcoming'|'past'|'cancelled'|'undated'|'benefit'|'guide'
  days?:number
}

export function noticePeriodState(n:Notice,today=dateToday()):NoticePeriodState {
  const start=validCalendarDate(n.start)?n.start:undefined
  const end=validCalendarDate(n.end)?n.end:undefined
  const days=end&&validCalendarDate(today)?daysLeft(end,today):undefined
  const state=(state:NoticePeriodState['state']):NoticePeriodState=>({...((days===undefined)?{}:{days}),state})
  if(n.status==='cancelled'||n.local?.status==='cancelled')return state('cancelled')
  if(n.kind==='policy')return state('guide')
  if(!validCalendarDate(today)||n.start!==undefined&&!start||n.end!==undefined&&!end||start&&end&&start>end)return {state:'undated'}
  if(n.local?.status==='closed'||days!==undefined&&days<0)return state('past')
  if(n.kind==='support'&&(!start||!end))return {state:'undated'}
  if(start&&start>today)return state('upcoming')
  return state(n.kind==='benefit'?'benefit':'open')
}

/** A dated, recently reviewed source may enter current program discovery.
 * Standing benefits still require the institution's actual availability check.
 */
export function currentProgramCandidate(n:Notice,today=dateToday()) {
  if(noticeSourceReview(n,today).status!=='fresh')return false
  const {state}=noticePeriodState(n,today)
  return n.kind==='support'&&state==='open'||n.kind==='benefit'&&state==='benefit'
}

export function sourceReviewMessage(review:SourceReview) {
  if(review.status==='stale')return '원문 재확인 필요 · 확인 후 '+review.age+'일'
  if(review.status==='unverified')return review.reason==='future'?'출처 날짜 미확인 · 미래 날짜 포함':
    review.reason==='chronology'?'출처 날짜 미확인 · 게시일과 확인일 순서 확인':
      '출처 날짜 미확인'
  return ''
}
