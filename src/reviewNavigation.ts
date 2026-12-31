import type { Company } from './company.ts'
import { parseImpactReviewKey } from './impactReview.ts'
import { memberHint } from './memberHint.ts'

export const reviewNavigationLifetime=60_000
const namespace='kguard.review-focus.v1'
const markerPattern=/^[0-9a-f]{24}$/
const reviewPath='/mypage/#impact-reviews'

type ReviewNavigation={
  currentEntry:{getState:()=>unknown}|null
  updateCurrentEntry:(options:{state:unknown})=>void
}
const navigation=()=>(window as Window&{navigation?:ReviewNavigation}).navigation
const plain=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype

export function reviewNavigationState(key:string,marker:string,now:number) {
  if(!parseImpactReviewKey(key)||!markerPattern.test(marker)||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(now+reviewNavigationLifetime))return
  return {[namespace]:{key,marker,expires:now+reviewNavigationLifetime}}
}

// Preserve unrelated Navigation API state but remove the handoff even if
// expired, malformed or issued under a different session marker.
export function takeReviewNavigationState(state:unknown,marker:string,company:Company|undefined,now:number) {
  if(!plain(state)||!Object.hasOwn(state,namespace))return {state,consumed:false,key:undefined}
  const {[namespace]:handoff,...remaining}=state
  const result={state:Object.keys(remaining).length?remaining:null,consumed:true,key:undefined as string|undefined}
  if(!company||!markerPattern.test(marker)||!plain(handoff)||Object.keys(handoff).length!==3||
    !['key','marker','expires'].every(key=>Object.hasOwn(handoff,key))||handoff.marker!==marker||
    typeof handoff.key!=='string'||typeof handoff.expires!=='number'||!Number.isSafeInteger(handoff.expires)||
    !Number.isSafeInteger(now)||now<0||handoff.expires<=now||handoff.expires>now+reviewNavigationLifetime)return result
  if(parseImpactReviewKey(handoff.key)?.company===company)result.key=handoff.key
  return result
}

export function navigateToReview(href:string,key:string,marker:string):void {
  // Never carry the review identifier in the address, including fallbacks.
  let target=reviewPath
  let validHref=false
  try {
    const url=new URL(href,location.origin)
    validHref=url.origin===location.origin&&!url.username&&!url.password&&['/mypage','/mypage/'].includes(url.pathname)&&!url.search&&url.hash==='#impact-reviews'
    if(validHref)target=url.pathname+url.hash
  }catch{/* Use the public review section when the caller's link is invalid. */}
  const state=validHref&&marker===memberHint()?reviewNavigationState(key,marker,Date.now()):undefined
  if(state){
    try {
      // The review-only route uses a same-document history entry so the
      // receiving board can consume and remove the handoff synchronously.
      if(location.pathname+location.search+location.hash===target)history.replaceState({...history.state,...state},'',target)
      else history.pushState(state,'',target)
      window.dispatchEvent(new PopStateEvent('popstate',{state}))
      return
    }catch{
      // If the browser changed the entry but could not dispatch the route, remove the
      // handoff before the ordinary anchor fallback.
      discardReviewNavigation()
    }
  }
  location.assign(target)
}

function removeHandoff(marker:string,company?:Company) {
  try {
    const nav=navigation()
    const now=Date.now()
    const classic=takeReviewNavigationState(history.state,marker,company,now)
    const previous=nav?.currentEntry?.getState()
    const alternate=takeReviewNavigationState(previous,marker,company,now)
    if(classic.consumed)history.replaceState(classic.state,'')
    // Accept an earlier Navigation-API handoff if one survived, and preserve
    // unrelated state if replaceState discarded that entry's separate state.
    if(nav?.currentEntry&&(alternate.consumed||classic.consumed&&previous!==undefined&&previous!==null)){
      nav.updateCurrentEntry({state:alternate.state})
    }
    if(classic.key&&alternate.key&&classic.key!==alternate.key)return
    return classic.key??alternate.key
  }catch{/* A handoff is only used when its one-time state could be removed. */}
}

export function consumeReviewNavigation(marker:string,company:Company) {
  const matching=marker===memberHint()&&location.hash==='#impact-reviews'&&
    ['/mypage','/mypage/'].includes(location.pathname)&&!location.search
  return removeHandoff(matching?marker:'',matching?company:undefined)
}

export function discardReviewNavigation():void{
  removeHandoff('')
}
