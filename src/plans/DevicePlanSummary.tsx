import { useEffect, useState } from 'react'
import { ArrowRight, FilePenLine } from 'lucide-react'
import type { Company } from '../company'
import type { Item } from '../library'
import { accountsEnabled, memberHint } from '../memberHint'
import {
  devicePlanHref, devicePlanStatus, devicePlanSummaries, verifiedPlanOwner,
  type DevicePlanOwner, type DevicePlanSummary,
} from './devicePlan'
import { planSavedTime } from './planTime'
import { webPlanChoices, webPlanIdentity, webPlanKey } from './webStore'
import './device-plan.css'

type Scope={owner?:DevicePlanOwner|null;company:Company}
const stateLabels:Record<DevicePlanSummary['state'],string>={
  empty:'이 판본 초안 미작성',
  setup:'작성 설정 또는 확인 기록 있음 · 본문 미작성',
  draft:'이 기기에 초안 저장됨',
  recovery:'현재 초안 미작성 · 복원 기록 있음',
  invalid:'저장 기록 손상 · 확인 필요',
  unavailable:'기기 저장소 확인 불가',
}
const periodLabels:Record<DevicePlanSummary['period'],string>={
  open:'모집 기간 내',soon:'접수 예정',closed:'접수 마감',cancelled:'모집 취소',unknown:'모집 일정 확인 필요',
}

function browserStorage():Pick<Storage,'getItem'> {
  try{return localStorage}
  catch{return {getItem(){throw new Error('storage unavailable')}}}
}

// Only the caller's verified member binding is used. There is no separate
// account lookup and no local draft content is held in React state.
function useDevicePlanRefresh({owner,company}:Scope,items:Item[]) {
  const [,refresh]=useState(0)
  const marker=accountsEnabled?memberHint():''
  const admitted=verifiedPlanOwner(owner,company,marker)
  useEffect(()=>{
    if(!admitted||!owner)return
    const knownKeys=new Set(webPlanChoices(items).map(({notice})=>webPlanKey(webPlanIdentity(owner.workspaceId,company,notice))))
    const update=()=>refresh(value=>value+1)
    function changed(event:StorageEvent){
      if(event.key===null||knownKeys.has(event.key))update()
    }
    function visible(){if(document.visibilityState==='visible')update()}
    window.addEventListener('storage',changed)
    window.addEventListener('pageshow',update)
    window.addEventListener('focus',update)
    document.addEventListener('visibilitychange',visible)
    return ()=>{
      window.removeEventListener('storage',changed)
      window.removeEventListener('pageshow',update)
      window.removeEventListener('focus',update)
      document.removeEventListener('visibilitychange',visible)
    }
  },[admitted,owner,company,items])
  return admitted?marker:undefined
}

function actionLabel(summary:DevicePlanSummary,showStartLink:boolean) {
  if(summary.state==='empty')return !summary.readOnly&&showStartLink?'사업계획서 작성':undefined
  if(summary.readOnly)return '초안 기록 보기'
  if(summary.state==='invalid'||summary.state==='unavailable')return '초안 저장 기록 확인'
  return summary.state==='recovery'?'복원 기록 보기':'초안 이어 작성'
}
function StatusContent({summary,showStartLink=true}:{summary:DevicePlanSummary;showStartLink?:boolean}) {
  const action=actionLabel(summary,showStartLink)
  return <div className="device-plan-record" data-plan-device-state={summary.state} data-plan-device-edition={summary.version}
    data-plan-device-period={summary.period} data-plan-device-readonly={summary.readOnly}>
    <div className="device-plan-details">
      <small>{summary.historical?'이전 판본':'현재 판본'} v{summary.version} · {periodLabels[summary.period]}{summary.readOnly?' · 읽기 전용':''}</small>
      <strong>{stateLabels[summary.state]}</strong>
      <div className="device-plan-meta">
        {summary.updatedAt?<small>최근 저장 <time dateTime={summary.updatedAt}>{planSavedTime(summary.updatedAt)}</time></small>:
          (summary.state==='setup'||summary.state==='draft'||summary.state==='recovery')&&<small>저장 시각 정보 없음</small>}
        {summary.remaining!==null&&<small>핵심 검토 잔여 <b>{summary.remaining}개</b></small>}
        {summary.recoveryPoints>0&&<small>복원 기록 {summary.recoveryPoints}개</small>}
      </div>
    </div>
    {action&&<a className="device-plan-action" href={devicePlanHref(summary)}>{action}<ArrowRight size={14} aria-hidden="true"/></a>}
  </div>
}

