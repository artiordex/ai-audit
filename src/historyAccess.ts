import type { Desk } from './deskBackup.ts'
import type { Item, Section } from './library.ts'
import { parseImpactReviewKey } from './impactReview.ts'
import { needsEarlierEdition } from './notices.ts'

// Private activity is checked locally. No identifier or search term becomes
// part of the request for the shared public history module.
export function historyAccess(desk:Desk,member:boolean,page:Section,detail:Item|undefined,
  version:number|undefined,missing=needsEarlierEdition):'none'|'optional'|'required' {
  if(member&&(page==='plans'||page==='mypage'))return 'required'
  const prefix=desk.company+':'
  if(version&&detail&&detail.kind!=='law'&&missing(prefix+detail.id+':'+version))return 'required'
  const blocked=page==='saved'||member&&(page==='alerts'||page==='mentor')
  let optional=false
  for(const key of [...desk.steps,...Object.keys(desk.applications)]){
    if(!key.startsWith(prefix)||!missing(key))continue
    if(blocked||detail&&key.startsWith(prefix+detail.id+':'))return 'required'
    // A member's bell needs the complete agenda even on the search page.
    if(member)optional=true
  }
  if(member){
    for(const key of Object.keys(desk.impactReviews??{})){
      const review=parseImpactReviewKey(key)
      if(review?.company!==desk.company||review.kind!=='policy'||
        !missing(prefix+review.noticeId+':'+review.version))continue
      if(blocked||detail?.id===review.noticeId)return 'required'
      optional=true
    }
  }
  return optional?'optional':'none'
}
