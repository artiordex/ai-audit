import { useMemo, useRef, type MouseEvent } from 'react'
import { ArrowRight, Bell, CalendarClock, CheckCheck, ChevronRight, ClipboardCheck, FileDiff, Scale, Sparkles } from 'lucide-react'
import type { Edition } from './catalog'
import { alertGroups, memberAlerts, receiptLimit, type AlertGroup, type MemberAlert } from './alerts'
import { type Item, paths, webPath } from './library'
import { fmt, keys } from './logic'
import type { Service } from './model'
import type { useDesk } from './Profile'
import type { AccountControls } from './useAccount'
import { navigateToReview } from './reviewNavigation'
import { reviewDates } from './reviewSchedule'
import { useDiscoveryScroll, useDiscoveryState } from './useDiscoveryState'
import { ResultPagination, useResultPage } from './ResultPagination'
import { pageWindow } from './resultPage'
import { SourceReviewBadge } from './SourceReviewBadge'
import './alerts.css'

const icons={due:CalendarClock,change:FileDiff,review:ClipboardCheck,law:Scale,new:Sparkles}
const groups={all:'전체',...alertGroups}

export function useMemberAlerts(items:Item[],store:ReturnType<typeof useDesk>,services:Service[],editions:Edition[],today:string,available=true){
  const member=available&&!!store.account?.member
  const reviews=useMemo(()=>member?reviewDates(items,store.desk,services,today,editions):[],[member,items,store.desk,services,today,editions])
  const alerts=useMemo(()=>member?memberAlerts(items,store.desk,services,today,editions,reviews):[],[member,items,store.desk,services,today,editions,reviews])
  const read=new Set(store.account?.readAlerts)
  return {alerts,reviews,unread:alerts.filter(a=>!read.has(a.id)).length}
}

export function MemberGate({title,enabled}:{title:string;enabled:boolean}){
  return <section className="section-hero member-gate">
    <h1>{title}</h1>
    <p>{enabled?'상단에서 로그인하거나 회원가입을 마치면 이 페이지를 이용할 수 있습니다.':'회원 전용 기능입니다. 방문자 웹에서는 공개 자료를 검색하고 비교할 수 있습니다.'}</p>
    <a className="plan-shortcut" href={webPath(paths.search)}>통합 검색 <ArrowRight size={16}/></a>
  </section>
}

