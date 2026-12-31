import { dateToday, fmt, tagMatch, tags } from './logic.ts'
import { withdrawalLabel } from './noticeLabels.ts'
import { noticePeriodState, noticeSourceReview, validCalendarDate } from './sourceDates.ts'
import { individualOnlyTarget, individualProgramPurpose, personalAudience } from './recommendationTarget.ts'
import type { Service, Tag } from './model.ts'

export const regions = {
  unknown:'미확인', 서울:'서울', 경기:'경기', 인천:'인천', 강원:'강원', 부산:'부산', 울산:'울산',
  경남:'경남', 경북:'경북', 대구:'대구', 대전:'대전', 충남:'충남', 충북:'충북', 세종:'세종',
  광주:'광주', 전남:'전남', 전북:'전북', 제주:'제주',
}
export const sectors = {unknown:'미확인', digital:'정보통신', industry:'제조', trade:'도소매', other:'기타'}
export const sizes = {unknown:'미확인', planned:'예비창업', small:'중소기업', other:'그 외 기업'}
export const companies = {early:'새봄테크', growth:'이음제조', team:'온길 창업팀'}
export type Company = keyof typeof companies
export const audiences = {
  youth:'청년·대학생', founder:'예비창업자', startup:'초기창업기업',
  sme:'중소기업', micro:'소상공인', individual:'일반 개인',
} as const
export type Audience = keyof typeof audiences
export const purposes = {
  startup:'창업 준비',funds:'자금·투자',tech:'기술개발',space:'공간·장비',global:'해외 진출',
  mentoring:'교육·멘토링',compliance:'법·제도',employment:'취업·훈련',living:'주거·생활',
} as const
export type Purpose = keyof typeof purposes
export type Profile = {
  region: keyof typeof regions
  sector: keyof typeof sectors
  size: keyof typeof sizes
  founded: string
  services: string[]
  preferences?: {audience:Audience; interests:Purpose[]}
}
export const presets: Record<Company,Profile> = {
  early: {region:'서울', sector:'digital', size:'small', founded:'2025-03-20', services:['SVC-001','SVC-003','SVC-005']},
  growth: {region:'부산', sector:'industry', size:'small', founded:'2018-06-01', services:['SVC-002','SVC-004']},
  team: {region:'강원', sector:'unknown', size:'planned', founded:'', services:[]},
}

function validPreferences(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).length !== 2 || !Object.hasOwn(value,'audience') || !Object.hasOwn(value,'interests')) return false
  const {audience,interests} = value as Record<string,unknown>
  return typeof audience === 'string' && Object.hasOwn(audiences,audience) &&
    Array.isArray(interests) && interests.length <= Object.keys(purposes).length &&
    Array.from(interests).every(item=>typeof item === 'string' && Object.hasOwn(purposes,item)) &&
    new Set(interests).size === interests.length
}

export function isProfile(p: Profile): boolean {
  return !!p && Object.keys(p).length === (Object.hasOwn(p,'preferences') ? 6 : 5) &&
    ['region','sector','size','founded','services'].every(k=>Object.hasOwn(p,k)) &&
    (!Object.hasOwn(p,'preferences') || validPreferences(p.preferences)) &&
    typeof p.region === 'string' && Object.hasOwn(regions,p.region) &&
    typeof p.sector === 'string' && Object.hasOwn(sectors,p.sector) &&
    typeof p.size === 'string' && Object.hasOwn(sizes,p.size) &&
    typeof p.founded === 'string' && (p.founded === '' || (p.size !== 'planned' &&
      /^\d{4}-\d\d-\d\d$/.test(p.founded) && p.founded >= '1800-01-01' && p.founded <= dateToday() &&
      Number.isFinite(Date.parse(p.founded)) && new Date(p.founded).toISOString().slice(0,10) === p.founded)) &&
    Array.isArray(p.services) && p.services.length <= 500 &&
    p.services.every(s=>typeof s === 'string' && /^SVC-\d{3,8}$/.test(s)) &&
    new Set(p.services).size === p.services.length
}

