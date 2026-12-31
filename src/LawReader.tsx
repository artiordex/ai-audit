import { useId, useLayoutEffect } from 'react'
import { ArrowRight, BookOpen, ChevronDown, ExternalLink, Info } from 'lucide-react'
import { type Edition, articleLabel, articleTitles, officialLink } from './catalog'
import type { Criterion } from './model'
import { dateToday, fmt, priorities, tags, topics } from './logic'
import { LawReviewRecords } from './ImpactReviewBoard'
import type { useDesk } from './Profile'
import { useApp } from './ui'
import { registeredLaw } from './companyImpact'
import { lawEditionLabels, lawEditionStatus, lawEditionSuccessors } from './lawImpact'
import { formatCheckedDate } from './sourceDates'
import { webPath } from './library'
import './law-reader.css'

function articleGroups(criteria: Criterion[]) {
  const groups = new Map<string, Criterion[]>()
  for (const criterion of criteria) {
    const label = articleLabel(criterion.article)
    const group = groups.get(label)
    if (group) group.push(criterion)
    else groups.set(label, [criterion])
  }
  return Array.from(groups, ([label, items]) => ({ label, items }))
}

export function LawReader({ edition,store }: { edition: Edition;store?:ReturnType<typeof useDesk> }) {
  const { record, pack, origin } = edition
  const {catalog}=useApp()
  const today=dateToday()
  const scope=catalog.editions.filter(item=>registeredLaw(item,today))
  const registered=registeredLaw(edition,today)
  const status=registered?lawEditionStatus(scope,edition,today):undefined
  const successors=registered?lawEditionSuccessors(scope,edition,today):[]
  const effective=successors.find(item=>item.record.effective<=today)
  const upcoming=successors.filter(item=>item.record.effective>today).at(-1)
  const alternatives=[effective,upcoming].filter((item):item is Edition=>!!item)
  const id = useId()
  const href = officialLink(record)
  const groups = articleGroups(pack?.criteria ?? [])
  const source = origin === 'reference' ? '공식 출처 검토' : 'Kpick 수집'
  const headingId = `${id}-heading`

  useLayoutEffect(()=>{
    if(location.hash!=='#law-review-guide'||
      (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type==='back_forward')return
    const heading=document.getElementById(headingId)
    heading?.focus({preventScroll:true})
    heading?.scrollIntoView({block:'start'})
  },[headingId])

  function goToArticle(index: number) {
    const heading = document.getElementById(`${id}-article-${index}`)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'start' })
  }

  return <section className="law-reader" aria-labelledby={headingId}>
    <div className="law-reader-source">
      <div className="law-reader-source-head">
        <span className="law-reader-source-icon"><BookOpen size={21} aria-hidden="true"/></span>
        <div>
          <h2>법령 출처</h2>
          <span className="law-reader-origin">{source} · {record.kind} · {record.number || '공포·발령번호 미확인'}</span>
          {status&&<span className="law-reader-status" data-edition-status={status}>{lawEditionLabels[status]}</span>}
        </div>
        {href && <a className="law-reader-link" href={href} target="_blank" rel="noopener noreferrer">
          국가법령정보센터 원문 <ExternalLink size={16} aria-hidden="true"/>
        </a>}
      </div>
      <dl className="law-reader-facts">
        <div><dt>공포·발령일</dt><dd>{fmt(record.published) || '미확인'}</dd></div>
        <div><dt>시행일</dt><dd>{fmt(record.effective) || '미확인'}</dd></div>
        <div><dt>소관 기관</dt><dd>{record.agency || '미확인'}</dd></div>
        <div><dt>일련번호</dt><dd>{record.serial}</dd></div>
        <div><dt>{origin === 'reference' ? '출처 확인일' : '수집 확인일'}</dt><dd>{formatCheckedDate(record.checked_at)}</dd></div>
      </dl>
      {!href && <p className="law-reader-missing-link">원문 링크 확인이 필요합니다.</p>}
      {alternatives.length>0&&<div className="law-reader-successors">
        <h3>같은 법령의 후속 등록 판본</h3>
        {alternatives.map(item=><a key={item.record.kind+item.record.serial}
          href={webPath('/laws/'+(item.record.kind==='법령'?'law-':'rule-')+item.record.serial)}>
          <span>{item.record.title}<small>{item.record.number} · {fmt(item.record.effective)} 시행</small></span>
          <ArrowRight size={16} aria-hidden="true"/>
        </a>)}
        <p>확인된 식별자와 등록 날짜의 범위입니다. 실제 적용 판본과 경과 조치를 원문에서 확인하세요.</p>
      </div>}
    </div>

    <div className="law-reader-title" id="law-review-guide">
      <h2 id={headingId} tabIndex={-1}>조문별 검토 가이드</h2>
      {pack && <span>{topics[pack.topic]} · 검토 기준 {pack.criteria.length}개</span>}
    </div>

    {!pack || !groups.length ? <div className="law-reader-empty">
      <Info size={24} aria-hidden="true"/>
      <div>
        <h3>이 판본의 검토 기준은 등록 대기 중입니다.</h3>
        <p>개정 후 적용되는 의무를 확인하려면 해당 판본의 조문을 직접 대조해야 합니다. 이전 판본의 검토 기준을 자동 적용하지 않습니다.</p>
        {href && <a href={href} target="_blank" rel="noopener noreferrer">원문에서 검토할 조문 찾기 <ExternalLink size={14} aria-hidden="true"/></a>}
      </div>
    </div> : <>
      <p className="law-reader-intro">{pack.summary}</p>
      <div className="law-reader-notice">
        <Info size={18} aria-hidden="true"/>
        <p>Kguard가 등록한 일부 조문의 해설형 검토 질문입니다. 법령 원문, 부칙, 적용 요건과 예외를 대조해 직접 판단하세요. 법령 적용 여부는 미검증 상태입니다.</p>
      </div>
      <nav className="law-reader-index" aria-label="검토 조문 목차">
        {groups.map((group, index) => <button key={group.label} type="button" onClick={() => goToArticle(index)}>{group.label}</button>)}
      </nav>
      <div className="law-reader-groups">
        {groups.map((group, index) => {
          const title = origin === 'reference' ? articleTitles[record.serial]?.[group.label] : undefined
          return <section className="law-reader-group" key={group.label}>
            <h3 className="law-reader-group-heading" id={`${id}-article-${index}`} tabIndex={-1}>
              <span className="law-reader-article">{group.label}</span>
              {title && <span className="law-reader-group-name">{title}</span>}
              <small>{group.items.length}개 기준</small>
            </h3>
            {group.items.map((criterion, criterionIndex) => <details key={criterion.id} open={criterionIndex === 0} className="law-reader-question">
              <summary>
                <span className="law-reader-question-main">
                  <span className="law-reader-question-article">{criterion.article}</span>
                  <span className="law-reader-question-text">{criterion.question}</span>
                  <span className="law-reader-question-meta">
                    <span className="law-reader-tag">{tags[criterion.tag]}</span>
                    <span className={`law-reader-priority ${criterion.priority}`}>우선순위 {priorities[criterion.priority]}</span>
                  </span>
                </span>
                <ChevronDown className="law-reader-chevron" size={20} aria-hidden="true"/>
              </summary>
              <div className="law-reader-answer">
                <strong>확인할 사항</strong>
                <p>{criterion.action}</p>
                <span className="law-reader-criterion">기준 ID {criterion.id}</span>
              </div>
            </details>)}
          </section>
        })}
      </div>
    </>}
    {store?.account?.member&&<LawReviewRecords store={store} edition={edition}/>}
  </section>
}
