import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft, ArrowRight, Bookmark, CalendarDays, Check, ChevronRight, CircleCheck, CircleHelp,
  CircleMinus, ExternalLink, FileText, FlaskConical, GitCompareArrows, Landmark, RotateCcw, Sparkles,
} from 'lucide-react'
import { Blank, Find, Note, Select, useApp } from './ui'
import { dateToday, fmt, keys, tags, teams } from './logic'
import { categories as kinds, searchLaw, searchNotice } from './discovery'
import { editionKey, statusOf } from './CatalogView'
import { flip, ProfileBar, useDesk } from './Profile'
import { applicationLimit, deskLimitMessages, itemLimit } from './deskBackup'
import { activeApplication, applicationKey, applicationStages, awardKeys, awardLabels, individualGuide, noticeChanges, personalAudience, postAward, screen, validCalendarDate, type Application, type Notice, type Verdict } from './company'
import { earlierNoticeEditions, noticeSource, noticePeriod, notices, revision } from './notices'
import { lawImpact } from './lawImpact'
import { archivedNoticeActivity, cancelledNotice, editBenefitDate, noticeActivity, noticeRecord } from './agenda'
import { withdrawalLabel, withdrawalMessage } from './noticeLabels'
import { paths, webPath } from './library'
import { applicationReadiness, outstandingAwards } from './applicationReadiness'
import { ApplicationReadinessPanel, AwardSummary } from './ApplicationReadinessPanel'
import { currentWorkTarget } from './workFocus'
import type { WorkTarget } from './workLinks'
import { DocumentChecklist } from './DocumentChecklist'
import { SourceReviewBadge } from './SourceReviewBadge'
import { formatCheckedDate, sourceReview } from './sourceDates'
import type { Edition } from './catalog'
import './impact.css'

const filters = {all:'전체', ...kinds, saved:'관심', tracking:'신청 관리'}
type Filter = keyof typeof filters
const verdicts = {match:'조건 일치',unknown:'추가 확인',miss:'조건 불일치'}
const icons = {match:CircleCheck,unknown:CircleHelp,miss:CircleMinus}
type Desk = ReturnType<typeof useDesk>['desk']
type Result = ReturnType<typeof screen>
type Row = {
  id:string; title:string; date:string; stamp:string; source:string; rank:number
} & ({kind:Notice['kind']; n:Notice; result:Result} | {kind:'law'; edition:Edition})
const isSaved = (desk:Desk,id:string) => desk.saved.includes(desk.company+':'+id)

export function timeLabel(n:Notice,r:Result) {
  if (cancelledNotice(n)) return withdrawalLabel(n)
  if (r.timing!=='closed'&&r.sourceReview&&r.sourceReview.status!=='fresh')
    return r.sourceReview.status==='stale'?'원문 재확인':'출처 날짜 확인'
  if (r.timing==='benefit') return r.days===0?'이용 기간 오늘까지 · 시각 확인':'이용 조건 확인'
  if (r.timing==='guide') return n.period ? '정책 안내' : '통합공고'
  if (r.timing==='closed') return n.kind==='benefit'?'이용 기간 종료':'접수 종료'
  if (r.timing==='soon') return fmt(n.start!)+' 시작'
  if (r.timing==='undated'||r.days===undefined) return '일정 미확인'
  return r.days===0 ? '오늘 마감 · 시각 확인' : 'D-'+r.days
}

function VerdictPill({value}:{value: Verdict}) {
  const Icon = icons[value]
  return <span className={'verdict '+value}><Icon size={14}/>{verdicts[value]}</span>
}

function Changes({changes,title,empty}:{changes:ReturnType<typeof noticeChanges>;title:string;empty?:string}) {
  if (!changes.length&&!empty) return null
  return <div className="diff-block">
    <b><GitCompareArrows size={17}/>{title}</b>
    {!changes.length&&empty&&<p>{empty}</p>}
    {changes.map(c=><div key={c.label}><span>{c.label}</span><span>{c.before || '미확인'}</span>
      <ArrowRight size={15}/><strong>{c.after || '미확인'}</strong></div>)}
  </div>
}

