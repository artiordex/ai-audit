import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { useSocialReturn } from './SocialLogin'
import {
  ArrowRight, ArrowUpRight, Bell, Bookmark, BriefcaseBusiness, Building2, ChevronRight, CircleHelp, Globe2, GraduationCap, House,
  Landmark, Layers, LayoutGrid, Lightbulb, Newspaper, Rocket, Scale, Search, Sparkles, Sprout, UsersRound, Wallet, X,
} from 'lucide-react'
import { categories, describe, purposes, type Category, type Purpose } from './discovery'
import { activeApplication, applicationKey, applicationStages, individualGuide, personalAudience, postAward, screen } from './company'
import { dateToday, fmt, keys } from './logic'
import { statusOf } from './CatalogView'
import { registeredLaw } from './companyImpact'
import { lawEditionLabels, lawEditionStatus } from './lawImpact'
import { timeLabel } from './ImpactView'
import { flip, ProfileBar, useDesk } from './Profile'
import { Popup, Select, useApp } from './ui'
import { webPath, publicItem, library, paths, section, sectionHelp, type Item } from './library'
import { Reading } from './Reading'
import { ensureProgramHistory, noticeSource, programHistoryReady } from './notices'
import { historyAccess } from './historyAccess'
import { requestedWorkVersion } from './workLinks'
import { deferredFeature } from './deferredFeature'
import { Compare } from './Compare'
import { combineSchedule, type ReviewDate } from './reviewSchedule'
import { agendaLabel, cancelledNotice, noticeRecord } from './agenda'
import { withdrawalLabel } from './noticeLabels'
import { compareProgress, recordStages, savedProgress, type RecordFilter, type SavedProgress } from './progress'
import { MemberPanel } from './MemberPanel'
import { AlertCenter, MemberGate, useMemberAlerts } from './AlertCenter'
import { useKoreanDay } from './useKoreanDay'
import { useCollectionState, useDiscoveryScroll, useDiscoveryState, type CollectionFilters } from './useDiscoveryState'
import { benefitOptions, lawOptions, policyOptions, recruitmentOptions, regionEvidence, sourceOptions,
  sortBenefitResults, sortMixedResults, sortPolicyResults, sortSearchResults, sortSupportResults } from './searchFilters'
import { evaluateCollection } from './collectionSearch'
import { ResultPagination, useResultPage } from './ResultPagination'
import { pageWindow } from './resultPage'
import { SearchRefinements } from './SearchRefinements'
import { SearchEmpty } from './SearchEmpty'
import { sensitiveMentorQuestion as containsPrivateDetails } from './mentorQuery'
import { noticePeriodState, noticeSourceReview, sourceReview } from './sourceDates'
import { SourceReviewBadge } from './SourceReviewBadge'
import { CatalogCheck, CatalogNotice } from './CatalogNotice'
import { BrandShield, SiteFooter } from './SiteFooter'
import hero from './discovery-hero.svg'
import './home.css'
import './reading.css'

const shortcuts = {startup:Rocket,funds:Wallet,tech:Lightbulb,space:Building2,global:Globe2,
  mentoring:GraduationCap,compliance:Scale,employment:BriefcaseBusiness,living:House,all:LayoutGrid}
const allPurposes = {...purposes,all:'전체 보기'}
const titles = {...categories,home:'정책 찾기',mentor:'AI 멘토',saved:'내 보관함',search:'통합 검색',mypage:'마이페이지',alerts:'알림센터',plans:'사업계획서',company:'기업분석',sources:'자료 출처'}
const SourceDirectory=deferredFeature('자료 출처',async()=>(await import('./SourceDirectory.tsx')).SourceDirectory)
const CompanyAnalysis=deferredFeature('기업분석',async()=>(await import('./CompanyAnalysis')).CompanyAnalysis)
const WebPlans=deferredFeature('사업계획서',async()=>(await import('./plans/WebPlans')).default)
const Mentor=deferredFeature('AI 멘토',async()=>(await import('./Mentor')).Mentor)
const MyPage=deferredFeature('마이페이지',async()=>(await import('./MyPage')).MyPage)
const PersonalFeed=deferredFeature('맞춤 추천',async()=>(await import('./MyPage')).PersonalFeed,true)
const PreferenceEditor=deferredFeature('맞춤 설정',async()=>(await import('./MyPage')).PreferenceEditor,true)
const SavedOverview=deferredFeature('보관함 일정',async()=>(await import('./SavedOverview')).SavedOverview,true)
const icons = {support:Rocket,benefit:Sprout,policy:Newspaper,law:Scale,saved:Bookmark,search:Search,home:Search}
const lawStatus = {
  historical:'이전 판본', future:'시행 예정', incomplete:'출처 정보 확인 필요', conflict:'판본 관계 확인 필요',
  pending:'검토 기준 미등록', ready:'검토 기준 등록', active:'워크스페이스 반영',
}
type Filter = Category|'all'
type Desk = ReturnType<typeof useDesk>
const publicWeb = import.meta.env.MODE==='web'

