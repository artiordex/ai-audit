import { useLayoutEffect, useState } from 'react'
import { categories, purposes, type Category, type Purpose } from './discovery.ts'
import type { Section } from './library.ts'
import { memberHint } from './memberHint.ts'
import { sensitiveMentorQuestion as containsPrivateDetails } from './mentorQuery.ts'
import { regionModes, searchOrders, searchRegions, searchSource, searchSubOptions, sourceFromSearch, sourceStatusOptions,
  type RegionMode, type SearchOrder, type SearchRegion, type SearchSource, type SourceStatusFilter } from './searchFilters.ts'

const namespace = 'kguard.discovery.v1'
const listPathKey = 'kguard.list-path.v1'

type NavigationEntry = {
  index:number
  url:string|null
  getState:()=>unknown
}
type NavigationHistory = {
  currentEntry:NavigationEntry|null
  entries:()=>NavigationEntry[]
  updateCurrentEntry:(options:{state:unknown})=>void
}

function navigationHistory() {
  return (window as Window & {navigation?:NavigationHistory}).navigation
}

function record(value:unknown):value is Record<string,unknown> {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
}

// Never copy a search term or tracking value into a link on the detail page.
// The public source identifier is the only shareable search filter.
function searchListPath(value:string) {
  if(value==='/search/')return value
  if(!value.startsWith('/search/?source='))return
  const source=searchSource(value.slice('/search/?source='.length))
  if(source!=='all')return '/search/?source='+source
}

function recordListPath(previous?:unknown) {
  try {
    const nav=navigationHistory()
    const current=nav?.currentEntry?.getState()
    const state=current??previous
    if (!nav || (state!=null && !record(state))) return
    const fields=record(state)?state:{}
    const path=location.pathname==='/search/'?searchListPath(location.pathname+location.search+location.hash):location.pathname
    if (!current || fields[listPathKey]!==path) {
      nav.updateCurrentEntry({state:{...fields,[listPathKey]:path}})
    }
  } catch { /* Normal browser navigation remains available. */ }
}

function previousListPath():string|undefined {
  try {
    const nav=navigationHistory()
    const index=nav?.currentEntry?.index
    if (!nav || index===undefined || index<1) return
    const previous=nav.entries()[index-1]
    if (!previous) return
    if (previous.url!==null) {
      const url=new URL(previous.url)
      if(url.origin===location.origin&&!url.username&&!url.password)return url.pathname+url.search+url.hash
      return
    }
    // A no-referrer response can hide cross-document entry URLs. Our own list
    // entry stores the public route, with no search terms, beside the history state.
    const state=previous.getState()
    if(record(state)&&typeof state[listPathKey]==='string')return state[listPathKey]
  } catch { /* Use a normal link when browser history cannot be inspected. */ }
}

export function previousSearchHref() {
  return searchListPath(previousListPath()??'')
}

export function previousListMatches(href:string) {
  try {
    const target=new URL(href)
    if (target.origin!==location.origin||target.username||target.password||target.hash) return false
    if (target.search&&!searchListPath(target.pathname+target.search))return false
    return previousListPath()===target.pathname+target.search
  } catch { return false }
}

export function discoveryField(state:unknown,path:string,field:string):unknown {
  if (!record(state)) return undefined
  const saved=state[namespace]
  if (!record(saved) || saved.path!==path || !record(saved.fields)) return undefined
  return Object.hasOwn(saved.fields,field)?saved.fields[field]:undefined
}

function sameValue(a:unknown,b:unknown) {
  try { return JSON.stringify(a)===JSON.stringify(b) }
  catch { return false }
}

export function withDiscoveryField(state:unknown,path:string,field:string,value:unknown) {
  // The history entry may be owned by other navigation features as well.
  if (state!=null && !record(state)) return state
  if (sameValue(discoveryField(state,path,field),value)) return state
  const root=record(state)?state:{}
  const saved=root[namespace]
  const fields=record(saved)&&saved.path===path&&record(saved.fields)?saved.fields:{}
  return {...root,[namespace]:{path,fields:{...fields,[field]:value}}}
}

function discoveryPath() {
  const hint=memberHint()
  return hint?location.pathname+'@'+hint:location.pathname
}

function replaceEntry(state:unknown,url?:URL) {
  // Replacing a History API entry can clear its separate Navigation API state.
  const metadata=navigationHistory()?.currentEntry?.getState()
  history.replaceState(state,'',url)
  recordListPath(metadata)
}

