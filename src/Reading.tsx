import { Suspense, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { deferredFeature } from './deferredFeature'
import { ArrowLeft, ArrowRight, Bookmark, CalendarDays, ExternalLink, Sparkles, UsersRound, Wallet } from 'lucide-react'
import { companies, individualGuide, personalAudience, screen, type Notice } from './company'
import { categories, describe } from './discovery'
import { LawDetail, NoticeDetail, timeLabel } from './ImpactView'
import { LawReader } from './LawReader'
import { webPath, forMentor, mentorLink, paths, type Item } from './library'
import { dateToday, fmt } from './logic'
import { canonicalNoticeFamily, chapters, earlierNoticeEditions, noticePeriod, noticeSource } from './notices'
import { flip, ProfileBar, type useDesk } from './Profile'
import { useApp } from './ui'
import { previousListMatches, previousSearchHref } from './useDiscoveryState'
import { cancelledNotice } from './agenda'
import { withdrawalLabel, withdrawalMessage } from './noticeLabels'
import { resolveNoticeWorkAddress } from './workLinks'
import { currentWorkTarget } from './workFocus'
import { noticePeriodState, noticeSourceReview, sourceReview, validCalendarDate } from './sourceDates'
import { SourceReviewBadge } from './SourceReviewBadge'
import { registeredLaw } from './companyImpact'
import { lawEditionStatus } from './lawImpact'
import type { Edition } from './catalog'

const DevicePlanStatus=deferredFeature('이 기기의 초안',async()=>(await import('./plans/DevicePlanSummary')).DevicePlanStatus,true)

function returnToList(event:MouseEvent<HTMLAnchorElement>) {
  if(event.defaultPrevented||event.button!==0||event.altKey||event.ctrlKey||event.shiftKey||event.metaKey)return
  // Reuse the matching list entry (including its filters) only when the browser can verify it.
  if(previousListMatches(event.currentTarget.href)){
    event.preventDefault()
    history.back()
  }
}

// The stored publication and source review dates do not establish an
// institution's eligibility cutoff or the day it issued a correction.
function publicationHint(n:Notice,bizinfo:boolean) {
  if(cancelledNotice(n))return n.kind==='support'?'취소일은 주관기관의 취소 공고에서 확인하세요.':'철회일은 담당 기관의 안내에서 확인하세요.'
  if(n.kind==='support'&&bizinfo)return '기업마당 게시일과 주관기관 공고일은 다를 수 있습니다. '+
    (n.version>1?'정정일과 ':'')+'연령·업력 기준일은 기관 공고문에서 확인하세요.'
  if(n.version>1)return n.kind==='support'?'정정일은 주관기관의 공고문에서 확인하세요.':'안내 변경일은 담당 기관의 원문에서 확인하세요.'
}

function related(item:Item,items:Item[]) {
  const today=dateToday()
  const options=items.filter(other=>other.id!==item.id && forMentor(other))
  if(item.kind==='law') return options.filter(other=>other.kind==='law' && item.edition.pack &&
    other.edition.pack?.topic===item.edition.pack.topic)
  const purposes=describe(item.n).purposes
  return options.flatMap(other=>{
    if(other.kind==='law'||cancelledNotice(other.n)||noticePeriodState(other.n,today).state==='past') return []
    const score=describe(other.n).purposes.filter(p=>purposes.includes(p)).length
    const modoo=[other,item].every(i=>i.title.includes('모두의 창업'))
    return score || modoo ? [{other,score:score+(modoo?5:0),fresh:noticeSourceReview(other.n,today).status==='fresh'}] : []
  }).sort((a,b)=>Number(b.fresh)-Number(a.fresh)||b.score-a.score).slice(0,3).map(x=>x.other)
}

function relatedLabel(item:Item,today:string,editions:Edition[]) {
  if(item.kind==='law') {
    if(!registeredLaw(item.edition,today))return '출처 확인'
    const status=lawEditionStatus(editions,item.edition,today)
    return status==='upcoming'?'시행 예정':status==='historical'?'이전 판본':status==='ambiguous'?'판본 확인':categories.law
  }
  const period=noticePeriodState(item.n,today)
  if(period.state==='cancelled')return withdrawalLabel(item.n)
  if(period.state==='past')return item.kind==='benefit'?'이용 기간 종료':'접수 종료'
  return categories[item.kind]
}

export function Reading({item,items,store}:{item:Item;items:Item[];store:ReturnType<typeof useDesk>}) {
  const {data,catalog}=useApp()
  const search=previousSearchHref()
  const today=dateToday()
  const lawScope=catalog.editions.filter(edition=>registeredLaw(edition,today))
  const {desk,change}=store
  const personal=personalAudience(desk.profiles[desk.company].preferences?.audience)
  const key=desk.company+':'+item.id
  const saved=desk.saved.includes(key)
  const n=item.kind!=='law'?item.n:undefined
  const individual=individualGuide(n)
  const result=n&&screen(n,desk.profiles[desk.company],data.services)
  const review=item.kind==='law'?sourceReview(item.edition.record.checked_at,dateToday(),item.edition.record.published):result?.sourceReview
  const cancelled=n&&cancelledNotice(n)
  const link=n&&noticeSource(n)
  const bizinfo=!!n&&!!canonicalNoticeFamily(n)?.startsWith('bizinfo:')
  const hint=n&&link&&publicationHint(n,bizinfo)
  const more=related(item,items)
  const previous=n?earlierNoticeEditions(n):[]
  const address=n?resolveNoticeWorkAddress(location.search,n.version,previous.map(edition=>edition.version)):undefined
  const resume=!!address&&address.mode!=='standard'
  const archivedVersion=address?.mode==='archived'?address.version:undefined
  const archived=archivedVersion?previous.find(edition=>edition.version===archivedVersion):undefined
  const exactCurrent=address?.exactCurrent??false
  const focus=address?.focus
  const [targetUnavailable,setTargetUnavailable]=useState(false)
  const staleVersion=address?.mode==='invalid'
  const readOnlyCurrent=staleVersion||archivedVersion!==undefined
  const account=store.account
  const planOwner=account?.member&&account.status!=='loading'?account.member:undefined
  const plan=planOwner&&item.kind==='support'&&!staleVersion&&
    <Suspense fallback={null}><DevicePlanStatus owner={planOwner} company={desk.company} item={item} version={archivedVersion}/></Suspense>
  const invalidFocus=address?.invalidFocus??false
  const work=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    if(!resume || (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type==='back_forward')return
    const direct=archivedVersion ? work.current?.querySelector<HTMLElement>('#notice-record-v'+archivedVersion):
      exactCurrent&&focus&&work.current?currentWorkTarget(work.current,focus):undefined
    if(exactCurrent&&focus)setTargetUnavailable(!direct)
    const target=direct||work.current
    target?.focus({preventScroll:true})
    target?.scrollIntoView({block:direct?'center':'start'})
  },[resume,item.id,archivedVersion,exactCurrent,focus])
  return <article className="reading-page">
    <a className="read-back" onClick={returnToList} href={search??webPath(paths[item.kind])}>
      <ArrowLeft size={16}/>{search?'검색 결과로':categories[item.kind]+' 목록'}
    </a>
    <div className="read-heading">
      <div className="read-label">{categories[item.kind]}<span>{item.agency}</span>
        {n&&link&&<span className="read-edition">{readOnlyCurrent?'현재 등록판':'등록판'} v{n.version}</span>}
        {n&&validCalendarDate(n.published)?<span>{bizinfo?'기업마당 게시일':'게시일'} <time dateTime={n.published}>{fmt(n.published)}</time></span>:
          link&&<span>{n?.published===''?'게시일 미표시':'게시일 미확인'}</span>}
      </div>
      <h1>{item.title}</h1>
      {cancelled?<p className="read-cancelled" role="status">{withdrawalMessage(n)}</p>:
        n&&<p>{n.summary}</p>}
      {hint&&<p className="read-date-note">{hint}</p>}
      {review&&review.status!=='fresh'&&<div className="read-source-review">
        <SourceReviewBadge review={review}/>
        <p>{item.kind==='law'?'원문에서 현재 판본과 적용 범위를 다시 확인하세요.':item.kind==='policy'?
          '확인 당시 정책 안내입니다. 최신 정책 내용과 후속 공고를 기관 원문에서 다시 확인하세요.':item.kind==='benefit'?
          '확인 당시 제도 안내입니다. 현재 이용 가능 여부와 조건을 기관 원문에서 다시 확인하세요.':
          '확인 당시 안내를 수록했습니다. 현재 접수 여부와 지원 조건을 기관 원문에서 다시 확인하세요.'}</p>
      </div>}
    </div>
    <div className="read-body">
      <div className="read-tools">
        {n&&result&&<div className="read-period">
          <b className={result.timing==='closed'?'closed':''}>{!link?'가상 자료 · ':''}{timeLabel(n,result)}</b>
          {!cancelled&&<div className="read-schedule">
            <span><CalendarDays size={16} aria-hidden="true"/>{n.kind==='support'?'접수 기간':n.kind==='benefit'?'이용 기간':'사업별 일정'}</span>
            {noticePeriod(n)}
          </div>}
          {!cancelled&&result.days===0&&<p className="source-timing-note">{item.kind==='benefit'?'이용 종료':'접수 마감'} 시각은 기관 원문에서 확인하세요.</p>}
        </div>}
        {link&&<a className="read-button original" href={link.url} target="_blank" rel="noopener noreferrer">
          {readOnlyCurrent?'현재 판본':n?.kind==='support'?'공고':'공식 안내'} 원문 보기<ExternalLink size={16}/></a>}
        {!cancelled&&forMentor(item)&&<a className="read-button ask" href={mentorLink(item)}><Sparkles size={17}/>AI 멘토에게 질문</a>}
        <button className="read-button" aria-label="관심 저장" aria-pressed={saved} onClick={()=>change({saved:flip(desk.saved,key)})}>
          <Bookmark size={17} fill={saved?'currentColor':'none'}/>{saved?'관심 저장됨':'관심 저장'}</button>
        <div className="read-credit">
          {link&&<span>{link.label} · Kguard 확인일 {review?.checked?
            <time dateTime={review.checked}>{fmt(review.checked)}</time>:'미확인'}</span>}
          <a href={webPath("/saved")} onClick={returnToList}>{personal?'내':companies[desk.company]} 보관함 <ArrowRight size={14}/></a>
        </div>
      </div>
      <div className="read-content">
        {item.kind==='law'?<LawReader edition={item.edition} store={store}/>:<>
          <dl className="read-facts">
            <div><dt><UsersRound size={18}/>대상</dt><dd>{describe(item.n).target}</dd></div>
            <div><dt><Wallet size={18}/>{cancelled||result?.timing==='closed'||review&&review.status!=='fresh'?'당시 안내 내용':item.kind==='policy'?'주요 내용':'지원 내용'}</dt><dd>{item.n.benefit}</dd></div>
          </dl>
          {!cancelled&&chapters(item.n).map(([title,paragraph])=><section key={title} className="read-chapter">
            <h2>{title}</h2><p>{paragraph}</p>
          </section>)}
        </>}
        <section className="read-work" ref={work} tabIndex={resume?-1:undefined} aria-labelledby="read-work-title">
          {resume&&<div className="work-return">
            <a className="read-back" onClick={returnToList} href={webPath(paths.saved)}><ArrowLeft size={16}/>보관함 돌아가기</a>
          </div>}
          <h2 id="read-work-title">{resume?archived?.title??item.title:personal||individual?'내가 확인할 일':'우리 기업에서 확인할 일'}</h2>
          {archived&&n&&<p className="work-link-status" role="status">선택한 v{archived.version}은 이전 판본입니다. 당시 {item.kind==='support'?'준비와 신청 기록':'확인 기록'}은 읽기 전용입니다. 상단 제목과 일정, 원문 링크는 현재 등록판 v{n.version} 기준입니다.</p>}
          {staleVersion&&<p className="work-link-status" role="status">선택한 판본의 기록을 확인할 수 없습니다. 현재 판본의 기록을 편집하려면 현재 판본 보기로 이동하세요.</p>}
          {readOnlyCurrent&&<a className="btn small" href={item.href}>현재 판본 보기 <ArrowRight size={14}/></a>}
          {!staleVersion&&!archivedVersion&&(invalidFocus||targetUnavailable)&&<p className="work-link-status" role="status">선택한 항목은 현재 기록에서 확인할 수 없습니다. 현재 신청 단계와 확인 항목을 살펴보세요.</p>}
          {individual?<p className="read-personal-note">개인이나 가구의 상세 정보는 입력하지 마세요. 확인한 항목은{' '}
            <a href={webPath(paths.saved)}>{personal?'내':companies[desk.company]} 보관함</a>에 기록됩니다.</p>:<ProfileBar {...store}/>}
          <div className="impact-detail">
            {item.kind==='law'?<LawDetail edition={item.edition} desk={desk} reader/>:
              result&&<NoticeDetail n={item.n} result={result} desk={desk} change={change} reader resume={resume}
                member={!!account?.member} archivedVersion={archivedVersion} plan={plan} readOnlyCurrent={readOnlyCurrent}/>}
          </div>
        </section>
        {!!more.length&&<section className="read-more"><h2>함께 살펴볼 자료</h2>
          {more.map(other=><a key={other.id} href={other.href}><span>{relatedLabel(other,today,lawScope)}</span><div className="read-more-text">{other.title}
            <SourceReviewBadge review={other.kind==='law'?sourceReview(other.edition.record.checked_at,today,other.edition.record.published):noticeSourceReview(other.n,today)}/></div>
            <ArrowRight size={16}/></a>)}
        </section>}
      </div>
    </div>
  </article>
}