function ProgressNote({record}:{record:SavedProgress}) {
  const {stage,checked,total,event,task}=record
  if(stage==='interest')return null
  return <div className="saved-next">
    <div><strong>{task?'다음 할 일':checked===total?'항목 확인 완료':'확인 기록'}</strong>{total>0&&<span>확인 {checked} / {total}</span>}</div>
    {task&&<p>{task}</p>}
    {event&&<time dateTime={event.date} className={event.days<0?'overdue':''}>
      {agendaLabel(event)} · {fmt(event.date)}{event.days<0?' · '+(-event.days)+'일 경과':event.days===0?' · 오늘':''}
    </time>}
  </div>
}

function Cards({rows,store,records,gridRef,rangeLabel,onEmptyFocus}:{
  rows:Item[];store:Desk;records?:Map<Item,SavedProgress>;gridRef?:RefObject<HTMLDivElement|null>;rangeLabel?:string;onEmptyFocus?:()=>void
}) {
  const {catalog,data}=useApp()
  const {desk,change}=store
  const profile=desk.profiles[desk.company]
  const bookmarks=new Set(desk.saved),checks=new Set(desk.steps)
  const today=dateToday()
  const lawScope=useMemo(()=>catalog.editions.filter(edition=>registeredLaw(edition,today)),[catalog.editions,today])
  const localGrid=useRef<HTMLDivElement>(null)
  const grid=gridRef??localGrid
  const removed=useRef<{button:HTMLButtonElement;index:number}|null>(null)
  useLayoutEffect(()=>{
    const pending=removed.current
    removed.current=null
    if(!pending||pending.button.isConnected||document.activeElement!==document.body)return
    const buttons=grid.current?.querySelectorAll<HTMLButtonElement>('.find-meta button')
    const next=buttons?.[Math.min(pending.index,(buttons?.length??0)-1)]
    if(next){next.focus({preventScroll:true});next.scrollIntoView({block:'nearest'})}
    else onEmptyFocus?.()
  },[rows,grid,onEmptyFocus])
  return <div className="find-grid" ref={grid} tabIndex={gridRef?-1:undefined} role={gridRef?'region':undefined} aria-label={rangeLabel}>
    {rows.map((item,index)=>{
      const n=item.kind==='law'?undefined:item.n
      const r=item.kind==='law'?item.edition.record:undefined
      const result=n && screen(n,profile,data.services,today)
      const review=r?sourceReview(r.checked_at,today,r.published):result?.sourceReview
      const app=n&&noticeRecord(n,desk.applications[applicationKey(desk.company,n)])
      const awarded=app?.stage==='awarded'||app?.stage==='done'
      const steps=n&&(awarded?postAward:n.checklist)
      const done=n&&steps?.filter((_,i)=>checks.has(applicationKey(desk.company,n)+':'+(awarded?100+i:i))).length
      const id=desk.company+':'+item.id
      const saved=bookmarks.has(id)
      const record=records?.get(item)
      const tracked=record?.stage==='interest'?undefined:record?.stage
      const resume=tracked&&activeApplication(tracked)
      const stamp=n&&cancelledNotice(n)?withdrawalLabel(n):tracked?recordStages[tracked]:item.kind==='law'?r?.number||'판본 확인':timeLabel(item.n,result!)
      const Icon=item.kind==='law'?Scale:item.kind==='policy'?Layers:item.kind==='benefit'?Sprout:Landmark
      return <article key={item.id} className="find-card" data-kind={item.kind}>
        <div className="find-meta"><span>{n&&!n.source?'가상 · ':''}{categories[item.kind]}</span>
          <b className={!tracked&&result?.timing==='open'&&(!review||review.status==='fresh')&&(result.days ?? 99)<=14?'near':''}>{stamp}</b>
          <button aria-label={item.title+' 관심 저장'} aria-pressed={saved} onClick={event=>{
            if(records&&saved&&document.activeElement===event.currentTarget)removed.current={button:event.currentTarget,index}
            if(change({saved:flip(desk.saved,id)})===false)removed.current=null
          }}>
            <Bookmark size={21} fill={saved?'currentColor':'none'}/></button>
        </div>
        <h3><a className="find-open" href={item.href}>{item.title}</a></h3>
        <p>{item.kind==='law'?(publicWeb?(registeredLaw(item.edition,today)?lawEditionLabels[lawEditionStatus(lawScope,item.edition,today)]:'출처 정보 확인 필요'):
          lawStatus[statusOf(data,item.edition,catalog)]):
          (result?.timing==='closed'||review&&review.status!=='fresh'?'수록 당시 안내 · ':'')+item.n.benefit}</p>
        <SourceReviewBadge review={review}/>
        <div className="find-target">{n?<><UsersRound size={16}/>{describe(n).target}</>:
          <><Scale size={16}/>{r?.effective?fmt(r.effective)+' 시행':'시행일 미확인'}</>}</div>
        {!!record?.archiveCount&&<p className="find-follow">이전 판본 기록 {record.archiveCount}건</p>}
        {record?<ProgressNote record={record}/>:<>
          {app&&<p className="find-follow">{item.kind==='benefit'?'제도 확인일 · '+fmt(app.next):
            <>{applicationStages[app.stage]}{activeApplication(app.stage)&&app.next&&' · '+fmt(app.next)+' 확인'}</>}</p>}
          {!!done&&steps&&<p className="find-follow">{awarded?'선정 후 확인':'준비 항목'} {done} / {steps.length}</p>}
        </>}
        <footer><span><Icon size={17}/></span>{item.agency||'기관 미확인'}
          {resume?<a className="saved-resume" aria-label={item.title+' 이어서 확인'} href={item.href+'?work=1'}>이어서 확인 <ChevronRight size={15}/></a>:
            <b>자세히 보기 <ChevronRight size={15}/></b>}
        </footer>
      </article>
    })}
  </div>
}

