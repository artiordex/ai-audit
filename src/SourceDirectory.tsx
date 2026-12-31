import { useMemo } from 'react'
import { ArrowRight, ChevronRight, FileText, Info } from 'lucide-react'
import { categories } from './discovery'
import { disclosureSummary } from './disclosureSummary'
import { paths, webPath, type Item } from './library'
import { fmt, keys } from './logic'
import { SOURCE_REVIEW_DAYS } from './sourceDates'
import { sourceSummary } from './sourceDirectory.ts'
import { receivers } from './sourceRegistry'
import './source-directory.css'

const dart=disclosureSummary()
const count=(value:number)=>value.toLocaleString('ko-KR')

function CheckedDate({value}:{value?:string}) {
  return value?<time dateTime={value}>{fmt(value)}</time>:<>미확인</>
}

export function SourceDirectory({items,today}:{items:Item[];today:string}) {
  const sources=useMemo(()=>sourceSummary(items,today),[items,today])
  const total=sources.reduce((sum,row)=>sum+row.total,0)
  return <article className="source-directory">
    <header className="sd-heading">
      <div>
        <h1>자료 출처</h1>
        {total>0&&<p>통합 검색에서 <strong>출처 {count(sources.length)}곳</strong>의 공개 자료 <strong>{count(total)}건</strong>을 살펴보세요.</p>}
      </div>
      <a href={webPath(paths.search)}>전체 자료 검색 <ArrowRight size={17} aria-hidden="true"/></a>
    </header>

    {sources.length>0?<section aria-label="통합 검색 자료">
      <div className="sd-list"><table aria-label="출처별 공개 자료" aria-describedby="sd-check-note">
        <thead><tr>
          <th scope="col">출처</th><th scope="col">자료 유형</th>
          <th scope="col">최근 원문 확인일</th><th scope="col">검색 결과</th>
        </tr></thead>
        <tbody>{sources.map(row=><tr key={row.key}>
          <th scope="row">{row.name}<small>{row.host}</small></th>
          <td><div className="sd-types">
            {keys(categories).map(kind=>row.byKind[kind]?
              <span key={kind} data-kind={kind}>{categories[kind]} {count(row.byKind[kind])}건</span>:null)}
          </div></td>
          <td className="sd-check">
            <span aria-hidden="true">최근 원문 확인일 </span><CheckedDate value={row.latestChecked}/>
            {row.needsReview>0&&<small>원문 재확인 필요 {count(row.needsReview)}건</small>}
          </td>
          <td><a href={webPath(paths.search)+'?source='+row.key} aria-label={row.name+' 자료 '+count(row.total)+'건 보기'}>
            {count(row.total)}건 보기 <ChevronRight size={16} aria-hidden="true"/>
          </a></td>
        </tr>)}</tbody>
      </table></div>
      <div className="sd-note">
        <Info size={17} aria-hidden="true"/>
        <p id="sd-check-note">출처별로 원문을 가장 최근에 확인한 날짜를 표시합니다. 개별 자료의 확인일과 수집일은 다를 수 있습니다.
          {sources.some(row=>row.needsReview>0)&&<> 확인 후 {SOURCE_REVIEW_DAYS}일을 넘겼거나 날짜가 불분명한 자료는 원문 재확인이 필요합니다.</>}
        </p>
      </div>
    </section>:<p>현재 통합 검색에 등록된 공개 자료가 없습니다.</p>}

    <section className="sd-dart" aria-labelledby="sd-dart-title">
      <div>
        <h2 id="sd-dart-title"><FileText size={20} aria-hidden="true"/>기업분석 · 금융감독원 전자공시시스템 DART</h2>
        <p className="sd-reports">
          <strong>{count(dart.companies)}개사 · 사업보고서 {count(dart.reports)}건</strong>
          <span>연결·별도 요약재무정보 {count(dart.statements)}건</span>
          <span>원문 확인일 <CheckedDate value={dart.checked}/></span>
        </p>
        <p>공시는 통합 검색과 별도로 집계하며 가상 연습 자료는 제외합니다.
          기업분석에서 기업과 결산 연월을 선택하면 ‘분석 근거’에서 사업보고서 원문을 열 수 있습니다.</p>
      </div>
      <a href={webPath(paths.company)}>기업분석 보기 <ArrowRight size={17} aria-hidden="true"/></a>
    </section>

    <details className="sd-scope">
      <summary>자료 검토와 수집 범위</summary>
      <p>공개 자료 중 공고·제도·정책은 현재 등록한 판본만 집계하고, 법령·규정은 검토한 판본별로 셉니다.
        각 자료의 상세 화면에서 원문을 열어 신청 조건과 마감 시각, 법령의 시행일과 적용 범위를 확인하세요.</p>
      <h2>Kpick에서 자료를 받을 수 있는 출처 {receivers.length}곳</h2>
      <p>자동 수집 일정과 실제 수집 여부는 확인되지 않았습니다.</p>
      <dl>{receivers.map(row=><div key={row.host}><dt>{row.name}</dt><dd>{row.use}</dd></div>)}</dl>
      <p>DART 공시는 검토한 자료를 수동으로 등록하며 자동으로 반영되지 않습니다.</p>
      <p>화면 하단의 ‘공식 사이트 모음’은 직접 찾아볼 수 있는 바로가기입니다. 링크 수는 수록 건수에 포함하지 않습니다.</p>
    </details>
  </article>
}
