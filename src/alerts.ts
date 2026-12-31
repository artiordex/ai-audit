import { agendaKinds, agendaLabel, agendaWorkHref, archivedNoticeActivity, buildAgenda, noticeActivityIndex } from './agenda.ts'
import type { Edition } from './catalog.ts'
import { noticeChanges, personalAudience, validCalendarDate, type Company } from './company.ts'
import { registeredLaw } from './companyImpact.ts'
import type { Desk } from './deskBackup.ts'
import { impactFollowups, parseImpactReviewKey } from './impactReview.ts'
import { reviewDates, type ReviewDate } from './reviewSchedule.ts'
import { publicItem, type Item } from './library.ts'
import { lawEditionSuccessors } from './lawImpact.ts'
import { dateToday, daysLeft, fmt } from './logic.ts'
import type { Service } from './model.ts'
import { recommend } from './recommendations.ts'
import { noticeSourceReview, sourceReview, type SourceReview } from './sourceDates.ts'
import { sameEarlierNoticeEdition, validPublicNoticeEdition } from './notices.ts'
import { updateLabel, withdrawalMessage } from './noticeLabels.ts'
import { resultPageSize } from './resultPage.ts'
import { workHref } from './workLinks.ts'

export const alertGroups={due:'마감·일정',change:'자료 변경',review:'검토 일정',new:'맞춤 소식',law:'법령 시행'}
export type AlertGroup=keyof typeof alertGroups
export interface MemberAlert {
  id:string
  group:AlertGroup
  title:string
  label:string
  detail:string
  href:string
  date:string
  previousRecord?:{version:number;href:string}
  reviewKey?:string
  sourceReview?:SourceReview
}
export const receiptLimit=500
const phase=(days:number)=>days<0?'late':days===0?'today':days===1?'tomorrow':'week'
const reminderPeriods=['week','tomorrow','today','late']

// Receipts contain no titles, URLs, questions or plan text. A new edition,
// changed date or new reminder window gets its own independent receipt.
export function validReceipts(value:unknown,company?:Company):value is string[]{
  if(!Array.isArray(value)||value.length>receiptLimit||new Set(value).size!==value.length)return false
  return Array.from(value).every(id=>{
    if(typeof id!=='string'||id.length>128)return false
    const parts=id.split(':')
    if(parts[0].startsWith('review-')){
      const action=parts[0].slice(7)
      if(action!=='due'&&(action==='none'||!Object.hasOwn(impactFollowups,action)))return false
      const target=parseImpactReviewKey(parts.slice(1,-2).join(':'))
      return !!target&&(!company||target.company===company)&&validCalendarDate(parts.at(-2))&&
        reminderPeriods.includes(parts[parts.length-1])
    }
    if(parts.length!==5)return false
    const [type,notice,version,date,period]=parts
    if(date==='undated')return (type==='changed'||type==='cancelled')&&period==='benefit'&&
      /^[1-9]\d{0,3}$/.test(version)&&/^[a-z-]{1,40}$/.test(notice)
    if(!validCalendarDate(date))return false
    if(type==='effective'||type==='edition'){
      if(!['law','rule'].includes(notice)||!/^\d{1,32}$/.test(version))return false
      if(type==='edition')return /[1-9]/.test(version)&&period==='published'
    }else if(!/^[a-z-]{1,40}$/.test(notice)||!/^\d{1,4}$/.test(version))return false
    if(['new','changed','cancelled'].includes(type))return period==='published'
    return (type==='effective'||Object.hasOwn(agendaKinds,type))&&reminderPeriods.includes(period)
  })
}

export function changeReceipts(current:string[],ids:string[],read:boolean){
  const target=new Set(ids)
  const keep=current.filter(id=>!target.has(id))
  return read?[...target,...keep].slice(0,receiptLimit):keep
}

function timing(days:number){
  return days<0?(-days)+'일 지남':days===0?'오늘':days===1?'내일':'D-'+days
}

function reviewReminders(events:ReviewDate[]):MemberAlert[]{
  return events.filter(event=>event.days>=-6&&event.days<=7).map(event=>({
    id:event.id+':'+phase(event.days),group:'review',date:event.date,
    label:event.label+' · '+timing(event.days),title:event.title,detail:event.task,
    href:event.href,reviewKey:event.reviewKey,sourceReview:event.sourceReview,
  }))
}