export function Header({page,account,onRegistered,unread=0}:{page:keyof typeof titles;account?:Desk['account'];onRegistered?:()=>void;unread?:number|null}) {
  const {navigate}=useApp()
  const [help,showHelp]=useState(false)
  const alertText=unread===null?'이전 판본 확인 후 알림 수를 볼 수 있습니다.':'읽지 않은 알림 '+unread+'건'
  return <header className={'home-top'+(account?' has-account':'')+(account?.member?' signed-in':'')}>
    <a className="skip-main" href="#main-content" onClick={event=>{
      const main=document.getElementById('main-content')
      if(main){event.preventDefault();main.focus({preventScroll:true});main.scrollIntoView({block:'start'})}
    }}>본문 바로가기</a>
    <a className="home-logo" aria-label="Kguard 홈" href="/">
      <BrandShield/>Kguard
    </a>
    <div className="home-nav" role="navigation" aria-label="정책 메뉴">
      {keys(categories).map(k=><a key={k} aria-current={page===k?'page':undefined} href={webPath(paths[k])}>{categories[k]}</a>)}
      {(!publicWeb||account?.member) && <a aria-current={page==='plans'?'page':undefined} href={webPath(paths.plans)}>사업계획서</a>}
      <a className="mentor-link" aria-current={page==='mentor'?'page':undefined} href={webPath("/mentor")}><Sparkles size={16}/>AI 멘토</a>
    </div>
    <div className="home-utilities">
    {publicWeb&&<a className="home-utility" aria-label="통합 검색" title="통합 검색" aria-current={page==='search'?'page':undefined} href={webPath(paths.search)}><Search size={19}/></a>}
    <div className="home-tools">
      <a aria-label="내 보관함" aria-current={page==='saved'?'page':undefined} href={webPath("/saved")}><Bookmark size={18} aria-hidden="true"/><span>내 보관함</span></a>
      {publicWeb?<button aria-label="이용 안내" aria-haspopup="dialog" onClick={()=>showHelp(true)}><span>이용 안내</span><CircleHelp size={16} aria-hidden="true"/></button>:
        <button onClick={()=>navigate('overview')}>업무 관리<ArrowUpRight size={16}/></button>}
    </div>
    {account?.member&&<a className="home-utility alert-bell" href={webPath(paths.alerts)} aria-label="알림센터" aria-current={page==='alerts'?'page':undefined}
      aria-description={alertText} title={'알림센터 · '+alertText}>
      <Bell size={19}/>{unread!==null&&unread>0&&<b aria-hidden="true">{unread>99?'99+':unread}</b>}
    </a>}
    </div>
    {account&&<MemberPanel key={account.member?.workspaceId} account={account} placement="header" onRegistered={onRegistered}/>}
    {help&&<Popup title="Kguard 이용 안내" onClose={()=>showHelp(false)}>
      <h3>공고를 찾고 조건을 비교하세요</h3>
      <p>공식 기관의 공개 자료를 선별해 정리한 민간 서비스입니다. 세부 요건과 마감 시각은 원문에서 확인하고 해당 기관에서 신청하세요. 자격이나 법령 준수 여부를 확정하지 않습니다.</p>
      {account&&<CatalogCheck/>}
      <h3>기업별 보관함을 활용하세요</h3>
      <p>비회원 기록은 현재 브라우저에만 보관됩니다. {account&&'로그인하면 신청 단계와 기한을 계정에 저장하고 마이페이지에서 개인이나 기업에 맞는 추천을 설정할 수 있습니다. '}완료한 항목은 일정에서 빠집니다.</p>
      {account&&<p>로그인 후 종 모양의 알림센터에서 공고 변경과 예정된 일정을 확인하세요. 사업계획서 초안은 현재 브라우저에만 남습니다. 공용 기기에서는 초안을 작성하지 마세요.</p>}
      <p>검색어와 비교 선택은 뒤로가기를 위해 탭의 방문 기록에 남습니다. 개인 정보는 입력하지 마세요. 공용 기기에서는 이용 후 탭을 닫고 방문 기록과 사이트 데이터를 지워 주세요.</p>
      <h3>멘토에게 필요한 내용을 물어보세요</h3>
      <p>공개 자료를 바탕으로 브라우저에서 질문을 분류합니다. 질문은 저장하거나 전송하지 않습니다. 개인 정보와 기업 내부 정보는 입력하지 마세요.</p>
    </Popup>}
  </header>
}

