import { companies, type Company } from './company.ts'
import { defaultImpactReview, impactReviewLimit, parseImpactReviewKey, validImpactReviewRecord,
  type ImpactReviewRecord, type ImpactReviews } from './impactReview.ts'

export interface ImpactReviewDraftOwner {
  sessionMarker:string
  workspaceId:string
  company:Company
}

export interface ImpactReviewDraft {
  baseline?:ImpactReviewRecord
  value:ImpactReviewRecord
  submitted:boolean
}

interface DraftSnapshot {
  entries:ReadonlyMap<string,ImpactReviewDraft>
  completed:ReadonlyMap<string,ImpactReviewRecord>
}

// This registry belongs to the current browser document. The account owner
// changes independently of which review list or detail happens to be mounted.
let owner:ImpactReviewDraftOwner|null=null
let snapshot:DraftSnapshot={entries:new Map(),completed:new Map()}
const listeners=new Set<()=>void>()

function sameOwner(left:ImpactReviewDraftOwner|null,right:ImpactReviewDraftOwner|null) {
  return left&&right?left.sessionMarker===right.sessionMarker&&left.workspaceId===right.workspaceId&&left.company===right.company:left===right
}

function validOwner(value:ImpactReviewDraftOwner|null) {
  return !!value&&/^[0-9a-f]{24}$/.test(value.sessionMarker)&&/^[0-9a-f]{32}$/.test(value.workspaceId)&&Object.hasOwn(companies,value.company)
}

export function ownsImpactReviewDrafts(value:ImpactReviewDraftOwner|null) {
  return validOwner(value)&&sameOwner(owner,value)
}

function accepts(value:ImpactReviewDraftOwner|null,key:string) {
  return ownsImpactReviewDrafts(value)&&parseImpactReviewKey(key)?.company===owner?.company
}

function publish(entries:ReadonlyMap<string,ImpactReviewDraft>,completed:ReadonlyMap<string,ImpactReviewRecord>) {
  snapshot={entries,completed}
  listeners.forEach(listener=>listener())
}

export function impactReviewDraftSnapshot() {return snapshot}
export function hasImpactReviewDrafts() {return snapshot.entries.size>0}
export function subscribeImpactReviewDrafts(callback:()=>void) {
  listeners.add(callback)
  return ()=>{listeners.delete(callback)}
}

export function clearImpactReviewDrafts() {
  if(snapshot.entries.size||snapshot.completed.size)publish(new Map(),new Map())
}

export function setImpactReviewDraftOwner(value:ImpactReviewDraftOwner|null) {
  const next=validOwner(value)?value:null
  if(sameOwner(owner,next))return
  owner=next?{sessionMarker:next.sessionMarker,workspaceId:next.workspaceId,company:next.company}:null
  clearImpactReviewDrafts()
}

function sameRecord(left?:ImpactReviewRecord,right?:ImpactReviewRecord) {
  if(!left||!right)return left===right
  return left.stage===right.stage&&left.due===right.due&&left.followup===right.followup&&left.next===right.next
}

function replace(key:string,draft?:ImpactReviewDraft) {
  const entries=new Map(snapshot.entries),done=new Map(snapshot.completed)
  if(draft)entries.set(key,draft)
  else entries.delete(key)
  done.delete(key)
  publish(entries,done)
}

export function impactReviewDraftConflict(draft:ImpactReviewDraft|undefined,record?:ImpactReviewRecord) {
  return !!draft&&!draft.submitted&&!sameRecord(draft.baseline,record)&&!sameRecord(draft.value,record)
}

export function editImpactReviewDraft(value:ImpactReviewDraftOwner|null,key:string,record:ImpactReviewRecord|undefined,patch:Partial<ImpactReviewRecord>) {
  if(!accepts(value,key)||record&&!validImpactReviewRecord(record))return false
  const previous=snapshot.entries.get(key)
  if(previous?.submitted||!previous&&snapshot.entries.size>=impactReviewLimit)return false
  const draft={...(previous?.value??record??defaultImpactReview()),...patch}
  if(!validImpactReviewRecord(draft))return false
  if(sameRecord(draft,record??defaultImpactReview()))replace(key)
  else replace(key,{baseline:previous?previous.baseline:record?{...record}:undefined,value:draft,submitted:false})
  return true
}

export function rebaseImpactReviewDraft(value:ImpactReviewDraftOwner|null,key:string,record?:ImpactReviewRecord) {
  if(!accepts(value,key)||record&&!validImpactReviewRecord(record))return false
  const draft=snapshot.entries.get(key)
  if(!draft||draft.submitted)return false
  replace(key,{...draft,baseline:record?{...record}:undefined})
  return true
}

export function discardImpactReviewDraft(value:ImpactReviewDraftOwner|null,key:string) {
  if(!accepts(value,key))return false
  const draft=snapshot.entries.get(key)
  if(!draft||draft.submitted)return false
  replace(key)
  return true
}

export function submitImpactReviewDraft(value:ImpactReviewDraftOwner|null,key:string,record:ImpactReviewRecord|undefined,draft:ImpactReviewRecord) {
  if(!accepts(value,key)||record&&!validImpactReviewRecord(record)||!validImpactReviewRecord(draft))return false
  const previous=snapshot.entries.get(key)
  if(previous?.submitted||impactReviewDraftConflict(previous,record)||!previous&&snapshot.entries.size>=impactReviewLimit||
    previous&&!sameRecord(previous.value,draft))return false
  replace(key,{baseline:record?{...record}:undefined,value:{...draft},submitted:true})
  return true
}

export function rejectImpactReviewSubmission(value:ImpactReviewDraftOwner|null,key:string) {
  if(!accepts(value,key))return
  const draft=snapshot.entries.get(key)
  if(!draft?.submitted)return
  replace(key,{...draft,submitted:false})
}

// Called only after a server acknowledgement or a fresh authenticated member
// snapshot, never after an optimistic update. An unsuccessful submission stays
// editable against its original baseline rather than silently overwriting the
// latest version fetched from another tab.
export function reconcileImpactReviewDrafts(records:ImpactReviews,status:'saved') {
  if(!owner||status!=='saved'||!snapshot.entries.size&&!snapshot.completed.size)return
  const entries=new Map(snapshot.entries),completed=new Map(snapshot.completed)
  let changed=false
  for(const [key,record] of completed){
    if(!sameRecord(record,records[key])){completed.delete(key);changed=true}
  }
  for(const [key,draft] of entries) {
    const record=records[key]
    if(record&&!validImpactReviewRecord(record))continue
    if(record&&sameRecord(draft.value,record)){
      entries.delete(key)
      if(draft.submitted){
        if(completed.size>=impactReviewLimit)completed.delete(completed.keys().next().value!)
        completed.set(key,{...record})
      }
      changed=true
    }else if(draft.submitted){
      entries.set(key,{...draft,submitted:false})
      changed=true
    }
  }
  if(changed)publish(entries,completed)
}
