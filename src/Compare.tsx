import { useEffect, useId, useMemo, useRef } from 'react'
import { ArrowRight, ChevronDown, Columns3, ExternalLink } from 'lucide-react'
import { SourceReviewBadge } from './SourceReviewBadge'
import { audiences, companies, individualGuide, personalAudience, regions, sectors, sizes, type Company } from './company'
import { categories } from './discovery'
import { webPath, type Item } from './library'
import { dateToday, fmt } from './logic'
import type { useDesk } from './Profile'
import { Select, useApp } from './ui'
import { useDiscoveryState } from './useDiscoveryState'
import { ResultPagination, useResultPage } from './ResultPagination'
import { pageWindow } from './resultPage'
import { withdrawalLabel } from './noticeLabels'
import { formatCheckedDate } from './sourceDates'
import {
  compareItems, comparisonKeys, comparisonLimit, comparisonTimings, comparisonVerdicts,
  retainedKeys, toggleComparison, type Comparison,
} from './compare'
import './compare.css'

type DeskStore=ReturnType<typeof useDesk>
const benefitTimings={open:'안내상 이용 기간 내',soon:'이용 예정',undated:'이용 일정 확인',closed:'이용 기간 종료',cancelled:'제도 안내 철회'}

function StatusLabels({candidate}:{candidate:Comparison}) {
  return <div className="compare-labels">
    {candidate.timing!=='cancelled'&&<span className={'compare-label '+candidate.result.verdict}>{comparisonVerdicts[candidate.result.verdict]}</span>}
    <span className={'compare-label '+candidate.timing}>{candidate.timing==='cancelled'?withdrawalLabel(candidate.item.n):
      candidate.item.kind==='benefit'?benefitTimings[candidate.timing]:comparisonTimings[candidate.timing]}</span>
    <SourceReviewBadge review={candidate.result.sourceReview}/>
  </div>
}

function CompareCard({candidate}:{candidate:Comparison}) {
  const {item,result,source,target,period}=candidate
  const {n}=item
  return <article className="compare-result" aria-label={item.title}>
    <header>
      <span className="compare-kind">{source?'':'가상 · '}{categories[item.kind]} · {item.agency}</span>
      <h4>{item.title}</h4>
      <StatusLabels candidate={candidate}/>
    </header>
    <dl>
      <div><dt>지원 대상</dt><dd>{target}</dd></div>
      {candidate.timing!=='cancelled'&&<div><dt>조건 비교 근거</dt><dd>
        {result.reasons.length ? <ul className="compare-reasons">
          {result.reasons.map((reason,i)=><li key={i}>
            <span className={'compare-label '+reason.verdict}>{reason.verdict==='match'?'일치':reason.verdict==='miss'?'불일치':'미확인'}</span>
            <span><b>{reason.label}</b> · {reason.detail}</span>
          </li>)}
        </ul> : <p>비교할 구조화된 조건이 없어 원문 확인이 필요합니다.</p>}
      </dd></div>}
      <div><dt>{candidate.timing==='cancelled'||candidate.timing==='closed'||result.sourceReview&&result.sourceReview.status!=='fresh'?'당시 지원 내용':'지원 내용'}</dt><dd>{n.benefit||'원문에서 확인'}</dd></div>
      <div><dt>{item.kind==='support'?'접수 일정':'이용 일정'}</dt><dd>{period}{result.days===0&&(item.kind==='benefit'?' · 오늘 이용 종료 시각 확인':' · 오늘 마감 시각 확인')}</dd></div>
      <div><dt>{candidate.timing==='cancelled'?'안내':'준비 사항'}</dt><dd>{candidate.timing==='cancelled'?
        withdrawalLabel(n)+' 관련 안내와 후속 절차를 원문에서 확인하세요.':n.checklist.length
        ? <ul className="compare-checklist">{n.checklist.map((step,i)=><li key={i}>{step}</li>)}</ul>
        : '원문에서 확인'}</dd></div>
      <div><dt>자료 출처</dt><dd>{source
        ? <><span>{source.label} · {formatCheckedDate(source.checked)} 확인</span>
          <a className="compare-source" href={source.url} target="_blank" rel="noopener noreferrer">
            원문 보기 <ExternalLink size={14} aria-hidden="true"/>
          </a></>
        : '가상 자료 · 공식 원문 없음'}</dd></div>
    </dl>
    <a className="compare-details" href={item.href}>상세 보기 <ArrowRight size={15} aria-hidden="true"/></a>
  </article>
}

