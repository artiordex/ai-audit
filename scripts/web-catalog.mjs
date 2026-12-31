import { library, paths, publicItem, sectionHelp } from '../src/library.ts'
import { createHash } from 'node:crypto'
import { validateProgramArchive } from './kpick-programs.mjs'
import { lawLedger, validatePublicLawEditions } from './web-law-audit.mjs'
import archive from '../data/kpick-programs.json' with {type:'json'}
import { categories, describe } from '../src/discovery.ts'
import { canonicalNoticeFamily, noticeSource, noticeEditionChain, sameEarlierNoticeEdition,
  programEditions, programPublications, chapters, noticePeriod } from '../src/notices.ts'
import { curatedPublications } from '../src/curated-notices.ts'
import { dateToday } from '../src/logic.ts'
import { withdrawalMessage } from '../src/noticeLabels.ts'
import {checkedDate,currentProgramCandidate,sourceReview,validCalendarDate} from '../src/sourceDates.ts'
import editions from '../data/official.json' with {type:'json'}
import disclosures from '../data/dart-annual.json' with {type:'json'}
import { parsePublicDisclosures } from '../src/disclosures.ts'
import { sourceKey } from '../src/sourceDirectory.ts'

const titles = {home:'정부 지원사업과 정책 찾기',...categories,mentor:'AI 멘토',saved:'내 보관함',search:'통합 검색',mypage:'마이페이지',alerts:'알림센터',plans:'사업계획서',company:'기업분석',sources:'자료 출처'}
const descriptions = {
  home:'취업·주거·창업에 필요한 지원사업, 지원제도, 정책과 법령을 살펴보고 신청 준비와 선정 후 일정을 관리하세요.',
  ...sectionHelp,
  mentor:'취업, 주거, 창업 지원과 정책, 법령에 관한 질문을 브라우저에서 분류해 공개 자료를 안내합니다.',
  saved:'브라우저에 보관한 관심 자료와 신청 기록을 확인하세요.',
  mypage:'맞춤 지원 조건과 추천 자료, 신청 현황과 다음 일정을 확인하세요.',
  alerts:'회원의 맞춤 소식과 보관한 공고 변경, 다가오는 일정을 확인하세요.',
  plans:'회원 전용 사업계획서 초안을 공고와 판본별로 작성하고 검토하세요.',
  company:'DART에 공시된 연간 매출과 영업이익 추이를 비교하고 지원사업 신청 전 확인할 재무 항목을 살펴보세요.',
  sources:'공개 자료의 출처별 수록 범위와 원문 확인일을 살펴보고 원하는 출처의 자료를 모아 보세요.',
  search:'필요한 자료를 검색하고 지원 목적과 유형으로 결과를 좁혀 보세요.',
}
const normalizedArchive=validateProgramArchive(archive)
const versions=programEditions(normalizedArchive)
const publications=programPublications(versions)
const legacyItems=library({revision:1,editions},false).filter(publicItem)
export const items=[
  ...publications.map(n=>({id:n.id,kind:n.kind,title:n.title,agency:n.agency,href:paths[n.kind]+'/'+n.id,n})),
  ...legacyItems.filter(item=>item.kind==='law'),
].filter(publicItem)
export const catalog=items.map(item=>{
  const law=item.kind==='law'
  const source=law?{url:item.edition.record.url,checked:checkedDate(item.edition.record.checked_at),label:'국가법령정보센터'}:noticeSource(item.n)
  return {
    href:item.href,title:item.title,category:categories[item.kind],agency:item.agency,
    description:law?item.edition.pack.summary:item.n.status==='cancelled'?withdrawalMessage(item.n):item.n.summary,
    period:law?item.edition.record.effective+' 시행':noticePeriod(item.n),source,
    end:law?undefined:item.n.end,
  }
})

export const pages=[
  ...Object.keys(paths).map(k=>({
    href:paths[k],title:titles[k],description:descriptions[k],noindex:['saved','search','mentor','mypage','plans','alerts','company'].includes(k),
    links:items.filter(i=>i.kind===k||k==='home'||k==='search').filter(i=>i.kind==='law'||i.n.status!=='cancelled'),
  })),
  ...catalog,
]

// Include older reviewed editions used when opening an existing application.
// This digest contains no browser state or account records.
export function catalogVersion(){
  const hash=createHash('sha256')
  // Keep the published v2 catalog digest compatible with the original input
  // representation. The per-edition ledger below uses normalized public facts.
  for(const item of legacyItems){
    hash.update(JSON.stringify(item)).update('\0')
    if(item.kind!=='law')hash.update(JSON.stringify(chapters(item.n))).update('\0')
  }
  for(const edition of archive)hash.update(JSON.stringify(edition)).update('\0')
  hash.update('DART\0').update(JSON.stringify(disclosures)).update('\0')
  return hash.digest('base64url')
}

function canonicalValue(value){
  if(Array.isArray(value))return value.map(canonicalValue)
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalValue(value[key])]))
  return value
}

