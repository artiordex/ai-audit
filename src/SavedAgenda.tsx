import { useLayoutEffect, useMemo, useRef } from 'react'
import { CalendarDays, ChevronRight, List } from 'lucide-react'
import { agendaLabel, agendaWorkHref, filterAgenda, summarizeAgenda, type AgendaFilter, type AgendaUrgency } from './agenda'
import { ReviewDateLink } from './ReviewDateLink'
import type { ScheduleEvent } from './reviewSchedule'
import { applicationStages, type Company } from './company'
import { dateToday, fmt } from './logic'
import { useDiscoveryState } from './useDiscoveryState'
import { Select } from './ui'
import { SourceReviewBadge } from './SourceReviewBadge'
import { ResultPagination, useResultPage } from './ResultPagination'
import { pageWindow } from './resultPage'
import './agenda.css'

const applicationFilters: Record<Exclude<AgendaFilter,'review'>, string> = {
  all: '전체 단계',
  watch: applicationStages.watch,
  preparing: applicationStages.preparing,
  applied: applicationStages.applied,
  awarded: applicationStages.awarded,
}
const memberFilters={...applicationFilters,review:'정책·법령 검토'}

const urgencyFilters: Record<AgendaUrgency, string> = {
  all: '전체',
  overdue: '경과',
  today: '오늘',
  soon: '1~7일 이내',
}

function dateStatus(days: number) {
  if (days < 0) return { label: `${-days}일 경과`, tone: 'overdue' }
  if (days === 0) return { label: '오늘', tone: 'today' }
  return { label: `D-${days}`, tone: days <= 7 ? 'soon' : 'future' }
}

function MonthView({events,month,day,choose}:{events:ScheduleEvent[];month:string;day:string;choose:(value:string)=>void}) {
  const months=[...new Set(events.map(event=>event.date.slice(0,7)))]
  const start=new Date(month+'-01T00:00:00Z')
  const last=new Date(start)
  last.setUTCMonth(last.getUTCMonth()+1,0)
  const counts=new Map<string,number>()
  for(const event of events)counts.set(event.date,(counts.get(event.date)??0)+1)
  return <div className="agenda-month">
    <div className="agenda-month-heading">
      <Select label="일정 월" value={month} onChange={choose} options={Object.fromEntries(months.map(m=>[m,m.slice(0,4)+'년 '+Number(m.slice(5))+'월']))}/>
      <button className="btn small" disabled={!day} onClick={()=>choose(month)}>이달 전체</button>
    </div>
    <div className="agenda-days">
      {['일','월','화','수','목','금','토'].map(d=><b key={d}>{d}</b>)}
      {Array.from({length:start.getUTCDay()},(_,i)=><span key={'gap'+i}/>)}
      {Array.from({length:last.getUTCDate()},(_,i)=>{
        const date=month+'-'+String(i+1).padStart(2,'0')
        const count=counts.get(date)
        return count?<button key={date} aria-label={fmt(date)+' 일정 '+count+'건'} aria-pressed={day===date}
          onClick={()=>choose(day===date?month:date)}>{i+1}<small>{count}</small></button>:<span key={date}>{i+1}</span>
      })}
    </div>
  </div>
}

