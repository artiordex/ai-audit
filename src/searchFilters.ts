import { regions, validCalendarDate, type Notice } from './company.ts'
import { describe, type Category } from './discovery.ts'
import type { Item } from './library.ts'
import { daysLeft } from './logic.ts'
import { noticePeriodState, noticeSourceReview, sourceReview, type SourceReview } from './sourceDates.ts'
import { sourceNames, type SourceKey } from './sourceRegistry.ts'
import { registeredLaw } from './companyImpact.ts'
import { lawEditionStatus } from './lawImpact.ts'
import type { Edition } from './catalog.ts'

export type SearchRegion = Exclude<keyof typeof regions,'unknown'>|'all'
const {unknown:unknownRegion,...knownRegions} = regions
export const searchRegions = {all:'모든 지역',...knownRegions} satisfies Record<SearchRegion,string>
export const regionModes = {mention:'지역 언급 포함',condition:'명시된 지역 조건만'} as const
export type RegionMode = keyof typeof regionModes
export const searchOrders = {
  default:'기본 정렬',recent:'최신 게시순',deadline:'접수·이용 종료 가까운 순',title:'이름순',
} as const
export type SearchOrder = keyof typeof searchOrders
export const recruitmentOptions = {
  all:'전체 일정',open:'공고상 모집 중',upcoming:'공고상 모집 예정',soon:'마감 7일 이내',
  past:'종료·취소',cancelled:'모집 취소',undated:'일정 미확인',
  review:'모집 일정 원문 재확인',unverified:'모집 일정 출처 미확인',
} as const
export const benefitOptions={all:'전체 이용 일정',available:'안내상 이용 기간 내',standing:'이용기관 확인',upcoming:'이용 예정',
  past:'이용 기간 종료',cancelled:'제도 안내 철회',undated:'이용 일정 미확인'} as const
export const policyOptions={all:'전체 정책 안내',registered:'등록 정책 안내',changed:'등록판 변경',cancelled:'정책 안내 철회'} as const
export const lawOptions = {all:'전체 판본',packed:'조문 해설 있음',future:'시행 예정',registered:'등록 범위 최신 판본',
  historical:'이전 등록 판본',ambiguous:'판본 관계·출처 확인'} as const
export const sourceStatusOptions={all:'모든 확인 상태',fresh:'최근 30일 이내 확인',stale:'원문 재확인 필요',unverified:'출처 날짜 미확인'} as const
export type SourceStatusFilter=keyof typeof sourceStatusOptions
export type SearchSource=SourceKey|'all'
export const sourceOptions={all:'모든 출처',...sourceNames} as const

export function searchSource(value:unknown):SearchSource {
  return typeof value==='string'&&Object.hasOwn(sourceNames,value)?value as SourceKey:'all'
}

export function sourceFromSearch(query:string):SearchSource {
  const values=new URLSearchParams(query).getAll('source')
  return values.length===1?searchSource(values[0]):'all'
}

export function searchSubOptions(kind:Category|'all') {
  if(kind==='law')return lawOptions
  if(kind==='all'||kind==='support')return recruitmentOptions
  if(kind==='benefit')return benefitOptions
  return policyOptions
}

export function searchOrderOptions(kind:Category|'all') {
  return {...searchOrders,deadline:kind==='support'?'접수 마감 가까운 순':kind==='benefit'?'이용 종료 가까운 순':
    kind==='law'?'시행일 오름차순':kind==='policy'?'게시일 오래된 순':searchOrders.deadline}
}

export function itemSourceReview(item:Item,today:string):SourceReview|undefined {
  return item.kind==='law'?sourceReview(item.edition.record.checked_at,today,item.edition.record.published):
    item.n.source?noticeSourceReview(item.n,today):undefined
}

type Region = Exclude<SearchRegion,'all'>
const regionTerms:Record<Region,string[]> = {
  서울:['서울'],경기:['경기도','경기 지역','경기 소재','경기 창업','경기 기업','경기 북부','경기 남부'],
  인천:['인천'],강원:['강원'],부산:['부산'],울산:['울산'],경남:['경남','경상남도'],
  경북:['경북','경상북도'],대구:['대구'],대전:['대전'],충남:['충남','충청남도'],
  충북:['충북','충청북도'],세종:['세종'],광주:['광주'],전남:['전남','전라남도'],
  전북:['전북','전라북도'],제주:['제주'],
}
const compact = (text:string)=>text.normalize('NFKC').replace(/\s+/g,'').toLowerCase()

