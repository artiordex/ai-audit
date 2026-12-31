import { Suspense, useLayoutEffect, useRef, useState } from 'react'
import { deferredFeature } from './deferredFeature'
import {
  ArrowRight, Bell, BriefcaseBusiness, Building2, CalendarDays, Check, ChevronRight, FilePenLine,
  GraduationCap, Rocket, Settings2, Sparkles, Sprout, Store, UserRound,
} from 'lucide-react'
import { agendaLabel, agendaWorkHref } from './agenda'
import { combineSchedule, type ReviewDate } from './reviewSchedule'
import { ReviewDateLink } from './ReviewDateLink'
import type { MemberAlert } from './alerts'
import { audiences, companies, isProfile, personalAudience, regions, sectors, type Audience } from './company'
import { purposes, type Purpose } from './discovery'
import { paths, webPath, type Item } from './library'
import { fmt, keys } from './logic'
import { MemberPanel } from './MemberPanel'
import { SessionManager } from './SessionManager'
import { SourceReviewBadge } from './SourceReviewBadge'
import { ProfileFields, withAudience, type useDesk } from './Profile'
import { savedProgress } from './progress'
import { myActivity } from './myActivity'
import { Recommendations } from './Recommendations'
import { CompanyImpact } from './CompanyImpact'
import { ImpactReviewBoard } from './ImpactReviewBoard'
import { discardReviewNavigation } from './reviewNavigation'
import { useDiscoveryScroll } from './useDiscoveryState'
import { Popup, useApp } from './ui'
import './mypage.css'

type Store=ReturnType<typeof useDesk>
const DevicePlanList=deferredFeature('이 기기의 초안',async()=>(await import('./plans/DevicePlanSummary')).DevicePlanList,true)
type SectionProps={store:Store;items:Item[];onEdit:()=>void}
const audienceIcons={youth:GraduationCap,founder:Sprout,startup:Rocket,sme:Building2,micro:Store,individual:UserRound}

export function PreferenceEditor({store,onClose}:{store:Store;onClose:()=>void}) {
  const {desk,account}=store
  const profile=desk.profiles[desk.company]
  const [audience,choose]=useState<Audience|undefined>(profile.preferences?.audience)
  const [interests,select]=useState<Purpose[]>(profile.preferences?.interests??[])
  const [copy,setCopy]=useState(false)
  const [copyFailed,setCopyFailed]=useState(false)
  const [draft,edit]=useState(profile)
  const [details,next]=useState(false)
  const heading=useRef<HTMLHeadingElement>(null)
  useLayoutEffect(()=>{heading.current?.focus()},[details])
  if(!account?.member)return null
  const changed=account.member.company!==desk.company||copy&&!account.guestProfile
  const saving=account.status==='saving'
  const locked=account.status!=='saved'||changed
  function toggle(key:Purpose) {
    select(interests.includes(key)?interests.filter(value=>value!==key):[...interests,key])
  }
  const final=audience&&withAudience(draft,{audience,interests})
  const personal=personalAudience(audience)
  return <Popup title="맞춤 설정" onClose={()=>{if(!saving)onClose()}}>
    <div className="preferences">
      <span className="pref-step">{details?'2':'1'} / 2</span>
      <h3 tabIndex={-1} ref={heading}>{details?'어떤 지원이 필요하신가요?':'어떤 입장에서 지원을 찾으세요?'}</h3>
      {!details?<>
        <p>나와 가까운 유형 하나를 선택하세요. 마이페이지에서 언제든 바꿀 수 있습니다.</p>
        <div className="audience-grid" role="group" aria-label="지원 대상">
          {keys(audiences).map(key=>{
            const Icon=audienceIcons[key]
            return <label className={key===audience?'chosen':''} key={key}>
              <input type="radio" name="audience" value={key} checked={key===audience} onChange={()=>choose(key)}/>
              <Icon size={21} aria-hidden="true"/>{audiences[key]}
            </label>
          })}
        </div>
        {account.guestProfile&&<div className="copy-option">
          <label><input type="checkbox" checked={copy} onChange={e=>{
            const guest=e.target.checked&&account.guestProfile
            setCopy(!!guest)
            setCopyFailed(false)
            edit(guest||profile)
          }}/> {companies[desk.company]} 비회원 기록도 복사</label>
          <p>선택하면 이 브라우저의 조건, 관심 자료와 신청 기록을 함께 가져옵니다. 첫 저장 후에는 복사할 수 없으며 원래 기록은 브라우저에 남습니다.</p>
        </div>}
      </>:<>
        <p>관심 분야를 여러 개 선택할 수 있습니다. 비워 두면 모든 분야에서 찾습니다.</p>
        <div className="interest-chips" role="group" aria-label="관심 분야">
          {keys(purposes).map(key=><button type="button" key={key} aria-pressed={interests.includes(key)}
            onClick={()=>toggle(key)}>{interests.includes(key)&&<Check size={14} aria-hidden="true"/>}{purposes[key]}</button>)}
        </div>
        {personal?<p>개인 대상이 명시된 자료를 찾습니다. 가상 기업 정보는 추천 조건에서 제외합니다.</p>:
          final&&<>
            <h4>{audience&&audiences[audience]} · 비교 조건</h4>
            <p>시험용 가상 정보만 사용하세요. 모르는 조건은 미확인으로 두세요.</p>
            <ProfileFields draft={final} setDraft={edit}/>
          </>}
      </>}
      {saving?<p role="status">맞춤 설정을 저장하고 있습니다.</p>:
        locked?<p role="alert">계정과 저장 상태를 확인한 뒤 다시 열어 주세요.</p>:
        copyFailed?<p role="alert">비회원 기록을 복사하지 못했습니다. 이전 단계에서 복사를 해제하거나 보관함 기록을 확인해 주세요.</p>:
        details&&final&&!isProfile(final)&&<p role="alert">창업일과 입력 조건을 확인해 주세요.</p>}
      <div className="actions">
        {details?<button className="btn" type="button" disabled={saving} onClick={()=>next(false)}>이전</button>:
          <button className="btn" type="button" onClick={onClose}>{profile.preferences?'취소':'나중에 설정'}</button>}
        {details?<button className="btn primary" type="button" disabled={locked||!final||!isProfile(final)}
          onClick={async ()=>{
            if(locked||!final)return
            if(copy){
              try {
                if(!await account.importGuest(final))return setCopyFailed(true)
              } catch {
                return setCopyFailed(true)
              }
            }else if(!store.change({profiles:{...desk.profiles,[desk.company]:final}}))return
            onClose()
          }}>맞춤 설정 저장</button>:
          <button className="btn primary" type="button" disabled={locked||!audience} onClick={()=>next(true)}>다음 <ArrowRight size={16}/></button>}
      </div>
    </div>
  </Popup>
}

