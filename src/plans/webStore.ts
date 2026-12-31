import { companies, type Company, type Notice } from '../company.ts'
import type { Item } from '../library.ts'
import { earlierNoticeEditions, validPublicNoticeEdition } from '../notices.ts'
import { checks, statusLabel } from './calendar.ts'
import { diagramFields } from './diagram.ts'
import { budgetKeys, lineKeys, stageNames } from './evidence.ts'
import { financeMarkets, financeYears } from './finance.ts'
import { readGuide } from './guide.ts'
import { emptyPlan, psst, type Plan } from './psst.ts'

export type WebPlanIdentity = {
  workspaceId:string
  company:Company
  noticeId:string
  version:number
}
export type WebPlanChoice = {
  notice:Notice
  item:Item
  historical:boolean
}
type StorageLike = Pick<Storage,'getItem'|'setItem'|'removeItem'>
export type PlanPoint = {id:number;savedAt:string;plan:Plan}
export type WebPlanRecord = {
  plan:Plan
  updatedAt:string|null
  points:PlanPoint[]
  priorRestore:PlanPoint|null
  sequence:number
}
type LoadedPlan = WebPlanRecord & {status:'ready'|'invalid'|'unavailable';raw:string|null}
type WriteResult = {status:'saved';raw:string|null;record?:WebPlanRecord} |
  {status:'conflict'|'invalid'|'unavailable'|'capacity'|'limit'|'same'|'missing'}
export type PlanRecoveryAction =
  {kind:'checkpoint'} | {kind:'restore';id:number} | {kind:'delete-point';id:number} | {kind:'restart'}
const maximumPlanBytes=512*1024
const maximumRecordBytes=1024*1024
export const planPointLimit=3
const encoder=new TextEncoder()
const idPattern=/^[a-z-]{1,40}$/
const workspacePattern=/^[0-9a-f]{32}$/

export function webPlanIdentity(workspaceId:string,company:Company,notice:Notice):WebPlanIdentity {
  return {workspaceId,company,noticeId:notice.id,version:notice.version}
}

export function webPlanKey(identity:WebPlanIdentity) {
  if(!workspacePattern.test(identity.workspaceId)||!Object.hasOwn(companies,identity.company)||
    !idPattern.test(identity.noticeId)||!Number.isInteger(identity.version)||identity.version<1||identity.version>9999)
    throw new Error('초안 식별 정보가 올바르지 않습니다.')
  return ['kguard.web.plans.v1',identity.workspaceId,identity.company,identity.noticeId,identity.version].join('.')
}

export function webPlanChoices(items:Item[]):WebPlanChoice[] {
  const choices=new Map<string,WebPlanChoice>()
  for(const item of items){
    if(item.kind!=='support'||item.n.kind!=='support'||!validPublicNoticeEdition(item.n)||!idPattern.test(item.id))continue
    const add=(notice:Notice,historical:boolean)=>{
      if(notice.id!==item.id||notice.kind!=='support'||!validPublicNoticeEdition(notice))return
      const key=notice.id+':'+notice.version
      if(!choices.has(key))choices.set(key,{item,notice,historical})
    }
    add(item.n,false)
    for(const previous of earlierNoticeEditions(item.n))add(previous,true)
  }
  return [...choices.values()]
}

export function selectWebPlan(search:string,choices:WebPlanChoice[]) {
  const params=new URLSearchParams(search)
  if(!params.has('notice')&&!params.has('v'))return {choice:undefined,invalid:false}
  const id=params.get('notice'), version=params.get('v')
  const choice=params.getAll('notice').length===1&&params.getAll('v').length===1?
    choices.find(({notice})=>id===notice.id&&version===String(notice.version)):undefined
  return {choice,invalid:!choice}
}

export function matchesWebPlanAddress(search:string,identity:Pick<WebPlanIdentity,'noticeId'|'version'>) {
  const params=new URLSearchParams(search)
  return params.getAll('notice').length===1&&params.getAll('v').length===1&&
    params.get('notice')===identity.noticeId&&params.get('v')===String(identity.version)
}

export function readOnlyWebPlan(choice:WebPlanChoice,today?:string) {
  return choice.historical||['마감','취소'].includes(statusLabel(choice.notice,today))
}

// Inspect only exact keys from the current public catalog and member space.
// Return public choices, with no answers, check marks or stored record data.
export function savedWebPlans(storage:Pick<Storage,'getItem'>,workspaceId:string,company:Company,choices:WebPlanChoice[]) {
  return choices.filter(choice=>{
    const stored=readWebPlan(storage,webPlanIdentity(workspaceId,company,choice.notice))
    return stored.status==='ready'&&stored.raw!==null&&(hasPlanWork(stored.plan)||stored.points.length>0||!!stored.priorRestore)
  })
}