type LawItem=Extract<Item,{kind:'law'}>

// A new edition can have a different title. Only follow registered public
// editions with the same explicit legal identity. Keep the user's work and
// the effective-date reminder attached to the edition they actually saved.
function lawChanges(visible:Item[],saved:Set<string>,company:Company,today:string):MemberAlert[]{
  const laws=visible.filter((item):item is LawItem=>item.kind==='law'&&registeredLaw(item.edition,today))
  const items=new Map(laws.map(item=>[item.edition,item]))
  const scope=Array.from(items.keys())
  const changes=new Map<string,MemberAlert>()
  const watched=(item:LawItem)=>saved.has(company+':'+item.id)
  for(const item of laws){
    if(!watched(item))continue
    const later=lawEditionSuccessors(scope,item.edition,today)
    const active=later.find(e=>e.record.effective<=today)
    const upcoming=later.findLast(e=>e.record.effective>today)
    for(const next of [active,upcoming]){
      if(!next)continue
      const target=items.get(next)
      if(!target||watched(target))continue
      const {kind,serial,published,effective,checked_at}=next.record
      const id=['edition',kind==='법령'?'law':'rule',serial,published,'published'].join(':')
      changes.set(id,{id,group:'change',date:published,
        title:target.title,href:target.href,label:kind+' 새 판본'+(effective>today?' · 시행 예정':''),
        detail:'등록된 시행일 '+fmt(effective)+' · 보관한 판본과 새 판본의 조문을 대조하세요. 기존 검토 기록은 이전 판본에 남습니다.',
        sourceReview:sourceReview(checked_at,today,published)})
    }
  }
  return Array.from(changes.values())
}