export function PersonalFeed({store,items,onEdit,compact=false}:SectionProps&{compact?:boolean}) {
  const {data}=useApp()
  if(!store.account?.member)return null
  const profile=store.desk.profiles[store.desk.company]
  return profile.preferences?<Recommendations items={items} profile={profile} services={data.services} compact={compact} onEdit={onEdit}/>:
    <section className="personal-invite">
      <Sparkles size={24} aria-hidden="true"/>
      <div><h2>나에게 맞는 지원을 찾아보세요</h2><p>지원 대상과 관심 분야를 선택하면 추천 이유와 확인할 조건을 함께 보여드립니다.</p></div>
      <button type="button" className="btn primary" onClick={onEdit}>맞춤 설정 시작 <ChevronRight size={16}/></button>
    </section>
}

export function MyPage({store,items,onEdit,updates,reviews}:SectionProps&{updates:MemberAlert[];reviews:ReviewDate[]}) {
  const {account,desk}=store
  useDiscoveryScroll()
  useLayoutEffect(()=>{if(!account?.member)discardReviewNavigation()},[account?.member])
  if(!account?.member)return <section className="section-hero">
    <h1>마이페이지</h1>
    <p>{account?'상단에서 로그인하면 맞춤 추천과 신청 현황을 볼 수 있습니다.':'회원 전용 화면입니다. 현재 브라우저의 기록은 내 보관함에서 확인하세요.'}</p>
    <a className="plan-shortcut" href={webPath(paths.saved)}>내 보관함 <ArrowRight size={16}/></a>
  </section>
  const {records,events}=savedProgress(items,desk)
  const profile=desk.profiles[desk.company]
  const audience=profile.preferences?.audience
  const personal=personalAudience(audience)
  const active=myActivity(records)
  const includeBenefits=personal||active.some(row=>row.item.kind==='benefit')
  const upcoming=combineSchedule(events,reviews).filter(e=>e.days>=0)
  const marker=account.member.sessionMarker
  const bookmarked=[...records.keys()].filter(item=>desk.saved.includes(desk.company+':'+item.id))
  return <div className="my-page">
    <section className="my-heading">
      <div><h1>마이페이지</h1><p>{audience?audiences[audience]:'맞춤 설정 전'}
        {audience&&!personalAudience(audience)&&' · '+regions[profile.region]+' · '+sectors[profile.sector]}</p></div>
      <div className="my-account-actions">
        {audience&&<button className="btn" onClick={onEdit}><Settings2 size={16}/>조건 변경</button>}
        <SessionManager key={account.member.sessionMarker} account={account}/>
      </div>
    </section>
    <div className="my-summary">
      <div><span>관심 자료</span><strong>{bookmarked.length}건</strong></div>
      <div><span>{includeBenefits?'이어서 확인':'진행 중인 사업'}</span><strong>{active.length}건</strong></div>
      <div><span>7일 내 일정</span><strong>{upcoming.filter(e=>e.days<=7).length}건</strong></div>
      <div className="my-links">
        <a href={webPath(paths.saved)}>내 보관함 <ChevronRight size={16}/></a>
        <a href={webPath(paths.alerts)}><Bell size={16}/>알림센터</a>
        {personal?<a href={webPath(paths.benefit)}><Sprout size={16}/>지원제도 찾기</a>:
          <a href={webPath(paths.plans)}><FilePenLine size={16}/>사업계획서</a>}
      </div>
    </div>
    {!audience&&<PersonalFeed store={store} items={items} onEdit={onEdit}/>}
    {updates.length>0&&<section className="my-updates"><h2>관심·검토 자료 변경 내역</h2>
      {updates.slice(0,4).map(row=><a className="my-row" key={row.id} href={row.href}>
        <b>{row.label} · {row.date?fmt(row.date):'게시일 미표시'}</b>
        <span>{row.title} <SourceReviewBadge review={row.sourceReview}/></span><ChevronRight size={16}/></a>)}
      {updates.length>4&&<a className="my-row" href={webPath(paths.alerts)}>알림센터에서 더 보기 <ChevronRight size={16}/></a>}
    </section>}
    <div className="my-activity">
      <section><h2><BriefcaseBusiness size={19}/>{includeBenefits?'이어서 확인':'신청 현황'}</h2>
        {active.length?active.slice(0,3).map(({item,href,label})=><a className="my-row" key={item.id} href={href}>
          <b>{label}</b><span>{item.title}</span><ChevronRight size={16}/></a>):
          personal?<p>지원제도의 준비 항목을 체크하거나 확인일을 정하면 여기서 이어서 볼 수 있습니다. <a href={webPath(paths.benefit)}>지원제도 찾기</a></p>:
          <p>공고에서 신청 단계를 기록하면 여기서 이어서 볼 수 있습니다. <a href={webPath(paths.support)}>지원사업 찾기</a></p>}
        {active.length>3&&<a className="my-row" href={webPath(paths.saved)}>보관함에서 전체 기록 보기 <ChevronRight size={16}/></a>}
      </section>
      <section><h2><CalendarDays size={19}/>다가오는 일정</h2>
        {upcoming.length?upcoming.slice(0,3).map(event=>event.stage==='review'?
          <ReviewDateLink event={event} key={event.id} marker={marker} className="my-row">
            <b>{fmt(event.date)}</b><span>{event.label} · {event.title} <SourceReviewBadge review={event.sourceReview}/></span><ChevronRight size={16}/>
          </ReviewDateLink>:<a className="my-row" key={event.id}
          href={agendaWorkHref(event)}>
          <b>{fmt(event.date)}</b><span>{agendaLabel(event)} · {event.title} <SourceReviewBadge review={event.sourceReview}/></span><ChevronRight size={16}/></a>):
          <p>{includeBenefits?'직접 정한 제도 확인일과 이용 기간, 관심 사업의 마감 일정을 모아 보여드립니다.':
            '관심 사업의 접수 마감과 검토 기한, 선정 후 일정을 모아 보여드립니다.'}</p>}
        {upcoming.length>3&&<a className="my-row" href={webPath(paths.saved)}>보관함에서 전체 일정 보기 <ChevronRight size={16}/></a>}
      </section>
    </div>
    {account.status!=='loading'&&<Suspense fallback={null}>
      <DevicePlanList owner={account.member} company={desk.company} items={items}/>
    </Suspense>}
    <CompanyImpact store={store} items={items}/>
    <ImpactReviewBoard store={store} items={items}/>
    <MemberPanel account={account}/>
    {audience&&<PersonalFeed store={store} items={items} onEdit={onEdit}/>}
  </div>
}