function Collection({page,items,store,onEdit,reviews}:{
  page:Exclude<keyof typeof titles,'mentor'|'mypage'|'plans'|'alerts'|'company'|'sources'>
  items:Item[];store:Desk;onEdit:()=>void;reviews:ReviewDate[]
}) {
  const {desk}=store
  const isHome=page==='home'
  const [filters,applyFilters,clearFilters]=useCollectionState(page)
  const [resultPage,setResultPage]=useResultPage('collection-page')
  function updateFilters<K extends keyof CollectionFilters>(field:K,value:CollectionFilters[K]) {
    applyFilters(field,value);setResultPage(1)
  }
  function resetFilters() {clearFilters();setResultPage(1)}
  const {term,purpose,samples,kind,showAll,sub,compatible,region,order,source}=filters
  const [query,type]=useState(term)
  const [privateQuery,warn]=useState(false)
  const resultTitle=useRef<HTMLHeadingElement>(null)
  const resultGrid=useRef<HTMLDivElement>(null)
  const searchInput=useRef<HTMLInputElement>(null)
  const setTerm=(value:string)=>updateFilters('term',value)
  const setPurpose=(value:Purpose|'all')=>updateFilters('purpose',value)
  const include=(value:boolean)=>updateFilters('samples',value)
  const setKind=(value:Filter)=>updateFilters('kind',value)
  const expand=(value:boolean)=>updateFilters('showAll',value)
  const setSub=(value:string)=>updateFilters('sub',value)
  const prefer=(value:boolean)=>updateFilters('compatible',value)
  useDiscoveryScroll()
  const {data}=useApp()
  const Icon=icons[page]
  const today=dateToday()
  const category=page in categories?page as Category:undefined
  const saved=useMemo(()=>page==='saved'?savedProgress(items,desk,today):undefined,[page,items,desk,today])
  const schedule=useMemo(()=>saved?combineSchedule(saved.events,reviews):[],[saved,reviews])
  const records=saved?.records
  const [chosen,choose]=useDiscoveryState('saved-stage',{company:desk.company,stage:'all' as RecordFilter},(value,fallback)=>{
    if(!value||typeof value!=='object'||!('company' in value)||value.company!==desk.company||
      !('stage' in value)||typeof value.stage!=='string'||!Object.hasOwn(recordStages,value.stage))return fallback
    return {company:desk.company,stage:value.stage as RecordFilter}
  })
  const selectStage=(stage:RecordFilter)=>{choose({company:desk.company,stage});setResultPage(1)}
  const profile=desk.profiles[desk.company]
  const personal=personalAudience(profile.preferences?.audience)
  const suggestions=personal?['국민내일배움카드','주거급여','국가근로장학금']:['예비창업','모두의 창업','해외 전시']
  const searchContext=useMemo(()=>({items,records,page,profile,services:data.services,today}),[items,records,page,profile,data.services,today])
  const {agencies,visible}=useMemo(()=>evaluateCollection(searchContext,filters),[searchContext,filters])
  const counts=new Map<RecordFilter,number>([['all',visible.length]])
  if(records)for(const item of visible){
    const stage=records.get(item)!.stage
    counts.set(stage,(counts.get(stage)??0)+1)
  }
  const filter=chosen.company===desk.company&&counts.has(chosen.stage)?chosen.stage:'all'
  const rows=useMemo(()=>{
    const scoped=visible.filter(item=>filter==='all'||records?.get(item)?.stage===filter)
    if(order!=='default')return sortSearchResults(scoped,order,today,kind)
    if(!records&&kind==='support')return sortSupportResults(scoped,today)
    if(!records&&kind==='benefit')return sortBenefitResults(scoped,today)
    if(!records&&kind==='policy')return sortPolicyResults(scoped,today)
    if(!records&&showAll&&kind==='all')return sortMixedResults(scoped,today,term)
    return scoped.sort((a,b)=>{
      if(records)return compareProgress(records.get(a)!,records.get(b)!)
      if(a.kind==='law'&&b.kind==='law')return Number(!!b.edition.pack)-Number(!!a.edition.pack)
      if(a.kind==='law'||b.kind==='law')return 0
      if(!!a.n.source!==!!b.n.source)return Number(!!b.n.source)-Number(!!a.n.source)
      return 0
    })
  },[visible,filter,records,order,today,page,kind,showAll,term])
  const resultWindow=pageWindow(resultPage,rows.length)
  const regionCounts=region!=='all'?rows.reduce((count,item)=>{
    if(item.kind==='law')return count
    const evidence=regionEvidence(item.n,region)
    if(evidence!=='none')count[evidence]++
    return count
  },{condition:0,mention:0}):undefined
  function resetSearch() {
    type('')
    warn(false)
    resetFilters()
    selectStage('all')
    requestAnimationFrame(()=>{searchInput.current?.focus({preventScroll:true});searchInput.current?.scrollIntoView({block:'center'})})
  }
  function focusResults() {
    resultTitle.current?.focus({preventScroll:true})
    resultTitle.current?.scrollIntoView({block:'start'})
  }
  function search(q:string,p:Purpose|'all'='all') {
    if(containsPrivateDetails(q)){
      warn(true)
      searchInput.current?.focus()
      return
    }
    warn(false)
    if(isHome)resetFilters()
    type(q);setTerm(q.trim());setPurpose(p);expand(true)
    requestAnimationFrame(focusResults)
  }
  const searchBar=<><form role="search" autoComplete="off" onSubmit={e=>{
    e.preventDefault()
    search(query,isHome?'all':purpose)
  }}>
    <input ref={searchInput} aria-label="정책 검색" type="search" maxLength={80} placeholder={page==='law'?'법령명, 조문, 검토 키워드':page==='saved'?'보관한 자료에서 검색하세요':'사업명, 지역, 필요한 지원을 검색하세요'}
      value={query} spellCheck={false} aria-invalid={privateQuery||undefined} aria-describedby={privateQuery?'search-privacy':undefined}
      onChange={e=>{warn(false);type(e.target.value)}}/>
    <button aria-label="검색하기"><Search size={23}/></button>
  </form>
  {privateQuery&&<p className="search-privacy" id="search-privacy" role="alert">
    개인정보나 인증 정보로 보이는 내용이 있습니다. 해당 부분을 빼고 다시 검색해 주세요.
  </p>}</>
  return <>
    {isHome ? <>
      <section className="home-hero">
        <img src={hero} alt=""/>
        <div><h1>{personal||!profile.preferences?'나에게 맞는':'우리 회사에 맞는'}<br/><em>지원과 정책</em>을 찾아보세요</h1>
          {searchBar}
          <div className="home-quick"><b>추천 검색어</b>{suggestions.map(t=>
            <button key={t} onClick={()=>search(t)}>{t}</button>)}</div>
        </div>
      </section>
      <div className="purpose-bar" role="group" aria-label="지원 목적">
        {keys(allPurposes).map(p=>{
          const Quick=shortcuts[p]
          return <button key={p} aria-pressed={showAll&&purpose===p&&!term} onClick={()=>search('',p)}>
            <span><Quick size={28}/></span>{allPurposes[p]}</button>
        })}
      </div>
    </> : <section className={'section-hero '+page}>
      <div className="section-title"><span><Icon size={26}/></span><h1>{titles[page]}</h1></div>
      <p>{category?sectionHelp[category]:page==='saved'?'관심 자료와 신청 기록을 모아 보고, 선정 후 챙길 일과 기한을 관리하세요.':'공개 자료를 모아 검색하고 유형과 목적을 함께 선택하세요.'}</p>
      {searchBar}
      {publicWeb&&page==='support'&&<a className="company-entry" href={webPath(paths.company)}>
        <Building2 size={16} aria-hidden="true"/>기업분석에서 재무 조건 살펴보기 <ChevronRight size={15} aria-hidden="true"/>
      </a>}
      {publicWeb&&page==='search'&&<a className="company-entry" href={webPath(paths.sources)}>
        <Layers size={16} aria-hidden="true"/>자료 출처와 확인일 보기 <ChevronRight size={15} aria-hidden="true"/>
      </a>}
    </section>}
    {page==='saved' && <>
      {!publicWeb && <a className="plan-shortcut" href="/plans">사업계획서 초안과 공고별 검토 기록 열기 <ArrowRight size={16}/></a>}
      {store.account?.member&&<MemberPanel account={store.account}/>}
      <div className="saved-profile"><ProfileBar {...store}/></div>
      {saved&&<SavedOverview items={items} store={store} schedule={schedule} today={today}/>}
    </>}
    {!showAll ? <>
      {store.account?.member&&<Suspense fallback={<p role="status">맞춤 추천을 불러오고 있습니다.</p>}>
        <PersonalFeed store={store} items={items} compact onEdit={onEdit}/>
      </Suspense>}
      {keys(categories).map((k,i)=>{
        const group=rows.filter(item=>{
          if(item.kind!==k)return false
          if(item.kind==='law')return !!item.edition.pack
          const state=noticePeriodState(item.n,today).state
          if(state==='cancelled'||state==='past')return false
          return !item.n.source||noticeSourceReview(item.n,today).status==='fresh'
        })
        if(!group.length)return null
        if(k==='benefit'&&personal){
          const interests=profile.preferences?.interests??[]
          const priority=(item:Item)=>item.kind==='benefit'&&individualGuide(item.n)?
            item.n.guide?.purposes.some(p=>interests.includes(p))?2:1:0
          group.sort((a,b)=>priority(b)-priority(a))
        }
        return <div key={k}>
          {i===1 && <a className="mentor-promo" href={webPath("/mentor")}><span><Sparkles size={23}/></span>
            <div><b>어떤 지원이 맞을지 고민되세요?</b><p>AI 멘토가 질문과 관련된 공고를 찾고 준비할 일을 안내합니다.</p></div>
            <strong>AI 멘토 만나기 <ArrowRight size={17}/></strong></a>}
          <section className="find-results"><div className="home-title">
            <h2>{['지금 살펴볼 지원사업','알아두면 좋은 지원제도','새로운 정책 소식','알아둘 법령·규정'][i]}</h2>
            <a href={webPath(paths[k])}>전체 보기 <ArrowRight size={16}/></a></div>
            <Cards rows={group.slice(0,3)} store={store}/>
          </section>
          {publicWeb&&k==='support'&&<a className="company-entry" href={webPath(paths.company)}>
            <Building2 size={17} aria-hidden="true"/>기업분석 <span>DART 공시로 매출과 영업이익 확인하기</span>
            <ChevronRight size={16} aria-hidden="true"/>
          </a>}
        </div>
      })}
    </> : <section className="find-results">
      <div className="home-title"><h2 ref={resultTitle} tabIndex={-1}>
        {source!=='all'&&sourceOptions[source]+' · '}{term?'“'+term+'” 검색 결과':purpose!=='all'?purposes[purpose]:records?'관심 자료와 신청 기록':titles[category??'search']} <small aria-live="polite">{rows.length}건</small></h2>
        <button onClick={resetSearch}>초기화 <X size={15}/></button></div>
      {records&&visible.length>0&&<div className="saved-stages" role="group" aria-label="보관함 진행 단계">
        {keys(recordStages).filter(stage=>counts.has(stage)).map(stage=>
          <button key={stage} aria-pressed={filter===stage} onClick={()=>selectStage(stage)}>
            {recordStages[stage]} <span>{counts.get(stage)}</span>
          </button>)}
      </div>}
      <div className="search-controls">
        <div className="home-filters">
          {!category&&<Select label="자료 유형 필터" value={kind} options={{all:'모든 유형',...categories}} onChange={setKind}/>}
          {page!=='law'&&<Select label="목적 필터" value={purpose} options={{all:'모든 목적',...purposes}} onChange={setPurpose}/>}
          {(kind==='all'||kind==='support')&&<Select label="모집 상태" value={sub} options={recruitmentOptions} onChange={setSub}/>}
          {kind==='benefit'&&<Select label="이용 상태" value={sub} options={benefitOptions} onChange={setSub}/>}
          {kind==='policy'&&<Select label="정책 상태" value={sub} options={policyOptions} onChange={setSub}/>}
          {kind==='law'&&<Select label="판본 필터" value={sub} options={lawOptions} onChange={setSub}/>}
          {(kind==='support'||kind==='benefit')&&<label><input type="checkbox" checked={compatible} onChange={e=>prefer(e.target.checked)}/>조건 불일치 제외</label>}
          {!publicWeb&&page!=='law'&&page!=='policy'&&<label><input type="checkbox" checked={samples} onChange={e=>include(e.target.checked)}/>가상 자료 포함</label>}
        </div>
        <SearchRefinements filters={filters} update={updateFilters} agencies={agencies} regionCounts={regionCounts} showSource={page==='search'}/>
      </div>
      {compatible&&<div className="fit-profile">
        <ProfileBar {...store}/>
        <p>설정한 조건과 명확히 맞지 않는 자료를 제외했습니다. 추가 확인이 필요한 자료도 포함됩니다.</p>
      </div>}
      {(page==='support'||page==='benefit'||page==='saved')&&<Compare items={rows} store={store}/>}
      <Cards rows={rows.slice(resultWindow.start,resultWindow.end)} store={store} records={records}
        gridRef={resultGrid} onEmptyFocus={focusResults} rangeLabel={rows.length?
          `검색 결과 ${resultWindow.start+1}–${resultWindow.end} / ${rows.length}건`:'검색 결과 0건'}/>
      <ResultPagination label="검색 결과 페이지" total={rows.length} page={resultWindow.current} onChange={next=>{
        setResultPage(next)
        requestAnimationFrame(()=>{resultGrid.current?.focus({preventScroll:true});resultGrid.current?.scrollIntoView({block:'start'})})
      }}/>
      {!rows.length&&<SearchEmpty context={searchContext} filters={filters} update={(field,value)=>{
        updateFilters(field,value)
        requestAnimationFrame(focusResults)
      }} onReset={resetSearch}/>} 
    </section>}
  </>
}