export function hasPlanWork(plan:Plan) {
  return Object.keys(plan.answers).length>0||plan.checks.some(Boolean)
}

export function sameWebPlan(a:Plan,b:Plan) {
  return [...new Set([...Object.keys(a.answers),...Object.keys(b.answers)])]
    .every(key=>(a.answers[key]??'')===(b.answers[key]??''))&&a.checks.every((value,i)=>value===b.checks[i])
}

export function emptyWebPlanRecord():WebPlanRecord {
  return {plan:emptyPlan(),updatedAt:null,points:[],priorRestore:null,sequence:0}
}

export function emptyWebPlanLoad(status:LoadedPlan['status']='ready',raw:string|null=null):LoadedPlan {
  return {...emptyWebPlanRecord(),status,raw}
}

const limits:Record<string,number>={
  purpose:20,stage:20,focus:20,title:120,summary:3000,ask:3000,format:3000,limit:4,pages:4,
  grant:8,self:8,finLtv:12,finCac:12,finLtvBasis:700,finCacBasis:700,finRisk:1000,finResponse:1000,
}
for(const [i,section] of psst.entries()){
  for(const [key] of section.items)limits[key]=3000
  const {criteria,evidence,schedule}=lineKeys(i)
  Object.assign(limits,{[criteria]:1000,[evidence]:1200,[schedule]:500})
}
for(const [i] of stageNames.entries()){
  const {stage,item,amount,basis}=budgetKeys(i)
  Object.assign(limits,{[stage]:1,[item]:80,[amount]:10,[basis]:500})
}
for(const {key,formula,source} of financeMarkets)Object.assign(limits,{[key]:12,[formula]:500,[source]:500})
for(const {revenue,cost,basis} of financeYears)Object.assign(limits,{[revenue]:12,[cost]:12,[basis]:700})
for(const {groups} of Object.values(diagramFields))
  for(const {nodes} of groups)for(const {key} of nodes)limits[key]=40

function record(value:unknown):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value)
}
function fields(value:unknown,names:string[]):value is Record<string,unknown>{
  return record(value)&&Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name))
}
function validPlan(value:unknown):value is Plan {
  if(!fields(value,['answers','checks'])||!record(value.answers)||
    !Array.isArray(value.checks)||value.checks.length!==checks.length||
    Array.from(value.checks).some(check=>typeof check!=='boolean'))return false
  const answers=value.answers
  if(!Object.entries(answers).every(([key,text])=>Object.hasOwn(limits,key)&&typeof text==='string'&&
    text.length<=limits[key]&&!text.includes('\0')&&
    (!['grant','self','limit','pages'].includes(key)||/^\d*$/.test(text))&&
    (!key.startsWith('budgetStage')||/^[0-3]?$/.test(text))))return false
  return Object.keys(answers).length===0||(answers.purpose==='grant'&&!!readGuide(answers as Record<string,string>))
}

function validTimestamp(value:unknown):value is string {
  return typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value
}
function validPoint(value:unknown,sequence:number):value is PlanPoint {
  return fields(value,['id','savedAt','plan'])&&typeof value.id==='number'&&Number.isSafeInteger(value.id)&&
    value.id>0&&value.id<=sequence&&validTimestamp(value.savedAt)&&validPlan(value.plan)&&
    encoder.encode(JSON.stringify(value.plan)).byteLength<=maximumPlanBytes
}
function matchesIdentity(value:unknown,identity:WebPlanIdentity) {
  return fields(value,['workspaceId','company','noticeId','version'])&&
    Object.entries(identity).every(([key,expected])=>value[key]===expected)
}
function parseRecord(raw:string,identity:WebPlanIdentity):WebPlanRecord|undefined {
  if(encoder.encode(raw).byteLength>maximumRecordBytes)return
  const stored:unknown=JSON.parse(raw)
  if(!record(stored)||!matchesIdentity(stored.identity,identity)||!validPlan(stored.plan)||
    encoder.encode(JSON.stringify(stored.plan)).byteLength>maximumPlanBytes)return
  if(stored.format===1&&fields(stored,['format','identity','plan'])&&encoder.encode(raw).byteLength<=maximumPlanBytes)
    return {...emptyWebPlanRecord(),plan:stored.plan}
  if(stored.format!==2||!fields(stored,['format','identity','plan','updatedAt','points','priorRestore','sequence'])||
    (stored.updatedAt!==null&&!validTimestamp(stored.updatedAt))||typeof stored.sequence!=='number'||
    !Number.isSafeInteger(stored.sequence)||stored.sequence<0||!Array.isArray(stored.points)||
    stored.points.length>planPointLimit||!stored.points.every(point=>validPoint(point,stored.sequence as number))||
    (stored.priorRestore!==null&&!validPoint(stored.priorRestore,stored.sequence)))return
  const points=stored.points as PlanPoint[]
  const priorRestore=stored.priorRestore as PlanPoint|null
  const ids=[...points,...(priorRestore?[priorRestore]:[])].map(point=>point.id)
  if(new Set(ids).size!==ids.length||points.some((point,index)=>index>0&&point.id>=points[index-1].id))return
  return {plan:stored.plan,updatedAt:stored.updatedAt,points,priorRestore,sequence:stored.sequence}
}

