import { useState } from 'react'
import { ArrowRight, ArrowUpRight, FileText, Info } from 'lucide-react'
import dart from '../data/dart-annual.json'
import { disclosureExamples } from './disclosureExamples'
import { filingUrl, metrics, parseDisclosures, parsePublicDisclosures, type Disclosure } from './disclosures'
import { paths, webPath } from './library'
import { portals } from './publicPortals'
import './company-analysis.css'

// The build checks the review date against Korean time. A visitor's device
// clock must not change the set of reports in a published snapshot.
const published=parsePublicDisclosures(dart,dart.checked)
const disclosures=[...published,...parseDisclosures(disclosureExamples,dart.checked)]
const companies=new Map(disclosures.toSorted((a,b)=>a.filed.localeCompare(b.filed)).map(row=>[row.companyId,row.name]))
const sample=(id:string)=>id.startsWith('DEMO-')
const scopeName={CFS:'연결',OFS:'별도'} as const
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2})
const rate=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1,minimumFractionDigits:1})
const formatDate=(value:string)=>value.replaceAll('-','.')
type ClosingPeriod=Pick<Disclosure,'year'|'month'>
const formatPeriod=({year,month}:ClosingPeriod)=>year+'년 '+month+'월'
const million=(value:number|null)=>value===null?'미확인':(value/1_000_000).toLocaleString('ko-KR',{maximumFractionDigits:6})
function amount(value:number|null){
  if(value===null)return '미확인'
  const size=Math.abs(value)
  if(size>=1e12)return number.format(value/1e12)+'조 원'
  if(size>=1e8)return number.format(value/1e8)+'억 원'
  return number.format(value)+'원'
}
const percentage=(value:number|null)=>value===null?'미확인':rate.format(value)+'%'
function changeLabel(current:number|null,previous:number|null){
  if(current===null||previous===null)return '비교 자료 부족'
  if(previous<0&&current>0)return '흑자 전환'
  if(previous>0&&current<0)return '적자 전환'
  if(current===previous)return '변동 없음'
  return amount(Math.abs(current-previous))+(current>previous?' 증가':' 감소')
}

function preparation(row:Disclosure){
  const tasks=[
    ['매출 산정 기간과 금액',row.revenue===null?'매출액이 비어 있습니다. 제출할 재무자료에서 금액을 확인하세요.':
      row.year+'년 매출액은 '+million(row.revenue)+'백만 원입니다. 공고에서 직전 연도 실적을 보는지, 여러 해의 평균을 보는지 확인하세요.'],
    ['재무제표 기준',scopeName[row.scope]+' 기준으로 표시했습니다. 공고에서 요구하는 신청 기업의 범위와 결산월, 제출 서류를 확인하세요.'],
  ]
  if(row.replaces)tasks.push(['정정 공시','정정 전후의 수치와 제출할 증빙이 일치하는지 확인하세요.'])
  if(row.operatingProfit!==null&&row.operatingProfit<0)tasks.push(['영업손실','공고의 재무 요건에 영업손실 관련 조건이 있는지 확인하세요.'])
  if(row.equity!==null&&row.equity<=0)tasks.push(['자본총계','자본총계가 0 이하라 부채비율을 계산하지 않았습니다. 공고에서 적용하는 기준을 담당 기관에 확인하세요.'])
  if([row.operatingProfit,row.assets,row.liabilities,row.equity].includes(null))tasks.push(['미확인 수치','표에 없는 금액을 0원으로 간주하지 말고 재무자료와 공시 원문을 대조하세요.'])
  return tasks
}

