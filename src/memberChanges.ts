import type { Application, Company, Profile } from './company.ts'
import type { ImpactReviewRecord } from './impactReview.ts'
import { receiptLimit } from './alerts.ts'
import { memberWriteFits, validRecord, type MemberRecord } from './memberRecord.ts'

// Keep workflows atomic. A stage, its checklist, award dates and application
// documents must never be pieced together from conflicting edits.
type Unit=
  | {group:'profile';value:Profile}
  | {group:'saved';key:string}
  | {group:'work';key:string;application?:Application;steps:string[]}
  | {group:'reviews';key:string;value:ImpactReviewRecord}
  | {group:'alerts';key:string}
type Group=Unit['group']
export const changeGroups={
  profile:'맞춤 설정',saved:'관심 자료',work:'신청·확인 항목',reviews:'검토 기록',alerts:'알림 읽음',
} as const
export type ChangeSummary={
  groups:{group:Group;local:number;remote:number;overlap:number}[]
  outcome:'merge'|'already-saved'|'overlap'|'limit'|'profile'
}

function units(record:MemberRecord){
  const result=new Map<string,Unit>()
  result.set('profile',{group:'profile',value:record.profile})
  for(const key of record.saved)result.set('saved:'+key,{group:'saved',key})
  const work=new Map<string,Extract<Unit,{group:'work'}>>()
  for(const [key,application] of Object.entries(record.applications)){
    work.set(key,{group:'work',key,application,steps:[]})
  }
  for(const step of record.steps){
    const key=step.slice(0,step.lastIndexOf(':'))
    const row=work.get(key)??{group:'work' as const,key,steps:[] as string[]}
    row.steps.push(step)
    work.set(key,row)
  }
  for(const [key,row] of work){
    row.steps.sort()
    result.set('work:'+key,row)
  }
  for(const [key,value] of Object.entries(record.impactReviews??{}))result.set('reviews:'+key,{group:'reviews',key,value})
  for(const key of record.readAlerts??[])result.set('alerts:'+key,{group:'alerts',key})
  return result
}

function equal(left:unknown,right:unknown):boolean{
  if(left===right)return true
  if(!left||!right||typeof left!=='object'||typeof right!=='object'||Array.isArray(left)!==Array.isArray(right))return false
  const entries=Object.entries(left)
  return entries.length===Object.keys(right).length&&entries.every(([key,value])=>
    Object.hasOwn(right,key)&&equal(value,(right as Record<string,unknown>)[key]))
}

// Alert receipts are stored newest first. Existing receipts moved in front
// of their prior relative order have been read again in that snapshot.
function reorderedReceipts(base:string[],side:string[],retained?:ReadonlySet<string>) {
  const baseSet=new Set(base),sideSet=new Set(side)
  const commonBase=base.filter(id=>sideSet.has(id)&&(!retained||retained.has(id)))
  const commonSide=side.filter(id=>baseSet.has(id)&&(!retained||retained.has(id)))
  const rank=new Map(commonBase.map((id,index)=>[id,index]))
  let cut=commonSide.length,right=Number.POSITIVE_INFINITY
  for(let index=commonSide.length-1;index>=0;index--){
    const position=rank.get(commonSide[index])!
    if(position>=right)break
    right=position
    cut=index
  }
  return new Set(commonSide.slice(0,cut))
}

function mergeReceiptOrder(base:string[],local:string[],remote:string[],retained:Set<string>) {
  const baseSet=new Set(base)
  const promoted=(side:string[])=>{
    const moved=reorderedReceipts(base,side,retained)
    return side.filter(id=>retained.has(id)&&(!baseSet.has(id)||moved.has(id)))
  }
  const result:string[]=[],seen=new Set<string>()
  const add=(id:string)=>{if(retained.has(id)&&!seen.has(id)){seen.add(id);result.push(id)}}
  // Remote receipts have already reached the server. Keep their order first;
  // local-only reads follow, then surviving history in its base order.
  for(const id of promoted(remote))add(id)
  for(const id of promoted(local))add(id)
  for(const id of base)add(id)
  for(const id of remote)add(id)
  for(const id of local)add(id)
  return result.slice(0,receiptLimit)
}

