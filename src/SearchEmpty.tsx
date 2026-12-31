import { CircleHelp, ChevronRight, ExternalLink } from 'lucide-react'
import { categories } from './discovery'
import { paths, webPath } from './library'
import { emptyCollection, type CollectionSearchContext } from './collectionSearch'
import type { CollectionFilters } from './useDiscoveryState'
import { portals, searchPortals } from './publicPortals'
import './search-empty.css'

type ChangeFilter = <K extends keyof CollectionFilters>(field:K,value:CollectionFilters[K])=>void
type Props={
  context:CollectionSearchContext
  filters:CollectionFilters
  update:ChangeFilter
  onReset:()=>void
}

export function SearchEmpty({context,filters,update,onReset}:Props) {
  if(context.records?.size===0) {
    return <div className="find-empty"><CircleHelp size={27} aria-hidden="true"/>
      <p>관심 표시와 신청 기록이 있는 자료가 여기에 모입니다.</p>
      <a className="btn" href={webPath(paths.search)}>전체 자료 보기</a>
    </div>
  }
  const {coverage,choices}=emptyCollection(context,filters)
  const hasTerm=!!filters.term.trim()
  const missing=hasTerm&&coverage.matched===0
  const suggestions=missing&&!context.records?searchPortals(filters):[]
  const company=suggestions.includes(portals.dart)
  const scope=context.records?'보관한 공개 자료':filters.source==='all'?'수록한 공개 자료':'전체 출처의 공개 자료'
  const missingHint=company?'DART 사업보고서는 통합 검색에 포함되지 않습니다.':'해당 지원 제도의 실제 운영 여부는 별도로 확인해야 합니다.'
  return <section className="find-empty search-empty" aria-label="검색 결과 안내">
    <div className="search-empty-intro">
      <span><CircleHelp size={25} aria-hidden="true"/></span>
      <div>
        <h3>{missing?`${scope}에서 일치하는 자료를 찾지 못했습니다.`:'선택한 검색 조건에 일치하는 자료가 없습니다.'}</h3>
        <p className="search-empty-coverage" role="status">
          {missing?`${scope} ${coverage.total}건에서 현재 검색어와 일치하는 항목이 0건입니다. ${missingHint}`:
            hasTerm?`${scope} 중 현재 검색어와 일치하는 자료가 ${coverage.matched}건 있습니다.`:
            `현재 ${scope} ${coverage.total}건을 검색할 수 있습니다.`}
        </p>
      </div>
    </div>
    {hasTerm&&coverage.matched>0&&<ul className="search-coverage-types" aria-label="자료 유형별 검색어 일치 건수">
      {coverage.types.filter(type=>type.count>0).map(type=><li key={type.kind}>{categories[type.kind]} {type.count}건</li>)}
    </ul>}
    {choices.length>0?<div className="search-relaxations">
      <h4>조건을 하나만 변경해 보세요</h4>
      <p>현재 검색어와 나머지 조건을 유지했을 때 검색되는 실제 자료 수입니다.</p>
      <div className="search-relax-options">
        {choices.map(choice=><button type="button" key={choice.field} data-filter={choice.field}
          data-count={choice.count} onClick={()=>update(choice.field,choice.value)}>
          <span>{choice.label}</span><strong>{choice.count}건</strong><ChevronRight size={16} aria-hidden="true"/>
        </button>)}
      </div>
    </div>:<p className="search-empty-note">
      {company?'기업분석에서 등록된 기업을 선택해 매출액과 영업이익을 비교할 수 있습니다. 신청 요건은 공고 원문에서 확인하세요.':
        missing?'검색어의 띄어쓰기나 관심 분야를 확인하고 다른 검색어로 찾아보세요.':
        '한 가지 조건만 변경해도 결과가 없는 상태입니다. 검색 조건이나 검색어를 다시 확인해 보세요.'}
    </p>}
    <div className="search-empty-actions">
      {company&&<a className="btn" href={webPath(paths.company)}>기업분석으로 이동 <ChevronRight size={16} aria-hidden="true"/></a>}
      <button className="btn" type="button" onClick={onReset}>{hasTerm?'검색어·조건 초기화':'검색 조건 초기화'}</button>
      {context.page!=='search'&&<a className="btn" href={webPath(paths.search)}>통합 검색으로 이동</a>}
    </div>
    {suggestions.length>0&&<nav className="search-portals" aria-label="다른 사이트에서 찾아보기">
      <h4>다른 사이트에서 찾아보기</h4>
      <p>각 사이트 첫 화면을 새 탭에서 엽니다. 검색어와 맞춤 정보는 전달하지 않습니다.</p>
      <div>{suggestions.map(({href,label})=><a key={href} href={href} target="_blank"
        rel="noopener noreferrer" referrerPolicy="no-referrer">
        {label} <ExternalLink size={14} aria-hidden="true"/>
      </a>)}</div>
    </nav>}
  </section>
}