export function DevicePlanStatus({owner,company,item,version,showStartLink=true}:Scope&{
  item:Item;version?:number;showStartLink?:boolean
}) {
  const items=[item]
  const marker=useDevicePlanRefresh({owner,company},items)
  if(!marker)return null
  const summary=devicePlanStatus(browserStorage(),owner,company,marker,item,version)
  if(!summary||memberHint()!==marker)return null
  return <section className="device-plan-status" aria-label="현재 기기 초안">
    <h3><FilePenLine size={16} aria-hidden="true"/>현재 기기 초안</h3>
    {summary.state==='edition-unknown'?<p data-plan-device-state="edition-unknown">해당 공고 판본을 확인할 수 없습니다.</p>:
      <>
        <StatusContent summary={summary} showStartLink={showStartLink}/>
        {summary.otherEditions>0&&<p>다른 판본의 저장 기록 {summary.otherEditions}건은 이 판본과 별도로 관리됩니다.</p>}
        <p>이 기기의 작성 점검 기록입니다. 제출 서류의 준비 상태는 별도로 직접 확인하세요.</p>
      </>}
  </section>
}

export function DevicePlanList({owner,company,items}:Scope&{items:Item[]}) {
  const marker=useDevicePlanRefresh({owner,company},items)
  if(!marker)return null
  const summaries=devicePlanSummaries(browserStorage(),owner,company,marker,items)
  if(!summaries||memberHint()!==marker)return null
  const titles=new Map(webPlanChoices(items).map(({notice})=>[notice.id+':'+notice.version,notice.title]))
  const drafts=summaries.filter(summary=>summary.state!=='empty'&&summary.state!=='unavailable').sort((a,b)=>
    Number(a.readOnly)-Number(b.readOnly)||(b.updatedAt??'').localeCompare(a.updatedAt??'')||a.noticeId.localeCompare(b.noticeId)||b.version-a.version)
  const unavailable=summaries.some(summary=>summary.state==='unavailable')
  return <section className="device-plan-list" aria-label="현재 기기 사업계획서">
    <div className="device-plan-heading">
      <h2><FilePenLine size={19} aria-hidden="true"/>현재 기기 사업계획서</h2>
      <a href="/plans/">작성 공간 열기 <ArrowRight size={14} aria-hidden="true"/></a>
    </div>
    {drafts.length>0?<ul>{drafts.slice(0,4).map(draft=>{
      const key=draft.noticeId+':'+draft.version
      return <li key={key}>
        <h3>{titles.get(key)}</h3>
        <StatusContent summary={draft}/>
      </li>
    })}</ul>:<p>{unavailable?'이 기기의 저장 기록을 확인할 수 없습니다.':'이 기기에 보관된 사업계획서 초안이 없습니다.'}</p>}
    {drafts.length>4&&<a className="device-plan-view-all" href="/plans/">저장 기록 {drafts.length}건 모두 보기 <ArrowRight size={14}/></a>}
    {unavailable&&drafts.length>0&&<p>일부 저장 기록은 현재 확인할 수 없습니다.</p>}
    <p>초안과 복원 기록은 이 기기에만 보관됩니다. 핵심 검토 수치는 입력·산술 점검 기준입니다.</p>
  </section>
}
