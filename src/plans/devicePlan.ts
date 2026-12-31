import { companies, validCalendarDate, type Company } from '../company.ts'
import type { Item } from '../library.ts'
import { dateToday } from '../logic.ts'
import { assessPlan } from './completeness.ts'
import { readGuide } from './guide.ts'
import { readOnlyWebPlan, readWebPlan, webPlanChoices, webPlanIdentity, type WebPlanChoice } from './webStore.ts'

export type DevicePlanOwner={workspaceId:string;company:Company;sessionMarker:string}
export type DeviceDraftState='empty'|'setup'|'draft'|'recovery'|'invalid'|'unavailable'
export type PlanPeriod='open'|'soon'|'closed'|'cancelled'|'unknown'
export type DevicePlanSummary={
  noticeId:string
  version:number
  historical:boolean
  readOnly:boolean
  period:PlanPeriod
  state:DeviceDraftState
  updatedAt:string|null
  remaining:number|null
  recoveryPoints:number
}
type StorageReader=Pick<Storage,'getItem'>

export function verifiedPlanOwner(owner:DevicePlanOwner|null|undefined,company:Company,currentMarker:string):owner is DevicePlanOwner {
  return !!owner&&typeof owner.workspaceId==='string'&&/^[0-9a-f]{32}$/.test(owner.workspaceId)&&
    typeof owner.company==='string'&&Object.hasOwn(companies,owner.company)&&owner.company===company&&
    typeof owner.sessionMarker==='string'&&/^[0-9a-f]{24}$/.test(owner.sessionMarker)&&
    owner.sessionMarker===currentMarker
}

function planPeriod(choice:WebPlanChoice,today:string):PlanPeriod {
  const {notice}=choice
  if(notice.status==='cancelled'||notice.local?.status==='cancelled')return 'cancelled'
  if(notice.local?.status==='closed')return 'closed'
  if(!validCalendarDate(today)||notice.start!==undefined&&!validCalendarDate(notice.start)||
    notice.end!==undefined&&!validCalendarDate(notice.end)||
    notice.start&&notice.end&&notice.start>notice.end)return 'unknown'
  if(notice.end&&notice.end<today)return 'closed'
  if(notice.start&&notice.start>today)return 'soon'
  return notice.start&&notice.end?'open':'unknown'
}

// The input is an exact choice from the public catalog. Only small status
// fields are returned; the draft answers and raw storage are never returned.
function summarizeChoice(storage:StorageReader,owner:DevicePlanOwner,choice:WebPlanChoice,today:string):DevicePlanSummary {
  const loaded=readWebPlan(storage,webPlanIdentity(owner.workspaceId,owner.company,choice.notice))
  const period=planPeriod(choice,today)
  const base={
    noticeId:choice.notice.id,version:choice.notice.version,historical:choice.historical,
    readOnly:readOnlyWebPlan(choice,today)||period==='closed'||period==='cancelled',
    period,updatedAt:null,remaining:null,recoveryPoints:0,
  }
  if(loaded.status!=='ready')return {...base,state:loaded.status}
  const recoveryPoints=loaded.points.length+(loaded.priorRestore?1:0)
  const result={...base,updatedAt:loaded.updatedAt,recoveryPoints}
  const guide=readGuide(loaded.plan.answers)
  const hasAnswers=Object.entries(loaded.plan.answers).some(([key,value])=>
    !['purpose','stage','focus'].includes(key)&&value.trim().length>0)
  if(hasAnswers||guide||loaded.plan.checks.some(Boolean)){
    const {counts}=assessPlan(loaded.plan,guide)
    return {...result,state:hasAnswers?'draft':'setup',remaining:counts.total-counts.recorded}
  }
  return {...result,state:recoveryPoints?'recovery':'empty'}
}

export function devicePlanSummaries(storage:StorageReader,owner:DevicePlanOwner|null|undefined,company:Company,
  currentMarker:string,items:Item[],today=dateToday()) {
  if(!verifiedPlanOwner(owner,company,currentMarker))return undefined
  return webPlanChoices(items).map(choice=>summarizeChoice(storage,owner,choice,today))
}

export function devicePlanStatus(storage:StorageReader,owner:DevicePlanOwner|null|undefined,company:Company,
  currentMarker:string,item:Item,version?:number,today=dateToday()) {
  if(!verifiedPlanOwner(owner,company,currentMarker)||item.kind!=='support')return undefined
  const choices=webPlanChoices([item])
  if(!choices.length)return undefined
  const target=choices.find(choice=>choice.notice.id===item.id&&choice.notice.version===(version??item.n.version))
  if(!target)return {state:'edition-unknown' as const}
  const summary=summarizeChoice(storage,owner,target,today)
  // The requested edition's summary remains independent of other stored editions.
  const otherEditions=choices.filter(choice=>choice.notice.id===target.notice.id&&choice.notice.version!==target.notice.version)
    .map(choice=>summarizeChoice(storage,owner,choice,today))
    .filter(summary=>summary.state!=='empty'&&summary.state!=='unavailable').length
  return {...summary,otherEditions}
}

export function devicePlanHref(value:Pick<DevicePlanSummary,'noticeId'|'version'>) {
  return '/plans/?'+new URLSearchParams({notice:value.noticeId,v:String(value.version)}).toString()
}
