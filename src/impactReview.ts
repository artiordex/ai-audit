import { companies, personalAudience, screen, validCalendarDate, type Company } from './company.ts'
import { companyImpact, registeredNotice } from './companyImpact.ts'
import type { Edition } from './catalog.ts'
import type { Desk } from './deskBackup.ts'
import type { Item } from './library.ts'
import { dateToday } from './logic.ts'
import type { Service } from './model.ts'
import { noticeSourceReview, type SourceReview } from './sourceDates.ts'

export const impactReviewStages={
  planned:'확인 예정',reviewing:'검토 중',recorded:'검토 기록 완료',
} as const
export const impactFollowups={
  none:'선택 안 함',source:'원문·판본 재확인',scope:'적용 대상·예외 확인',evidence:'검토 근거 확인',conditions:'세부 조건 재확인',
} as const
export type ImpactReviewStage=keyof typeof impactReviewStages
export type ImpactFollowup=keyof typeof impactFollowups
export interface ImpactReviewRecord {
  stage:ImpactReviewStage
  due:string
  next:string
  followup:ImpactFollowup
}
export type ImpactReviews=Record<string,ImpactReviewRecord>
export const impactReviewLimit=500
export const defaultImpactReview=():ImpactReviewRecord=>({stage:'planned',due:'',next:'',followup:'none'})

type ReviewKey=
  {company:Company;kind:'law';recordKind:'법령'|'행정규칙';serial:string;criterionId:string;serviceId:string} |
  {company:Company;kind:'policy';noticeId:string;version:number;index:number}

export function parseImpactReviewKey(value:unknown):ReviewKey|undefined {
  if(typeof value!=='string')return
  const [owner,kind,...rest]=value.split(':')
  if(!Object.hasOwn(companies,owner))return
  const company=owner as Company
  if(kind==='law'&&rest.length===4){
    const [recordKind,serial,criterionId,serviceId]=rest
    if((recordKind==='법령'||recordKind==='행정규칙')&&/^[0-9]{1,32}$/.test(serial)&&/[1-9]/.test(serial)&&
      /^[A-Z]{2,6}-[0-9]{2,4}$/.test(criterionId)&&/^SVC-00[1-5]$/.test(serviceId)){
      return {company,kind,recordKind,serial,criterionId,serviceId}
    }
  }
  if(kind==='policy'&&rest.length===3){
    const [noticeId,version,index]=rest
    if(/^[a-z-]{1,40}$/.test(noticeId)&&/^[1-9][0-9]{0,3}$/.test(version)&&/^(?:0|[1-9]|[12][0-9])$/.test(index)){
      return {company,kind,noticeId,version:Number(version),index:Number(index)}
    }
  }
}

function recordObject(value:unknown):value is Record<string,unknown> {
  return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
    [Object.prototype,null].includes(Object.getPrototypeOf(value))
}
const optionalDate=(value:unknown)=>value===''||validCalendarDate(value)

export function validImpactReviewRecord(value:unknown):value is ImpactReviewRecord {
  if(!recordObject(value)||Object.keys(value).length!==4||
    !['stage','due','next','followup'].every(key=>Object.hasOwn(value,key)))return false
  return typeof value.stage==='string'&&Object.hasOwn(impactReviewStages,value.stage)&&
    optionalDate(value.due)&&optionalDate(value.next)&&typeof value.followup==='string'&&
    Object.hasOwn(impactFollowups,value.followup)&&(value.followup!=='none'||value.next==='')
}

export function validImpactReviews(value:unknown,company?:Company):value is ImpactReviews {
  if(!recordObject(value)||company!==undefined&&!Object.hasOwn(companies,company))return false
  const entries=Object.entries(value)
  return entries.length<=impactReviewLimit&&entries.every(([key,record])=>{
    const parsed=parseImpactReviewKey(key)
    return !!parsed&&(!company||parsed.company===company)&&validImpactReviewRecord(record)
  })
}

export interface ImpactReviewTarget {
  key:string
  kind:'law'|'policy'
  title:string
  task:string
  href:string
  retained?:true
  sourceReview?:SourceReview
}

