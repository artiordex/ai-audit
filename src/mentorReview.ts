import { officialLink, type Edition } from './catalog.ts'
import { personalAudience, validCalendarDate } from './company.ts'
import type { Desk } from './deskBackup.ts'
import { earliestImpactReviewDate, impactReviewTargets, parseImpactReviewKey, validImpactReviewRecord,
  type ImpactReviewRecord, type ImpactReviewTarget } from './impactReview.ts'
import type { Item } from './library.ts'
import type { Service } from './model.ts'
import { noticeSource } from './notices.ts'
import { noticeSourceReview, sourceReview, type SourceReview } from './sourceDates.ts'

export type MentorReviewMode='next'|'deadline'|'basis'|'law'
export interface MentorReviewContext {desk:Desk;services:Service[];editions:Edition[]}
interface MentorReviewSource {
  url:string
  label:string
  checked:string
  edition:string
  date:string
  dateLabel:'시행일'|'게시일'
  article?:string
  criterion?:string
  review:SourceReview
}
export type MentorReviewRow=ImpactReviewTarget&{record:ImpactReviewRecord;source:MentorReviewSource;followupOnly?:true}
export interface MentorReviewAdvice {
  mode:MentorReviewMode
  access:'selected'|'required'
  rows:MentorReviewRow[]
}

// The arguments are the advisor's existing normalized text and public context ID.
// Restrict these to standalone record requests so a question naming a statute
// or program still goes through the public catalog retrieval.
export function reviewMentorRequest(text:string,contextId?:string):MentorReviewMode|undefined {
  const own=/^(?:내|나에게|우리기업|우리회사)/
  if(contextId&&!own.test(text))return
  if(/^(?:내가해야할|내가확인해야할|내|내가|우리기업의?|우리회사의?)(?:정책및법령|정책법령|법령정책|정책|법령|준수)?(?:검토(?:기록)?(?:에서|의)?(?:다음(?:으로)?할일|해야할일|확인할일|항목|사항)?|검토할(?:일|항목))(?:을|를|은|는|이|가)?(?:알려줘|알려주세요|보여줘|보여주세요|확인해줘)?$/.test(text))return 'next'
  if(/^(?:내(?:가정한)?|우리기업의?|우리회사의?)?(?:정책법령|정책|법령)?검토(?:기한|마감|일정)(?:은|는|이|가|을|를)?(?:언제(?:야|인가요)?|알려줘|알려주세요|보여줘|확인해줘)?$/.test(text))return 'deadline'
  if(/^(?:내(?:검토기록에서)?|우리기업의?|우리회사의?)?(?:정책법령|정책|법령)?(?:검토)?(?:근거(?:를)?(?:다시)?확인|후속확인(?:이필요한검토)?)(?:해줘|해주세요|하고싶어|알려줘|알려주세요|보여줘)?$/.test(text))return 'basis'
  if(/^(?:우리기업에?|우리회사에?|내기업에?|나에게|내게)?(?:무슨|어떤)(?:법령|법률|법)(?:이|가)?(?:적용되나요|적용돼|적용되나|적용되는지(?:알려줘|알려주세요|확인해줘)?|검토해야하나요|검토해야해)$/.test(text))return 'law'
}

function reviewSource(target:ImpactReviewTarget,items:Item[],editions:Edition[],today:string):MentorReviewSource|undefined {
  const key=parseImpactReviewKey(target.key)
  if(!key)return
  if(key.kind==='law') {
    const edition=editions.find(({record,origin})=>origin==='reference'&&record.kind===key.recordKind&&record.serial===key.serial)
    const criterion=edition?.pack?.criteria.find(item=>item.id===key.criterionId)
    if(!edition||!criterion)return
    const {record}=edition
    const url=officialLink(record)
    if(!url)return
    return {url,label:'국가법령정보센터',checked:record.checked_at,edition:record.number,
      date:record.effective,dateLabel:'시행일',article:criterion.article,criterion:criterion.id,review:sourceReview(record.checked_at,today,record.published)}
  }
  const item=items.find(item=>item.kind==='policy'&&item.id===key.noticeId&&item.n.version===key.version)
  if(!item||item.kind!=='policy')return
  const source=noticeSource(item.n)
  if(!source)return
  return {...source,edition:'등록판 v'+item.n.version,date:item.n.published,dateLabel:'게시일',review:noticeSourceReview(item.n,today)}
}

export function memberReviewAdvice(mode:MentorReviewMode,items:Item[],context:MentorReviewContext|undefined,today:string):MentorReviewAdvice {
  if(!context||personalAudience(context.desk.profiles[context.desk.company].preferences?.audience))
    return {mode,access:'required',rows:[]}
  if(!validCalendarDate(today))return {mode,access:'selected',rows:[]}
  const {desk,services,editions}=context
  const records=desk.impactReviews??{}
  // Use explicitly saved records from the current scope. A completed primary
  // review can only appear in a deadline/basis question for its pending follow-up.
  const rows=impactReviewTargets(items,editions,desk,services,today).flatMap(target=>{
    if(mode==='law'&&target.kind!=='law')return []
    const record=records[target.key]
    if(!validImpactReviewRecord(record))return []
    const followupOnly=record.stage==='recorded'
    if(followupOnly&&(!['deadline','basis'].includes(mode)||record.followup==='none'))return []
    if(mode==='deadline'&&!earliestImpactReviewDate(record))return []
    const source=reviewSource(target,items,editions,today)
    return source?[{...target,record,source,...(followupOnly?{followupOnly:true as const}:{})}]:[]
  }).sort((a,b)=>{
    if(mode==='basis'){
      const followup=Number(b.record.followup!=='none')-Number(a.record.followup!=='none')
      if(followup)return followup
    }
    const left=earliestImpactReviewDate(a.record),right=earliestImpactReviewDate(b.record)
    return (left&&right?left.localeCompare(right):Number(!left)-Number(!right))||
      Number(b.record.stage==='reviewing')-Number(a.record.stage==='reviewing')||a.key.localeCompare(b.key)
  }).slice(0,3)
  return {mode,access:'selected',rows}
}