// A missing HTTP reply does not say whether a transaction committed. Only a
// fresh snapshot from the same workspace can justify retrying the write. The
// records here have already passed the member schema at the boundary.
export function resolveUnconfirmedWrite(knownRevision:number,serverRevision:number,
  known:MemberRecord,attempted:MemberRecord,current:MemberRecord,server:MemberRecord){
  if(serverRevision<knownRevision||serverRevision===knownRevision&&!equal(known,server))return 'invalid'
  if(equal(server,current))return 'confirmed'
  if(serverRevision===knownRevision)return 'retry'
  if(serverRevision===knownRevision+1&&equal(attempted,server))return 'continue'
  return 'compare'
}

export const sameMemberRecord=(sent:MemberRecord,received:MemberRecord)=>equal(sent,received)

// Called only for snapshots of the same server-confirmed workspace. No
// records or identifiers are included in the summary used by the dialog.
export function compareMemberChanges(company:Company,base:MemberRecord,local:MemberRecord,remote:MemberRecord,revision?:number):
  {summary:ChangeSummary;merged?:MemberRecord}{
  if(![base,local,remote].every(row=>validRecord(row,company)))throw new Error('invalid comparison')
  const initial=units(base),mine=units(local),theirs=units(remote)
  const baseAlerts=base.readAlerts??[],localAlerts=local.readAlerts??[],remoteAlerts=remote.readAlerts??[]
  const localReordered=reorderedReceipts(baseAlerts,localAlerts)
  const remoteReordered=reorderedReceipts(baseAlerts,remoteAlerts)
  const groups=(Object.keys(changeGroups) as Group[]).map(group=>({group,local:0,remote:0,overlap:0}))
  const merged:MemberRecord={profile:remote.profile,saved:[],steps:[],applications:{}}
  let pending=false
  for(const key of new Set([...mine.keys(),...theirs.keys(),...initial.keys()])){
    const before=initial.get(key),a=mine.get(key),b=theirs.get(key)
    const group=(a??b??before)!.group
    const alertKey=group==='alerts'?((a??b??before) as Extract<Unit,{group:'alerts'}>).key:undefined
    const localChanged=!equal(before,a)||!!alertKey&&localReordered.has(alertKey)
    const remoteChanged=!equal(before,b)||!!alertKey&&remoteReordered.has(alertKey)
    const localReadNotStored=!!alertKey&&localReordered.has(alertKey)&&!remoteReordered.has(alertKey)
    const row=groups.find(row=>row.group===group)!
    if(localChanged)row.local++
    if(remoteChanged)row.remote++
    if(localChanged&&(!equal(a,b)||localReadNotStored)){
      pending=true
      if(remoteChanged)row.overlap++
    }
    const selected=localChanged?a:b
    if(!selected)continue
    switch(selected.group){
      case 'profile':merged.profile=selected.value;break
      case 'saved':merged.saved.push(selected.key);break
      case 'work':
        if(selected.application)merged.applications[selected.key]=selected.application
        merged.steps.push(...selected.steps)
        break
      case 'reviews':(merged.impactReviews??={})[selected.key]=selected.value;break
      case 'alerts':(merged.readAlerts??=[]).push(selected.key);break
    }
  }
  const changed=groups.filter(row=>row.local||row.remote)
  const summary=(outcome:ChangeSummary['outcome'])=>({groups:changed,outcome})
  if(changed.some(row=>row.overlap))return {summary:summary('overlap')}
  if(!pending)return {summary:summary('already-saved')}
  const retainedAlerts=new Set(merged.readAlerts??[])
  const orderedAlerts=mergeReceiptOrder(baseAlerts,localAlerts,remoteAlerts,retainedAlerts)
  if(orderedAlerts.length)merged.readAlerts=orderedAlerts
  else delete merged.readAlerts
  // Changes in audience or company conditions can change the meaning of a
  // review or application. Do not reconcile those without rechecking scope.
  const profile=groups.find(row=>row.group==='profile')!
  const affected=changed.filter(row=>row.group==='work'||row.group==='reviews')
  if(!equal(local.profile,remote.profile)&&affected.some(row=>
    (profile.local&&row.remote)||(profile.remote&&row.local)))return {summary:summary('profile')}
  // The alert receipt window above intentionally keeps its newest entries.
  // Other schema or HTTP-size overflow never evicts a user's work.
  if(!validRecord(merged,company)||!memberWriteFits(merged,revision))return {summary:summary('limit')}
  return {summary:summary('merge'),merged:structuredClone(merged)}
}