export function pendingImpactReviewDates(record?:ImpactReviewRecord) {
  if(!record)return {due:'',next:''}
  return {
    due:record.stage!=='recorded'&&validCalendarDate(record.due)?record.due:'',
    next:record.followup!=='none'&&validCalendarDate(record.next)?record.next:'',
  }
}
export function earliestImpactReviewDate(record?:ImpactReviewRecord) {
  const {due,next}=pendingImpactReviewDates(record)
  return [due,next].filter(Boolean).sort()[0]??''
}
export function hasPendingImpactReview(record?:ImpactReviewRecord) {
  return !!record&&(record.stage!=='recorded'||record.followup!=='none')
}
export type ImpactReviewOrder='due'|'document'
export function orderImpactReviewTargets(targets:ImpactReviewTarget[],records:ImpactReviews,order:ImpactReviewOrder='due') {
  if(order==='document')return [...targets]
  function priority(record?:ImpactReviewRecord) {
    if(earliestImpactReviewDate(record))return 0
    if(hasPendingImpactReview(record))return 1
    return record?3:2
  }
  return [...targets].sort((a,b)=>{
    const left=records[a.key],right=records[b.key]
    const rank=priority(left)-priority(right)
    if(rank)return rank
    return earliestImpactReviewDate(left).localeCompare(earliestImpactReviewDate(right))
  })
}

// Current targets are derived whenever records are viewed or alerted on.
// No review record is copied when a service, edition or account scope changes.
export function impactReviewTargets(items:Item[],editions:Edition[],desk:Desk,services:Service[],today=dateToday()):ImpactReviewTarget[] {
  const company=desk.company
  if(personalAudience(desk.profiles[company].preferences?.audience))return []
  const {laws,policies}=companyImpact(items,editions,desk,services,today)
  const targets:ImpactReviewTarget[]=[]
  const add=(target:ImpactReviewTarget)=>{
    if(parseImpactReviewKey(target.key))targets.push(target)
  }
  for(const law of laws) {
    if(!['registered','upcoming'].includes(law.status)||law.impact.basis!==law.item.edition)continue
    const {kind,serial}=law.item.edition.record
    for(const {criterion,services} of law.criteria) {
      for(const service of services) {
        add({key:[company,'law',kind,serial,criterion.id,service.id].join(':'),kind:'law',title:law.item.title,
          task:[criterion.article,service.name,criterion.action].join(' · '),href:law.item.href,sourceReview:law.sourceReview})
      }
    }
  }
  const latest=new Map<string,number>()
  for(const item of items)if(item.kind==='policy')latest.set(item.id,Math.max(latest.get(item.id)??0,item.n.version))
  for(const policy of policies) {
    const {item}=policy
    if(latest.get(item.id)!==item.n.version)continue
    for(const [index,task] of item.n.checklist.entries()) {
      add({key:[company,'policy',item.id,item.n.version,index].join(':'),kind:'policy',
        title:item.title,task,href:item.href,sourceReview:policy.sourceReview})
    }
  }
  // A saved check on the same registered policy edition is an explicit
  // task even when its discovery interest is removed. Only the existing
  // positions remain active, without adding other checklist items.
  const included=new Set(targets.map(target=>target.key))
  for(const item of items) {
    if(item.kind!=='policy'||item.n.status==='cancelled'||latest.get(item.id)!==item.n.version||
      !registeredNotice(item.n,today)||screen(item.n,desk.profiles[company],services,today).verdict==='miss')continue
    for(const [index,task] of item.n.checklist.entries()) {
      const key=[company,'policy',item.id,item.n.version,index].join(':')
      if(!included.has(key)&&validImpactReviewRecord(desk.impactReviews?.[key])){
        add({key,kind:'policy',title:item.title,task,href:item.href,retained:true,sourceReview:noticeSourceReview(item.n,today)})
      }
    }
  }
  return [...new Map(targets.map(target=>[target.key,target])).values()]
}
