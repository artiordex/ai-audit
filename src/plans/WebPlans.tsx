import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, ChevronRight, FileText, LockKeyhole, Trash2 } from 'lucide-react'
import type { useDesk } from '../Profile'
import type { Company } from '../company'
import { memberHint } from '../memberHint'
import { type Item, webPath } from '../library'
import { dateToday } from '../logic'
import { noticePeriod } from '../notices'
import { checks, nextPlanDayDelay, statusLabel } from './calendar'
import { emptyPlan, type Answers, type Plan } from './psst'
import { ReadonlyWriter, Writer } from './Writer'
import { RecoveryPanel } from './RecoveryPanel'
import { planSavedTime } from './planTime'
import { verifiedPlanOwner } from './devicePlan'
import {
  emptyWebPlanLoad, emptyWebPlanRecord, matchesWebPlanAddress, readOnlyWebPlan, readWebPlan, recoverWebPlan, savedWebPlans, selectWebPlan,
  webPlanChoices, webPlanIdentity, webPlanKey, writeWebPlan, type PlanRecoveryAction, type WebPlanChoice, type WebPlanIdentity, type WebPlanRecord,
} from './webStore'
import './plans.css'

type DeskStore = ReturnType<typeof useDesk>
type Status = 'empty'|'saved'|'saving'|'conflict'|'invalid'|'unavailable'|'invalidInput'|'capacity'
const statusText:Record<Status,string>={
  empty:'작성하는 내용은 이 기기에 자동 저장됩니다.',
  saved:'이 기기에 자동 저장됨',
  saving:'이 기기에 저장 중',
  conflict:'다른 탭에서 초안을 변경했습니다. 기존 저장 내용과 이 탭의 내용은 유지됩니다.',
  invalid:'기존 초안의 저장 형식을 확인할 수 없습니다.',
  unavailable:'저장 공간을 사용할 수 없거나 용량이 부족합니다.',
  invalidInput:'입력 형식 또는 저장 한도를 확인해 주세요.',
  capacity:'초안과 복원 기록의 저장 한도에 도달했습니다.',
}

function load(identity:WebPlanIdentity){
  try{return readWebPlan(localStorage,identity)}
  catch{return emptyWebPlanLoad('unavailable')}
}

function loadedStatus(loaded:ReturnType<typeof load>):Status {
  return loaded.status==='ready'?(loaded.raw===null?'empty':'saved'):loaded.status
}

// On the local member web, cross-tab writes can acquire the same per-draft lock.
// The raw snapshot comparison in webStore also handles browsers without Web Locks.
function lockedWrite(key:string,action:()=>void):Promise<unknown> {
  return navigator.locks?navigator.locks.request(key,action):Promise.resolve().then(action)
}