function RecordSnapshot({notice,desk,archived,open=false}:{notice:Notice;desk:Desk;archived:boolean;open?:boolean}) {
  const {key,app,started}=noticeActivity(notice,desk)
  const checked=(i:number)=>desk.steps.includes(key+':'+i)
  const support=notice.kind==='support'
  const hasAward=support&&(app?.stage==='awarded'||app?.stage==='done'||awardKeys.some((obligation,i)=>app?.due?.[obligation]||checked(i+100)))
  const checkSummary=notice.checklist.filter((_,i)=>checked(i)).length+' / '+notice.checklist.length+' 확인'
  const summary=support&&app?applicationStages[app.stage]:checkSummary
  const periodLabel=support?(cancelledNotice(notice)?'당시 공고 상태':'당시 공고 기간'):
    cancelledNotice(notice)?'당시 안내 상태':notice.kind==='benefit'?'당시 이용 기간':'당시 일정 안내'
  const renderChecks=(items:string[],offset:number)=><ul className="version-checks">
    {items.map((text,i)=><li key={i}>
      <b className={checked(i+offset)?'checked':''}>{checked(i+offset)?'확인 완료':'미확인'}</b><span>{text}</span>
    </li>)}
  </ul>
  return <details className="version-record" id={'notice-record-v'+notice.version} tabIndex={-1} open={open||undefined}>
    <summary>
      <strong>{archived?'이전 판본':withdrawalLabel(notice)} v{notice.version}{archived&&cancelledNotice(notice)?' · '+withdrawalLabel(notice):''}</strong>
      <span>{notice.published?fmt(notice.published)+' 게시':'게시일 미표시'} · {archived&&!started?'기록 없음':summary}</span>
    </summary>
    <div className="version-record-body">
      {archived&&!app&&!started&&<p className="fine-print">이 판본에 저장한 신청·확인 기록이 없습니다.</p>}
      {archived&&notice.source&&<SourceReviewBadge review={sourceReview(notice.source.checked,dateToday(),notice.published)}/>}
      <dl>
        {archived&&<><div><dt>당시 제목</dt><dd>{notice.title}</dd></div>
          <div><dt>당시 주관기관</dt><dd>{notice.agency}</dd></div></>}
        <div><dt>{periodLabel}</dt><dd>{noticePeriod(notice)}</dd></div>
        {archived&&notice.source&&<div><dt>당시 원문 확인일</dt><dd>{formatCheckedDate(notice.source.checked)}</dd></div>}
        {support&&started&&app&&<div><dt>신청 단계</dt><dd>{applicationStages[app.stage]}</dd></div>}
        {app?.next && <div><dt>{support?'기록한 다음 확인일':'기록한 제도 확인일'}</dt><dd>{fmt(app.next)}</dd></div>}
        {support&&awardKeys.map(obligation=>{
          const date=app?.due?.[obligation]
          return date?<div key={obligation}><dt>{awardLabels[obligation]} 기한</dt><dd>{fmt(date)}</dd></div>:null
        })}
      </dl>
      {!!notice.checklist.length&&<><h4>{support?'당시 신청 준비 확인 항목':notice.kind==='benefit'?'당시 이용 절차':'당시 후속 확인 항목'}</h4>{renderChecks(notice.checklist,0)}</>}
      {hasAward&&<><h4>선정 후 확인 항목</h4>{renderChecks(postAward,100)}</>}
      {notice.kind==='support'&&Object.keys(app?.documents??{}).length>0&&
        <div data-work-target="documents" tabIndex={-1}><DocumentChecklist documents={app?.documents}/></div>}
    </div>
  </details>
}

