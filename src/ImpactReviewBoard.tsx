import { useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode, type RefObject } from 'react'
import { ArrowRight, ChevronDown, ClipboardCheck } from 'lucide-react'
import { personalAudience } from './company'
import type { Edition } from './catalog'
import { defaultImpactReview, impactFollowups, impactReviewLimit, impactReviewStages, impactReviewTargets,
  earliestImpactReviewDate, orderImpactReviewTargets, parseImpactReviewKey, validImpactReviewRecord, validImpactReviews,
  type ImpactReviewOrder, type ImpactReviewRecord, type ImpactReviewTarget, type ImpactReviews } from './impactReview'
import { deleteArchivedImpactReview, impactReviewArchiveContext } from './impactReviewArchive'
import { discardImpactReviewDraft, editImpactReviewDraft, impactReviewDraftConflict,
  impactReviewDraftSnapshot, ownsImpactReviewDrafts, rebaseImpactReviewDraft, rejectImpactReviewSubmission,
  submitImpactReviewDraft, subscribeImpactReviewDrafts, type ImpactReviewDraft, type ImpactReviewDraftOwner } from './impactReviewDrafts'
import { openImpactReviewDraftPage } from './impactReviewDraftNavigation'
import { consumeReviewNavigation } from './reviewNavigation'
import { paths, webPath, type Item } from './library'
import { dateToday, fmt } from './logic'
import type { Service } from './model'
import type { useDesk } from './Profile'
import { Select, useApp } from './ui'
import { SourceReviewBadge } from './SourceReviewBadge'
import './impact-review.css'

type Store=ReturnType<typeof useDesk>
const kindLabels={all:'모든 자료 유형',law:'법령·규정',policy:'정책'}
const stageFilters={all:'모든 기록 상태',draft:'미저장 편집안',unstarted:'기록 전',...impactReviewStages}
const reviewOrders={due:'검토 기한순',document:'자료 순'}
const pageSize=8

type DraftSnapshot=ReturnType<typeof impactReviewDraftSnapshot>
const emptyDrafts:DraftSnapshot={entries:new Map(),completed:new Map()}

function useReviewDrafts(store:Store) {
  const owner=store.account?.member??null
  const current=useSyncExternalStore(subscribeImpactReviewDrafts,impactReviewDraftSnapshot,impactReviewDraftSnapshot)
  return {owner,snapshot:ownsImpactReviewDrafts(owner)?current:emptyDrafts}
}

function focusReviewRow(container:HTMLElement|null,key:string) {
  const row=Array.from(container?.querySelectorAll<HTMLDetailsElement>('.impact-review-row')??[])
    .find(candidate=>candidate.dataset.reviewKey===key)
  if(!row)return false
  row.open=true
  const summary=row.querySelector('summary')
  summary?.focus({preventScroll:true})
  summary?.scrollIntoView({block:'start'})
  return true
}

function focusAfterDiscard(control:HTMLElement) {
  const summary=control.closest('details')?.querySelector('summary')
  const fallback=control.closest('.impact-review-board')?.querySelector<HTMLElement>('.impact-review-heading :is(h2,h3)')
  return ()=>requestAnimationFrame(()=>{
    if(summary?.isConnected)summary.focus({preventScroll:true})
    else if(document.activeElement===document.body)fallback?.focus({preventScroll:true})
  })
}