export interface Notice {
  status?: 'active' | 'cancelled'
  local?: import("./plans/import.ts").Imported
  id: string
  kind: 'support' | 'policy' | 'benefit'
  title: string
  agency: string
  summary: string
  published: string
  source?: { bizinfo: string; checked: string } | { url:string; label:string; checked:string }
  guide?: {
    target:string
    method:string
    purposes:Purpose[]
    keywords:string[]
    details:[string,string][]
  }
  period?: string
  start?: string
  end?: string
  benefit: string
  // Unknown requirements remain visible, even when all structured filters match.
  rules: {
    region?: Exclude<Profile['region'],'unknown'>
    sector?: Exclude<Profile['sector'],'unknown'>
    size?: 'small' | 'planned' | 'operating'
    since?: string // inclusive earliest founding date
    asOf?: string
    service?: Tag
    verify?: string[]
  }
  checklist: string[]
  version: number
  previous?: Notice
}

export type Verdict = 'match' | 'unknown' | 'miss'
export interface Reason { label: string; detail: string; verdict: Verdict }

export function age(founded:string, on:string) {
  if (!founded || founded > on) return null
  return Number(on.slice(0,4)) - Number(founded.slice(0,4)) - Number(on.slice(5) < founded.slice(5))
}

export { personalAudience }

// A person can read a household or employment guide while their current
// storage space belongs to a company. Keep that distinction in the reader.
export function individualGuide(n?:Notice) {
  return n?.kind==='benefit'&&!!n.guide?.purposes.some(individualProgramPurpose)&&
    Object.keys(n.rules).every(key=>key==='verify')&&individualOnlyTarget(n.guide.target,n)
}

export function screen(n:Notice, profile:Profile, services:Service[], today = dateToday()) {
  const audience=profile.preferences?.audience
  // A personal region is not a registered business address.
  const p:Profile=personalAudience(audience)?{...profile,region:'unknown',sector:'unknown',size:'unknown',founded:'',services:[]}:
    audience==='founder'?{...profile,size:'planned',founded:'',services:[]}:profile
  const r = n.rules
  const reasons: Reason[] = []
  function add(label:string, detail:string, ok:boolean | undefined) {
    reasons.push({label,detail,verdict:ok === undefined ? 'unknown' : ok ? 'match' : 'miss'})
  }
  if (r.region) add('소재지', r.region+' 소재 · '+regions[p.region],p.region === 'unknown' ? undefined : r.region === p.region)
  if (r.sector) add('업종', sectors[r.sector]+' 대상 · '+sectors[p.sector],p.sector === 'unknown' ? undefined : r.sector === p.sector)
  if (r.size) {
    const target = r.size === 'operating' ? '기창업' : sizes[r.size]
    add('기업 유형',target+' 대상 · '+sizes[p.size], p.size === 'unknown' ? undefined :
      r.size === 'operating' ? p.size !== 'planned' : r.size === p.size)
  }
  const singleBound=r.since===undefined?r.asOf:r.asOf===undefined?r.since:undefined
  if (validCalendarDate(r.since)&&validCalendarDate(r.asOf)&&r.since<=r.asOf) {
    const actual = p.founded ? fmt(p.founded) : p.size === 'planned' ? '예비창업' : '창업일 미확인'
    add('창업일',fmt(r.since)+' ~ '+fmt(r.asOf)+' · '+actual, p.size === 'planned' ? false :
      !validCalendarDate(p.founded) ? undefined : p.founded >= r.since && p.founded <= r.asOf)
  } else if (validCalendarDate(singleBound)) {
    // A lone bound can rule out a known date, but cannot establish a match.
    const known=p.size!=='planned'&&validCalendarDate(p.founded)
    const bound=fmt(singleBound)+(r.since?' 이후(포함)':' 이전(포함)')
    const outside=known&&(r.since?p.founded<singleBound:p.founded>singleBound)
    const actual=known?'설정 창업일 '+fmt(p.founded):'창업일 미확인'
    add('창업일','공개 기준 '+bound+' · '+actual+(outside?' · 기준 범위 밖':' · 전체 범위 확인 필요'),outside?false:undefined)
  } else if (r.since!==undefined||r.asOf!==undefined) add('창업일','공개 창업일 기준의 범위를 확인하세요.',undefined)
  if (r.service) {
    const selected = services.filter(s=>p.services.includes(s.id))
    const hits = selected.filter(s=>tagMatch(s,r.service!))
    add('서비스',tags[r.service]+' · '+(selected.length ? hits.length+'개 일치' : '선택 필요'),selected.length ? !!hits.length : undefined)
  }
  for (const item of r.verify ?? []) add('추가 확인',item,undefined)
  const verdict:Verdict = reasons.some(x=>x.verdict==='miss') ? 'miss' :
    !reasons.length || reasons.some(x=>x.verdict==='unknown') ? 'unknown' : 'match'
  const period=noticePeriodState(n,today)
  const timing=period.state==='cancelled'||period.state==='past'?'closed':period.state==='upcoming'?'soon':period.state
  return {reasons,verdict,timing,days:period.days,sourceReview:n.source?noticeSourceReview(n,today):undefined}
}