export function NoticeDetail({n,result,desk,change,reader=false,resume=false,member=false,archivedVersion,plan,readOnlyCurrent=false}:{
  plan?:ReactNode
  reader?:boolean
  resume?:boolean
  member?:boolean
  archivedVersion?:number
  readOnlyCurrent?:boolean
  n:Notice;result:Result;desk:Desk;change:(patch:Partial<Desk>)=>boolean
}) {
  const {steps,company,applications} = desk
  const key = applicationKey(company,n)
  const app:Application = noticeRecord(n,applications[key]) ?? {stage:'watch',next:''}
  const applicationFull=!readOnlyCurrent&&!applications[key]&&n.kind!=='policy'&&Object.keys(applications).length>=applicationLimit
  const editReminder=(value:string)=>{
    if(readOnlyCurrent)return
    const next=editBenefitDate(n,desk,value)
    if(next)change({applications:next})
  }
  const record = (update:Partial<Application>)=>{
    return !readOnlyCurrent&&change({applications:{...applications,[key]:{...app,...update}}})
  }
  const recordDue = (obligation:typeof awardKeys[number],date:string)=>{
    const due = {...app.due}
    if (date==='') delete due[obligation]
    else if (validCalendarDate(date)) due[obligation] = date
    else return
    record({due})
  }
  const awarded = app.stage==='awarded' || app.stage==='done'
  const items = awarded ? postAward : n.checklist
  const step = (i:number)=>key+':'+(awarded ? i+100 : i)
  const checked = items.filter((_,i)=>steps.includes(step(i))).length
  const readiness=applicationReadiness(n,desk)
  const fields=useRef<HTMLFieldSetElement>(null)
  const nextDateRef=useRef<HTMLInputElement>(null)
  const focusWork=(target:WorkTarget)=>{
    const input=fields.current&&currentWorkTarget(fields.current,target)
    input?.focus({preventScroll:true})
    input?.scrollIntoView({block:'center'})
  }
  const link = noticeSource(n)
  const cancelled = cancelledNotice(n)
  const documentEditable=!readOnlyCurrent&&!cancelled&&result.timing!=='closed'&&(app.stage==='watch'||app.stage==='preparing')
  const archive = archivedNoticeActivity(n,desk,undefined,archivedVersion)
  const previous=n.source?earlierNoticeEditions(n)[0]:n.previous
  const comparison = <section data-work-target="conditions" tabIndex={-1}>
      <div className="detail-head"><h3>{individualGuide(n)?'신청 전 확인할 조건':personalAudience(desk.profiles[company].preferences?.audience)?'지원 조건 비교':'우리 기업과의 조건 비교'}</h3><VerdictPill value={result.verdict}/></div>
      {reader&&<SourceReviewBadge review={result.sourceReview}/>}
      <div className="reason-list">
        {result.reasons.map(({label,detail,verdict})=>{
          const Icon = icons[verdict]
          return <div key={label+detail} className={verdict}><Icon size={16} aria-label={verdicts[verdict]}/><span>{label}</span><div>{detail}</div></div>
        })}
      </div>
    </section>
  return <>
    {!reader && <>{!cancelled&&<p>{n.summary}</p>}
    {result.sourceReview&&result.sourceReview.status!=='fresh'&&<div>
      <SourceReviewBadge review={result.sourceReview}/>
      <p className="source-review-note">수록 당시 내용의 접수 여부와 지원 범위는 공고 원문에서 확인하세요.</p>
    </div>}
    <div className="impact-facts">
      <div><span><CalendarDays size={15}/>{n.kind==='policy'?'신청 일정':n.kind==='benefit'?'이용 기간':'접수 기간'}</span>
        <strong>{noticePeriod(n)}</strong></div>
      <div><span><Sparkles size={15}/>{cancelled||result.timing==='closed'||result.sourceReview&&result.sourceReview.status!=='fresh'?'당시 지원 내용':'지원 내용'}</span><strong>{n.benefit}</strong></div>
    </div></>}
    {previous?<Changes changes={noticeChanges({...n,previous})} title={(!n.source?'모의 변경 내역':n.kind==='support'?'공고 변경 내역':'안내 변경 내역')+' · v'+previous.version+' → v'+n.version}
      empty="등록된 비교 범위에서 표시할 변경 항목이 없습니다."/>:
      n.source&&n.version>1&&<Changes changes={[]} title={'등록 판본 v'+n.version}
        empty="이전 판본 내용이 등록되지 않아 변경 내역을 비교할 수 없습니다."/>}
    {cancelled?<section className="cancelled-records" aria-label={n.kind==='support'?'취소 공고 기록':'철회된 안내 기록'} data-work-target="record" tabIndex={-1}>
      <p className="notice-cancelled">{n.kind==='support'?'모집이 취소되었습니다. 추가 신청 준비는 중지하고 기관의 취소 안내와 기존 기록을 확인하세요.':withdrawalMessage(n)}</p>
      {(noticeActivity(n,desk).started||applications[key])&&<RecordSnapshot notice={n} desk={desk} archived={false} open/>}
      {plan}
    </section>:<>
    {!resume&&comparison}
    <fieldset ref={fields} className="notice-work-fields" disabled={readOnlyCurrent} aria-label={readOnlyCurrent?'현재 판본 기록 · 읽기 전용':undefined}>
    {readOnlyCurrent&&<p className="notice-work-readonly">현재 판본 v{n.version} 기록 · 읽기 전용</p>}
    {applicationFull&&<p className="fine-print" role="status">{deskLimitMessages.applications}
      {reader&&<> <a href={webPath(paths.saved)+'#application-records'}>보관함에서 신청 기록 정리</a></>}</p>}
    {n.kind==='support' && <section className="application" data-work-target="record" tabIndex={-1}>
      <div className="form-grid">
        <label className="field" data-work-target="stage">신청 상태 기록<Select label="신청 상태 기록" options={applicationStages}
          value={app.stage} onChange={stage=>record({stage})}/></label>
        {activeApplication(app.stage) && <label className="field">다음 확인일
          <input ref={nextDateRef} data-work-target="next" type="date" value={app.next} onChange={e=>record({next:e.target.value})}/></label>}
      </div>
      {import.meta.env.MODE!=='web'?(!readOnlyCurrent&&<a className="plan-shortcut" href={webPath(paths.plans)+'?notice='+n.id+'&v='+n.version}>
        <FileText size={16}/>사업계획서 작성</a>):plan}
      <p className="fine-print">{member?'신청 기록은 계정에, 사업계획서 초안은 이 브라우저에만 저장됩니다.':'이 브라우저에만 기록됩니다.'} 실제 신청이나 선정 결과 조회는 진행하지 않습니다.</p>
      {!readOnlyCurrent&&readiness&&<ApplicationReadinessPanel readiness={readiness} onTarget={focusWork}/>}
      {(documentEditable||Object.keys(app.documents??{}).length>0)&&<div data-work-target="documents" tabIndex={-1}>
        <DocumentChecklist key={key+':documents:'+documentEditable} documents={app.documents}
          onChange={documentEditable?documents=>record({documents}):undefined}/>
      </div>}
    </section>}
    <section data-work-target={n.kind==='support'?undefined:'record'} tabIndex={n.kind==='support'?undefined:-1}>
      <div className="detail-head"><h3>{n.kind==='policy'?'후속 확인': n.kind==='benefit'?'이용 절차 확인':awarded?'선정 후 의무 확인':'신청 준비'}</h3><b>{checked} / {items.length}</b></div>
      {n.kind==='benefit'&&<div className="benefit-reminder">
        <div className="benefit-reminder-controls">
          <label className="field">제도 확인일
            <input ref={nextDateRef} type="date" data-work-target="next" min="0001-01-01" max="9999-12-30"
              aria-describedby="benefit-date-help" value={app.next}
              onChange={e=>{if(e.currentTarget.validity.valid)editReminder(e.currentTarget.value)}}/>
          </label>
          {app.next&&!readOnlyCurrent&&<button type="button" className="btn small" aria-label="제도 확인일 지우기"
            onClick={()=>{editReminder('');nextDateRef.current?.focus()}}>지우기</button>}
        </div>
        <p id="benefit-date-help">신청 일정이나 준비할 일을 다시 볼 날짜입니다. {member?'내 보관함과 알림센터에서 확인할 수 있습니다.':'이 브라우저의 보관함에만 저장됩니다.'} 기관의 이용 기간은 원문에서 확인하세요.</p>
      </div>}
      {awarded && <p className="award-help">협약에서 확인할 예시 항목입니다. 실제 제출 기한과 의무는 사업별 협약을 확인하세요.
        {app.stage==='awarded'&&!readOnlyCurrent && ' 확인한 기한을 입력하면 보관함 일정에도 표시됩니다.'}</p>}
      {!readOnlyCurrent&&app.stage==='awarded'&&<AwardSummary tasks={outstandingAwards(app,new Set(steps),key)} onTarget={focusWork}/>}
      {!readOnlyCurrent&&steps.length>=itemLimit&&checked<items.length&&<p className="fine-print" role="status">{deskLimitMessages.steps}</p>}
      <div className="checklist">
        {items.map((text,i)=>{
          const checkbox = <label key={step(i)}><input type="checkbox" data-work-target={awarded?'award-check-'+i:'check-'+i} checked={steps.includes(step(i))}
            onChange={()=>{if(!readOnlyCurrent)change({steps:flip(steps,step(i))})}}/><span>{text}</span></label>
          if (n.kind!=='support' || app.stage!=='awarded') return checkbox
          const obligation = awardKeys[i]
          const label = awardLabels[obligation]+' 기한'
          const date = app.due?.[obligation] ?? ''
          return <div className="award-step" key={step(i)}>
            {checkbox}
            <div className="award-date-controls">
              <label className="award-date"><span>{label}</span>
                <input data-work-target={'due-'+obligation} type="date" value={date} onChange={e=>recordDue(obligation,e.target.value)}/></label>
              {date && <button type="button" className="btn small" aria-label={label+' 지우기'}
                onClick={()=>{recordDue(obligation,'');focusWork(`due-${obligation}`)}}>지우기</button>}
            </div>
          </div>
        })}
      </div>
    </section>
    </fieldset>
    {resume&&comparison}
    </>}
    {!!archive.length&&<section className="archived-records" aria-label="이전 판본 기록">
      <div className="detail-head"><h3>이전 판본 기록</h3><b>{archive.length}건</b></div>
      <p className="fine-print">현재 판본과 별도로 보관된 읽기 전용 기록입니다.</p>
      {archive.map(({notice})=><RecordSnapshot key={notice.version} notice={notice} desk={desk}
        archived open={archivedVersion===notice.version}/>)}
    </section>}
    {link ? !reader && <div className="notice-foot"><span>{link.label} · {formatCheckedDate(link.checked)} 확인</span>
      <a href={link.url} target="_blank" rel="noopener noreferrer">공고 원문 보기 <ExternalLink size={14}/></a></div>
      : <div className="notice-foot"><span>{n.kind==='benefit'?'가상 제도':'가상 공고'} · 신청할 수 없는 연습 자료입니다.</span>
        {!readOnlyCurrent&&n.id === revision.id && <button className="more" onClick={()=>change({simulation:!desk.simulation})}>
          <RotateCcw size={14}/>{desk.simulation?'변경 전 보기':'변경 공고 수신'}</button>}</div>}
    {!cancelled&&<p className="fine-print">{n.kind==='benefit'?'제도별 이용 대상과 혜택은 제공 기관의 안내에서 확인하세요.':'조건 비교와 준비 목록은 검토용입니다. 자격, 마감 시각, 필수 서류는 개별 공고에서 확인하세요.'}</p>}
  </>
}