function remember(path:string,field:string,value:unknown) {
  if (discoveryPath()!==path) return
  try {
    const previous=history.state
    const next=withDiscoveryField(previous,path,field,value)
    if (next!==previous) replaceEntry(next)
  } catch { /* Navigation and editing continue if session history is unavailable. */ }
}

export function useDiscoveryState<T>(field:string,fallback:T,decode:(value:unknown,fallback:T)=>T) {
  const [path]=useState(discoveryPath)
  const [value,setValue]=useState(()=>decode(discoveryField(history.state,path,field),fallback))
  useLayoutEffect(()=>{remember(path,field,value)},[path,field,value])
  return [value,setValue] as const
}

export type CollectionFilters = {
  term:string
  purpose:Purpose|'all'
  samples:boolean
  kind:Category|'all'
  showAll:boolean
  sub:string
  compatible:boolean
  region:SearchRegion
  regionMode:RegionMode
  agency:string
  source:SearchSource
  order:SearchOrder
  sourceStatus:SourceStatusFilter
}

export function initialCollectionFilters(page:Section):CollectionFilters {
  return {
    term:'',purpose:'all',samples:page==='saved',kind:Object.hasOwn(categories,page)?page as Category:'all',
    showAll:page!=='home',sub:'all',compatible:false,region:'all',regionMode:'mention',agency:'all',source:'all',order:'default',sourceStatus:'all',
  }
}

export function restoreCollectionFilters(raw:unknown,page:Section,fallback=initialCollectionFilters(page)):CollectionFilters {
  if (!record(raw)) return fallback
  const kind=Object.hasOwn(categories,page)?fallback.kind:
    typeof raw.kind==='string'&&(raw.kind==='all'||Object.hasOwn(categories,raw.kind))?raw.kind as CollectionFilters['kind']:fallback.kind
  const region=kind!=='law'&&typeof raw.region==='string'&&Object.hasOwn(searchRegions,raw.region)?raw.region as SearchRegion:'all'
  return {
    term:typeof raw.term==='string'&&!containsPrivateDetails(raw.term.trim().slice(0,80))?raw.term.trim().slice(0,80):fallback.term,
    purpose:typeof raw.purpose==='string'&&(raw.purpose==='all'||Object.hasOwn(purposes,raw.purpose))?raw.purpose as CollectionFilters['purpose']:fallback.purpose,
    samples:typeof raw.samples==='boolean'?raw.samples:fallback.samples,
    kind,
    showAll:page==='home'&&typeof raw.showAll==='boolean'?raw.showAll:fallback.showAll,
    sub:typeof raw.sub==='string'&&Object.hasOwn(searchSubOptions(kind),raw.sub)?raw.sub:'all',
    compatible:(kind==='support'||kind==='benefit')&&typeof raw.compatible==='boolean'?raw.compatible:false,
    region,
    regionMode:region!=='all'&&typeof raw.regionMode==='string'&&Object.hasOwn(regionModes,raw.regionMode)?raw.regionMode as RegionMode:'mention',
    agency:typeof raw.agency==='string'&&raw.agency.length>0&&raw.agency.length<=100&&raw.agency.trim()===raw.agency&&
      !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw.agency)?raw.agency:'all',
    source:page==='search'?searchSource(raw.source):'all',
    order:typeof raw.order==='string'&&Object.hasOwn(searchOrders,raw.order)?raw.order as SearchOrder:'default',
    sourceStatus:typeof raw.sourceStatus==='string'&&Object.hasOwn(sourceStatusOptions,raw.sourceStatus)?raw.sourceStatus as SourceStatusFilter:'all',
  }
}

export function changeCollectionFilter<K extends keyof CollectionFilters>(current:CollectionFilters,page:Section,field:K,value:CollectionFilters[K]) {
  const next={...current,[field]:value}
  if(field==='kind'&&value!==current.kind){next.agency='all';next.sub='all'}
  return restoreCollectionFilters(next,page)
}