export function SavedAgenda({events,company,marker}:{events:ScheduleEvent[];company:Company;marker?:string}) {
  const field='agenda-'+company+'-'
  const hasReviews=!!marker&&events.some(event=>event.stage==='review')
  const stageFilters=hasReviews?memberFilters:applicationFilters
  const [filter,setFilter] = useDiscoveryState<AgendaFilter>(field+'stage','all',(value,fallback)=>
    typeof value==='string'&&Object.hasOwn(stageFilters,value)?value as AgendaFilter:fallback)
  const [urgency,setUrgency] = useDiscoveryState<AgendaUrgency>(field+'urgency','all',(value,fallback)=>
    typeof value==='string'&&Object.hasOwn(urgencyFilters,value)?value as AgendaUrgency:fallback)
  const [calendar,toggle]=useDiscoveryState(field+'calendar',false,value=>value===true)
  const [selection,choose]=useDiscoveryState(field+'selection','',(value,fallback)=>
    typeof value==='string'&&/^\d{4}-\d\d(-\d\d)?$/.test(value)?value:fallback)
  const [page,setPage]=useResultPage(field+'page')
  const list=useRef<HTMLUListElement>(null)
  const requestedPage=useRef<number|undefined>(undefined)
  useLayoutEffect(()=>{
    // Move only on explicit pagination. History restoration and filter
    // changes keep their own focus, even if a deferred section just mounted.
    const requested=requestedPage.current
    requestedPage.current=undefined
    const element=list.current
    if(requested!==page||!element)return
    element.scrollTop=0
    element.focus({preventScroll:true})
    element.scrollIntoView({block:'start'})
  },[page])
  const today = dateToday()
  const chosen=filter==='review'&&!hasReviews?'all':filter
  const staged = useMemo(()=>filterAgenda(events,chosen),[events,chosen])
  const summary = useMemo(()=>({all:staged.length,...summarizeAgenda(staged)}),[staged])
  const filtered = useMemo(()=>filterAgenda(staged,'all',urgency),[staged,urgency])
  if (events.length === 0) return null
  const current=filtered.find(e=>e.date>=today)??filtered.at(-1)
  const focus=filtered.some(e=>e.date.startsWith(selection))&&selection?selection:current?.date.slice(0,7)??''
  const visible=calendar?filtered.filter(e=>e.date.startsWith(focus)):filtered
  const bounds=pageWindow(page,visible.length)
  const selectDate=(value:string)=>{
    choose(value);setPage(1)
    if(list.current)list.current.scrollTop=0
  }
  const selectStage=(stage:AgendaFilter)=>{setFilter(stage);selectDate('')}

  return <section className="saved-agenda card" aria-labelledby="saved-agenda-heading">
    <header className="agenda-header">
      <div className="agenda-heading">
        <span className="agenda-icon"><CalendarDays size={21}/></span>
        <div>
          <h2 id="saved-agenda-heading">마감 및 후속 일정</h2>
          <p>{hasReviews?'신청·선정 후 일정과 정책·법령 검토 기한을 함께 확인하세요.':'접수 마감과 다음 확인일, 선정 후 의무별 기한을 확인하세요.'}</p>
        </div>
      </div>
      <button type="button" className="btn small" aria-pressed={calendar} onClick={()=>{selectDate('');toggle(!calendar)}}>
        {calendar?<><List size={15}/>목록 보기</>:<><CalendarDays size={15}/>달력 보기</>}
      </button>
    </header>
    <div className="agenda-controls">
      <div className="agenda-summary" role="group" aria-label="기한별 일정">
        {(Object.keys(urgencyFilters) as AgendaUrgency[]).map(value=><button type="button" key={value}
          aria-pressed={urgency===value} aria-label={`${urgencyFilters[value]} ${summary[value]}건`}
          data-agenda-urgency={value} onClick={()=>{setUrgency(value);selectDate('')}}>
          {urgencyFilters[value]} <strong className={'agenda-'+value}>{summary[value]}</strong>
        </button>)}
      </div>
      {hasReviews?<Select<AgendaFilter> label="일정 단계" options={memberFilters} value={chosen} onChange={selectStage}/>:
        <Select<Exclude<AgendaFilter,'review'>> label="일정 단계" options={applicationFilters}
          value={chosen==='review'?'all':chosen} onChange={selectStage}/>}
    </div>
    {calendar&&focus&&<MonthView events={filtered} month={focus.slice(0,7)} day={focus.length===10?focus:''} choose={selectDate}/>}
    {visible.length>0
      ? <ul ref={list} tabIndex={-1} className="agenda-list" aria-label="마감 및 후속 일정 목록">
        {visible.slice(bounds.start,bounds.end).map(event=>{
          const status = dateStatus(event.days)
          return <li className="agenda-row" data-agenda-kind={event.kind} key={event.id}>
            <div className="agenda-date">
              <time dateTime={event.date}>{fmt(event.date)}</time>
              <span className={'agenda-status agenda-'+status.tone}>{status.label}</span>
            </div>
            {event.stage==='review'?<div className="agenda-record">
              <span>정책·법령 검토 · {event.label}</span>
              <ReviewDateLink event={event} marker={marker??''} className="agenda-link">
                {event.title}<ChevronRight size={16}/>
              </ReviewDateLink>
              <small className="agenda-task">{event.task}</small>
              <SourceReviewBadge review={event.sourceReview}/>
            </div>:<div className="agenda-record">
              <span>{event.public?'':'가상 · '}{agendaLabel(event)} · {applicationStages[event.stage]}{event.cancelled?' · '+(event.withdrawal??'취소·철회')+' 기록':''}
                {event.kind==='deadline'&&event.days===0?(event.benefitPeriod?' · 이용 시간 확인':' · 마감 시각 확인'):''}</span>
              <a className="agenda-link" aria-label={`${event.title} ${agendaLabel(event)}`}
                href={agendaWorkHref(event)}>{event.title}<ChevronRight size={16}/></a>
              <SourceReviewBadge review={event.sourceReview}/>
            </div>}
          </li>
        })}
      </ul>
      : <p className="agenda-empty">선택한 조건에 기록된 일정이 없습니다.</p>}
    <ResultPagination label="마감 및 후속 일정 페이지" total={visible.length} page={bounds.current} onChange={next=>{
      requestedPage.current=next
      setPage(next)
    }}/>
    <p className="agenda-caption">
      실제 마감 시각과 후속 의무는 공식 원문에서 확인하세요.
    </p>
  </section>
}
