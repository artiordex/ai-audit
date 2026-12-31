import type { MouseEvent } from 'react'
import type { AccountControls } from './useAccount.ts'
import { memberHint } from './memberHint.ts'
import { hasImpactReviewDrafts, ownsImpactReviewDrafts } from './impactReviewDrafts.ts'

// Only the review board and its registered public policy/law detail links
// can retain form drafts by navigating within the same document. No state,
// review key or member information is written into the new history entry.
export function openImpactReviewDraftPage(event:MouseEvent<HTMLAnchorElement>,account?:AccountControls) {
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.shiftKey||event.metaKey||event.altKey||
    account?.status!=='saved'||!account.member||account.member.sessionMarker!==memberHint()||
    !ownsImpactReviewDrafts(account.member)||!hasImpactReviewDrafts())return
  const url=new URL(event.currentTarget.href)
  const reviewBoard=['/mypage','/mypage/'].includes(url.pathname)&&url.hash==='#impact-reviews'
  const detail=/^\/(?:laws\/(?:law|rule)-[0-9]{1,32}|policy\/[a-z-]{1,40})\/?$/.test(url.pathname)&&!url.hash
  if(url.origin!==location.origin||url.search||url.username||url.password||!reviewBoard&&!detail)return
  const target=url.pathname+url.hash
  try {
    if(location.pathname+location.search+location.hash!==target)history.pushState(null,'',target)
    event.preventDefault()
    window.dispatchEvent(new PopStateEvent('popstate'))
    if(reviewBoard)requestAnimationFrame(()=>{
      const heading=document.getElementById('impact-review-title')
      heading?.focus({preventScroll:true})
      heading?.scrollIntoView({block:'start'})
    })
    if(detail)requestAnimationFrame(()=>{
      const heading=document.querySelector<HTMLElement>('main h1')
      if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'})}
    })
  }catch{
    if(event.defaultPrevented)location.assign(target)
    // The account's normal navigation guard warns before a full page unload.
  }
}