export function LawDetail({edition:e,desk,reader=false}:{edition:Edition;desk:Desk;reader?:boolean}) {
  const {catalog,data,navigate} = useApp()
  const selected = data.services.filter(s=>desk.profiles[desk.company].services.includes(s.id))
  const {services,changes,basis,previous} = lawImpact(catalog.editions,e,selected)
  const doc = data.policies.find(p=>p.event.content_ref===editionKey(e))?.event.document_id
  const r = e.record
  return <>
    {!reader&&<SourceReviewBadge review={sourceReview(r.checked_at,dateToday(),r.published)}/>}
    {!reader && <div className="impact-facts">
      <div><span><Landmark size={15}/>공포·발령번호</span><strong>{r.number || '미확인'}</strong></div>
      <div><span><CalendarDays size={15}/>시행일</span><strong>{fmt(r.effective) || '미확인'}</strong></div>
    </div>}
    <Changes title={previous?.pack && e.pack?'판본 정보와 검토 기준 비교':'판본 정보 비교'} changes={changes}/>
    {e.pack ? !reader && <p>{e.pack.summary}</p> : <Note>이 판본의 조문별 기준을 확인해야 합니다.
      {basis ? ' 아래 후보는 이전 '+(basis.record.number || basis.record.serial)+' 기준으로 추렸습니다. 새 판본의 의무는 미확인입니다.' :
        ' 비교에 사용할 검토 기준이 없습니다.'}</Note>}
    {basis && <section>
      <div className="detail-head"><h3>서비스별 검토 후보</h3><b>{services.length} / {selected.length}개</b></div>
      {!services.length && <p>{selected.length?'일치한 서비스 특성이 없습니다.':'기업 설정에서 분석할 서비스를 선택하세요.'}</p>}
      {services.map(({service:s,criteria})=><details className="law-candidates" key={s.id}>
        <summary><ChevronRight size={16}/><span>{s.name}<small>{teams[s.team]} · {[...new Set(criteria.map(c=>tags[c.tag]))].join(', ')}</small></span>
          <b>기준 {criteria.length}개</b></summary>
        {criteria.map(c=><p key={c.id}><strong>{c.article}</strong> {c.question}</p>)}
        {doc && <button className="more" onClick={()=>navigate('tasks',{service:s.id,document:doc})}>서비스 과제 보기<ArrowRight size={15}/></button>}
      </details>)}
    </section>}
    <p className="fine-print">서비스 특성에 따른 예비 분석이며 법령 적용과 준수 여부는 미검증입니다. 법령 기준 DB에서 과제를 생성하면 전체 워크스페이스의 일치 서비스에 반영됩니다.</p>
    <div className="notice-foot"><span>국가법령정보센터 · {formatCheckedDate(r.checked_at)} 확인</span>
      {import.meta.env.MODE!=='web'&&<button className="btn small primary" onClick={()=>navigate('catalog',{edition:editionKey(e)})}>{reader?'업무 관리에서 열기':'판본 상세 보기'}<ArrowRight size={15}/></button>}</div>
  </>
}