export function AlertCenter({alerts,account}:{alerts:MemberAlert[];account:AccountControls}){
  // Keep list controls scoped to this account's history entry, without
  // storing alert identifiers, review records, or notification text there.
  const [filter,show]=useDiscoveryState<AlertGroup|'all'>('group','all',(value,fallback)=>
    typeof value==='string'&&Object.hasOwn(groups,value)?value as AlertGroup|'all':fallback)
  const [onlyUnread,limit]=useDiscoveryState('unread',false,value=>value===true)
  const [page,setPage]=useResultPage('page')
  const heading=useRef<HTMLHeadingElement>(null)
  useDiscoveryScroll()
  const read=new Set(account.readAlerts)
  const filtered=filter==='all'?alerts:alerts.filter(a=>a.group===filter)
  const unread=filtered.filter(a=>!read.has(a.id))
  const visible=onlyUnread?unread:filtered
  const results=pageWindow(page,visible.length)
  const pageRows=visible.slice(results.start,results.end)
  const byPage=filtered.length>receiptLimit
  const batch=byPage?pageRows.filter(row=>!read.has(row.id)):unread
  const busy=account.status!=='saved'
  function mark(event:MouseEvent<HTMLButtonElement>,ids:string[],seen:boolean){
    // A save disables the action immediately. In the unread view it also
    // removes the row. Move focus before either change can send it to body.
    if(document.activeElement===event.currentTarget){
      const row=event.currentTarget.closest('.alert-row')
      const destination=onlyUnread&&seen&&row?
        row.nextElementSibling??row.previousElementSibling:row
      const target=destination?.querySelector<HTMLAnchorElement>('a')??heading.current
      target?.focus()
    }
    void account.markAlerts(ids,seen)
  }
  async function visit(event:MouseEvent<HTMLAnchorElement>,row:MemberAlert,href=row.href){
    if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.shiftKey||event.metaKey||event.altKey)return
    const seen=read.has(row.id)
    if(seen&&!row.reviewKey)return
    event.preventDefault()
    if(!seen&&(busy||!await account.markAlerts([row.id],true)))return
    if(row.reviewKey&&account.member)navigateToReview(row.href,row.reviewKey,account.member.sessionMarker)
    else location.assign(href)
  }
  return <div className="alert-center">
    <section className="section-hero">
      <div className="section-title"><span><Bell size={25}/></span><h1>알림센터</h1></div>
      <p>맞춤 소식과 지원사업·제도·정책 변경, 마감일, 검토 일정과 보관한 법령의 새 판본·시행일을 확인하세요.</p>
    </section>
    <div className="alert-toolbar">
      <h2 ref={heading} tabIndex={-1}>{filter==='all'?'읽지 않은 알림':groups[filter]+' · 안 읽음'} <b aria-live="polite">{unread.length}건</b></h2>
      <button className="btn" disabled={busy||!batch.length} onClick={event=>mark(event,batch.map(a=>a.id),true)}>
        <CheckCheck size={16}/>{byPage?'이 페이지 읽음':filter==='all'?'모두 읽음':'이 분류 읽음'}
      </button>
    </div>
    {alerts.length>receiptLimit&&<p className="alert-limit">읽음 표시는 최근 {receiptLimit}건까지 저장합니다. 한도를 넘으면 이전 알림이 다시 안 읽음으로 표시됩니다.</p>}
    <div className="alert-filters">
      <div role="group" aria-label="알림 종류">
        {keys(groups).map(key=><button key={key} aria-pressed={filter===key} onClick={()=>{show(key);setPage(1)}}>{groups[key]}</button>)}
      </div>
      <label><input type="checkbox" checked={onlyUnread} onChange={e=>{limit(e.target.checked);setPage(1)}}/>안 읽은 알림만</label>
    </div>
    {visible.length?<ul className="alert-list">
      {pageRows.map(row=>{
        const Icon=icons[row.group]
        const seen=read.has(row.id)
        return <li key={row.id} className="alert-row" data-group={row.group} data-read={seen}>
          <a href={row.href} onClick={event=>void visit(event,row)}>
            <span className="alert-icon"><Icon size={20}/></span>
            <div>
              <div className="alert-meta"><strong>{row.label}</strong>
                {row.date?<time dateTime={row.date}>{fmt(row.date)}</time>:<span>게시일 미표시</span>}
              </div>
              <h3>{row.title}</h3>
              <SourceReviewBadge review={row.sourceReview}/>
              <p>{row.detail}</p>
            </div>
            <ChevronRight size={17}/>
          </a>
          {row.previousRecord&&<a className="alert-previous" href={row.previousRecord.href}
            aria-label={row.title+' 이전 기록 v'+row.previousRecord.version+' 보기'}
            onClick={event=>void visit(event,row,row.previousRecord?.href)}>
            이전 기록 v{row.previousRecord.version} 보기
          </a>}
          <button disabled={busy} onClick={event=>mark(event,[row.id],!seen)}>{seen?'안 읽음으로':'읽음 표시'}</button>
        </li>
      })}
    </ul>:<section className="find-empty" role="status">
      <Bell size={25}/>
      <p>{alerts.length?'현재 필터에 맞는 알림이 없습니다.':'아직 알림이 없습니다. 관심 사업을 저장하거나 맞춤 설정을 해 보세요.'}</p>
      {alerts.length?<button className="btn" onClick={()=>{show('all');limit(false);setPage(1)}}>모든 알림 보기</button>:
        <a className="btn" href={webPath(paths.mypage)}>마이페이지 <ArrowRight size={16}/></a>}
    </section>}
    <ResultPagination label="알림 페이지" total={visible.length} page={results.current} onChange={next=>{
      setPage(next)
      requestAnimationFrame(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'center'})})
    }}/>
    <p className="alert-note">최근 7일간 게시된 맞춤 자료와 6일 전부터 7일 뒤까지의 일정을 이 화면에서 확인할 수 있습니다. 전날과 당일에는 다시 알려드립니다. 읽음 상태는 계정에 저장됩니다.</p>
  </div>
}