export function memberAlerts(items:Item[],desk:Desk,services:Service[],today=dateToday(),editions?:Edition[],
  schedule=reviewDates(items,desk,services,today,editions)):MemberAlert[]{
  if(!validCalendarDate(today))return []
  const profile=desk.profiles[desk.company]
  const saved=new Set(desk.saved)
  const watched=new Set([...desk.steps,...Object.keys(desk.applications)].filter(key=>key.startsWith(desk.company+':')).map(key=>key.split(':')[1]))
  if(!personalAudience(profile.preferences?.audience)){
    for(const key of Object.keys(desk.impactReviews??{})){
      const review=parseImpactReviewKey(key)
      if(review?.kind==='policy'&&review.company===desk.company)watched.add(review.noticeId)
    }
  }
  const visible=items.filter(publicItem)
  const byPath=new Map(visible.map(item=>[item.href,item]))
  const rows=[...reviewReminders(schedule),...lawChanges(visible,saved,desk.company,today)]
  const updates=new Set<string>()
  const activity=noticeActivityIndex(desk)
  for(const item of visible){
    const bookmarked=saved.has(desk.company+':'+item.id)
    if(item.kind==='law'){
      const {kind,serial,effective}=item.edition.record
      const days=daysLeft(effective,today)
      if(!bookmarked||!registeredLaw(item.edition,today)||days< -6||days>7)continue
      rows.push({id:['effective',kind==='법령'?'law':'rule',serial,effective,phase(days)].join(':'),group:'law',
        sourceReview:sourceReview(item.edition.record.checked_at,today,item.edition.record.published),
        date:effective,label:'시행일 · '+timing(days),title:item.title,href:item.href,detail:'보관한 판본의 시행일과 적용 대상을 원문에서 확인하세요.'})
      continue
    }
    const n=item.n
    if(!bookmarked&&!watched.has(item.id))continue
    const cancelled=n.status==='cancelled'
    const undatedBenefit=n.kind==='benefit'&&n.published===''
    if((!cancelled&&!n.previous&&n.version<=1)||!validPublicNoticeEdition(n)||
      !(validCalendarDate(n.published)||undatedBenefit)||noticeSourceReview(n,today).status==='unverified')continue
    if(n.previous&&!sameEarlierNoticeEdition(n,n.previous))continue
    const changes=noticeChanges(n)
    // Bookmarks track the current guide. A shortcut to past work must name
    // the latest edition that actually contains activity for this company.
    const previous=watched.has(item.id)?archivedNoticeActivity(n,desk,activity).find(entry=>entry.started)?.notice:undefined
    const deadline=changes.find(c=>c.label==='접수 마감')
    const detail=n.kind==='support'?'변경 항목과 이전 판본의 신청 기록을 확인하세요.':
      n.kind==='policy'?'새 안내와 이전 판본의 검토 항목을 대조하세요.':'이용 기간, 대상과 신청 방법을 새 안내에서 확인하세요.'
    updates.add(item.id)
    const edition='등록 판본 v'+n.version
    const label=undatedBenefit?(cancelled?updateLabel(n)+' · ':'')+edition:
      cancelled?updateLabel(n):!changes.length?edition:deadline?'접수 마감 변경':updateLabel(n)
    rows.push({id:[cancelled?'cancelled':'changed',n.id,n.version,undatedBenefit?'undated':n.published,undatedBenefit?'benefit':'published'].join(':'),group:'change',
      sourceReview:noticeSourceReview(n,today),
      ...(previous?{previousRecord:{version:previous.version,href:workHref(item.href,previous.version)}}:{}),
      date:n.published,label,
      title:item.title,href:item.href,detail:cancelled?withdrawalMessage(n):
        !n.previous?'이전 내용 미수록 · 등록된 판본을 원문과 대조하세요.':
          !changes.length?'등록된 비교 범위에서 표시할 변경 항목이 없습니다. 판본별 기록을 확인하세요.':
            deadline?deadline.before+' → '+deadline.after:'v'+n.version+' · '+detail})
  }
  for(const event of buildAgenda(visible,desk,today,activity)){
    if(!event.public||event.days>7||event.days< -6)continue
    const item=byPath.get(event.href)
    if(!item||item.kind==='law')continue
    rows.push({id:[event.kind,item.id,event.version,event.date,phase(event.days)].join(':'),group:'due',
      sourceReview:event.sourceReview,
      date:event.date,label:agendaLabel(event)+' · '+timing(event.days),title:event.title,
      detail:event.benefitPeriod?'실제 이용 가능 기간은 운영기관의 안내를 확인하세요.':
        event.kind==='deadline'?'정확한 마감 시각은 공고 원문에서 확인하세요.':'직접 기록한 일정입니다.',
      href:event.kind==='deadline'?event.href:agendaWorkHref(event)})
  }
  for(const result of recommend(visible,profile,services,today)){
    const {item}=result
    const n=item.n
    const age=daysLeft(today,n.published)
    if(!validCalendarDate(n.published)||age<0||age>6||updates.has(n.id)||watched.has(n.id)||saved.has(desk.company+':'+n.id))continue
    rows.push({id:['new',n.id,n.version,n.published,'published'].join(':'),group:'new',
      sourceReview:noticeSourceReview(n,today),
      date:n.published,label:item.kind==='support'?'새 지원사업':'새 지원제도',title:item.title,
      detail:'최근 7일간 게시된 맞춤 자료입니다. 신청 요건을 확인하세요.',href:item.href})
  }
  const priority={change:0,due:1,review:2,law:3,new:4}
  rows.sort((a,b)=>priority[a.group]-priority[b.group]||
    (a.group==='new'||a.group==='change'?b.date.localeCompare(a.date):a.date.localeCompare(b.date))||
    a.id.localeCompare(b.id))
  // Reserve places for due work on page one, then keep every other item
  // accessible through pagination. Each individual group keeps its ordering.
  if(rows.length<=resultPageSize)return rows
  const reserved=new Set<MemberAlert>()
  const groups=Object.keys(alertGroups)
  const quota=Math.floor(resultPageSize/groups.length)
  for(const group of groups){
    for(const row of rows.filter(row=>row.group===group).slice(0,quota))reserved.add(row)
  }
  for(const row of rows){
    if(reserved.size===resultPageSize)break
    reserved.add(row)
  }
  return [...rows.filter(row=>reserved.has(row)),...rows.filter(row=>!reserved.has(row))]
}
