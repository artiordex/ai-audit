import { awardKeys, missingDocuments, postAward, validCalendarDate, type Application, type Notice } from './company.ts'
import type { Desk } from './deskBackup.ts'
import type { Item } from './library.ts'
import type { Service } from './model.ts'
import { noticeSource } from './notices.ts'
import { noticePeriodState, noticeSourceReview, type SourceReview } from './sourceDates.ts'
import { recommend, type Recommendation } from './recommendations.ts'
import { noticeActivity, noticeActivityIndex } from './agenda.ts'
import type { WorkTarget } from './workLinks.ts'

export type MentorPersonalization = {desk:Desk; services:Service[]}
type ProgramItem = Item & {kind:'support'|'benefit';n:Notice}
export type MentorPersonalRequest = {mode:'recommend';kind:'support'|'benefit'|'all'} | {mode:'next'}

export type MentorWork = {
  item:ProgramItem
  stage?:Application['stage']
  started:boolean
  checked:number
  total:number
  pending:string[]
  next:string
  missing?:string[]
  obligations?:{kind:typeof awardKeys[number];task:string;due?:string}[]
  sourceReview:SourceReview
  target:WorkTarget
}
type PersonalRow = {work:MentorWork;recommendation?:Recommendation}
export type PersonalAdvice = {mode:MentorPersonalRequest['mode'];rows:PersonalRow[]}

// Personal recommendations use a small set of explicit, standalone requests.
// Queries with a named program, an industry, or a law continue through the
// existing mentor retrieval flow rather than returning an unrelated profile result.
export function personalMentorRequest(text:string,contextId?:string):MentorPersonalRequest|undefined {
  if (/^(?:내신청준비기록(?:에서)?|내보관함(?:에서)?|내가)(?:다음(?:으로)?)?(?:무엇을준비해야해|준비할일|할일|준비항목)(?:을|를|은|는)?(?:알려줘|알려주세요|보여줘)?$/.test(text)) {
    return {mode:'next'}
  }
  if (/^(?:내조건으로|내조건에맞는|나에게맞게|내게맞게)추천(?:해줘|해주세요)?$/.test(text)) {
    return {mode:'recommend',kind:'all'}
  }
  const match=text.match(/^(?:내조건(?:에|으로)|내상황에|나에게|내게|저에게|우리기업(?:조건)?에|우리회사(?:조건)?에)(?:잘)?(?:맞는|적합한)?(지원사업과지원제도|지원사업|지원제도|정부지원|지원|사업|공고)(?:을|를|이|가)?(?:추천(?:해줘|해주세요)?|알려줘|알려주세요|찾아줘|찾고싶어|보여줘|뭐야)?$/) ??
    (contextId?null:text.match(/^(?:어떤)?(지원사업|지원제도|정부지원|정책지원|사업지원)(?:이있는지|을|를)?(?:추천(?:해줘|해주세요)?|알려줘|알려주세요|찾아줘|찾고싶어|보여줘)?$/))
  if (!match) return undefined
  return {
    mode:'recommend',
    kind:match[1]==='지원제도'?'benefit':['지원사업','사업지원','사업','공고'].includes(match[1])?'support':'all',
  }
}

function availableProgram(item:Item,today:string,afterClose=false,recorded=false,benefitReminder=false):item is ProgramItem {
  if (item.kind!=='support'&&item.kind!=='benefit') return false
  const n=item.n
  const source=noticeSource(n)
  if(!source||!validCalendarDate(today)||validCalendarDate(n.published)&&n.published>today)return false
  const period=noticePeriodState(n,today)
  if(period.state==='cancelled')return false
  if(benefitReminder&&n.kind==='benefit')return true
  if(validCalendarDate(n.start)&&n.start>today||period.state==='upcoming'||period.state==='past'&&!afterClose)return false
  const review=noticeSourceReview(n,today)
  return review.status==='unverified'||period.state==='undated'?recorded:true
}