function ComparePanel({candidates,store,selected,toggle,clear,page,setPage}:{
  candidates:Comparison[];store:DeskStore;selected:string[];toggle:(key:string)=>void;clear:()=>void;page:number;setPage:(page:number)=>void
}) {
  const {desk,change}=store
  const results=candidates.filter(candidate=>selected.includes(candidate.key))
  const profile=desk.profiles[desk.company]
  const audience=profile.preferences?.audience
  const personal=personalAudience(audience)
  const guides=candidates.every(candidate=>individualGuide(candidate.item.n))
  const bounds=pageWindow(page,candidates.length)
  const visible=candidates.slice(bounds.start,bounds.end)
  const offscreen=results.filter(candidate=>!visible.includes(candidate))
  const heading=useRef<HTMLLegendElement>(null)
  return <div className="compare-panel">
    <div className="compare-profile">
      {personal||guides?<>
        <strong>{personal&&audience?audiences[audience]:'개인·가구 지원제도'}</strong>
        <div>개인이나 가구의 조건은 원문에서 직접 확인하세요. 기업 정보는 비교에 사용하지 않습니다.</div>
        {personal&&store.account?.member&&<a href={webPath('/mypage')}>맞춤 설정 <ArrowRight size={14} aria-hidden="true"/></a>}
      </>:<>
        {store.account?.member?<strong>{companies[desk.company]}</strong>:
          <Select label="비교 대상 가상 기업" value={desk.company} options={companies} onChange={company=>change({company})}/>}
        <div>{regions[profile.region]} · {sectors[profile.sector]} · {sizes[profile.size]}{profile.size!=='planned'&&' · 창업일 '+(profile.founded?fmt(profile.founded):'미확인')}</div>
        <a href={webPath('/saved')}>기업 조건 관리 <ArrowRight size={14} aria-hidden="true"/></a>
      </>}
    </div>
    <p className="compare-order">공고상 기간 내, 시작 예정, 원문·일정 확인 필요, 조건 불일치, 기간 종료, 취소·철회 순으로 정렬합니다. 같은 구간에서는 조건 일치와 빠른 마감일을 우선합니다.</p>
    <fieldset className="compare-picker">
      <legend ref={heading} tabIndex={-1}>비교할 자료 (최대 {comparisonLimit}개)</legend>
      <div className="compare-options">
        {visible.map(candidate=>{
          const checked=selected.includes(candidate.key)
          return <label className={'compare-option'+(checked?' selected':'')} key={candidate.key}>
            <input type="checkbox" checked={checked}
              aria-label={candidate.item.title+' 비교 선택'}
              disabled={!checked&&selected.length>=comparisonLimit}
              onChange={()=>toggle(candidate.key)}/>
            <span className="compare-option-body">
              <span className="compare-option-title">{candidate.source?'':'[가상] '}{candidate.item.title}</span>
              <StatusLabels candidate={candidate}/>
            </span>
          </label>
        })}
      </div>
      <ResultPagination label="비교 후보 페이지" total={candidates.length} page={bounds.current} onChange={next=>{
        setPage(next);requestAnimationFrame(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'start'})})
      }}/>
      {offscreen.length>0&&<div className="compare-offscreen">
        <p>다른 페이지에서 선택한 자료</p>
        {offscreen.map(candidate=><button key={candidate.key} type="button" className="btn small" onClick={()=>{
          toggle(candidate.key);heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'nearest'})
        }}
          aria-label={candidate.item.title+' 선택 해제'}>{candidate.item.title} · 선택 해제</button>)}
      </div>}
    </fieldset>
    <div className="compare-actions">
      <span role="status" aria-live="polite">{selected.length}/{comparisonLimit}개 선택</span>
      <button type="button" className="btn small" onClick={()=>{
        clear();heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'nearest'})
      }} disabled={selected.length===0}>비교 선택 초기화</button>
    </div>
    {results.length>=2
      ? <section className="compare-results" aria-label="선택 자료 비교">
        {results.map(candidate=><CompareCard key={candidate.key} candidate={candidate}/>)}
      </section>
      : <p className="compare-empty">자료를 2개 이상 선택하면 조건과 지원 내용을 비교할 수 있습니다.</p>}
    <p className="compare-note">추가 확인 항목에는 아직 대조하지 못한 요건이 포함됩니다. 실제 신청 자격, 이용 가능 여부와 제출 서류는 해당 기관의 최신 원문에서 확인하세요.</p>
  </div>
}

