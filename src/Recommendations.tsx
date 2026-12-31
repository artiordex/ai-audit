import { useId, useLayoutEffect, useMemo, useRef } from 'react'
import { ArrowRight, Settings2 } from 'lucide-react'
import { age, audiences, personalAudience, regions, sectors, type Profile, type Reason } from './company'
import { categories, describe, purposes } from './discovery'
import { paths, webPath, type Item } from './library'
import { dateToday, fmt } from './logic'
import type { Service } from './model'
import { noticeSource } from './notices'
import { formatCheckedDate } from './sourceDates'
import { recommend, type Recommendation } from './recommendations'
import { ResultPagination, useResultPage } from './ResultPagination'
import { pageWindow } from './resultPage'
import { discoveryField } from './useDiscoveryState'
import { memberHint } from './memberHint'
import './recommendations.css'

interface Props {
  items: Item[]
  profile: Profile
  services: Service[]
  compact?: boolean
  onEdit: () => void
}

function ReasonList({reasons,compact}:{reasons:Reason[];compact:boolean}) {
  const visible=compact?reasons.slice(0,2):reasons
  return <>
    <ul>{visible.map((r,index)=><li key={r.label+index}>{r.label==='추가 확인'?'':r.label+' · '}{r.detail}</li>)}</ul>
    {visible.length<reasons.length && <span className="rec-more">외 {reasons.length-visible.length}개 조건</span>}
  </>
}

const basisLabels={conditions:'설정 조건과 대조',target:'공고 대상 안내 참고',interest:'관심 분야 참고'}

function RecommendationCard({result,compact,today}:{result:Recommendation;compact:boolean;today:string}) {
  const {item,matched,unverified,interests,audienceReference,basis,structuredUnknown}=result
  const n=item.n
  const source=noticeSource(n)
  const target=describe(n).target
  return <article className="rec-card" data-kind={item.kind}>
    <div className="rec-meta">
      <span>{categories[item.kind]}</span>
      <span>{n.end===today?(item.kind==='benefit'?'오늘 이용 기간 종료 · 시각 확인':'오늘 마감 · 시각 확인'):
        n.end?(item.kind==='benefit'?'안내상 이용 ~ ':'공고상 ~ ')+fmt(n.end):'기관별 이용 일정 확인'}</span>
    </div>
    <h3><a href={item.href}>{item.title}</a></h3>
    <p className="rec-agency">{item.agency}</p>
    <p className="rec-target">대상 안내 · {target}</p>
    <div className="rec-evidence">
      <h4>추천 이유</h4>
      <p className="rec-basis" data-basis={basis}>{basisLabels[basis]}</p>
      {result.targetConflict&&<p className="rec-target-warning">등록 조건과 대상 안내의 차이를 먼저 확인하세요.</p>}
      <p className="rec-match-count">조건 일치 {matched.length}개 · 추가 확인 {unverified.length}개</p>
      {interests.length>0 && <p>관심 분야 · {interests.map(p=>purposes[p]).join(', ')}</p>}
      {audienceReference && <p>설정한 대상과 관련된 안내가 포함되어 있습니다.</p>}
      {matched.length>0 && <ReasonList reasons={matched} compact={compact}/>}
      {!matched.length&&!structuredUnknown&&<p>직접 비교할 수 있는 공고 조건이 등록되어 있지 않습니다.</p>}
      <h4 className="rec-verify">추가 확인</h4>
      {unverified.length>0
        ? <ReasonList reasons={unverified} compact={compact}/>
        : <p>실제 신청 자격과 기관의 세부 조건 확인</p>}
    </div>
    <div className="rec-foot">
      {source && <span>{source.label} · {formatCheckedDate(source.checked)} 확인</span>}
      <a href={item.href} aria-label={item.title+' 상세보기'}>상세보기 <ArrowRight size={15} aria-hidden="true"/></a>
    </div>
  </article>
}

