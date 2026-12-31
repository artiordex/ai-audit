import { ArrowRight, BookOpen, ChevronDown, ExternalLink, Scale } from 'lucide-react'
import { useState } from 'react'
import { articleLabel } from './catalog'
import { companyImpact, type LawReview, type PolicyReview } from './companyImpact'
import { personalAudience } from './company'
import { describe, purposes } from './discovery'
import { paths, webPath, type Item } from './library'
import { fmt, priorities, tags } from './logic'
import type { useDesk } from './Profile'
import { useApp } from './ui'
import { lawEditionLabels } from './lawImpact'
import { formatCheckedDate } from './sourceDates'
import { SourceReviewBadge } from './SourceReviewBadge'
import './company-impact.css'

const reasonLabels={match:'조건 일치',miss:'조건 불일치',unknown:'추가 확인'}

function ChangeList({changes}:{changes:LawReview['impact']['changes']}) {
  if(!changes.length)return <p className="impact-subnote">등록된 비교 범위에서 표시할 변경 항목이 없습니다.</p>
  return <ul className="company-impact-changes">
    {changes.map((change,index)=><li key={index}>
      <strong>{change.label}</strong>
      <span>{change.before} <ArrowRight size={13} aria-hidden="true"/> {change.after}</span>
    </li>)}
  </ul>
}

function LegalRow({review}:{review:LawReview}) {
  const {item,source,status,bookmarked,complianceInterest,impact,criteria}=review
  const {record}=item.edition
  const serviceNames=impact.services.map(entry=>entry.service.name)
  const first=criteria[0]
  const next=review.sourceReview.status!=='fresh'?'최신 원문과 적용 시점 및 판본 관계를 먼저 확인하세요.':status==='historical'?'최근 등록된 판본과 원문을 다시 대조하세요.':
    status==='ambiguous'?'판본 식별자와 공포·시행일의 관계를 먼저 확인하세요.':
    status==='upcoming'?'등록 시행일과 적용 시점, 경과 조치를 확인하세요.':
    first?.criterion.action??'선택한 활동에 해당 조문이 적용되는지 원문과 예외 요건을 대조하세요.'
  return <article className="company-impact-law" data-law-edition={record.serial} data-edition-status={status}>
    <div className="company-impact-badges">
      <span>{lawEditionLabels[status]}</span>
      {bookmarked&&<span>관심 저장</span>}
      {impact.previous&&<span>이전판 비교</span>}
    </div>
    <SourceReviewBadge review={review.sourceReview}/>
    <h4><a href={item.href}>{item.title}</a></h4>
    <dl className="company-impact-facts">
      <div><dt>판본</dt><dd>{record.number}</dd></div>
      <div><dt>시행일</dt><dd>{fmt(record.effective)}</dd></div>
    </dl>
    {criteria.length>0?<p className="company-impact-basis">
      <strong>서비스 특성 일치 {serviceNames.length}개</strong> · {serviceNames.join(', ')}
    </p>:<p className="company-impact-basis">
      {bookmarked?'저장한 참고 법령':complianceInterest?'관심 분야 법·제도':'등록 참고 판본'} · 일치한 서비스 특성 미확인
    </p>}
    <p className="company-impact-next"><strong>다음 확인</strong> {next}</p>
    <details className="company-impact-evidence">
      <summary>조문·판본 근거{criteria.length?' '+criteria.length+'개 기준':''}<ChevronDown size={16} aria-hidden="true"/></summary>
      <p className="impact-subnote">{record.agency} · {formatCheckedDate(record.checked_at)} 원문 확인 · {fmt(record.published)} 공포·발령</p>
      {criteria.length>0?<ul className="company-impact-criteria">
        {criteria.map(({criterion,services})=><li key={criterion.id}>
          <strong>{articleLabel(criterion.article)} · {criterion.id}</strong>
          <span>{tags[criterion.tag]} · 검토 우선순위 {priorities[criterion.priority]}</span>
          <small>{services.map(service=>service.name).join(', ')}</small>
          <p>{criterion.action}</p>
        </li>)}
      </ul>:<p className="impact-subnote">서비스 특성에 따른 조문 후보가 없습니다. 실제 활동과 법령 적용 조건을 별도로 확인하세요.</p>}
      {impact.previous&&<div className="company-impact-version">
        <strong>등록된 이전판과 비교</strong>
        <p className="impact-subnote">{impact.previous.record.number} · {fmt(impact.previous.record.effective)} 시행</p>
        <ChangeList changes={impact.changes}/>
        <p className="impact-subnote">등록된 판본 메타데이터와 검토 기준을 비교한 내용입니다. 실제 조문 변경 및 새 의무는 원문에서 확인하세요.</p>
      </div>}
    </details>
    <div className="company-impact-links">
      <a href={item.href+'#law-review-guide'}>조문 검토 가이드 <ArrowRight size={15}/></a>
      <a href={source} target="_blank" rel="noopener noreferrer">법령 원문 <ExternalLink size={14}/></a>
    </div>
  </article>
}