export function readWebPlan(storage:Pick<Storage,'getItem'>,identity:WebPlanIdentity):LoadedPlan {
  let raw:string|null=null
  try{raw=storage.getItem(webPlanKey(identity))}
  catch{return emptyWebPlanLoad('unavailable')}
  if(raw===null)return emptyWebPlanLoad()
  try{
    const stored=parseRecord(raw,identity)
    if(stored)return {status:'ready',raw,...stored}
  }catch{/* Preserve the stored record so the owner may explicitly delete it. */}
  return emptyWebPlanLoad('invalid',raw)
}

function storedRecord(storage:StorageLike,key:string,identity:WebPlanIdentity,value:WebPlanRecord):WriteResult {
  const raw=JSON.stringify({format:2,identity,...value})
  if(encoder.encode(raw).byteLength>maximumRecordBytes)return {status:'capacity'}
  storage.setItem(key,raw)
  return {status:'saved',raw,record:value}
}

// An exact raw snapshot protects against overwriting another tab's edits.
// The caller serializes writes through a per-draft Web Lock where available.
export function writeWebPlan(storage:StorageLike,identity:WebPlanIdentity,prior:string|null,plan:Plan|null,now=new Date()):WriteResult {
  if(plan!==null&&(!validPlan(plan)||encoder.encode(JSON.stringify(plan)).byteLength>maximumPlanBytes))return {status:'invalid'}
  try{
    const key=webPlanKey(identity)
    if(storage.getItem(key)!==prior)return {status:'conflict'}
    if(plan===null){
      storage.removeItem(key)
      return {status:'saved',raw:null}
    }
    let existing:WebPlanRecord|undefined
    try{existing=prior===null?emptyWebPlanRecord():parseRecord(prior,identity)}
    catch{return {status:'invalid'}}
    if(!existing)return {status:'invalid'}
    const updatedAt=now.toISOString()
    if(!validTimestamp(updatedAt))return {status:'invalid'}
    return storedRecord(storage,key,identity,{...existing,plan,updatedAt})
  }catch{return {status:'unavailable'}}
}

// Recovery operations only use a validated record from the exact stored
// snapshot. All changes to the current draft and its restore history are one write.
export function recoverWebPlan(storage:StorageLike,identity:WebPlanIdentity,prior:string|null,action:PlanRecoveryAction,now=new Date()):WriteResult {
  try{
    const key=webPlanKey(identity)
    if(storage.getItem(key)!==prior)return {status:'conflict'}
    if(prior===null)return {status:'missing'}
    let stored:WebPlanRecord|undefined
    try{stored=parseRecord(prior,identity)}
    catch{return {status:'invalid'}}
    if(!stored)return {status:'invalid'}
    if(action.kind==='delete-point'){
      if(stored.priorRestore?.id===action.id)return storedRecord(storage,key,identity,{...stored,priorRestore:null})
      if(!stored.points.some(point=>point.id===action.id))return {status:'missing'}
      return storedRecord(storage,key,identity,{...stored,points:stored.points.filter(point=>point.id!==action.id)})
    }
    const savedAt=now.toISOString()
    if(!validTimestamp(savedAt)||!Number.isSafeInteger(stored.sequence+1))return {status:'invalid'}
    const point={id:stored.sequence+1,savedAt,plan:stored.plan}
    if(action.kind==='checkpoint'){
      if(!hasPlanWork(stored.plan))return {status:'missing'}
      if(stored.points.some(existing=>sameWebPlan(existing.plan,stored.plan)))return {status:'same'}
      if(stored.points.length===planPointLimit)return {status:'limit'}
      return storedRecord(storage,key,identity,{...stored,points:[point,...stored.points],sequence:point.id})
    }
    if(action.kind!=='restore'&&action.kind!=='restart')return {status:'invalid'}
    const selected=action.kind==='restore'?[...stored.points,...(stored.priorRestore?[stored.priorRestore]:[])].find(point=>point.id===action.id):null
    if(action.kind==='restore'&&!selected)return {status:'missing'}
    const plan=selected?.plan??emptyPlan()
    if(sameWebPlan(plan,stored.plan))return {status:'same'}
    return storedRecord(storage,key,identity,{...stored,plan,updatedAt:savedAt,priorRestore:point,sequence:point.id})
  }catch{return {status:'unavailable'}}
}
