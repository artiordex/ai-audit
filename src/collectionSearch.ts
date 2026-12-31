import { screen, type Profile } from './company.ts'
import { categories, describe, searchLaw, searchPublicNotice, type Category } from './discovery.ts'
import { publicItem, type Item, type Section } from './library.ts'
import type { Service } from './model.ts'
import { agencyOptions, itemSourceReview, matchesCollectionSub, regionEvidence } from './searchFilters.ts'
import { registeredLaw } from './companyImpact.ts'
import { sourceKey } from './sourceDirectory.ts'
import type { CollectionFilters } from './useDiscoveryState.ts'

export type CollectionSearchContext={
  items:Item[]
  records?:{has(item:Item):boolean;size:number}
  page:Section
  profile:Profile
  services:Service[]
  today:string
}

function textMatches(item:Item,term:string) {
  return item.kind==='law'?searchLaw(item.edition,term):searchPublicNotice(item.n,term)
}

function textMatcher(term:string) {
  if(!term.trim())return ()=>true
  const cache=new Map<Item,boolean>()
  return (item:Item)=>{
    const cached=cache.get(item)
    if(cached!==undefined)return cached
    const matched=textMatches(item,term)
    cache.set(item,matched)
    return matched
  }
}

function collectionScope(context:CollectionSearchContext,filters:CollectionFilters) {
  const {items,records}=context
  const {samples,kind,source}=filters
  return items.filter(item=>{
    if(records&&!records.has(item))return false
    if(kind!=='all'&&item.kind!==kind)return false
    if(source!=='all'&&sourceKey(item)!==source)return false
    return item.kind==='law'||samples||!!item.n.source
  })
}

function matchingItems(scope:Item[],context:CollectionSearchContext,filters:CollectionFilters,match=textMatcher(filters.term)) {
  const {profile,services,today}=context
  const {purpose,sub,compatible,region,regionMode,agency,kind,sourceStatus}=filters
  const lawScope=kind==='law'&&sub!=='all'&&sub!=='packed'?context.items.flatMap(item=>
    item.kind==='law'&&registeredLaw(item.edition,today)?[item.edition]:[]):[]
  return scope.filter(item=>{
    if(agency!=='all'&&item.agency!==agency)return false
    if(!match(item))return false
    if(sourceStatus!=='all'&&itemSourceReview(item,today)?.status!==sourceStatus)return false
    if(!matchesCollectionSub(item,kind,sub,today,lawScope))return false
    if(item.kind==='law') {
      if(region!=='all')return false
      return purpose==='all'||purpose==='compliance'
    }
    const n=item.n
    if(region!=='all') {
      const evidence=regionEvidence(n,region)
      if(evidence==='none'||regionMode==='condition'&&evidence!=='condition')return false
    }
    if(compatible&&screen(n,profile,services,today).verdict==='miss')return false
    return purpose==='all'||describe(n).purposes.includes(purpose)
  })
}

export function evaluateCollection(context:CollectionSearchContext,filters:CollectionFilters) {
  const {agency}=filters
  const scope=collectionScope(context,filters)
  const availableAgencies=agencyOptions(scope)
  // Keep a selected agency visible when a restored filter refers to material
  // that is no longer in the collection. The user can explicitly clear it.
  const agencies=agency!=='all'&&!Object.hasOwn(availableAgencies,agency)
    ?Object.fromEntries([...Object.entries(availableAgencies),[agency,agency+' (현재 자료 없음)']])
    :availableAgencies
  const visible=matchingItems(scope,context,filters)
  return {scope,agencies,visible}
}

type RelaxationChange =
  | {field:'regionMode';value:'mention'}
  | {field:'region';value:'all'}
  | {field:'purpose';value:'all'}
  | {field:'agency';value:'all'}
  | {field:'source';value:'all'}
  | {field:'sub';value:'all'}
  | {field:'sourceStatus';value:'all'}
  | {field:'compatible';value:false}
  | {field:'kind';value:'all'}
export type SearchRelaxation=RelaxationChange & {label:string;count:number}

export function searchRelaxations(context:CollectionSearchContext,filters:CollectionFilters,match=textMatcher(filters.term)):SearchRelaxation[] {
  const choices:(RelaxationChange & {label:string})[]=[]
  if(filters.region!=='all'&&filters.regionMode==='condition')choices.push({field:'regionMode',value:'mention',label:'지역 언급도 포함'})
  if(filters.purpose!=='all')choices.push({field:'purpose',value:'all',label:'모든 지원 목적'})
  if(filters.region!=='all')choices.push({field:'region',value:'all',label:'모든 지역'})
  if(filters.agency!=='all')choices.push({field:'agency',value:'all',label:'모든 주관기관'})
  if(filters.source!=='all')choices.push({field:'source',value:'all',label:'모든 원문 출처'})
  if(filters.sub!=='all')choices.push({field:'sub',value:'all',label:filters.kind==='law'?'모든 판본':
    filters.kind==='benefit'?'전체 이용 일정':filters.kind==='policy'?'모든 정책 안내':'전체 모집 일정'})
  if(filters.sourceStatus!=='all')choices.push({field:'sourceStatus',value:'all',label:'모든 원문 확인 상태'})
  if(filters.compatible)choices.push({field:'compatible',value:false,label:'조건 불일치 자료도 포함'})
  // Collection pages pin their type. On mixed pages a type change can also
  // reset the agency, recruitment or compatibility filter, so suggest it
  // only when no other active restriction would change.
  if(!Object.hasOwn(categories,context.page)&&filters.kind!=='all'&&filters.agency==='all'&&
    filters.sub==='all'&&!filters.compatible)choices.push({field:'kind',value:'all',label:'모든 자료 유형'})
  return choices.flatMap(choice=>{
    const next={...filters,[choice.field]:choice.value}
    if(choice.field==='region')next.regionMode='mention'
    const count=matchingItems(collectionScope(context,next),context,next,match).length
    return count>0?[{...choice,count}]:[]
  })
}

export function searchCoverage(context:CollectionSearchContext,term:string,match=textMatcher(term)) {
  const scope=context.items.filter(item=>(!context.records||context.records.has(item))&&publicItem(item))
  const matches=scope.filter(match)
  const types=(Object.keys(categories) as Category[]).map(kind=>({
    kind,count:matches.filter(item=>item.kind===kind).length,
  }))
  return {total:scope.length,matched:matches.length,types}
}

export function emptyCollection(context:CollectionSearchContext,filters:CollectionFilters) {
  const match=textMatcher(filters.term)
  return {coverage:searchCoverage(context,filters.term,match),choices:searchRelaxations(context,filters,match)}
}