export function CompanyAnalysis(){
  const [companyId,setCompany]=useState(published[0].companyId)
  const [scope,setScope]=useState<Disclosure['scope']>(published[0].scope)
  const [period,setPeriod]=useState<ClosingPeriod>()
  const company=disclosures.filter(row=>row.companyId===companyId)
  const available=new Set(company.map(row=>row.scope))
  const series=company.filter(row=>row.scope===scope).toSorted((a,b)=>b.year-a.year||b.month-a.month)
  // Amendments can give each statement scope a different receipt for the same close.
  const match=period&&series.find(row=>row.year===period.year&&row.month===period.month)
  const selected=match??series[0]
  const comparable=series.filter(row=>row.month===selected.month)
  const prior=comparable.find(row=>row.year===selected.year-1)
  const summary=metrics(selected,prior)
  const trend=[selected.year-2,selected.year-1,selected.year].map(year=>({year,row:comparable.find(row=>row.year===year)}))
  const revenueMax=Math.max(0,...trend.map(({row})=>row?.revenue??0))
  const isDemo=sample(companyId)
  const annualLink=filingUrl(selected.receipt)
  const scopeLabel=scopeName[scope]
  const previous=prior?.operatingProfit??null

  function changeCompany(id:string){
    const next=disclosures.filter(row=>row.companyId===id)
    if(!next.length)return
    setCompany(id)
    if(!next.some(row=>row.scope===scope))setScope(next[0].scope)
    setPeriod(undefined)
  }

  function changeScope(next:Disclosure['scope']){
    if(next===scope||!available.has(next))return
    // Start from the period on screen, including a previous fallback.
    setPeriod({year:selected.year,month:selected.month})
    setScope(next)
  }

  function changePeriod(receipt:string){
    const next=series.find(row=>row.receipt===receipt)
    if(next)setPeriod({year:next.year,month:next.month})
  }

  return <article className="company-analysis">
    <header className="ca-heading">
      <div><h1>기업분석</h1>
        <p className="ca-lead">매출과 영업이익의 변화를 살펴보고, 지원사업 신청에 필요한 재무 자료를 확인하세요.</p>
      </div>
      <span className="ca-sample-badge"><i aria-hidden="true"/>{isDemo?'가상 연습 자료':'DART 공개 공시'}</span>
    </header>
    <section className="ca-controls" aria-label="분석 조건">
      <label className="ca-select-field">분석 기업
        <select value={companyId} onChange={event=>changeCompany(event.target.value)}>
          {[false,true].map(demo=><optgroup key={String(demo)} label={demo?'가상 연습 자료':'DART 공개 공시'}>
            {[...companies].filter(([id])=>sample(id)===demo).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </optgroup>)}
        </select>
      </label>
      <label className="ca-select-field">재무제표 기준
        <select value={scope} onChange={event=>changeScope(event.target.value as Disclosure['scope'])}>
          {(['CFS','OFS'] as const).map(value=><option key={value} value={value} disabled={!available.has(value)}>
            {scopeName[value]} ({value}){available.has(value)?'':' · 자료 없음'}
          </option>)}
        </select>
      </label>
      <label className="ca-select-field">결산 연월
        <select value={selected.receipt} onChange={event=>changePeriod(event.target.value)}>
          {series.map(row=><option key={row.receipt} value={row.receipt}>{formatPeriod(row)}</option>)}
        </select>
      </label>
    </section>
    <section className="ca-notice" aria-label="분석 요약" aria-live="polite" aria-atomic="true">
      <Info size={18} aria-hidden="true"/>
      <p>{period&&!match&&<strong className="ca-period-change">
          {formatPeriod(period)} {scopeLabel} 자료가 없어 수록된 최신 결산인 {formatPeriod(selected)}로 변경했습니다.
        </strong>}
        {isDemo&&<strong>가상 기업으로 연습 중입니다. </strong>}
        <strong>{selected.name} · {formatPeriod(selected)} {scopeLabel} 기준</strong>{' '}
        {prior?<>전년 대비 매출 {percentage(summary.revenueGrowth)}, 영업이익 {changeLabel(selected.operatingProfit,previous)}</>:
          <>같은 기준의 전년도 자료가 없어 증감 비교를 생략했습니다.</>}
      </p>
    </section>
    <section className="ca-metrics" aria-label={formatPeriod(selected)+' '+scopeLabel+' 주요 지표'}>
      <article className="ca-metric ca-metric-primary">
        <span>매출액 <span className="ca-metric-period">{formatPeriod(selected)}</span></span>
        <strong>{amount(selected.revenue)}</strong>
        <small>{prior?prior.year+'년 대비 '+percentage(summary.revenueGrowth):'전년 동월 자료 없음'}</small>
      </article>
      <article className="ca-metric">
        <span>영업이익</span><strong>{amount(selected.operatingProfit)}</strong><small>영업이익률 {percentage(summary.operatingMargin)}</small>
      </article>
      <article className="ca-metric">
        <span>자산총계</span><strong>{amount(selected.assets)}</strong><small>부채 {amount(selected.liabilities)}</small>
      </article>
      <article className="ca-metric">
        <span>부채비율</span><strong>{selected.equity!==null&&selected.equity<=0?'산정 제외':percentage(summary.debtRatio)}</strong>
        <small>자본총계 {amount(selected.equity)}</small>
      </article>
    </section>
    <div className="ca-review">
      <section className="ca-panel ca-trend" aria-labelledby="ca-trend-title">
        <div className="ca-section-heading"><h2 id="ca-trend-title">3개년 매출 추이</h2><span className="ca-unit">표 단위 백만 원</span></div>
        <div className="ca-chart" aria-hidden="true">
          {trend.map(({year,row})=>{
            const value=row?.revenue??null
            const height=value===null||revenueMax<=0?0:Math.max(0,(value/revenueMax)*100)
            return <div className="ca-chart-column" key={year}>
              <span className="ca-chart-value">{amount(value)}</span>
              <div className="ca-chart-track"><i style={{height:height+'%'}}/></div>
              <span className="ca-chart-year">{year}</span>
            </div>
          })}
        </div>
        <table className="ca-trend-table">
          <caption className="ca-visually-hidden">최근 3년 매출과 영업이익, 단위 백만 원</caption>
          <thead><tr><th scope="col">연도</th><th scope="col">매출액</th><th scope="col">영업이익</th></tr></thead>
          <tbody>{trend.map(({year,row})=><tr key={year}>
            <th scope="row">{year}</th>
            <td>{row?million(row.revenue):'자료 없음'}</td><td>{row?million(row.operatingProfit):'자료 없음'}</td>
          </tr>)}</tbody>
        </table>
      </section>
      <section className="ca-panel ca-source" aria-labelledby="ca-source-title">
        <div className="ca-section-heading"><h2 id="ca-source-title">분석 근거</h2>
          <span className={'ca-revision'+(selected.replaces?' is-corrected':'')}>{selected.replaces?'정정 자료 반영':isDemo?'가상 자료':'사업보고서'}</span>
        </div>
        <dl className="ca-source-grid">
          <div><dt>기업명</dt><dd>{selected.name}</dd></div>
          <div><dt>재무제표</dt><dd>{formatPeriod(selected)} · {scopeLabel}</dd></div>
          <div><dt>접수번호</dt><dd className="ca-receipt">{selected.receipt}</dd></div>
          <div><dt>공시일</dt><dd>{formatDate(selected.filed)}</dd></div>
          {selected.replaces&&<div><dt>정정 대상</dt><dd className="ca-receipt">{selected.replaces}</dd></div>}
        </dl>
        <p className="ca-source-note">{isDemo?'기업명과 접수번호, 수치 모두 합성 자료입니다.':
          '금융감독원 전자공시시스템에서 '+formatDate(dart.checked)+'에 확인한 요약재무정보입니다. 이후 정정 사항은 원문을 확인하세요.'}</p>
        <a className="ca-external-link" href={annualLink??portals.dart.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          <FileText size={16} aria-hidden="true"/>{annualLink?selected.year+'년 사업보고서 원문':'DART 포털 열기'}<ArrowUpRight size={16} aria-hidden="true"/>
        </a>
        <details className="ca-formulas"><summary>지표 계산 방법</summary>
          <p>매출 증감률은 전년 매출 대비 증감액, 영업이익률은 매출액 대비 영업이익, 부채비율은 자본총계 대비 부채총계를 백분율로 표시합니다. 결산월과 재무제표 기준이 같은 연도만 비교하며 분모가 0 이하이거나 금액이 없으면 계산하지 않습니다.</p>
        </details>
      </section>
    </div>
    <section className="ca-panel ca-preparation" aria-labelledby="ca-preparation-title">
      <div className="ca-section-heading"><h2 id="ca-preparation-title">지원사업 신청 전 확인</h2></div>
      <ol>{preparation(selected).map(([title,detail],index)=><li key={title}>
        <span className="ca-step" aria-hidden="true">{String(index+1).padStart(2,'0')}</span><div><h3>{title}</h3><p>{detail}</p></div>
      </li>)}</ol>
      <p className="ca-disclaimer">재무 수치만으로 신청 자격이나 선정 가능성을 판단할 수 없습니다. 모집 대상, 제출 기간과 제외 조건을 공고 원문에서 확인하세요.</p>
      <a className="ca-support-link" href={webPath(paths.support)}>지원사업 공고 찾기 <ArrowRight size={17} aria-hidden="true"/></a>
    </section>
  </article>
}
