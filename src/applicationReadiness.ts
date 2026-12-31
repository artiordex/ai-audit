import { cancelledNotice, noticeActivity } from './agenda.ts'
import { awardKeys, awardLabels, missingDocuments, postAward, validCalendarDate, type Application, type Notice } from './company.ts'
import type { Desk } from './deskBackup.ts'
import { dateToday } from './logic.ts'
import { noticePeriodState, noticeSourceReview } from './sourceDates.ts'
import type { WorkTarget } from './workLinks.ts'

type PendingCheck = {index:number;text:string}

export type ApplicationReadiness = {
  stage:'watch'|'preparing'|'applied'
  timing:'open'|'soon'|'closed'|'undated'
  checked:number
  total:number
  pending:PendingCheck[]
  next?:string
  nextStatus:'none'|'overdue'|'today'|'upcoming'
  missing?:string[]
  deadline?:string
}

export function applicationReadiness(n:Notice,desk:Desk,today=dateToday()):ApplicationReadiness|undefined {
  if(n.kind!=='support'||cancelledNotice(n)) return undefined
  const {key,app}=noticeActivity(n,desk)
  const stage=app?.stage??'watch'
  if(stage==='declined'||stage==='awarded'||stage==='done') return undefined
  const checkedSteps=new Set(desk.steps)
  const pending=n.checklist.flatMap((text,index)=>checkedSteps.has(key+':'+index)?[]:[{index,text}])
  const period=noticePeriodState(n,today).state
  const timing=period==='past'?'closed':period==='upcoming'?'soon':period==='open'?'open':'undated'
  const recordedNext=app?.next
  const next=validCalendarDate(recordedNext)?recordedNext:undefined
  const missing=missingDocuments(app)
  // A personal reminder can legitimately follow an application. Only flag
  // the timing while preparing for an upcoming or open recruitment.
  const deadline=stage!=='applied'&&(timing==='open'||timing==='soon')&&next&&n.end&&next>=n.end&&
    (!n.source||noticeSourceReview(n,today).status!=='unverified')?n.end:undefined
  return {
    stage,timing,checked:n.checklist.length-pending.length,total:n.checklist.length,pending,
    ...(missing.length?{missing}:{}),...(deadline?{deadline}:{}),
    ...(next?{next}:{}),
    nextStatus:!next?'none':next<today?'overdue':next===today?'today':'upcoming',
  }
}

// Missing due dates remain actionable, but must never become calendar dates.
export function outstandingAwards(app:Application,steps:Set<string>,key:string) {
  return awardKeys.flatMap((kind,index)=>{
    if(app.stage!=='awarded'||steps.has(key+':'+(100+index)))return []
    const recorded=app.due?.[kind]
    const due=validCalendarDate(recorded)?recorded:undefined
    const target:WorkTarget=due?`award-check-${index}`:`due-${kind}`
    return [{label:awardLabels[kind],task:postAward[index],target,due}]
  }).sort((a,b)=>(a.due??'9999-12-31').localeCompare(b.due??'9999-12-31'))
}