export function noticeChanges(n:Notice) {
  const before = n.previous
  if (!before||before.id!==n.id||before.kind!==n.kind||before.version>=n.version) return []
  const state=(item:Notice)=>item.status==='cancelled'?withdrawalLabel(item):item.kind==='support'?'공고 게시':'안내 게시'
  const rules = ({rules:r}:Notice) => [
    r.region, r.sector && sectors[r.sector], r.size && (r.size === 'operating' ? '기창업' : sizes[r.size]),
    r.since && fmt(r.since)+'부터', r.asOf && fmt(r.asOf)+'까지', r.service && tags[r.service],
    ...r.verify ?? [],
  ].filter(Boolean).join(' · ') || '미확인'
  const period=(item:Notice)=>item.period??(item.start&&item.end?'날짜 기준':
    item.kind==='policy'?'개별 공고에서 확인':item.kind==='benefit'?'이용기관에 확인':'미지정')
  const ordered=(values:string[])=>values.join('\n')||'—'
  const unordered=(values:string[]|undefined)=>[...new Set(values??[])].sort().join(' · ')||'미지정'
  const guidePurposes=(item:Notice)=>unordered(item.guide?.purposes.map(purpose=>purposes[purpose]))
  const oldDetails=new Map(before.guide?.details??[]), newDetails=new Map(n.guide?.details??[])
  const detailNames=[...new Set([...oldDetails.keys(),...newDetails.keys()])]
  const commonDetailOrder=(details:Map<string,string>,other:Map<string,string>)=>
    ordered([...details.keys()].filter(key=>other.has(key)))
  const commonChecklist=(item:Notice,other:Notice)=>ordered(item.checklist.filter(task=>other.checklist.includes(task)))
  return [
    {label:n.kind==='support'?'모집 상태':'안내 상태',before:state(before),after:state(n)},
    {label:'제목',before:before.title,after:n.title},
    {label:'주관기관',before:before.agency,after:n.agency},
    {label:'등록 요약',before:before.summary,after:n.summary},
    {label:n.kind==='benefit'?'이용 시작':'접수 시작',before:fmt(before.start ?? '')||'미지정',after:fmt(n.start ?? '')||'미지정'},
    {label:n.kind==='benefit'?'이용 종료':'접수 마감',before:fmt(before.end ?? '')||'미지정',after:fmt(n.end ?? '')||'미지정'},
    {label:'기간 안내',before:period(before),after:period(n)},
    {label:'대상 조건',before:rules(before),after:rules(n)},
    {label:'대상 안내',before:before.guide?.target??'미지정',after:n.guide?.target??'미지정'},
    {label:'이용·확인 방법',before:before.guide?.method??'미지정',after:n.guide?.method??'미지정'},
    {label:'지원 목적',before:guidePurposes(before),after:guidePurposes(n)},
    {label:'검색어',before:unordered(before.guide?.keywords),after:unordered(n.guide?.keywords)},
    ...detailNames.map(name=>({label:'세부 안내 · '+name,before:oldDetails.get(name)??'—',after:newDetails.get(name)??'—'})),
    {label:'세부 안내 순서',before:commonDetailOrder(oldDetails,newDetails),after:commonDetailOrder(newDetails,oldDetails)},
    {label:n.kind==='policy'?'주요 내용':'지원 내용',before:before.benefit,after:n.benefit},
    {label:'준비 항목',before:before.checklist.filter(c=>!n.checklist.includes(c)).join(', ') || '—',
      after:n.checklist.filter(c=>!before.checklist.includes(c)).join(', ') || '—'},
    {label:'준비 항목 순서',before:commonChecklist(before,n),after:commonChecklist(n,before)},
  ].filter(change=>change.before !== change.after)
}

