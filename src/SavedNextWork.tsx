import { useMemo, useRef } from 'react'
import { ChevronDown, ChevronRight, ListTodo } from 'lucide-react'
import { applicationStages } from './company'
import type { Desk } from './deskBackup'
import type { Item } from './library'
import type { Service } from './model'
import { buildNextWork, workDateLabel, type NextWorkRecord } from './nextWork'
import { useDiscoveryState } from './useDiscoveryState'
import { SourceReviewBadge } from './SourceReviewBadge'
import { ResultPagination, useResultPage } from './ResultPagination'
import { pageWindow } from './resultPage'
import './saved-next-work.css'

type Props={items:Item[];desk:Desk;services:Service[];today:string}
const conditionLabels={match:'대조 조건 일치',unknown:'조건 추가 확인',miss:'조건 불일치'}

function WorkRow({record,today}:{record:NextWorkRecord;today:string}) {
  const {primary,secondary}=record
  const dateLabel=workDateLabel(primary,today)
  return <li className="saved-work-row" data-work-id={record.itemId} data-version={record.version}
    data-work-group={record.group} data-work-kind={primary.kind}>
    <div className="saved-work-row-main">
      <div>
        <p className="saved-work-meta">
          {record.stage==='interest'?'관심만 저장':applicationStages[record.stage]} · {record.archived?'이전 ':''}v{record.version}
          {record.public?'':' · 가상 자료'}
        </p>
        <h3>{record.title}</h3>
        <p className="saved-work-action"><strong>{primary.label}</strong> · {primary.task}</p>
        {dateLabel&&<time dateTime={primary.date} className={primary.date&&primary.date<today?'overdue':''}>{dateLabel}</time>}
        <SourceReviewBadge review={record.sourceReview}/>
      </div>
      <div className="saved-work-right">
        {record.verdict&&<span className="saved-work-condition" data-verdict={record.verdict}>{conditionLabels[record.verdict]}</span>}
        <a className="saved-work-link" href={primary.href} aria-label={record.title+' '+primary.label}>
          {record.group==='active'?'바로 확인':'기록 보기'} <ChevronRight size={16} aria-hidden="true"/>
        </a>
      </div>
    </div>
    {secondary.length>0&&<details className="saved-work-more">
      <summary>더 확인할 항목 {secondary.length}개 <ChevronDown size={14} aria-hidden="true"/></summary>
      <ul>{secondary.map(action=><li key={action.target} data-work-kind={action.kind}>
        <div><span>{action.label}</span><small>{action.task}</small>
          {action.date&&<small>{workDateLabel(action,today)}</small>}</div>
        <a href={action.href} aria-label={record.title+' '+action.label+' 이동'}>이동 <ChevronRight size={14} aria-hidden="true"/></a>
      </li>)}</ul>
    </details>}
  </li>
}

function WorkList({records,today,field,label}:{records:NextWorkRecord[];today:string;field:string;label:string}) {
  const [expanded,setExpanded]=useDiscoveryState(field,false,value=>value===true)
  const [page,setPage]=useResultPage(field+'-page')
  const list=useRef<HTMLUListElement>(null)
  const bounds=pageWindow(page,records.length)
  const visible=expanded?records.slice(bounds.start,bounds.end):records.slice(0,4)
  return <>
    <ul ref={list} tabIndex={-1} className="saved-work-list" aria-label={label}>{visible.map(record=><WorkRow key={record.id} record={record} today={today}/>)}</ul>
    {expanded&&<ResultPagination label={label+' 페이지'} total={records.length} page={bounds.current} onChange={next=>{
      setPage(next);requestAnimationFrame(()=>{list.current?.focus({preventScroll:true});list.current?.scrollIntoView({block:'start'})})
    }}/>}
    {records.length>4&&<button type="button" className="saved-work-expand" aria-expanded={expanded}
      onClick={event=>{
        const trigger=event.currentTarget
        setExpanded(!expanded);setPage(1)
        requestAnimationFrame(()=>{
          const target=expanded?trigger:list.current
          target?.focus({preventScroll:true});target?.scrollIntoView({block:expanded?'nearest':'start'})
        })
      }}>{expanded?'간단히 보기':'나머지 '+(records.length-visible.length)+'건 보기'} <ChevronDown size={15} aria-hidden="true"/></button>}
  </>
}

export function SavedNextWork({items,desk,services,today}:Props) {
  const summary=useMemo(()=>buildNextWork(items,desk,services,today),[items,desk,services,today])
  const field='saved-work-'+desk.company+'-'
  const [review,setReview]=useDiscoveryState(field+'review',false,value=>value===true)
  const [finished,setFinished]=useDiscoveryState(field+'finished',false,value=>value===true)
  const all=summary.active.length+summary.review.length+summary.finished.length
  if(!all)return null
  return <section className="saved-work card" aria-labelledby="saved-work-heading">
    <header className="saved-work-header">
      <span className="saved-work-icon"><ListTodo size={21} aria-hidden="true"/></span>
      <div>
        <h2 id="saved-work-heading">다음 할 일 <small>{summary.active.length}건</small></h2>
        <p>관심 자료와 직접 기록한 준비 상태를 기준으로 바로 확인할 항목을 안내합니다.</p>
      </div>
    </header>
    {summary.active.length>0
      ?<WorkList records={summary.active} today={today} field={field+'active-all'} label="다음 할 일 목록"/>
      :<p className="saved-work-empty">진행 중인 준비 항목이 없습니다. 아래 기록을 확인해 보세요.</p>}
    {summary.review.length>0&&<details className="saved-work-group" data-group="review" open={review} onToggle={event=>setReview(event.currentTarget.open)}>
      <summary>별도 확인할 기록 {summary.review.length}건 <ChevronDown size={16} aria-hidden="true"/></summary>
      <WorkList records={summary.review} today={today} field={field+'review-all'} label="별도 확인 목록"/>
    </details>}
    {summary.finished.length>0&&<details className="saved-work-group" data-group="finished" open={finished} onToggle={event=>setFinished(event.currentTarget.open)}>
      <summary>완료·종료 기록 {summary.finished.length}건 <ChevronDown size={16} aria-hidden="true"/></summary>
      <WorkList records={summary.finished} today={today} field={field+'finished-all'} label="완료·종료 목록"/>
    </details>}
    <p className="saved-work-note">조건 대조와 체크 상태는 확인 기록입니다. 신청 자격, 실제 제출, 선정 여부와 의무 이행은 기관 안내와 협약에서 확인하세요.</p>
  </section>
}