function FullRecommendationList({results,today,criteria}:{results:Recommendation[];today:string;criteria:string}) {
  const [page,setPage]=useResultPage('recommendations-page')
  const grid=useRef<HTMLDivElement>(null)
  const previous=useRef(criteria)
  const view=pageWindow(page,results.length)
  useLayoutEffect(()=>{
    if(previous.current!==criteria){previous.current=criteria;setPage(1)}
    else if(page!==view.current)setPage(view.current)
  },[criteria,page,setPage,view.current])
  if(!results.length)return null
  return <>
    <div ref={grid} className="rec-grid" tabIndex={-1} role="region" aria-label={`맞춤 추천 ${view.start+1}–${view.end} / ${results.length}건`}>
      {results.slice(view.start,view.end).map(result=><RecommendationCard key={result.item.id} result={result} compact={false} today={today}/>)}
    </div>
    <ResultPagination label="맞춤 추천 페이지" total={results.length} page={view.current} onChange={next=>{
      setPage(next)
      requestAnimationFrame(()=>{grid.current?.focus({preventScroll:true});grid.current?.scrollIntoView({block:'start'})})
    }}/>
  </>
}

export function Recommendations({items,profile,services,compact=false,onEdit}: Props) {
  const heading=useId()
  useLayoutEffect(()=>{
    const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined
    const hint=memberHint(),path=hint?location.pathname+'@'+hint:location.pathname
    const returning=discoveryField(history.state,path,'return-focus')
    if(!compact&&location.hash==='#recommendations'&&navigation?.type!=='back_forward'&&!returning)document.getElementById('recommendations')?.focus()
  },[compact])
  const preferences=profile.preferences
  const today=dateToday()
  const results=useMemo(()=>recommend(items,profile,services,today),[items,profile,services,today])
  if (!preferences) return null
  const years=age(profile.founded,today)
  const criteria=JSON.stringify([profile.region,profile.sector,profile.size,profile.founded,profile.services,preferences])
  const companyFacts=personalAudience(preferences.audience)?[]:[
    profile.region==='unknown'?'소재지 미확인':regions[profile.region]+' 소재',
    profile.sector==='unknown'?'업종 미확인':sectors[profile.sector],
    ...(preferences.audience==='founder'?[]:[years===null?'업력 미확인':'현재 업력 '+years+'년']),
  ]

  return <section className="recommendations" aria-labelledby={heading} id={compact?undefined:'recommendations'} tabIndex={compact?undefined:-1}>
    <div className="rec-heading">
      <h2 id={heading}>맞춤 추천 <span>{results.length}건</span></h2>
      {compact&&<button type="button" onClick={onEdit}><Settings2 size={16} aria-hidden="true"/> 맞춤 설정</button>}
    </div>
    <p className="rec-summary">
      {audiences[preferences.audience]} · {preferences.interests.length
        ? preferences.interests.map(p=>purposes[p]).join(', ')
        : '모든 관심 분야'}
      {companyFacts.length>0&&<span className="rec-profile"> · {companyFacts.join(' · ')}</span>}
    </p>
    {compact?results.length>0&&<div className="rec-grid">
        {results.slice(0,3).map(result=><RecommendationCard key={result.item.id} result={result} compact today={today}/>)}
      </div>:<FullRecommendationList results={results} today={today} criteria={criteria}/>}
    {results.length>0 ? <>
      {compact && results.length>3 && <p className="rec-caption"><a href={webPath(paths.mypage)+'#recommendations'}>맞춤 추천 {results.length}건 모두 보기</a></p>}
      <p className="rec-caption">원문 확인 후 30일 이내인 자료를 기준으로 관심 분야와 대조 조건을 비교합니다. 실제 신청 자격과 접수 여부, 마감 시각은 해당 기관에서 확인하세요.</p>
    </> : <div className="rec-empty">
      <strong>현재 조건에서 추천할 자료를 찾지 못했습니다.</strong>
      <p>모집·이용 일정과 최근 원문 확인일을 기준으로 추천합니다. 현재 수록된 <a href={webPath(paths.support)}>지원사업</a>과 <a href={webPath(paths.benefit)}>지원제도</a>를 직접 살펴보거나 맞춤 설정을 변경해 보세요.</p>
    </div>}
  </section>
}