function BrowserDraft({choice,identity,hint,onUnsaved,today,refreshToday}:{
  choice:WebPlanChoice
  identity:WebPlanIdentity
  hint:string
  onUnsaved:(value:boolean)=>void
  today:string
  refreshToday:()=>string
}) {
  const {notice}=choice
  const key=webPlanKey(identity)
  const [initial]=useState(()=>memberHint()===hint&&matchesWebPlanAddress(location.search,identity)?load(identity):
    emptyWebPlanLoad('unavailable'))
  const [plan,setPlan]=useState(initial.plan)
  const [status,setStatus]=useState<Status>(()=>loadedStatus(initial))
  const [stored,setStored]=useState(initial.raw!==null)
  const [revision,setRevision]=useState(0)
  const [confirmDelete,setConfirmDelete]=useState(false)
  const [confirmReload,setConfirmReload]=useState(false)
  const [dirty,setDirty]=useState(false)
  const [savedRecord,setSavedRecord]=useState<WebPlanRecord>(initial)
  const recordRef=useRef<WebPlanRecord>(initial)
  const [recoveryMessage,setRecoveryMessage]=useState('')
  const [historyBusy,setHistoryBusy]=useState(false)
  const recovering=useRef(false)
  const raw=useRef(initial.raw)
  const latest=useRef(initial.plan)
  const unsaved=useRef(false)
  const blocked=useRef(initial.status!=='ready')
  const busy=useRef(false)
  const mounted=useRef(true)
  const readOnly=readOnlyWebPlan(choice,today)
  const authorized=()=>mounted.current&&memberHint()===hint&&matchesWebPlanAddress(location.search,identity)
  const canEdit=()=>!readOnlyWebPlan(choice,refreshToday())

  function markDirty(value:boolean){
    unsaved.current=value
    setDirty(value)
    onUnsaved(value)
  }
  function updateSavedRecord(value:WebPlanRecord){
    recordRef.current=value
    setSavedRecord(value)
  }

  useEffect(()=>{
    mounted.current=true
    function compareStored(){
      if(!authorized())return
      try{
        if(localStorage.getItem(key)===raw.current){
          if(!unsaved.current&&!blocked.current&&!busy.current)
            setStatus(current=>current==='unavailable'?(raw.current===null?'empty':'saved'):current)
          return
        }
        blocked.current=true
        setStatus('conflict')
      }catch{setStatus('unavailable')}
    }
    function changed(event:StorageEvent){
      if(event.key===key||event.key===null)compareStored()
    }
    function visible(){
      if(document.visibilityState==='visible')compareStored()
    }
    function protect(event:BeforeUnloadEvent){
      if(!unsaved.current&&!recovering.current)return
      event.preventDefault()
      event.returnValue=true
    }
    window.addEventListener('storage',changed)
    window.addEventListener('beforeunload',protect)
    window.addEventListener('pageshow',compareStored)
    window.addEventListener('focus',compareStored)
    document.addEventListener('visibilitychange',visible)
    return ()=>{
      mounted.current=false
      window.removeEventListener('storage',changed)
      window.removeEventListener('beforeunload',protect)
      window.removeEventListener('pageshow',compareStored)
      window.removeEventListener('focus',compareStored)
      document.removeEventListener('visibilitychange',visible)
    }
  // A BrowserDraft is keyed by the authenticated owner and exact edition.
  },[key,hint])

  async function persist(remove=false){
    if(busy.current||!authorized())return
    busy.current=true
    if(remove){
      recovering.current=true
      setHistoryBusy(true)
      onUnsaved(true)
    }
    setStatus('saving')
    let attempted:Plan|null|undefined
    try{
      await lockedWrite(key,()=>{
        if(!authorized())return
        if(blocked.current&&!remove){
          setStatus('conflict')
          return
        }
        const target=remove?null:latest.current
        attempted=target
        const result=writeWebPlan(localStorage,identity,raw.current,target)
        if(result.status!=='saved'){
          blocked.current=result.status==='conflict'
          setStatus(result.status==='conflict'?'conflict':result.status==='capacity'?'capacity':
            result.status==='unavailable'?'unavailable':'invalidInput')
          return
        }
        raw.current=result.raw
        setStored(result.raw!==null)
        updateSavedRecord(result.record??emptyWebPlanRecord())
        blocked.current=false
        setStatus(remove?'empty':'saved')
        markDirty(false)
        if(remove){
          const blank=emptyPlan()
          latest.current=blank
          setPlan(blank)
          setRevision(value=>value+1)
          setConfirmDelete(false)
          setRecoveryMessage('')
        }
      })
    }catch{if(authorized())setStatus('unavailable')}
    finally{
      busy.current=false
      if(remove){
        recovering.current=false
        if(authorized()){
          setHistoryBusy(false)
          onUnsaved(unsaved.current)
        }
      }
      if(!remove&&authorized()&&!blocked.current&&attempted!==undefined&&
        unsaved.current&&latest.current!==attempted)void persist()
    }
  }

  function change(next:Plan){
    if(!authorized()||!canEdit()||blocked.current||recovering.current)return
    setRecoveryMessage('')
    setConfirmDelete(false)
    setConfirmReload(false)
    latest.current=next
    setPlan(next)
    markDirty(true)
    void persist()
  }
  function update(answers:Answers){
    change({...latest.current,answers:{...latest.current.answers,...answers}})
  }
  function reload(){
    if(!authorized()||busy.current)return
    const current=load(identity)
    if(current.status==='unavailable'){setStatus('unavailable');return}
    raw.current=current.raw
    updateSavedRecord(current)
    latest.current=current.plan
    setPlan(current.plan)
    setStored(current.raw!==null)
    blocked.current=current.status!=='ready'
    setStatus(loadedStatus(current))
    markDirty(false)
    setConfirmDelete(false)
    setConfirmReload(false)
    setRecoveryMessage('')
    setRevision(value=>value+1)
  }
  async function recovery(action:PlanRecoveryAction,expected:WebPlanRecord){
    const removingPoint=action.kind==='delete-point'
    if(!authorized()||!canEdit()||busy.current||blocked.current||
      (!removingPoint&&unsaved.current)||recordRef.current!==expected)return
    const prior=raw.current
    busy.current=true
    recovering.current=true
    setHistoryBusy(true)
    onUnsaved(true)
    setRecoveryMessage('')
    let retry=false
    try{
      await lockedWrite(key,()=>{
        if(!authorized())return
        if(!canEdit()){
          setRecoveryMessage('접수 마감 또는 판본 상태 변경으로 신규 복원 작업을 잠갔습니다. 기존 기록은 유지됩니다.')
          return
        }
        if(blocked.current||raw.current!==prior||recordRef.current!==expected){
          blocked.current=true
          setStatus('conflict')
          return
        }
        const result=recoverWebPlan(localStorage,identity,prior,action)
        if(result.status!=='saved'||!result.record){
          if(result.status==='conflict'){
            blocked.current=true
            setStatus('conflict')
            return
          }
          setRecoveryMessage(result.status==='limit'?'복원 지점 저장 개수에 도달했습니다.':
            result.status==='same'?'현재 내용과 동일한 저장 시점입니다.':
            result.status==='capacity'||result.status==='unavailable'?'복원 기록 저장 공간이 부족하거나 사용할 수 없습니다. 기존 초안과 복원 지점은 유지됩니다.':
            '저장 기록을 확인할 수 없습니다. 저장된 초안을 다시 불러와 주세요.')
          return
        }
        raw.current=result.raw
        updateSavedRecord(result.record)
        setStored(true)
        if(action.kind==='restore'||action.kind==='restart'){
          latest.current=result.record.plan
          setPlan(result.record.plan)
          setRevision(value=>value+1)
          markDirty(false)
        }
        retry=removingPoint&&unsaved.current
        if(!retry)setStatus('saved')
        setConfirmDelete(false)
        setConfirmReload(false)
        setRecoveryMessage(action.kind==='checkpoint'?'복원 지점을 저장했습니다.':
          action.kind==='delete-point'?'선택한 복원 지점을 삭제했습니다.':
          action.kind==='restore'?'선택한 시점으로 되돌렸습니다.':'새 초안 작성을 시작했습니다.')
      })
    }catch{if(authorized())setRecoveryMessage('복원 기록 작업을 완료하지 못했습니다. 기존 저장 내용을 확인해 주세요.')}
    finally{
      busy.current=false
      recovering.current=false
      if(authorized()){
        setHistoryBusy(false)
        onUnsaved(unsaved.current)
        if(retry)void persist()
      }
    }
  }
  const error=['conflict','invalid','unavailable','invalidInput','capacity'].includes(status)
  const blockedRecord=status==='conflict'||status==='invalid'||blocked.current
  return <>
    <section className="plan-panel plan-fields web-draft-context" aria-label="초안 연결 공고">
      <div className="plan-row">
        <div><small>{choice.historical?'이전 판본':'현재 판본'} · v{notice.version} · {notice.agency}</small>
          <h2>{notice.title}</h2>
        </div>
        <a href={choice.item.href}>현재 공고 보기</a>
      </div>
      <div className="web-plan-meta"><span><CalendarDays size={16}/>{noticePeriod(notice)}</span><b>{statusLabel(notice,today)}</b></div>
      {readOnly&&<p className="plan-tip">이 판본의 저장된 초안을 읽기 전용으로 확인하세요.</p>}
      {readOnly&&dirty&&<p className="plan-tip">편집이 잠기기 전에 입력한 미저장 내용만 다시 저장할 수 있습니다.</p>}
      <div className="plan-row plan-status">
        <div><p role={error?'alert':'status'}>{statusText[status]}</p>
          {stored&&<small className="plan-saved-time">마지막 초안 저장 {savedRecord.updatedAt?
            <time dateTime={savedRecord.updatedAt}>{planSavedTime(savedRecord.updatedAt)}</time>:'시각 정보 없음'}</small>}</div>
        {stored&&<button type="button" className="btn small web-plan-delete" disabled={status==='saving'||status==='conflict'||historyBusy}
          onClick={()=>{setConfirmReload(false);setConfirmDelete(true)}}><Trash2 size={15}/>이 초안 삭제</button>}
      </div>
      {error&&<p className="plan-error">기기에 저장된 다른 초안을 덮어쓰지 않습니다.
        {dirty&&' 저장되지 않은 입력이 있으므로 이 탭에서 먼저 확인하세요.'}</p>}
      {error&&<div className="web-plan-actions">
        {dirty&&!blockedRecord&&<button type="button" className="btn primary" disabled={historyBusy} onClick={()=>void persist()}>다시 저장</button>}
        <button type="button" className="btn" disabled={historyBusy}
          onClick={()=>{setConfirmDelete(false);if(unsaved.current)setConfirmReload(true);else reload()}}>저장된 초안 다시 불러오기</button>
      </div>}
      {confirmReload&&<div className="web-plan-confirm" role="group" aria-label="저장된 초안 불러오기 확인">
        <p>이 탭의 저장되지 않은 변경을 버리고 마지막으로 저장된 내용을 불러올까요?</p>
        <div className="web-plan-actions">
          <button type="button" className="btn small" onClick={()=>setConfirmReload(false)}>취소</button>
          <button type="button" className="btn small primary" onClick={reload}>불러오기 확인</button>
        </div>
      </div>}
      {confirmDelete&&<div className="web-plan-confirm" role="group" aria-label="초안 삭제 확인">
        <p>이 공고 판본의 현재 초안과 모든 복원 지점을 이 기기에서 지웁니다. 삭제한 기록은 복원할 수 없습니다.</p>
        <div className="web-plan-actions">
          <button type="button" className="btn small" onClick={()=>setConfirmDelete(false)}>취소</button>
          <button type="button" className="btn small primary" disabled={status==='saving'||historyBusy} onClick={()=>void persist(true)}>삭제 확인</button>
        </div>
      </div>}
    </section>
    {status!=='invalid'&&!confirmDelete&&!confirmReload&&<RecoveryPanel record={savedRecord} plan={plan} disabled={dirty||status==='saving'||historyBusy||blockedRecord||!stored}
      deleteDisabled={status==='saving'||historyBusy||blockedRecord||!stored||(dirty&&status!=='capacity'&&status!=='unavailable')}
      readOnly={readOnly||blockedRecord} message={recoveryMessage} recovering={historyBusy} perform={(action,expected)=>void recovery(action,expected)}/>}
    {status==='invalid'?null:readOnly||blockedRecord?
      <>
        {stored&&<section className="plan-panel web-source-checks">
          <h2>{dirty?'현재 탭 공고 확인 기록':'저장된 공고 확인 기록'}</h2>
          {checks.map((label,index)=><p key={label}>{plan.checks[index]?'확인 완료':'미확인'} · {label}</p>)}
        </section>}
        <ReadonlyWriter n={notice} plan={plan} pending={dirty}/>
      </>:
      <fieldset className="web-writer-fields" disabled={historyBusy}>
        <section className="plan-panel web-source-checks">
          <h2>공고 원문 확인 기록</h2>
          <p>각 항목은 직접 확인한 뒤 표시하세요. 신청 자격을 확정하는 검토는 아닙니다.</p>
          {checks.map((label,index)=><label key={label}>
            <input type="checkbox" data-plan-check={index} checked={plan.checks[index]} onChange={event=>{
              change({...latest.current,checks:latest.current.checks.map((value,i)=>i===index?event.target.checked:value)})
            }}/><span>{label}</span></label>)}
        </section>
        <Writer key={revision} n={notice} plan={plan} update={update} restoreFocus={revision===0}/>
      </fieldset>}
  </>
}