function PolicyRow({review}:{review:PolicyReview}) {
  const {item,source,bookmarked,interests,relatedPurposes,reasons,previous,changes}=review
  const {n}=item
  const match=reasons.filter(reason=>reason.verdict==='match')
  const mismatch=reasons.some(reason=>reason.verdict==='miss')
  return <article className="company-impact-policy" data-policy={item.id}>
    <div className="company-impact-badges">
      <span>정책 안내</span>{bookmarked&&<span>관심 저장</span>}
      {match.length>0&&<span>명시 조건 일치 {match.length}개</span>}
      {mismatch&&<span className="impact-warning">조건 불일치</span>}
      {previous&&<span>이전판 비교</span>}
    </div>
    <SourceReviewBadge review={review.sourceReview}/>
    <h4><a href={item.href}>{item.title}</a></h4>
    <dl className="company-impact-facts">
      <div><dt>게시일</dt><dd>{fmt(n.published)}</dd></div>
      <div><dt>시기</dt><dd>{n.period||'세부 공고 확인'}</dd></div>
    </dl>
    <p className="company-impact-basis"><strong>안내 대상</strong> · {describe(n).target}</p>
    {interests.length>0&&<p className="company-impact-basis"><strong>설정한 관심 분야</strong> · {interests.map(key=>purposes[key]).join(', ')}</p>}
    {relatedPurposes.length>0&&<p className="company-impact-basis">
      <strong>보관 자료와 공통 목적</strong> · {relatedPurposes.map(key=>purposes[key]).join(', ')}
    </p>}
    <p className="company-impact-next"><strong>다음 확인</strong> {review.sourceReview.status!=='fresh'?'최신 정책 안내와 세부 공고를 먼저 확인하세요.':mismatch?'불일치한 조건과 정책 안내 대상의 예외를 먼저 확인하세요.':
      n.checklist[0]||'세부 공고의 자격, 지원 범위와 이용 기간을 확인하세요.'}</p>
    <details className="company-impact-evidence">
      <summary>정책 검토 근거<ChevronDown size={16} aria-hidden="true"/></summary>
      <p className="impact-subnote">{item.agency} · {source.label} · {formatCheckedDate(source.checked)} 확인 · 등록판 v{n.version}</p>
      {reasons.length>0?<ul className="company-impact-criteria">
        {reasons.map((reason,index)=><li key={index}>
          <strong>{reason.label} <span className={reason.verdict==='miss'?'impact-warning':''}>{reasonLabels[reason.verdict]}</span></strong>
          <p>{reason.detail}</p>
        </li>)}
      </ul>:<p className="impact-subnote">구조화된 자격 조건이 없습니다.</p>}
      {relatedPurposes.length>0&&<p className="impact-subnote">공통 지원 목적은 검토할 자료를 찾는 참고 관계입니다. 개별 사업과 이 정책 간의 직접 연계는 미확인입니다.</p>}
      {n.checklist.length>0&&<div className="company-impact-version">
        <strong>확인할 일</strong>
        <ul className="company-impact-checklist">{n.checklist.map((step,index)=><li key={index}>{step}</li>)}</ul>
      </div>}
      {previous&&<div className="company-impact-version">
        <strong>이전 등록판 v{previous.version}에서 변경</strong>
        <ChangeList changes={changes}/>
      </div>}
      <p className="impact-subnote">정책 발표의 적용과 실제 수혜 가능성은 개별 사업의 공고에서 확인해야 합니다.</p>
    </details>
    <div className="company-impact-links">
      <a href={item.href}>정책 상세 <ArrowRight size={15}/></a>
      <a href={source.url} target="_blank" rel="noopener noreferrer">공식 안내 <ExternalLink size={14}/></a>
    </div>
  </article>
}

