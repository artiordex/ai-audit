import { officialLink, type Edition } from './catalog.ts'
import { applicationKey, activeApplication, noticeChanges, personalAudience, screen, validCalendarDate, type Notice, type Reason, type Profile } from './company.ts'
import type { Desk } from './deskBackup.ts'
import { describe, type Purpose } from './discovery.ts'
import { lawEditionStatus, lawImpact, type LawEditionStatus, type LawImpact } from './lawImpact.ts'
import type { Item } from './library.ts'
import { dateToday } from './logic.ts'
import type { Criterion, Service } from './model.ts'
import { noticeSource, sameEarlierNoticeEdition } from './notices.ts'
import { noticeSourceReview, sourceReview, type SourceReview } from './sourceDates.ts'

type LawItem = Extract<Item,{kind:'law'}>
type PolicyItem = Item&{kind:'policy';n:Notice}
type Source = NonNullable<ReturnType<typeof noticeSource>>

export interface CriterionReview {
  criterion:Criterion
  services:Service[]
}
export interface LawReview {
  item:LawItem
  source:string
  status:LawEditionStatus
  bookmarked:boolean
  complianceInterest:boolean
  impact:LawImpact
  criteria:CriterionReview[]
  sourceReview:SourceReview
}
export interface PolicyReview {
  item:PolicyItem
  source:Source
  bookmarked:boolean
  interests:Purpose[]
  relatedPurposes:Purpose[]
  reasons:Reason[]
  previous?:Notice
  changes:ReturnType<typeof noticeChanges>
  sourceReview:SourceReview
}

const priorityOrder={high:0,medium:1,low:2}

export function registeredLaw(edition:Edition,today:string) {
  const {record,origin}=edition
  return origin==='reference'&&!!officialLink(record)&&!!record.number&&
    validCalendarDate(record.published)&&validCalendarDate(record.effective)&&
    sourceReview(record.checked_at,today,record.published).status!=='unverified'
}

export function registeredNotice(n:Notice,today:string) {
  const source=noticeSource(n)
  return source&&validCalendarDate(n.published)&&noticeSourceReview(n,today).status!=='unverified'?source:undefined
}

function selectedServices(profile:Profile,services:Service[]) {
  if(personalAudience(profile.preferences?.audience))return []
  const selected=new Set(profile.services)
  return services.filter(service=>selected.has(service.id))
}

function matchedCriteria(impact:LawImpact) {
  const reviews=new Map<string,CriterionReview>()
  for(const {service,criteria} of impact.services) {
    for(const criterion of criteria) {
      const review=reviews.get(criterion.id)??{criterion,services:[]}
      review.services.push(service)
      reviews.set(criterion.id,review)
    }
  }
  return [...reviews.values()].sort((a,b)=>priorityOrder[a.criterion.priority]-priorityOrder[b.criterion.priority])
}

function previousPolicy(n:Notice,today:string) {
  const previous=n.previous
  if(!previous||previous.kind!=='policy'||!sameEarlierNoticeEdition(n,previous))return undefined
  return registeredNotice(previous,today)?previous:undefined
}

export function companyImpact(items:Item[],editions:Edition[],desk:Desk,services:Service[],today=dateToday()) {
  const profile=desk.profiles[desk.company]
  const selected=selectedServices(profile,services)
  const bookmarked=new Set(desk.saved.filter(id=>id.startsWith(desk.company+':')))
  const saved=(item:Item)=>bookmarked.has(desk.company+':'+item.id)
  const interests=new Set(profile.preferences?.interests??[])
  const scope=editions.filter(edition=>registeredLaw(edition,today))
  const scopeByKey=new Map(scope.map(edition=>[edition.record.kind+':'+edition.record.serial,edition]))
  const unreviewedLawCount=scope.filter(edition=>!edition.pack?.criteria.length&&
    lawEditionStatus(scope,edition,today)!=='historical').length

  const laws:LawReview[]=items.flatMap(item=>{
    if(item.kind!=='law')return []
    const edition=scopeByKey.get(item.edition.record.kind+':'+item.edition.record.serial)
    if(!edition?.pack?.criteria.length)return []
    const source=officialLink(edition.record)
    if(!source)return []
    const status=lawEditionStatus(scope,edition,today)
    const bookmarked=saved(item)
    if(status==='historical'&&!bookmarked)return []
    const complianceInterest=interests.has('compliance')
    const impact=lawImpact(scope,edition,selected)
    const criteria=matchedCriteria(impact)
    if(!bookmarked&&!complianceInterest&&!criteria.length)return []
    return [{item:{...item,title:edition.record.title,agency:edition.record.agency,edition},source,status,bookmarked,complianceInterest,impact,criteria,
      sourceReview:sourceReview(edition.record.checked_at,today,edition.record.published)}]
  }).sort((a,b)=>Number(b.bookmarked)-Number(a.bookmarked)||
    Number(b.status==='upcoming')-Number(a.status==='upcoming')||
    Number(!!b.criteria.length)-Number(!!a.criteria.length)||
    b.item.edition.record.effective.localeCompare(a.item.edition.record.effective))

  // A shared support purpose is context from the member's own records, not
  // an inferred funding relationship between an individual program and policy.
  const trackedPurposes=new Set<Purpose>()
  for(const item of items) {
    if((item.kind!=='support'&&item.kind!=='benefit')||!registeredNotice(item.n,today))continue
    const app=desk.applications[applicationKey(desk.company,item.n)]
    if(saved(item)||app&&activeApplication(app.stage)) {
      for(const purpose of describe(item.n).purposes)trackedPurposes.add(purpose)
    }
  }
  const policies:PolicyReview[]=items.flatMap(item=>{
    if(item.kind!=='policy'||item.n.status==='cancelled')return []
    const source=registeredNotice(item.n,today)
    if(!source)return []
    const bookmarked=saved(item)
    const result=screen(item.n,profile,services,today)
    const purposes=describe(item.n).purposes
    const interestMatches=purposes.filter(purpose=>interests.has(purpose))
    const relatedPurposes=purposes.filter(purpose=>trackedPurposes.has(purpose))
    const matched=result.reasons.some(reason=>reason.verdict==='match')
    if(!bookmarked&&(result.verdict==='miss'||!matched&&!interestMatches.length&&!relatedPurposes.length))return []
    const previous=previousPolicy(item.n,today)
    const changes=previous?noticeChanges({...item.n,previous}):[]
    return [{item:item as PolicyItem,source,bookmarked,interests:interestMatches,relatedPurposes,reasons:result.reasons,previous,changes,
      sourceReview:noticeSourceReview(item.n,today)}]
  }).sort((a,b)=>Number(b.bookmarked)-Number(a.bookmarked)||
    Number(b.reasons.some(reason=>reason.verdict==='match'))-Number(a.reasons.some(reason=>reason.verdict==='match'))||
    b.item.n.published.localeCompare(a.item.n.published))

  return {laws,policies,selectedServiceCount:selected.length,unreviewedLawCount,today}
}