type StoredSelection = {company:Company;keys:string[]}

export function restoreSelection(value:unknown,fallback:StoredSelection):StoredSelection {
  if (value===null||typeof value!=='object'||!('company' in value)||value.company!==fallback.company||
    !('keys' in value)||!Array.isArray(value.keys)) return fallback
  return {company:fallback.company,keys:[...new Set(value.keys.filter((key):key is string=>typeof key==='string'))].slice(0,comparisonLimit)}
}

export function Compare({items,store}:{items:Item[];store:DeskStore}) {
  const {data}=useApp()
  const company=store.desk.company
  const [open,setOpen]=useDiscoveryState('compare-open',false,(value,fallback)=>typeof value==='boolean'?value:fallback)
  const [selection,setSelection]=useDiscoveryState<StoredSelection>('compare-selection',{company,keys:[]},restoreSelection)
  const [page,setPage]=useResultPage('comparison-page')
  const controls=useId()
  const today=dateToday(),profile=store.desk.profiles[company]
  const available=useMemo(()=>comparisonKeys(items),[items])
  const candidates=useMemo(()=>open?compareItems(items,profile,data.services,today):[],[open,items,profile,data.services,today])
  const selected=retainedKeys(available,selection.company===company?selection.keys:[])
  const priorItems=useRef(items)
  useEffect(()=>{if(priorItems.current!==items){priorItems.current=items;setPage(1)}},[items,setPage])
  useEffect(()=>{
    // Keep the saved selection valid even when the comparison panel is closed.
    if (selection.company!==company||selected.length!==selection.keys.length) setSelection({company,keys:selected})
  },[company,selected,selection,setSelection])
  function toggle(key:string) {
    setSelection(current=>({company,keys:toggleComparison(candidates,current.company===company?current.keys:[],key)}))
  }
  const clear=()=>setSelection({company,keys:[]})
  if (available.size<2) return null
  return <section className="compare" aria-label="지원사업 및 지원제도 비교">
    <div className="compare-bar">
      <div>
        <Columns3 size={20} aria-hidden="true"/>
        <span><b>지원 조건 비교</b><small>최대 {comparisonLimit}개 자료의 조건과 일정을 확인하세요.</small></span>
      </div>
      <button type="button" className="btn small compare-toggle" aria-expanded={open} aria-controls={controls} onClick={()=>setOpen(value=>!value)}>
        {open?'비교 닫기':'비교 열기'} <ChevronDown size={16} aria-hidden="true"/>
      </button>
    </div>
    <div id={controls} hidden={!open}>
      {open&&<ComparePanel candidates={candidates} store={store} selected={selected} toggle={toggle} clear={clear} page={page} setPage={setPage}/>}
    </div>
  </section>
}