export function CompanyImpact({store,items}:{store:ReturnType<typeof useDesk>;items:Item[]}) {
  const [moreLaws,showLaws]=useState(false)
  const [morePolicies,showPolicies]=useState(false)
  const {catalog,data}=useApp()
  const {desk}=store
  const {laws,policies,selectedServiceCount,unreviewedLawCount,today}=companyImpact(items,catalog.editions,desk,data.services)
  const personal=personalAudience(desk.profiles[desk.company].preferences?.audience)
  return <section className="company-impact" aria-label="정책·법령 영향 검토">
    <div className="company-impact-heading">
      <div><h2><Scale size={21} aria-hidden="true"/>정책·법령 영향 검토</h2>
        <p>{fmt(today)} 기준 · {personal?'개인 관심 자료 기준':'선택한 가상 서비스 '+selectedServiceCount+'개'}</p></div>
      <div className="company-impact-heading-actions">
        {!personal&&<a href={webPath(paths.saved)}>기업 설정 <ArrowRight size={15}/></a>}
        <a href="#impact-reviews">검토 기록 관리 <ArrowRight size={15}/></a>
      </div>
    </div>
    <div className="company-impact-notice">
      <span>미검증</span>
      <p>등록된 공개 판본, 가상 서비스 특성과 설정한 조건을 대조해 확인할 자료를 제안합니다. 법적 의무, 적용 대상과 지원 자격을 확정하지 않습니다. 실제 원문·부칙·예외 요건을 확인하세요.</p>
    </div>
    <div className="company-impact-groups">
      <section aria-label="법령 검토 후보">
        <h3><BookOpen size={18} aria-hidden="true"/>법령 검토 후보 <span>{laws.length}건</span></h3>
        {unreviewedLawCount>0&&<p className="impact-subnote">등록된 공식 판본 중 검토 기준이 없는 최신·시행 예정 판본 {unreviewedLawCount}건은 별도 조문 확인이 필요합니다.</p>}
        {laws.length?(moreLaws?laws:laws.slice(0,1)).map(review=><LegalRow key={review.item.id} review={review}/>):
          <div className="company-impact-empty">
            <p>{personal?'관심 표시한 법령이나 법·제도 관심 분야의 자료를 확인할 수 있습니다.':
              selectedServiceCount?'선택 서비스와 등록 기준이 일치하는 후보가 없습니다.':'내 보관함의 기업 설정에서 분석할 가상 서비스를 선택하세요.'}</p>
            <a href={webPath(paths.law)}>법령·규정 살펴보기 <ArrowRight size={15}/></a>
          </div>}
        {laws.length>1&&<button type="button" className="btn" aria-expanded={moreLaws} onClick={()=>showLaws(!moreLaws)}>
          {moreLaws?'법령 목록 접기':'법령 '+(laws.length-1)+'건 더 보기'}</button>}
      </section>
      <section aria-label="정책 검토 대상">
        <h3>정책 검토 대상 <span>{policies.length}건</span></h3>
        {policies.length?(morePolicies?policies:policies.slice(0,1)).map(review=><PolicyRow key={review.item.id} review={review}/>):
          <div className="company-impact-empty">
            <p>관심 분야를 설정하거나 정책과 지원 자료를 보관하면 검토할 정책을 표시합니다.</p>
            <a href={webPath(paths.policy)}>정책 소식 살펴보기 <ArrowRight size={15}/></a>
          </div>}
        {policies.length>1&&<button type="button" className="btn" aria-expanded={morePolicies} onClick={()=>showPolicies(!morePolicies)}>
          {morePolicies?'정책 목록 접기':'정책 '+(policies.length-1)+'건 더 보기'}</button>}
      </section>
    </div>
  </section>
}