// Review alerts keep their one-time focus target in the new history entry.
// Re-read its path on the transition and on browser back/forward. Other links
// still load their own public documents, as do reloads of either page.
function subscribeToPath(changed:()=>void) {
  window.addEventListener('popstate',changed)
  return ()=>window.removeEventListener('popstate',changed)
}
const currentPath=()=>location.pathname.replace(/\/(index\.html)?$/,'')||'/'

// Member dashboards may also need a local draft from a much older edition.
// Anonymous browsing only needs history when restoring work from that edition.
function useProgramHistory({account,desk}:Desk,page:ReturnType<typeof section>,detail:Item|undefined){
  const [state,change]=useState<'ready'|'pending'|'error'>(()=>programHistoryReady()?'ready':'pending')
  const member=!!account?.member
  const search=location.search
  const access=useMemo(()=>state==='ready'?'none':
    historyAccess(desk,member,page,detail,requestedWorkVersion(search)),[desk,member,page,detail,search,state])
  useEffect(()=>{
    if(access==='none'||state!=='pending')return
    let active=true
    ensureProgramHistory().then(()=>{if(active)change('ready')},()=>{if(active)change('error')})
    return ()=>{active=false}
  },[access,state])
  return {state:access==='none'?'ready':state,required:access==='required',retry:()=>change('pending')}
}