export function useCollectionState(page:Section) {
  const [filters,setFilters]=useDiscoveryState('filters',initialCollectionFilters(page),
    (value,fallback)=>({...restoreCollectionFilters(value,page,fallback),
      source:page==='search'?sourceFromSearch(location.search):'all'}))
  useLayoutEffect(()=>{
    if(page!=='search')return
    // Only the public source key belongs in the address. Other filters,
    // including the submitted search text, stay in this history entry.
    const url=new URL(location.href)
    if(filters.source==='all')url.searchParams.delete('source')
    else url.searchParams.set('source',filters.source)
    if(url.search!==location.search){
      try{replaceEntry(history.state,url)}catch{ /* Filtering remains available without history access. */ }
    }
  },[page,filters.source])
  function update<K extends keyof CollectionFilters>(field:K,value:CollectionFilters[K]) {
    setFilters(current=>changeCollectionFilter(current,page,field,value))
  }
  const reset=()=>setFilters(initialCollectionFilters(page))
  return [filters,update,reset] as const
}

const resultLinkSelectors=['.find-open','.saved-resume','.saved-work-link','.saved-work-more a','.agenda-link','.compare-details',
  '.rec-card h3 a','.rec-foot a'] as const

function returnFocus(anchor:HTMLAnchorElement) {
  const selector=resultLinkSelectors.find(value=>anchor.matches(value))
  const url=new URL(anchor.href)
  if(!selector||url.origin!==location.origin||!/^\/(support|benefits|policy|laws)\/[a-z0-9-]+\/?$/.test(url.pathname))return null
  return {selector,href:url.pathname+url.search}
}

function restoreReturnFocus(value:unknown) {
  if(!record(value)||typeof value.href!=='string'||value.href.length>200||
    !resultLinkSelectors.some(selector=>selector===value.selector)||document.activeElement!==document.body)return
  // Only known result links may be matched. Never interpret a history value
  // as a selector or navigate to a stored URL.
  const selector=resultLinkSelectors.find(selector=>selector===value.selector)!
  const anchor=[...document.querySelectorAll<HTMLAnchorElement>(selector)]
    .find(link=>returnFocus(link)?.href===value.href)
  if(anchor) {
    for(let detail=anchor.closest('details');detail;detail=detail.parentElement?.closest('details')??null)detail.open=true
    if(anchor.getClientRects().length) {
      anchor.focus({preventScroll:true})
      const box=anchor.getBoundingClientRect()
      if(box.top<0||box.bottom>window.innerHeight)anchor.scrollIntoView({block:'nearest'})
      return
    }
  }
  const heading=document.querySelector<HTMLElement>('.find-results .home-title h2[tabindex="-1"]')
  if(heading){heading.focus({preventScroll:true});heading.scrollIntoView({block:'nearest'})}
}

export function useDiscoveryScroll() {
  useLayoutEffect(()=>{
    const path=discoveryPath()
    recordListPath()
    const saved=discoveryField(history.state,path,'scroll')
    const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined
    let frame=0
    let timer=0
    const save=()=>remember(path,'scroll',Math.max(0,Math.round(window.scrollY)))
    const scrolling=()=>{
      window.clearTimeout(timer)
      timer=window.setTimeout(save,180)
    }
    const leaving=()=>{window.clearTimeout(timer);save()}
    const navigationClick=(event:MouseEvent)=>{
      if(event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||!(event.target instanceof Element))return
      const anchor=event.target.closest<HTMLAnchorElement>('a[href]')
      if(!anchor||anchor.target==='_blank'||anchor.hasAttribute('download')||new URL(anchor.href).origin!==location.origin)return
      remember(path,'return-focus',returnFocus(anchor))
    }
    const restored=(event:PageTransitionEvent)=>{
      if(event.persisted)frame=requestAnimationFrame(()=>restoreReturnFocus(discoveryField(history.state,path,'return-focus')))
    }
    // The browser restores scroll for cached pages. A freshly rendered listing
    // may have missed native restoration while its content was still loading.
    if (!navigation||navigation.type==='back_forward'||navigation.type==='reload') {
      frame=requestAnimationFrame(()=>{
        if(typeof saved==='number'&&Number.isFinite(saved)&&saved>0&&Math.abs(window.scrollY-saved)>32)window.scrollTo({top:saved,behavior:'instant'})
        if(!navigation||navigation.type==='back_forward')restoreReturnFocus(discoveryField(history.state,path,'return-focus'))
      })
    }
    document.addEventListener('click',navigationClick,true)
    window.addEventListener('pageshow',restored)
    window.addEventListener('scroll',scrolling,{passive:true})
    window.addEventListener('pagehide',leaving)
    return ()=>{
      window.removeEventListener('scroll',scrolling)
      window.removeEventListener('pagehide',leaving)
      window.removeEventListener('pageshow',restored)
      document.removeEventListener('click',navigationClick,true)
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  },[])
}
