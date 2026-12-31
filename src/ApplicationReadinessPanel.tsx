import { useId } from 'react'
import { ArrowDown, CalendarDays, ChevronRight } from 'lucide-react'
import type { ApplicationReadiness, outstandingAwards } from './applicationReadiness'
import { dateToday, daysLeft, fmt } from './logic'
import type { WorkTarget } from './workLinks'
import './application-readiness.css'

type Props = {
  readiness:ApplicationReadiness
  onTarget:(target:WorkTarget)=>void
}

const timingMessages={
  open:'',
  soon:'공고상 모집 시작 전입니다. 필요한 자료를 미리 확인해 보세요.',
  closed:'접수 기간이 끝났습니다. 기존 준비 기록과 기관 안내를 확인하세요.',
  undated:'현재 모집 일정은 기관에서 확인하세요.',
}

export function ApplicationReadinessPanel({readiness,onTarget}:Props) {
  const title=useId()
  const {stage,timing,checked,total,pending,next,nextStatus,missing,deadline}=readiness
  return <section className="application-readiness" aria-labelledby={title} data-stage={stage} data-timing={timing}>
    <div className="readiness-heading">
      <h3 id={title}>신청 준비 점검</h3>
      <p className="readiness-count" aria-live="polite">확인 {checked} / {total} · 미확인 {pending.length}개</p>
    </div>
    <p className="readiness-note">공고에 등록된 준비 및 서류 확인 항목의 기록입니다. 실제 필수 서류와 제출 절차는 공고 원문에서 확인하세요.</p>
    {stage==='applied'&&<p className="readiness-note">신청함으로 기록했습니다. 아래 미확인 항목과 실제 제출 상태를 확인하고 기관 안내를 살펴보세요.</p>}
    {timingMessages[timing]&&<p className="readiness-note">{timingMessages[timing]}</p>}
    {!total?<p className="readiness-empty">등록된 준비 항목이 없습니다. 공고 원문의 준비 서류와 신청 절차를 확인하세요.</p>:
      pending.length>0?<div className="readiness-pending">
        <h4>미확인 준비 항목</h4>
        <ul>
          {pending.map(item=><li key={item.index}>
            <button type="button" aria-label={'미확인 항목으로 이동 '+item.text} onClick={()=>onTarget(`check-${item.index}`)}>
              <span>{item.text}</span><ChevronRight aria-hidden="true" size={16}/>
            </button>
          </li>)}
        </ul>
        <p><ArrowDown size={13} aria-hidden="true"/> 항목을 누르면 아래 확인 목록으로 이동합니다.</p>
      </div>:<p className="readiness-empty">등록된 확인 항목을 모두 확인한 것으로 기록했습니다. 제출 서류와 기관의 세부 절차를 다시 확인하세요.</p>}
    {missing&&<div className="readiness-attention">
      <p>{stage==='applied'||timing==='closed'?'준비 당시 미완료로 기록한 서류':'아직 준비하지 않은 서류'} · {missing.join(', ')}</p>
      <button type="button" onClick={()=>onTarget('documents')}>서류 기록 확인</button>
    </div>}
    {deadline&&<p role="status" className="readiness-deadline">다음 확인일이 수록된 접수 마감일({fmt(deadline)})
      {next===deadline?'입니다. 공고 원문의 마감 시각을 먼저 확인하세요.':'보다 늦습니다. 신청 전 확인이 필요하면 날짜를 앞당기세요.'}</p>}
    <div className="readiness-followup">
      <CalendarDays size={17} aria-hidden="true"/>
      <p className={nextStatus==='overdue'?'readiness-overdue':''}>
        {next?'기록한 다음 확인일 · '+fmt(next)+(nextStatus==='overdue'?' · 기한 경과':nextStatus==='today'?' · 오늘':''):'다음 확인일 미기록'}
      </p>
      <button type="button" onClick={()=>onTarget('next')}>{next?'다음 확인일 확인':'다음 확인일 입력'}</button>
    </div>
  </section>
}

export function AwardSummary({tasks,onTarget}:{
  tasks:ReturnType<typeof outstandingAwards>
  onTarget:Props['onTarget']
}){
  const today=dateToday()
  const first=tasks[0]
  const unplanned=tasks.filter(task=>!task.due)
  const passed=tasks.filter(task=>task.due&&task.due<today)
  return <div className="award-summary" aria-label="선정 후 남은 일정" role="group">
    <p aria-live="polite">{first?<>미확인 {tasks.length}개
      {passed.length>0&&<strong> · 기한 경과 {passed.length}개</strong>}
      {unplanned.length>0&&<> · 기한 미입력 {unplanned.length}개</>}</>:
      '등록한 항목을 모두 확인했습니다. 실제 이행 여부는 협약과 제출 내역을 대조하세요.'}</p>
    {first?.due&&<button type="button" onClick={()=>onTarget(first.target)}>
      {first.label} · {fmt(first.due)} · {first.due<today?daysLeft(today,first.due)+'일 경과':first.due===today?'오늘':'D-'+daysLeft(first.due,today)}
      <ChevronRight size={15} aria-hidden="true"/>
    </button>}
    {unplanned.length>0&&<button type="button" onClick={()=>onTarget(unplanned[0].target)}>
      {unplanned[0].label} 기한 입력 <ChevronRight size={15} aria-hidden="true"/>
    </button>}
  </div>
}
