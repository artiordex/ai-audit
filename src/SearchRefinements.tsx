import { type CollectionFilters } from './useDiscoveryState'
import { regionModes, searchOrderOptions, searchRegions, sourceOptions, sourceStatusOptions } from './searchFilters'
import { Select } from './ui'
import './search-refinements.css'

type ChangeFilter = <K extends keyof CollectionFilters>(field:K,value:CollectionFilters[K])=>void

export function SearchRefinements({filters,update,agencies,regionCounts,showSource}:{
  filters:CollectionFilters;update:ChangeFilter;agencies:Record<string,string>;
  showSource:boolean
  regionCounts?:{condition:number;mention:number}
}) {
  const {kind,region,regionMode,order,agency,source,sourceStatus}=filters
  return <div className="search-refinements" role="group" aria-label="상세 검색 조건">
    <div className="search-refinement-grid">
      {showSource&&<div className="search-refinement search-source-filter">
        <span>원문 출처</span>
        <Select label="원문 출처" value={source} options={sourceOptions} onChange={value=>update('source',value)}/>
      </div>}
      {kind!=='law'&&<div className="search-refinement">
        <span>지역</span>
        <Select label="지역 선택" value={region} options={searchRegions} onChange={value=>update('region',value)}/>
      </div>}
      {kind!=='law'&&region!=='all'&&<div className="search-refinement">
        <span>지역 검색 기준</span>
        <Select label="지역 검색 기준" value={regionMode} options={regionModes} onChange={value=>update('regionMode',value)}/>
      </div>}
      <div className="search-refinement">
        <span>주관기관</span>
        <Select label="주관기관" value={Object.hasOwn(agencies,agency)?agency:'all'} options={agencies} onChange={value=>update('agency',value)}/>
      </div>
      <div className="search-refinement">
        <span>정렬</span>
        <Select label="정렬" value={order} options={searchOrderOptions(kind)} onChange={value=>update('order',value)}/>
      </div>
      <div className="search-refinement">
        <span>원문 확인 상태</span>
        <Select label="원문 확인 상태" value={sourceStatus} options={sourceStatusOptions} onChange={value=>update('sourceStatus',value)}/>
      </div>
    </div>
    {regionCounts&&<p className="search-region-counts" role="status">
      선택한 지역 조건이 명시된 자료 {regionCounts.condition}건
      {regionMode==='mention'&&<> · 관련 지역이 언급된 자료 {regionCounts.mention}건</>}
    </p>}
    <p className="search-scope">
      {kind==='law'||kind==='all'&&source==='law'?'법령명과 기관, 시행·공포 정보 및 등록된 조문 해설을 검색합니다.':
        '사업명·주관기관·지원 내용과 등록된 대상 조건을 검색합니다.'}
      {kind==='all'&&source==='all'&&region==='all'&&filters.sub==='all'&&' 법령 정보도 함께 검색됩니다.'}
      {source!=='all'&&source!=='law'&&' 원문 출처는 자료를 게시한 사이트입니다. 신청 접수처는 각 공고에서 확인하세요.'}
      {kind==='all'&&filters.sub!=='all'&&' 모집 상태 조건은 지원사업에 적용됩니다.'}
      {(filters.sub==='open'||filters.sub==='soon')&&' 마감 당일에는 공고 원문의 정확한 접수 시각을 확인하세요.'}
      {kind==='benefit'&&filters.sub==='available'&&' 안내된 이용 기간과 원문 확인일을 기준으로 찾았습니다. 실제 이용 가능 여부는 기관에 확인하세요.'}
      {kind==='benefit'&&filters.sub==='standing'&&' 세부 이용 일정은 운영기관에서 확인해야 하는 제도입니다.'}
      {kind==='policy'&&filters.sub==='changed'&&' 등록된 판본이 변경된 정책 자료입니다. 실제 변경 내용은 공식 안내에서 확인하세요.'}
      {sourceStatus==='fresh'&&' 원문 확인 후 30일 이내 자료입니다. 현재 내용과 적용 여부는 기관에서 확인하세요.'}
      {sourceStatus==='stale'&&' 원문 확인 후 30일을 넘긴 자료입니다.'}
      {sourceStatus==='unverified'&&' 출처의 공개일 또는 확인일을 다시 확인해야 합니다.'}
      {filters.sub==='review'&&' 원문 확인 후 30일을 넘긴 자료입니다. 현재 모집 여부를 재확인해야 합니다.'}
      {filters.sub==='unverified'&&' 출처의 공개일 또는 확인일이 미확인 상태인 자료입니다.'}
      {region!=='all'&&' 지역 언급은 행사 장소나 기관과의 관련성일 수 있습니다.'}
      {kind==='all'&&region!=='all'&&' 법령은 지역 필터 대상에서 제외됩니다.'}
    </p>
  </div>
}