function RecordEditor({target,record,entry,completed,owner,store,onSubmitted}:{target:ImpactReviewTarget;record?:ImpactReviewRecord;
  entry?:ImpactReviewDraft;completed:boolean;owner:ImpactReviewDraftOwner|null;store:Store;onSubmitted:(key:string)=>void}) {
  const [message,setMessage]=useState('')
  const {account,desk}=store
  const records=desk.impactReviews??{}
  const draft=entry?.value??record??defaultImpactReview()
  const conflict=impactReviewDraftConflict(entry,record)
  const locked=account?.status!=='saved'||!account.member||!ownsImpactReviewDrafts(owner)||!!entry?.submitted||
    (!record&&Object.keys(records).length>=impactReviewLimit)

  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(locked||conflict||!account?.member)return
    if(!validImpactReviewRecord(draft)){
      setMessage('검토 상태와 기한, 후속 확인일의 입력 형식을 확인하세요.')
      return
    }
    const updated={...records,[target.key]:draft}
    if(!validImpactReviews(updated,desk.company)) {
      setMessage('등록한 기록과 저장 한도를 확인하세요.')
      return
    }
    if(!submitImpactReviewDraft(owner,target.key,record,draft)) {
      setMessage('현재 검토 편집안과 저장 범위를 다시 확인하세요.')
      return
    }
    if(store.change({impactReviews:updated})===false) {
      rejectImpactReviewSubmission(owner,target.key)
      setMessage('회원 기록을 저장할 수 없습니다. 동기화 상태를 확인하세요.')
      return
    }
    setMessage('')
    onSubmitted(target.key)
  }
  const edit=(patch:Partial<ImpactReviewRecord>)=>{
    setMessage(editImpactReviewDraft(owner,target.key,record,patch)?'':'편집안이나 저장 한도를 확인하세요.')
  }

  return <form className="impact-review-editor" onSubmit={submit} data-draft-state={entry?.submitted?'submitted':entry?'editing':'clean'}>
    {conflict&&<div className="impact-review-draft-conflict">
      <p role="alert">다른 곳에서 같은 검토 기록을 바꿨습니다. 현재 저장된 값을 확인한 뒤 이 편집안을 계속 사용할 수 있습니다.</p>
      <dl>
        <div><dt>저장된 상태</dt><dd>{record?impactReviewStages[record.stage]:'기록 전'}</dd></div>
        <div><dt>저장된 검토 기한</dt><dd>{record?.due?fmt(record.due):'미지정'}</dd></div>
        <div><dt>저장된 후속 확인</dt><dd>{record?impactFollowups[record.followup]:'선택 안 함'}</dd></div>
        <div><dt>저장된 후속 확인일</dt><dd>{record?.next?fmt(record.next):'미지정'}</dd></div>
      </dl>
      <button type="button" className="btn small" disabled={locked}
        onClick={event=>{
          const save=event.currentTarget.closest('form')?.querySelector<HTMLButtonElement>('button[type=submit]')
          if(rebaseImpactReviewDraft(owner,target.key,record)){
            setMessage('')
            requestAnimationFrame(()=>save?.focus({preventScroll:true}))
          }
        }}>현재 기록 확인 후 편집안 유지</button>
    </div>}
    <div className="impact-review-fields">
      <label>검토 상태
        <select aria-label="검토 상태" value={draft.stage} disabled={locked}
          onChange={event=>edit({stage:event.target.value as ImpactReviewRecord['stage']})}>
          {Object.entries(impactReviewStages).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label>검토 기한
        <input aria-label="검토 기한" type="date" max="9999-12-31" value={draft.due} disabled={locked}
          onChange={event=>edit({due:event.target.value})}/>
      </label>
      <label>후속 확인
        <select aria-label="후속 확인" value={draft.followup} disabled={locked}
          onChange={event=>{
            const followup=event.target.value as ImpactReviewRecord['followup']
            edit({followup,...(followup==='none'?{next:''}:{})})
          }}>
          {Object.entries(impactFollowups).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label>후속 확인일
        <input aria-label="후속 확인일" type="date" max="9999-12-31" value={draft.next} disabled={locked||draft.followup==='none'}
          onChange={event=>edit({next:event.target.value})}/>
      </label>
    </div>
    <div className="impact-review-editor-actions">
      <button className="btn small primary" type="submit" disabled={locked||conflict}>검토 기록 저장</button>
      {entry&&!entry.submitted&&<button type="button" className="btn small" onClick={event=>{
        const restoreFocus=focusAfterDiscard(event.currentTarget)
        if(discardImpactReviewDraft(owner,target.key)){setMessage('');restoreFocus()}
      }}>편집 취소</button>}
      {message?<p role="alert">{message}</p>:entry?<p role="status">
        {entry.submitted?(account?.status==='saving'?'회원 기록 동기화 중':'회원 기록 저장 여부를 확인하세요.'): '미저장 편집안 · 저장하면 반영됩니다.'}
      </p>:completed?<p role="status">회원 기록 저장 완료</p>:!record&&Object.keys(records).length>=impactReviewLimit?
        <p role="status">현재 등록할 수 있는 검토 기록 한도에 도달했습니다.</p>:null}
    </div>
  </form>
}

function ReviewRows({targets,records,store,owner,drafts,onSubmitted}:{targets:ImpactReviewTarget[];records:ImpactReviews;store:Store;
  owner:ImpactReviewDraftOwner|null;drafts:DraftSnapshot;onSubmitted:(key:string)=>void}) {
  return <div className="impact-review-list">
    {targets.map(target=>{
      const record=records[target.key]
      const entry=drafts.entries.get(target.key)
      return <details className="impact-review-row" data-review-key={target.key} data-review-kind={target.kind}
        data-stage={record?.stage??'unstarted'} key={target.key}>
        <summary>
          <div className="impact-review-row-title">
            <div><span>{kindLabels[target.kind]}</span>{target.retained&&<span>직접 지정한 정책 기록</span>}
              <b className={'impact-review-stage '+(record?.stage??'unstarted')}>{record?impactReviewStages[record.stage]:'기록 전'}</b></div>
            {entry&&<span className="impact-review-draft-chip">{entry.submitted?'저장 확인 중':'미저장 편집안'}</span>}
            <strong>{target.title}</strong>
            <SourceReviewBadge review={target.sourceReview}/>
            <p>{target.task}</p>
            {record&&(record.due||record.next)&&<div className="impact-review-dates">
              {record.due&&<span>{record.stage==='recorded'?'기록한 기한':'기한'} {fmt(record.due)}</span>}
              {record.next&&<span>후속 확인 {fmt(record.next)}</span>}
            </div>}
          </div>
          <ChevronDown size={17} aria-hidden="true"/>
        </summary>
        <RecordEditor target={target} record={record} entry={entry} completed={drafts.completed.has(target.key)}
          owner={owner} store={store} onSubmitted={onSubmitted}/>
        <a className="impact-review-detail" href={target.href} onClick={event=>openImpactReviewDraftPage(event,store.account)}>현재 자료 상세 <ArrowRight size={14}/></a>
      </details>
    })}
  </div>
}

function ArchivedReviews({entries,items,editions,services,store,activeKeys}:{entries:[string,ImpactReviewRecord][];
  items:Item[];editions:Edition[];services:Service[];store:Store;activeKeys:ReadonlySet<string>
}) {
  const [limit,setLimit]=useState(pageSize)
  const [kind,setKind]=useState<keyof typeof kindLabels>('all')
  const [selectedDocument,setDocument]=useState('all')
  const [confirm,setConfirm]=useState<string>()
  const [problem,setProblem]=useState('')
  const {desk,account}=store
  const scoped=entries.filter(([key])=>kind==='all'||parseImpactReviewKey(key)?.kind===kind)
    .map(([key,record])=>({key,record,context:impactReviewArchiveContext(key,items,editions,desk,services,dateToday())}))
  const documents={all:'모든 보관 자료',...Object.fromEntries(scoped.map(({context})=>[context.title,context.title]))}
  const visible=scoped.filter(({context})=>selectedDocument==='all'||!Object.hasOwn(documents,selectedDocument)||context.title===selectedDocument)
    .sort((a,b)=>a.context.title.localeCompare(b.context.title,'ko')||a.key.localeCompare(b.key))
  function remove(key:string) {
    if(confirm!==key||!account?.member||account.status!=='saved')return
    const next=deleteArchivedImpactReview(desk.impactReviews??{},key,desk.company,activeKeys)
    if(!next||store.change({impactReviews:next})===false){
      setProblem('보관 기록을 삭제할 수 없습니다. 현재 회원 기록과 저장 상태를 확인하세요.')
      return
    }
    setConfirm(undefined)
    setProblem('')
  }
  if(!entries.length)return null
  return <div className="impact-review-archive">
    <details>
      <summary>이전·범위 밖 검토 기록 {entries.length}건 <ChevronDown size={16} aria-hidden="true"/></summary>
      <p>같은 회원 기업에 보관한 기록입니다. 현재 판본과 선택 범위의 검토 상태 및 일정에 반영하지 않습니다.</p>
      <div className="impact-review-archive-filters">
        <Select label="보관 기록 유형" options={kindLabels} value={kind}
          onChange={value=>{setKind(value);setDocument('all');setLimit(pageSize);setConfirm(undefined)}}/>
        <Select label="보관 자료 선택" options={documents} value={Object.hasOwn(documents,selectedDocument)?selectedDocument:'all'}
          onChange={value=>{setDocument(value);setLimit(pageSize);setConfirm(undefined)}}/>
      </div>
      {problem&&<p role="alert">{problem}</p>}
      {visible.slice(0,limit).map(({key,record,context:{title,task,reason,href}})=>{
        return <article className="impact-review-archived" key={key} data-review-key={key}>
          <span className="impact-review-archive-reason">{reason}</span>
          <strong>{title}</strong>
          <p>{task}</p>
          <div className="impact-review-dates"><span>{impactReviewStages[record.stage]}</span>
            {record.due&&<span>기한 {fmt(record.due)}</span>}
            {record.followup!=='none'&&<span>{impactFollowups[record.followup]}{record.next?' · '+fmt(record.next):''}</span>}
          </div>
          <div className="impact-review-archive-actions">
            {href&&<a href={href}>공개 자료 확인 <ArrowRight size={14}/></a>}
            {confirm!==key&&<button className="btn small" type="button" disabled={account?.status!=='saved'}
              onClick={()=>{setConfirm(key);setProblem('')}}>보관 기록 삭제</button>}
          </div>
          {confirm===key&&<div className="impact-review-delete-confirm" role="group" aria-label="보관 기록 삭제 확인">
            <p>선택한 보관 기록의 상태, 기한과 후속 일정을 삭제합니다. 삭제한 기록은 다시 가져올 수 없습니다.</p>
            <button className="btn small" type="button" onClick={()=>setConfirm(undefined)}>삭제 취소</button>
            <button className="btn small" type="button" disabled={account?.status!=='saved'} onClick={()=>remove(key)}>보관 기록 삭제 확정</button>
          </div>}
        </article>
      })}
      {!visible.length&&<p>선택한 조건에 해당하는 보관 기록이 없습니다.</p>}
      {visible.length>limit&&<button className="btn small" type="button" onClick={()=>setLimit(value=>value+pageSize)}>이전 기록 더 보기</button>}
    </details>
  </div>
}

function useReviewRecords(store:Store) {
  const entries=Object.entries(store.desk.impactReviews??{}).filter(([key,record])=>
    parseImpactReviewKey(key)?.company===store.desk.company&&validImpactReviewRecord(record))
  const records=Object.fromEntries(entries)
  return {entries,records}
}

function DraftSummary({drafts,children}:{drafts:DraftSnapshot;children?:ReactNode}) {
  if(!drafts.entries.size)return null
  const submitting=[...drafts.entries.values()].filter(entry=>entry.submitted).length
  return <div className="impact-review-draft-summary">
    <div role="status"><strong>미저장 편집안 {drafts.entries.size-submitting}건</strong>
      {submitting>0&&<span>저장 확인 중 {submitting}건</span>}
      <p>편집안은 이 화면에서 저장하기 전까지 현재 열린 문서에만 유지됩니다.</p>
    </div>
    {children}
  </div>
}

function UnavailableDrafts({drafts,keys,owner,store,items,editions,services}:{drafts:DraftSnapshot;keys:string[];
  owner:ImpactReviewDraftOwner|null;store:Store;items:Item[];editions:Edition[];services:Service[]}) {
  const [limit,setLimit]=useState(pageSize)
  if(!keys.length)return null
  return <details className="impact-review-unavailable-drafts">
    <summary>현재 검토 범위 밖 편집안 {keys.length}건 <ChevronDown size={15} aria-hidden="true"/></summary>
    <p>검토 대상을 다시 선택하면 편집할 수 있습니다. 현재 범위에서 저장할 수 없는 편집안은 취소할 수 있습니다.</p>
    <ul>{keys.slice(0,limit).map(key=>{
      const entry=drafts.entries.get(key)
      const context=impactReviewArchiveContext(key,items,editions,store.desk,services,dateToday())
      return <li key={key}>
        <div><strong>{context.title}</strong><span>{context.task}</span><small>{context.reason}</small></div>
        <button type="button" className="btn small" disabled={entry?.submitted}
          aria-label={context.title+' '+context.task+' 편집 취소'}
          onClick={event=>{
            const restoreFocus=focusAfterDiscard(event.currentTarget)
            if(discardImpactReviewDraft(owner,key))restoreFocus()
          }}>편집 취소</button>
      </li>
    })}</ul>
    {keys.length>limit&&<button type="button" className="btn small" onClick={()=>setLimit(count=>count+pageSize)}>범위 밖 편집안 더 보기</button>}
  </details>
}

function useDraftSaveFocus(drafts:DraftSnapshot,store:Store,container:RefObject<HTMLElement|null>,heading:RefObject<HTMLElement|null>) {
  const [submitted,setSubmitted]=useState<string>()
  const [noticeKey,setNoticeKey]=useState<string>()
  useLayoutEffect(()=>{
    if(!submitted||store.account?.status!=='saved')return
    if(drafts.completed.has(submitted)) {
      const row=Array.from(container.current?.querySelectorAll<HTMLDetailsElement>('.impact-review-row')??[])
        .find(candidate=>candidate.dataset.reviewKey===submitted)
      if(!row)setNoticeKey(submitted)
      if(document.activeElement===document.body){
        if(row)row.querySelector('summary')?.focus({preventScroll:true})
        else heading.current?.focus({preventScroll:true})
      }
      setSubmitted(undefined)
    }else if(!drafts.entries.get(submitted)?.submitted)setSubmitted(undefined)
  },[submitted,drafts,store.account?.status,container,heading])
  return {notice:!!noticeKey&&drafts.completed.has(noticeKey),submitted:(key:string)=>{setNoticeKey(undefined);setSubmitted(key)}}
}

export function ImpactReviewBoard({store,items}:{store:Store;items:Item[]}) {
  const {catalog,data}=useApp()
  const [kind,selectKind]=useState<keyof typeof kindLabels>('all')
  const [status,selectStatus]=useState<keyof typeof stageFilters>('all')
  const [selectedDocument,selectDocument]=useState('all')
  const [order,setOrder]=useState<ImpactReviewOrder>('due')
  const [limit,setLimit]=useState(pageSize)
  const [focusKey,setFocusKey]=useState<string>()
  const [focusProblem,setFocusProblem]=useState(false)
  const heading=useRef<HTMLHeadingElement>(null)
  const board=useRef<HTMLElement>(null)
  const targetedNavigation=useRef(false)
  const targets=impactReviewTargets(items,catalog.editions,store.desk,data.services)
  const {entries,records}=useReviewRecords(store)
  const {owner,snapshot:drafts}=useReviewDrafts(store)
  const saveFocus=useDraftSaveFocus(drafts,store,board,heading)
  const targetKeys=new Set(targets.map(target=>target.key))
  const active=entries.filter(([key])=>targetKeys.has(key))
  const archive=entries.filter(([key])=>!targetKeys.has(key))
  const today=dateToday()
  const overdue=active.filter(([,record])=>{
    const next=earliestImpactReviewDate(record)
    return !!next&&next<today
  }).length
  const followups=active.filter(([,record])=>record.followup!=='none').length
  const scoped=targets.filter(target=>kind==='all'||target.kind===kind)
  const documents={all:'모든 자료',...Object.fromEntries(scoped.map(target=>[target.href,target.title]))}
  const visible=orderImpactReviewTargets(scoped.filter(target=>
    (selectedDocument==='all'||!Object.hasOwn(documents,selectedDocument)||target.href===selectedDocument)&&
    (status==='all'||(status==='draft'?drafts.entries.has(target.key):(records[target.key]?.stage??'unstarted')===status))),records,order)
  const activeDrafts=orderImpactReviewTargets(targets.filter(target=>drafts.entries.has(target.key)),records,order)
  const unavailableDrafts=[...drafts.entries.keys()].filter(key=>!targetKeys.has(key))
  function showDrafts() {
    selectKind('all');selectDocument('all');selectStatus('draft');setLimit(pageSize)
    setFocusKey(activeDrafts[0]?.key)
  }
  const navigationScope=useRef({marker:'',company:store.desk.company,targets,records})
  navigationScope.current={marker:store.account?.member?.sessionMarker??'',company:store.desk.company,targets,records}

  useLayoutEffect(()=>{
    function focusReview(restoreScroll=false) {
      if(location.hash!=='#impact-reviews'){targetedNavigation.current=false;return}
      const {marker,company,targets,records}=navigationScope.current
      const key=consumeReviewNavigation(marker,company)
      if(key){
        const target=targets.find(target=>target.key===key&&Object.hasOwn(records,key))
        if(target){
          targetedNavigation.current=true
          const documentTargets=orderImpactReviewTargets(targets.filter(candidate=>candidate.kind===target.kind&&candidate.href===target.href),records)
          const position=documentTargets.findIndex(candidate=>candidate.key===key)
          selectKind(target.kind);selectDocument(target.href);selectStatus('all');setOrder('due')
          setLimit(Math.max(pageSize,position+1));setFocusKey(key);setFocusProblem(false)
          return
        }
        setFocusProblem(true)
      }else if(restoreScroll||targetedNavigation.current)return
      heading.current?.focus({preventScroll:true})
      heading.current?.scrollIntoView({block:'start'})
    }
    const restored=(performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type==='back_forward'
    focusReview(restored)
    const onHash=()=>focusReview()
    window.addEventListener('hashchange',onHash)
    window.addEventListener('popstate',onHash)
    return ()=>{
      window.removeEventListener('hashchange',onHash)
      window.removeEventListener('popstate',onHash)
    }
  },[])
  useLayoutEffect(()=>{
    if(!focusKey)return
    if(!focusReviewRow(board.current,focusKey)){
      heading.current?.focus({preventScroll:true})
      setFocusProblem(true)
    }
    setFocusKey(undefined)
  },[focusKey,kind,selectedDocument,status,order,limit])

  if(!store.account?.member)return null
  return <section className="impact-review-board" id="impact-reviews" aria-labelledby="impact-review-title" ref={board}>
    <div className="impact-review-heading">
      <h2 id="impact-review-title" ref={heading} tabIndex={-1}><ClipboardCheck size={21} aria-hidden="true"/>검토 기록 관리</h2>
      <span>{active.length} / {targets.length}개 기록</span>
    </div>
    <p>선택한 자료의 판본과 검토 항목별로 상태와 직접 정한 기한·후속 확인을 기록하세요. 검토 기록 완료는 법령 준수나 지원 자격의 확정을 뜻하지 않습니다.</p>
    {saveFocus.notice&&<p className="impact-review-save-notice" role="status">회원 기록 저장 완료</p>}
    <DraftSummary drafts={drafts}>
      {activeDrafts.length>0&&<button type="button" className="btn small" onClick={showDrafts}>미저장 편집안 보기</button>}
      <UnavailableDrafts drafts={drafts} keys={unavailableDrafts} owner={owner} store={store} items={items}
        editions={catalog.editions} services={data.services}/>
    </DraftSummary>
    {focusProblem&&<p className="impact-review-empty" role="status">이 알림의 검토 항목이 현재 기록과 일치하지 않습니다. 아래에서 현재 검토 범위를 확인하세요.</p>}
    <div className="impact-review-capacity">
      <span>전체 보관 {entries.length} / {impactReviewLimit}건</span>
      {overdue>0&&<span>기한 경과 {overdue}건</span>}
      {followups>0&&<span>후속 확인 {followups}건</span>}
    </div>
    {entries.length>=impactReviewLimit&&<p className="impact-review-capacity-warning" role="status">
      보관 한도에 도달했습니다. 기존 기록은 계속 편집할 수 있습니다.
      {archive.length>0?' 이전·범위 밖 기록에서 직접 선택한 기록을 삭제하면 새 항목을 등록할 수 있습니다.':
        ' 현재 보관한 기록은 모두 활성 검토 범위에 있습니다.'}
    </p>}
    {targets.length>0?<>
      <div className="impact-review-summary">
        {Object.entries(impactReviewStages).map(([key,label])=><div key={key}>
          <span>{label}</span><strong>{active.filter(([,record])=>record.stage===key).length}건</strong>
        </div>)}
      </div>
      <div className="impact-review-filters">
        <Select label="검토 유형" options={kindLabels} value={kind} onChange={value=>{selectKind(value);selectDocument('all');setLimit(pageSize)}}/>
        <Select label="검토 자료" options={documents} value={Object.hasOwn(documents,selectedDocument)?selectedDocument:'all'}
          onChange={value=>{selectDocument(value);setLimit(pageSize)}}/>
        <Select label="검토 기록 상태 필터" options={stageFilters} value={status} onChange={value=>{selectStatus(value);setLimit(pageSize)}}/>
        <Select label="검토 항목 정렬" options={reviewOrders} value={order} onChange={value=>{setOrder(value);setLimit(pageSize)}}/>
      </div>
      {visible.length?<ReviewRows targets={visible.slice(0,limit)} records={records} store={store} owner={owner}
        drafts={drafts} onSubmitted={saveFocus.submitted}/>:
        <p className="impact-review-empty">현재 조건에 해당하는 검토 항목이 없습니다.</p>}
      {visible.length>limit&&<button className="btn small impact-review-more" type="button" onClick={()=>setLimit(value=>value+pageSize)}>
        검토 항목 더 보기 ({visible.length-limit}개)
      </button>}
    </>:<p className="impact-review-empty">
      {personalAudience(store.desk.profiles[store.desk.company].preferences?.audience)?
        '개인 유형에는 기업 검토 기록을 반영하지 않습니다.': '등록된 판본과 기업 서비스·관심 조건에 해당하는 검토 항목이 없습니다.'}
    </p>}
    <ArchivedReviews entries={archive} items={items} editions={catalog.editions} services={data.services} store={store} activeKeys={targetKeys}/>
  </section>
}

export function LawReviewRecords({store,edition}:{store:Store;edition:Edition}) {
  const {catalog,data}=useApp()
  const [limit,setLimit]=useState(pageSize)
  const [focusKey,setFocusKey]=useState<string>()
  const sectionRef=useRef<HTMLElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const {record}=edition
  const item:Item={id:'law:'+record.kind+':'+record.serial,title:record.title,agency:record.agency,kind:'law',edition,
    href:webPath(paths.law+'/'+(record.kind==='법령'?'law-':'rule-')+record.serial)}
  const {records}=useReviewRecords(store)
  const {owner,snapshot:drafts}=useReviewDrafts(store)
  const saveFocus=useDraftSaveFocus(drafts,store,sectionRef,heading)
  const targets=orderImpactReviewTargets(impactReviewTargets([item],catalog.editions,store.desk,data.services),records)
  const draftPosition=targets.findIndex(target=>drafts.entries.has(target.key))
  useLayoutEffect(()=>{
    if(!focusKey)return
    if(!focusReviewRow(sectionRef.current,focusKey))heading.current?.focus()
    setFocusKey(undefined)
  },[focusKey,limit])
  if(!store.account?.member)return null
  return <section className="impact-review-board law-review-records" aria-label="이 판본 검토 기록" ref={sectionRef}>
    <div className="impact-review-heading"><h3 ref={heading} tabIndex={-1}>이 판본 검토 기록</h3>
      <a href={webPath(paths.mypage)+'#impact-reviews'} onClick={event=>openImpactReviewDraftPage(event,store.account)}>전체 검토 관리 <ArrowRight size={14}/></a></div>
    {saveFocus.notice&&<p className="impact-review-save-notice" role="status">회원 기록 저장 완료</p>}
    <DraftSummary drafts={drafts}>
      {draftPosition>=0&&<button type="button" className="btn small" onClick={()=>{
        setLimit(value=>Math.max(value,draftPosition+1));setFocusKey(targets[draftPosition].key)
      }}>이 판본 편집안 열기</button>}
      <a className="btn small" href={webPath(paths.mypage)+'#impact-reviews'} onClick={event=>openImpactReviewDraftPage(event,store.account)}>전체 편집안 확인</a>
    </DraftSummary>
    {targets.length?<>
      <p>선택 서비스와 이 판본의 기준별 검토 기록을 남기세요. 준수 여부는 미검증입니다.</p>
      <ReviewRows targets={targets.slice(0,limit)} store={store} records={records} owner={owner}
        drafts={drafts} onSubmitted={saveFocus.submitted}/>
      {targets.length>limit&&<button className="btn small impact-review-more" onClick={()=>setLimit(value=>value+pageSize)}>
        검토 항목 더 보기 ({targets.length-limit}개)
      </button>}
    </>:<p>현재 선택 조건에서 편집할 검토 항목이 없습니다. 전체 검토 관리에서 보관 기록을 확인할 수 있습니다.</p>}
  </section>
}