export function Home() {
  const {catalog,data}=useApp()
  const store=useDesk()
  const items=useMemo(()=>{
    const all=library(catalog,store.desk.simulation)
    return publicWeb?all.filter(publicItem).map(i=>({...i,href:webPath(i.href)})):all
  },[catalog,store.desk.simulation])
  const today=useKoreanDay()
  const pathname=useSyncExternalStore(subscribeToPath,currentPath)
  const page=section(pathname)
  const detail=items.find(item=>item.href===webPath(pathname))
  const history=useProgramHistory(store,page,detail)
  const currentSource=history.required&&history.state==='error'&&detail&&detail.kind!=='law'?noticeSource(detail.n):undefined
  const {alerts,unread,reviews}=useMemberAlerts(items,store,data.services,catalog.editions,today,history.state==='ready')
  const title=detail?.title??titles[page]
  const account=store.account
  const identity=account?.member?.workspaceId??'guest'
  const [editing,setEditing]=useState(false)
  const edit=()=>setEditing(true)
  const socialMessage=useSocialReturn(account,edit)
  useEffect(()=>{if(identity==='guest')setEditing(false)},[identity])
  useEffect(()=>{document.title=title+' · Kguard'},[title])
  const footer=publicWeb?<SiteFooter page={page} accounts={!!account} year={today.slice(0,4)}/>:null
  if(store.checking&&account)return <div className="discover-home">
    <Header page={page} account={account} onRegistered={edit}/><main id="main-content" tabIndex={-1}>
      {account.status==='error'?<MemberPanel account={account}/>:<p role="status">내 기록을 불러오고 있습니다.</p>}
    </main>
    {footer}
  </div>
  if(history.required)return <div className="discover-home">
    <Header page={page} account={account} onRegistered={edit} unread={null}/>
    <main id="main-content" tabIndex={-1}>
      {history.state==='pending'?<p role="status">기록과 연결된 이전 판본을 확인하고 있습니다.</p>:
        <section className="find-empty history-unavailable" role="alert">
          <h1>이전 판본을 불러오지 못했습니다</h1>
          <p>다른 판본에 잘못 연결되지 않도록 기록을 열지 않았습니다. 연결 상태를 확인하고 다시 시도하세요.</p>
          <div className="actions">
            <button type="button" className="btn primary" onClick={history.retry}>이전 판본 다시 확인</button>
            <button type="button" className="btn" onClick={()=>location.reload()}>페이지 새로고침</button>
            <a className="btn" href={webPath(paths.search)}>공개 자료 찾기</a>
            {currentSource&&<a className="btn" href={currentSource.url} rel="noopener noreferrer" target="_blank">
              현재 공고 원문 <ArrowUpRight size={16} aria-hidden="true"/></a>}
          </div>
        </section>}
    </main>
    {footer}
  </div>
  return <div className="discover-home">
    <Header page={page} account={account} onRegistered={edit} unread={history.state==='ready'?unread:null}/>
    <main key={identity} id="main-content" tabIndex={-1}>
      {account&&<CatalogNotice account={account} temporary={store.error} mentor={page==='mentor'}/>}
      {history.state==='error'&&<p className="error" role="alert">이전 판본을 불러오지 못해 알림 수를 확인할 수 없습니다. 공개 자료는 계속 볼 수 있습니다.{' '}
        <button type="button" className="btn small" onClick={history.retry}>이전 판본 다시 확인</button></p>}
      {socialMessage&&<p className="social-result" role="status">{socialMessage}</p>}
      {account?.notice&&<p className="social-result" role="status">{account.notice}</p>}
      {account?.status==='guest'&&account.message&&<p className="error" role="alert">{account.message}</p>}
      {account&&account.status!=='guest'&&account.message&&(!account.member||page!=='saved'&&page!=='mypage')&&<MemberPanel account={account}/>}
      {store.error&&<p className="error" role="alert">브라우저 저장소를 사용할 수 없어 기록이 유지되지 않습니다.</p>}
      {store.message&&<p className="error" role="alert">{store.message}</p>}
      {detail?<Reading item={detail} items={items} store={store}/>:
        pathname!==paths[page]?<section className="find-empty"><p>해당 자료를 찾을 수 없습니다.</p><a className="btn" href={webPath(paths[page])}>목록으로</a></section>:
        page==='sources'?<Suspense fallback={<p role="status">자료 출처를 불러오고 있습니다.</p>}>
          <SourceDirectory items={items} today={today}/>
        </Suspense>:
        page==='company'?<Suspense fallback={<p role="status">기업분석을 불러오고 있습니다.</p>}>
          <CompanyAnalysis/>
        </Suspense>:
        page==='mypage'?<Suspense fallback={<p role="status">마이페이지를 불러오고 있습니다.</p>}>
          <MyPage items={items} store={store} onEdit={edit} reviews={reviews} updates={alerts.filter(row=>row.group==='change')}/>
        </Suspense>:
        page==='alerts'||page==='plans'?account?.member?
          page==='alerts'?<AlertCenter alerts={alerts} account={account}/>:
          <Suspense fallback={<p role="status">작성 도구를 열고 있습니다.</p>}><WebPlans items={items} store={store}/></Suspense>:
          <MemberGate title={titles[page]} enabled={!!account}/>:
        page==='mentor'?<Suspense fallback={<p role="status">AI 멘토를 열고 있습니다.</p>}>
          <Mentor items={items} store={store}/>
        </Suspense>:<Suspense fallback={<p role="status">보관함 일정을 불러오고 있습니다.</p>}>
          <Collection page={page} items={items} store={store} onEdit={edit} reviews={reviews}/>
        </Suspense>}
      {account?.member&&editing&&<Suspense fallback={<p role="status">맞춤 설정을 불러오고 있습니다.</p>}>
        <PreferenceEditor store={store} onClose={()=>setEditing(false)}/>
      </Suspense>}
      {!publicWeb&&<p className="home-disclaimer">공개 자료를 선별해 정리한 로컬 체험판입니다. 신청 자격과 일정은 최신 공식 안내에서 확인하세요.</p>}
    </main>
    {footer}
  </div>
}