export function regionEvidence(n:Notice,region:Region):'condition'|'mention'|'none' {
  if(n.rules.region===region)return 'condition'
  const description=describe(n)
  // Text mentions can refer to an event venue, host agency or relocation option.
  // Only a structured regional rule is evidence of a regional requirement.
  const fields=[n.title,n.agency,n.summary,n.benefit,description.target,description.method,
    ...description.keywords,...(n.rules.verify??[]),...(n.guide?.details.flat()??[])]
    .map(compact)
  const terms=regionTerms[region].map(compact)
  return fields.some(field=>terms.some(term=>field.includes(term)))?'mention':'none'
}

type Recruitment = 'open'|'upcoming'|'past'|'cancelled'|'undated'
export function recruitmentState(n:Notice,today:string):Recruitment|undefined {
  if(n.kind!=='support')return undefined
  const {state}=noticePeriodState(n,today)
  return state==='guide'||state==='benefit'?undefined:state
}

export function recruitmentFilterState(n:Notice,today:string):Recruitment|'review'|'unverified'|undefined {
  const state=recruitmentState(n,today)
  if((state==='open'||state==='upcoming')&&n.source) {
    const review=noticeSourceReview(n,today)
    if(review.status==='stale')return 'review'
    if(review.status==='unverified')return 'unverified'
  }
  return state
}

export function matchesRecruitment(n:Notice,filter:string,today:string) {
  if(filter==='all')return true
  const state=recruitmentFilterState(n,today)
  if(filter==='past')return state==='past'||state==='cancelled'
  if(filter==='soon')return state==='open'&&daysLeft(n.end!,today)<=7
  return state===filter
}

export function benefitScheduleStatus(n:Notice,today:string) {
  const state=noticePeriodState(n,today).state
  if(state==='benefit')return validCalendarDate(n.start)&&validCalendarDate(n.end)?'available':'standing'
  return state
}

export function matchesCollectionSub(item:Item,kind:Category|'all',sub:string,today:string,lawScope:Edition[]) {
  if(sub==='all')return true
  if(item.kind==='law') {
    if(kind==='all')return false
    if(sub==='packed')return !!item.edition.pack
    const status=lawEditionStatus(lawScope,item.edition,today)
    if(sub==='future')return status==='upcoming'
    if(sub==='ambiguous')return status==='ambiguous'||!registeredLaw(item.edition,today)
    if(sub==='registered')return status==='registered'&&registeredLaw(item.edition,today)
    return sub==='historical'&&status==='historical'
  }
  if(item.kind==='support')return matchesRecruitment(item.n,sub,today)
  if(kind==='all')return false
  if(item.kind==='benefit') {
    const state=benefitScheduleStatus(item.n,today)
    if((sub==='available'||sub==='upcoming')&&item.n.source&&noticeSourceReview(item.n,today).status!=='fresh')return false
    return state===sub
  }
  const withdrawn=noticePeriodState(item.n,today).state==='cancelled'
  return sub==='cancelled'?withdrawn:!withdrawn&&(sub==='registered'||sub==='changed'&&(item.n.version>1||!!item.n.previous))
}

export function agencyOptions(items:Item[]):Record<string,string> {
  const names=[...new Set(items.map(item=>item.agency).filter(name=>name&&name!=='all'))]
    .sort((a,b)=>a.localeCompare(b,'ko'))
  return Object.fromEntries([['all','모든 기관'],...names.map(name=>[name,name])])
}

export function compareSearchOrder(a:Item,b:Item,order:Exclude<SearchOrder,'default'>,today:string,kind:Category|'all'='all') {
  const title=()=>a.title.localeCompare(b.title,'ko')||a.id.localeCompare(b.id)
  if(order==='title')return title()
  if(order==='recent') {
    const date=(item:Item)=>{
      const value=item.kind==='law'?item.edition.record.published:item.n.published
      return validCalendarDate(value)?value:''
    }
    return date(b).localeCompare(date(a))||title()
  }
  const left=searchDeadline(a,today,kind),right=searchDeadline(b,today,kind)
  if(left&&right)return left.localeCompare(right)||title()
  return Number(!left)-Number(!right)||title()
}