function WorkspacePlans({items,workspaceId,company,hint,setDraftPending}:{
  items:Item[]
  workspaceId:string
  company:Company
  hint:string
  setDraftPending?:(pending:boolean)=>void
}) {
  const choices=webPlanChoices(items)
  const [query,setQuery]=useState(()=>location.search)
  const selected=selectWebPlan(query,choices)
  const [unsaved,setUnsaved]=useState(false)
  const [navigationMessage,setNavigationMessage]=useState('')
  const [today,setToday]=useState(dateToday)
  const [,refreshResume]=useState(0)
  const choice=selected.choice
  const choiceKey=(value:WebPlanChoice)=>value.notice.id+':'+value.notice.version
  const showResume=!choice&&!selected.invalid
  let drafts:WebPlanChoice[]=[]
  if(showResume&&memberHint()===hint){
    try{drafts=savedWebPlans(localStorage,workspaceId,company,choices)}
    catch{/* Storage may be unavailable; the public notice selector remains usable. */}
  }
  function refreshToday(){
    const value=dateToday()
    setToday(value)
    return value
  }
  useLayoutEffect(()=>{setDraftPending?.(unsaved)},[unsaved,setDraftPending])
  useLayoutEffect(()=>()=>setDraftPending?.(false),[setDraftPending])
  useEffect(()=>{
    let timer=0
    function schedule(){
      refreshToday()
      window.clearTimeout(timer)
      timer=window.setTimeout(schedule,nextPlanDayDelay())
    }
    function visible(){if(document.visibilityState==='visible')schedule()}
    schedule()
    window.addEventListener('pageshow',schedule)
    window.addEventListener('focus',schedule)
    document.addEventListener('visibilitychange',visible)
    return ()=>{
      window.clearTimeout(timer)
      window.removeEventListener('pageshow',schedule)
      window.removeEventListener('focus',schedule)
      document.removeEventListener('visibilitychange',visible)
    }
  },[])
  useEffect(()=>{
    function syncQuery(){
      if(memberHint()!==hint||location.pathname!==webPath('/plans')||location.search===query)return
      if(unsaved){
        try{history.replaceState(history.state,'',webPath('/plans')+query)}catch{/* The editor refuses to write while its URL differs. */}
        setNavigationMessage('저장되지 않은 초안이 있습니다. 저장하거나 저장 문제를 확인한 뒤 공고를 이동해 주세요.')
        return
      }
      setQuery(location.search)
      setNavigationMessage('')
    }
    window.addEventListener('popstate',syncQuery)
    window.addEventListener('pageshow',syncQuery)
    return ()=>{
      window.removeEventListener('popstate',syncQuery)
      window.removeEventListener('pageshow',syncQuery)
    }
  },[query,unsaved,hint])
  useEffect(()=>{
    if(!showResume)return
    const keys=new Set(choices.map(({notice})=>webPlanKey(webPlanIdentity(workspaceId,company,notice))))
    function changed(event:StorageEvent){
      if(memberHint()===hint&&(event.key===null||keys.has(event.key)))refreshResume(value=>value+1)
    }
    function returned(){if(memberHint()===hint)refreshResume(value=>value+1)}
    window.addEventListener('storage',changed)
    window.addEventListener('focus',returned)
    window.addEventListener('pageshow',returned)
    return ()=>{
      window.removeEventListener('storage',changed)
      window.removeEventListener('focus',returned)
      window.removeEventListener('pageshow',returned)
    }
  },[showResume,choices,workspaceId,company,hint])
  function select(value:string){
    if(unsaved||memberHint()!==hint)return
    const next=choices.find(candidate=>choiceKey(candidate)===value)
    const newQuery=next?'?'+new URLSearchParams({notice:next.notice.id,v:String(next.notice.version)}).toString():''
    try{history.replaceState(history.state,'',webPath('/plans')+newQuery)}
    catch{location.assign(webPath('/plans')+newQuery);return}
    setQuery(newQuery)
    setNavigationMessage('')
  }
  return <div className="plans web-plans">
    <a className="web-plan-back" href={webPath('/mypage')}><ArrowLeft size={16}/>마이페이지</a>
    <section className="web-plan-hero">
      <span><FileText size={24}/></span>
      <div><h1>사업계획서</h1><p>선택한 지원사업의 공고 판본에 맞춰 PSST 초안을 작성하고 확인 사항을 정리하세요.</p></div>
    </section>
    <p className="web-plan-privacy"><LockKeyhole size={16}/>가상 입력으로 작성해 주세요. 초안은 이 회원 공간의 현재 브라우저에만 저장됩니다.</p>
    {!!drafts.length&&<section className="plan-panel web-plan-resume" aria-label="이어서 작성">
      <h2>이어서 작성</h2>
      <ul>{drafts.map(draft=>{
        const readOnly=readOnlyWebPlan(draft,today)
        const action=readOnly?'기록 보기':'이어서 작성'
        const {notice}=draft
        return <li key={choiceKey(draft)}>
          <button type="button" disabled={unsaved} aria-label={notice.title+' v'+notice.version+' '+action}
            onClick={()=>select(choiceKey(draft))}>
            <span className="resume-notice">
              <strong>{notice.title}</strong>
              <small>{draft.historical?'이전 판본':'현재 판본'} v{notice.version} · {statusLabel(notice,today)}{readOnly?' · 읽기 전용':''}</small>
            </span>
            <span className="resume-action">{action}<ChevronRight size={16}/></span>
          </button>
        </li>
      })}</ul>
    </section>}
    <section className="plan-panel plan-fields">
      <label className="field">연결 공고
        <select aria-label="연결 공고" value={choice?choiceKey(choice):''} disabled={unsaved} onChange={event=>select(event.target.value)}>
          <option value="">지원사업을 선택하세요</option>
          {choices.map(value=><option key={choiceKey(value)} value={choiceKey(value)}>
            {value.notice.title} · {value.historical?'이전 ':''}v{value.notice.version} · {statusLabel(value.notice,today)}
          </option>)}
        </select>
      </label>
      {selected.invalid&&<p className="error" role="alert">공고 또는 판본 주소를 확인할 수 없습니다. 정확한 공고를 선택해 주세요.</p>}
      {navigationMessage&&<p className="error" role="alert">{navigationMessage}</p>}
      {unsaved&&<p className="plan-tip">저장이 끝나거나 저장 문제를 확인한 뒤 다른 공고로 이동할 수 있습니다.</p>}
    </section>
    {choice&&<BrowserDraft key={choiceKey(choice)} choice={choice}
      identity={webPlanIdentity(workspaceId,company,choice.notice)} hint={hint} onUnsaved={setUnsaved} today={today} refreshToday={refreshToday}/>}
    {showResume&&!drafts.length&&<p className="plan-panel web-plan-empty">지원사업을 선택하면 공고 확인 목록과 작성 공간이 열립니다.</p>}
  </div>
}

export default function WebPlans({items,store}:{items:Item[];store:DeskStore}) {
  const account=store.account
  const member=account?.member
  const hint=memberHint()
  if(!verifiedPlanOwner(member,store.desk.company,hint)||account?.status==='loading'||account?.status==='expired'){
    return <div className="plans web-plans"><h1>사업계획서</h1><p>계정을 확인한 뒤 초안을 열 수 있습니다.</p></div>
  }
  return <WorkspacePlans key={member.workspaceId+':'+member.company+':'+hint}
    items={items} workspaceId={member.workspaceId} company={member.company} hint={hint} setDraftPending={account?.setDraftPending}/>
}