function RowStamp({row}:{row:Row}) {
  const urgent = row.kind==='support' && row.result.timing==='open' && (row.result.days ?? Infinity)<=14
  return <span className={'row-stamp'+ (urgent?' urgent-date':'')}>{row.stamp}</span>
}

export function ImpactView({focus}:{focus?:string}) {
  const {catalog,data} = useApp()
  const {desk,change,error,message} = useDesk()
  const [filter,setFilter] = useState<Filter>('all')
  const [q,search] = useState('')
  const [id,select] = useState(focus ?? '')
  const [mobileDetail,showDetail] = useState(!!focus)
  const list = useRef<HTMLDivElement>(null)
  const profile = desk.profiles[desk.company]
  const today = dateToday()
  const rows = useMemo(()=>{
    const items:Row[] = notices(desk.simulation).map(n=>{
      const result = screen(n,profile,data.services,today)
      const rank = result.timing==='closed' ? 9 : result.verdict==='miss' ? 8 :
        n.kind==='policy' ? 3 : result.verdict==='match' ? 1 : n.source ? 0 : 4
      return {id:n.id, title:n.title, kind:n.kind, n, result, date:n.published, source:n.agency, stamp:timeLabel(n,result), rank}
    })
    for (const e of catalog.editions) {
      const status = statusOf(data,e,catalog)
      const r = e.record
      const stamp = status==='historical' ? '이전 판본' : status==='future' ? '시행 예정'
        : status==='conflict' || status==='incomplete' ? '정보 확인' : status==='active' ? '과제 반영' : e.pack ? '기준 등록' : '조문 확인'
      items.push({id:editionKey(e),title:r.title,kind:'law',edition:e,source:r.agency,date:r.published,stamp,
        rank:status==='historical'?10 : status==='future'?2 : 5})
    }
    return items.sort((a,b)=>a.rank-b.rank || b.date.localeCompare(a.date))
  },[catalog,data,profile,desk.simulation,today])
  function visible(row:Row,key:Filter) {
    if (key==='tracking') {
      if (row.kind!=='support') return false
      const app = desk.applications[applicationKey(desk.company,row.n)]
      return !!app && (app.stage!=='watch' || !!app.next) || archivedNoticeActivity(row.n,desk).length>0
    }
    return key==='all' || key===row.kind || (key==='saved' && isSaved(desk,row.id))
  }
  const results = rows.filter(row=>visible(row,filter) && (row.kind==='law' ?
    searchLaw(row.edition,q) : searchNotice(row.n,q)))
  const current = results.find(r=>r.id===id) ?? results[0]
  useEffect(()=>{
    const box = list.current
    const item = box?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!box || !item || box.scrollHeight<=box.clientHeight) return
    const offset = item.getBoundingClientRect().top - box.getBoundingClientRect().top
    if (offset<0 || offset+item.offsetHeight>box.clientHeight) box.scrollTop+=offset
  },[filter,q,current?.id,profile])
  const show = (next:string)=>{
    select(next)
    showDetail(true)
    if (matchMedia('(max-width: 760px)').matches) window.scrollTo(0,0)
  }
  const tab = (key:Filter)=>{setFilter(key); search(''); select(''); showDetail(false)}
  const simulate = ()=>{
    change({simulation:!desk.simulation})
    tab('support')
    show(revision.id)
  }
  return <div className={'impact'+(mobileDetail && current?' show-detail':'')}>
    <ProfileBar desk={desk} change={change}/>
    {error && <div role="alert" className="error">브라우저 저장소를 사용할 수 없어 이 화면에서만 변경이 유지됩니다.</div>}
    {message && <div role="alert" className="error">{message}</div>}
    <div className="impact-controls">
      <div className="impact-tabs">{keys(filters).map(key=><button key={key} aria-pressed={key===filter} onClick={()=>tab(key)}>
        {key==='saved' && <Bookmark size={15}/>}{filters[key]}<span>{rows.filter(r=>visible(r,key)).length}</span>
      </button>)}</div>
      <button className="btn small simulation" onClick={simulate}><FlaskConical size={15}/>{desk.simulation?'모의 변경 되돌리기':'공고 변경 체험'}</button>
    </div>
    <button className="more back-to-list" onClick={()=>showDetail(false)}><ArrowLeft size={16}/>목록으로</button>
    <div className="impact-grid">
      <section className="impact-list card">
        <Find hint="사업명, 기관, 법령 검색" value={q} change={value=>{search(value);select('')}}/>
        <div ref={list} className="impact-scroll" key={filter+q+desk.company}>
          {results.map(row=>{
            const app = row.kind==='support' && desk.applications[applicationKey(desk.company,row.n)]
            return <button className={'impact-row '+row.kind} key={row.id} aria-pressed={row.id===current?.id} onClick={()=>show(row.id)}>
            <span className="row-meta"><span>{kinds[row.kind]}</span>
              {row.kind!=='law' && !row.n.source && <small>가상</small>}
              {row.kind!=='law' && row.n.previous && <small>변경</small>}
              {isSaved(desk,row.id) && <Bookmark size={14} fill="currentColor"/>}<RowStamp row={row}/></span>
            <strong>{row.title}</strong>
            <span className="row-meta"><span>{row.source || '기관 미확인'}</span>
              {row.kind==='law'? <span>{row.edition.record.number || row.edition.record.serial}</span> : <VerdictPill value={row.result.verdict}/>}</span>
            {app && visible(row,'tracking') && <span className="row-meta followup">
              <span>{applicationStages[app.stage]}</span>
              {app.next && activeApplication(app.stage) && <span>다음 확인 {fmt(app.next)}</span>}
            </span>}
          </button>})}
          {!results.length && <Blank>{filter==='saved'&&!q?'관심 항목을 저장해 보세요.':
            filter==='tracking'&&!q?'지원사업에서 신청 상태나 다음 확인일을 기록하세요.':'검색 결과가 없습니다.'}</Blank>}
        </div>
      </section>
      {current ? <article className="impact-detail card" key={current.id+desk.company}>
        <div className="detail-kicker">
          <span className={'notice-kind '+current.kind}>{current.kind==='law'?<Landmark size={15}/>:<FileText size={15}/>}{kinds[current.kind]}</span>
          {current.kind!=='law' && !current.n.source && <span className="tag">{current.kind==='benefit'?'가상 제도':'가상 공고'} v{current.n.version}</span>}
          <RowStamp row={current}/>
          <button aria-label="관심 저장" className="icon" aria-pressed={isSaved(desk,current.id)}
            onClick={()=>change({saved:flip(desk.saved,desk.company+':'+current.id)})}>
            {isSaved(desk,current.id) ? <Bookmark fill="currentColor"/> : <Bookmark/>}</button>
        </div>
        <div><h2>{current.title}</h2><span className="detail-source">{current.source || '기관 미확인'} · {fmt(current.date) || '날짜 미확인'} {current.kind==='law'?'공포·발령':'게시'}</span></div>
        {current.kind==='law' ? <LawDetail edition={current.edition} desk={desk}/> :
          <NoticeDetail n={current.n} result={current.result} desk={desk} change={change}/>}
      </article> : <section className="card impact-empty"><Blank><Check size={18}/>기업 조건과 검색어를 확인하세요.</Blank></section>}
    </div>
  </div>
}
