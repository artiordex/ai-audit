import type { AgendaEvent } from './agenda.ts'
import type { Edition } from './catalog.ts'
import { validCalendarDate } from './company.ts'
import type { Desk } from './deskBackup.ts'
import { impactFollowups, impactReviewTargets, pendingImpactReviewDates } from './impactReview.ts'
import { paths, publicItem, webPath, type Item } from './library.ts'
import { dateToday, daysLeft } from './logic.ts'
import type { Service } from './model.ts'
import type { SourceReview } from './sourceDates.ts'

export type ReviewDate={
  id:string
  kind:'review-due'|'review-followup'
  stage:'review'
  title:string
  task:string
  reviewKey:string
  href:string
  date:string
  days:number
  label:string
  public:false
  sourceReview?:SourceReview
}
export type ScheduleEvent=AgendaEvent|ReviewDate

// Only a review that still refers to the selected service and exact edition
// can create a date. Application reminders and review dates stay separate in
// storage. Neither the route nor the public calendar carries a review key.
export function reviewDates(items:Item[],desk:Desk,services:Service[],today=dateToday(),editions?:Edition[]):ReviewDate[] {
  const reviews=desk.impactReviews
  if(!reviews||!Object.keys(reviews).length||!validCalendarDate(today))return []
  const visible=items.filter(publicItem)
  const scope=editions??visible.flatMap(item=>item.kind==='law'?[item.edition]:[])
  const rows:ReviewDate[]=[]
  for(const target of impactReviewTargets(visible,scope,desk,services,today)) {
    const review=reviews[target.key]
    if(!review)continue
    const {due,next}=pendingImpactReviewDates(review)
    const add=(action:string,label:string,date:string)=>{
      if(!date)return
      rows.push({id:['review-'+action,target.key,date].join(':'),kind:action==='due'?'review-due':'review-followup',
        stage:'review',public:false,date,days:daysLeft(date,today),label,sourceReview:target.sourceReview,
        title:target.title,task:target.task,href:webPath(paths.mypage)+'#impact-reviews',reviewKey:target.key})
    }
    add('due','검토 기한',due)
    add(review.followup,impactFollowups[review.followup],next)
  }
  return rows.sort(byDate)
}

const byDate=(a:ScheduleEvent,b:ScheduleEvent)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)
export function combineSchedule(events:AgendaEvent[],reviews:ReviewDate[]):ScheduleEvent[] {
  if(!reviews.length)return events
  return [...events,...reviews].sort(byDate)
}