function searchDeadline(item:Item,today:string,kind:Category|'all') {
  if(item.kind==='law')return kind==='law'&&validCalendarDate(item.edition.record.effective)?item.edition.record.effective:undefined
  if(item.kind==='policy')return kind==='policy'&&validCalendarDate(item.n.published)?item.n.published:undefined
  if(item.kind==='benefit') {
    const state=benefitScheduleStatus(item.n,today)
    if((state==='available'||state==='upcoming'||state==='standing')&&validCalendarDate(item.n.end)&&
      (!item.n.source||noticeSourceReview(item.n,today).status==='fresh'))return item.n.end
  } else {
    const state=recruitmentFilterState(item.n,today)
    if((state==='open'||state==='upcoming')&&item.n.end)return item.n.end
  }
  return undefined
}

export function sortSearchResults(items:Item[],order:Exclude<SearchOrder,'default'>,today:string,kind:Category|'all'='all') {
  if(order!=='deadline')return items.toSorted((a,b)=>compareSearchOrder(a,b,order,today,kind))
  const deadlines=new Map(items.map(item=>[item,searchDeadline(item,today,kind)]))
  return items.toSorted((a,b)=>{
    const left=deadlines.get(a),right=deadlines.get(b)
    return Number(!left)-Number(!right)||(left&&right?left.localeCompare(right):0)||compareSearchOrder(a,b,'title',today)
  })
}

export function sortSupportResults(items:Item[],today:string) {
  const rank={open:0,upcoming:0,review:1,unverified:1,undated:1,past:2,cancelled:2}
  const ranks=new Map(items.map(item=>[item,item.kind==='law'?rank.undated:rank[recruitmentFilterState(item.n,today)??'undated']]))
  return items.toSorted((a,b)=>{
    if(a.kind==='law'||b.kind==='law')return 0
    return Number(!!b.n.source)-Number(!!a.n.source)||ranks.get(a)!-ranks.get(b)!||(a.n.end||'').localeCompare(b.n.end||'')
  })
}

export function sortBenefitResults(items:Item[],today:string) {
  const order=new Map<Item,number>(items.map(item=>{
    if(item.kind==='law')return [item,3]
    const state=benefitScheduleStatus(item.n,today)
    const rank=state==='past'||state==='cancelled'?3:state==='undated'||item.n.source&&noticeSourceReview(item.n,today).status!=='fresh'?2:state==='upcoming'?1:0
    return [item,rank]
  }))
  return items.toSorted((a,b)=>{
    if(a.kind==='law'||b.kind==='law')return 0
    return Number(!!b.n.source)-Number(!!a.n.source)||order.get(a)!-order.get(b)!
  })
}

export function sortPolicyResults(items:Item[],today:string) {
  const order=new Map<Item,number>(items.map(item=>[item,item.kind==='law'?2:
    noticePeriodState(item.n,today).state==='cancelled'?2:item.n.source&&noticeSourceReview(item.n,today).status!=='fresh'?1:0]))
  return items.toSorted((a,b)=>{
    if(a.kind==='law'||b.kind==='law')return 0
    return Number(!!b.n.source)-Number(!!a.n.source)||order.get(a)!-order.get(b)!||b.n.published.localeCompare(a.n.published)
  })
}

// A broad query can match thousands of programs followed by only a few
// laws. Rotate the matching types before pagination so later types remain
// discoverable. Keep each published item in exactly one group.
export function sortMixedResults(items:Item[],today:string,term:string) {
  const groups=()=>({support:[] as Item[],benefit:[] as Item[],policy:[] as Item[],law:[] as Item[]})
  const tiers=[groups(),groups(),groups(),groups()]
  const phrase=compact(term)
  const titleRank=new Map<Item,number>()
  for(const item of items){
    const state=item.kind==='law'?undefined:noticePeriodState(item.n,today).state
    const rank=item.kind!=='law'&&!item.n.source?3:state==='past'||state==='cancelled'?2:
      item.kind==='law'&&!item.edition.pack||itemSourceReview(item,today)?.status!=='fresh'?1:0
    tiers[rank][item.kind].push(item)
    const title=phrase?compact(item.title):''
    titleRank.set(item,!phrase?0:title===phrase?2:title.includes(phrase)?1:0)
  }
  const result:Item[]=[]
  const preferred=(a:Item,b:Item)=>titleRank.get(b)!-titleRank.get(a)!
  for(const tier of tiers){
    const lists=Object.values(tier).filter(list=>list.length)
    if(phrase){
      for(const list of lists)list.sort(preferred)
      lists.sort((a,b)=>preferred(a[0],b[0]))
    }
    const length=Math.max(0,...lists.map(list=>list.length))
    for(let index=0;index<length;index++)for(const list of lists)if(list[index])result.push(list[index])
  }
  return result
}