function programDigest(notice,family){
  const {target,method,purposes,keywords}=describe(notice)
  const facts={
    id:notice.id,version:notice.version,kind:notice.kind,source:family,published:notice.published,
    title:notice.title,agency:notice.agency,summary:notice.summary,benefit:notice.benefit,
    start:notice.start,end:notice.end,period:notice.period,status:notice.status??'active',
    rules:notice.rules,checklist:notice.checklist,target,method,purposes,keywords,chapters:chapters(notice),
  }
  // Object key order is immaterial. Checklist and guidance array order stays
  // significant because existing records refer to those exact editions/indices.
  return createHash('sha256').update(JSON.stringify(canonicalValue(facts))).digest('base64url')
}

function ledgerForVersions(current,index,today){
  if(!validCalendarDate(today))throw Error('공고 판본 기준일 확인 필요')
  const rows=[],ids=new Set(),origins=new Set()
  for(const notice of current){
    if(ids.has(notice.id))throw Error('공고 공개 경로 중복 확인 필요')
    ids.add(notice.id)
    const family=canonicalNoticeFamily(notice)
    if(!family||!/^[a-z-]{1,40}$/.test(notice.id))throw Error('공고 공개 출처 확인 필요')
    if(family.startsWith('bizinfo:')){
      if(origins.has(family))throw Error('공고 원천 식별자 중복 확인 필요')
      origins.add(family)
    }
    const records=index.get(notice.id)??noticeEditionChain(notice)
    let previous
    let previousDated
    for(const version of [...records].sort((a,b)=>a.version-b.version)){
      const checked=checkedDate(version.source?.checked)
      if(version.id!==notice.id||version.kind!==notice.kind||canonicalNoticeFamily(version)!==family||
        version.local!==undefined||!Number.isInteger(version.version)||version.version<1||version.version>9999||
        !checked||checked>today||!['active','cancelled'].includes(version.status??'active')||
        !(version.kind==='benefit'&&version.published===''||validCalendarDate(version.published)&&version.published<=checked)||
        previous&&(!sameEarlierNoticeEdition(version,previous)||version.version<=previous.version)||
        previousDated&&version.published&&version.published<previousDated.published)
        throw Error('공고 공개 판본·확인일 검토 필요')
      rows.push([notice.id,version.version,programDigest(version,family),checked])
      previous=version
      if(version.published)previousDated=version
    }
  }
  return rows.sort((a,b)=>a[0]===b[0]?a[1]-b[1]:a[0]<b[0]?-1:1)
}

// A fresh process builds this from the validated public data, never from
// account records or a previous web release. Only hashes and public edition
// keys/dates are included in the internal release continuity manifest.
export function programLedger(){return ledgerForVersions(publications,versions,dateToday())}

export const publishedLawLedger=()=>lawLedger(editions)

// Validate the chain as a whole, then retain every revision, including the
// rows superseded by later filings. One receipt may include both CFS and OFS.
export function buildDisclosureLedger(value,{today=dateToday()}={}){
  parsePublicDisclosures(value,today)
  const digest=fields=>createHash('sha256').update(JSON.stringify(fields)).digest('base64url')
  return value.records.map(row=>[
    digest(['dart-edition-v1',row.receipt,row.scope]),
    digest(['dart-facts-v1',canonicalValue(row)]),
    value.checked,
  ]).sort(([a],[b])=>a<b?-1:a>b?1:0)
}

export const publishedDisclosureLedger=()=>buildDisclosureLedger(disclosures)

export function buildProgramLedger(value,{today=dateToday(),curated=curatedPublications}={}){
  const normalized=validateProgramArchive(value,{today,curated})
  const index=programEditions(normalized,curated)
  return ledgerForVersions(programPublications(index,curated),index,today)
}

export function audit(today=dateToday()){
  if(!validCalendarDate(today))throw new Error('웹 공개 기준일 확인 필요')
  const lawAudit=validatePublicLawEditions(editions,{today})
  parsePublicDisclosures(disclosures,today)
  if(items.length!==publications.length+editions.length || new Set(items.map(i=>i.id)).size!==items.length ||
    new Set(pages.map(i=>i.href)).size!==pages.length) throw new Error('공개 자료 누락 또는 주소 중복')
  if(items.some(item=>!sourceKey(item)))throw new Error('공개 자료 출처 분류 확인 필요')
  for(const page of catalog){
    if(!/^\/[a-z]+\/[a-z0-9-]+$/.test(page.href)||!page.title||!page.description||
       !page.source||sourceReview(page.source.checked,today).status==='unverified') throw new Error('공개 출처 및 확인일 검토 필요')
  }
  for(const n of publications){
    if(chapters(n).length===0||!n.checklist.length||n.kind==='support'&&(!validCalendarDate(n.start)||!validCalendarDate(n.end)||n.end<n.start))
      throw new Error('신청 정보 검토 필요')
  }
  const checked=catalog.map(p=>p.source.checked).sort()
  return {
    builtOn:today,checkedFrom:checked[0],checkedThrough:checked.at(-1),lawAudit,
    counts:Object.fromEntries(Object.keys(categories).map(k=>[k,items.filter(i=>i.kind===k).length])),
    open:publications.filter(n=>n.kind==='support'&&currentProgramCandidate(n,today)).length,
    expired:catalog.filter(i=>i.end&&i.end<today).map(i=>i.href),
    review:catalog.filter(i=>sourceReview(i.source.checked,today).status==='stale').map(i=>i.href),
    pages:pages.length,
  }
}