export const applicationStages = {
  watch:'검토 중', preparing:'신청 준비 중', applied:'신청함', awarded:'선정 후 관리', declined:'미선정', done:'관리 종료',
}
export const awardKeys = ['agreement','spending','settlement'] as const
export const awardLabels = {agreement:'협약·보고', spending:'비용 집행', settlement:'정산·결과 보고'} as const
type AwardDue = Partial<Record<typeof awardKeys[number],string>>
export const documentLabels={form:'신청서',plan:'사업계획서',business:'사업자등록증',certificate:'기업 확인서',
  tax:'납세증명서',consent:'동의서',budget:'견적서·산출 근거',other:'기타 증빙'}
export type DocumentList=Partial<Record<keyof typeof documentLabels,'missing'|'ready'>>
export type Application = { stage:keyof typeof applicationStages; next:string; due?:AwardDue; documents?:DocumentList }
export function validDocuments(value:unknown):value is DocumentList{
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,state])=>
    Object.hasOwn(documentLabels,key)&&(state==='missing'||state==='ready'))
}
export function missingDocuments(app?:Application){
  return (Object.keys(documentLabels) as (keyof DocumentList)[]).filter(k=>app?.documents?.[k]==='missing').map(k=>documentLabels[k])
}
export const postAward = ['협약의 수행 범위와 보고 일정 확인','비용 집행 조건과 증빙 보관 기간 확인','결과 보고와 정산·후속 의무 확인']
export const applicationKey = (company: Company, n:Notice)=>[company,n.id,n.version].join(':')
export const activeApplication = (stage:Application['stage'])=>stage!=='declined' && stage!=='done'
export { validCalendarDate }

function readAwardDue(input:unknown): AwardDue|undefined {
  if (!input || typeof input!=='object' || Array.isArray(input)) return undefined
  const raw:Record<string,unknown> = Object.fromEntries(Object.entries(input))
  const dates:AwardDue = {}
  for (const key of awardKeys) {
    const value = raw[key]
    if (validCalendarDate(value)) dates[key] = value
  }
  return dates
}

export function readApplications(input:unknown) {
  const out:Record<string,Application> = {}
  if (!input || typeof input!=='object' || Array.isArray(input)) return out
  for (const [id,value] of Object.entries(input).slice(0,500)) {
    if (!/^(early|growth|team):[a-z-]{1,40}:\d{1,4}$/.test(id) || !value ||
      typeof value.stage!=='string' || !Object.hasOwn(applicationStages,value.stage)) continue
    const next = validCalendarDate(value.next) ? value.next : ''
    const due = readAwardDue(value.due)
    const documents=validDocuments(value.documents)?{...value.documents}:undefined
    out[id]={stage:value.stage,next,...(due===undefined?{}:{due}),...(documents?{documents}:{})}
  }
  return out
}