export function mentorWork(item:Item,desk:Desk,today:string,includeAfterClose=false,index=noticeActivityIndex(desk)):MentorWork|undefined {
  if (item.kind!=='support'&&item.kind!=='benefit') return undefined
  const n=item.n
  const {key,app:application,started}=noticeActivity(n,desk,index)
  const benefitReminder=item.kind==='benefit'&&validCalendarDate(application?.next)
  const stage=item.kind==='benefit'?undefined:application?.stage
  if (!availableProgram(item,today,includeAfterClose&&(stage==='awarded'||stage==='applied'),!!started,benefitReminder)) return undefined
  const sourceReview=noticeSourceReview(n,today)
  const awarded=stage==='awarded'||stage==='done'
  const checklist=awarded?postAward:n.checklist
  const offset=awarded?100:0
  const {steps}=index
  const pending=checklist.filter((_,index)=>!steps.has(key+':'+(index+offset)))
  const obligations=stage==='awarded'?awardKeys.flatMap((kind,index)=>{
    if (steps.has(key+':'+(index+100))) return []
    const due=application?.due?.[kind]
    return [{kind,task:postAward[index],...(validCalendarDate(due)?{due}:{})}]
  }).sort((a,b)=>a.due&&b.due?a.due.localeCompare(b.due):Number(!a.due)-Number(!b.due)):undefined
  const missing=stage==='watch'||stage==='preparing'?missingDocuments(application):[]
  const firstObligation=obligations?.[0]
  const firstPending=checklist.findIndex((_,i)=>!steps.has(key+':'+(i+offset)))
  const nextBeforeObligation=validCalendarDate(application?.next)&&(!firstObligation?.due||application.next<=firstObligation.due)
  const target:WorkTarget=benefitReminder?'next':stage==='applied'?(validCalendarDate(application?.next)?'next':'stage'):
    stage==='done'||stage==='declined'?'record':
    stage==='awarded'?(nextBeforeObligation?'next':firstObligation?(firstObligation.due?`award-check-${awardKeys.indexOf(firstObligation.kind)}`:`due-${firstObligation.kind}`):'record'):
    sourceReview.status!=='fresh'?'conditions':missing.length?'documents':firstPending>=0?`check-${firstPending}`:item.kind==='support'?'stage':'record'

  return {
    item,stage,started:!!started,checked:checklist.length-pending.length,total:checklist.length,
    pending:stage==='applied'||stage==='declined'||stage==='done'?[]:obligations?.map(item=>item.task)??pending,
    next:application?.next??'',
    sourceReview,target,
    ...(missing.length?{missing}:{}),
    ...(obligations?{obligations}:{}),
  }
}

function workDue(work:MentorWork) {
  if(work.stage==='awarded') {
    const earliest=work.obligations?.find(obligation=>obligation.due)?.due
    return [work.next,earliest].filter(validCalendarDate).sort()[0]??'9999-12-31'
  }
  if(work.stage==='applied'||work.sourceReview.status!=='fresh')return validCalendarDate(work.next)?work.next:'9999-12-31'
  return work.next||work.item.n.end||'9999-12-31'
}

export function memberAdvice(request:MentorPersonalRequest,items:Item[],personal:MentorPersonalization,today:string):PersonalAdvice {
  const {desk,services}=personal
  const profile=desk.profiles[desk.company]
  if (!profile.preferences) return {mode:request.mode,rows:[]}
  const index=noticeActivityIndex(desk)
  if (request.mode==='recommend') {
    const candidates=request.kind==='all'?items:items.filter(item=>item.kind===request.kind)
    const rows:PersonalRow[]=[]
    for(const recommendation of recommend(candidates,profile,services,today)) {
      const work=mentorWork(recommendation.item,desk,today,false,index)
      if(work)rows.push({work,recommendation})
      if(rows.length===3)break
    }
    return {mode:'recommend',rows}
  }
  const rows=items.flatMap(item=>{
    if(item.kind==='law'||item.kind==='policy'||!noticeActivity(item.n,desk,index).started)return []
    const work=mentorWork(item,desk,today,true,index)
    return work?.started && work.stage!=='declined' && work.stage!=='done' &&
      (item.kind!=='benefit'||work.pending.length>0||validCalendarDate(work.next)||work.sourceReview.status!=='fresh')&&
      (work.stage!=='awarded'||!!work.obligations?.length||validCalendarDate(work.next)) ? [{work}] : []
  }).sort((a,b)=>workDue(a.work).localeCompare(workDue(b.work))||a.work.item.id.localeCompare(b.work.item.id)).slice(0,3)
  return {mode:'next',rows}
}
