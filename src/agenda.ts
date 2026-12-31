import { activeApplication, applicationKey, awardKeys, awardLabels, validCalendarDate, type Application, type Company, type Notice } from './company.ts'
import type { Item } from './library.ts'
import { dateToday, daysLeft } from './logic.ts'
import { earlierNoticeEditions, noticeSource } from './notices.ts'
import { workHref, type WorkTarget } from './workLinks.ts'
import { noticeSourceReview, type SourceReview } from './sourceDates.ts'
import { withdrawalLabel } from './noticeLabels.ts'

export const agendaKinds = {
  deadline: '접수 마감',
  followup: '다음 확인',
  award: '선정 후 확인',
  ...awardLabels,
} as const
type Kind = keyof typeof agendaKinds
type ActiveStage = Exclude<Application['stage'], 'declined' | 'done'>
export type AgendaFilter = 'all' | ActiveStage | 'review'
export type AgendaUrgency = 'all' | 'overdue' | 'today' | 'soon'

export type AgendaEvent = {
  id: string
  date: string
  days: number
  kind: Kind
  stage: ActiveStage
  title: string
  href: string
  version: number
  public: boolean
  benefitPeriod?: true
  benefitReminder?: true
  archived?: true
  cancelled?: true
  withdrawal?: ReturnType<typeof withdrawalLabel>
  sourceReview?:SourceReview
}

type AgendaInput = {
  company: Company
  saved: string[]
  steps: string[]
  applications: Record<string, Application>
}

const companyIndex: Record<Company, number> = { early: 1, growth: 2, team: 3 }
const day = 86400000

// All-day calendar events use a valid day and an exclusive end on the next day.
function validDay(value: string | undefined): value is string {
  return validCalendarDate(value) && value >= '0001-01-01' && value < '9999-12-31'
}

export function noticeActivityIndex(desk:AgendaInput) {
  return {steps:new Set(desk.steps),started:new Set(desk.steps.map(step=>step.slice(0,step.lastIndexOf(':'))))}
}

// Cards and calendar use the same definition of work started without a bookmark.
type NoticeActivityIndex=ReturnType<typeof noticeActivityIndex>

// A benefit can have a personal check date, never a submission, award or
// document status. Reuse the edition key and the existing watch/next pair.
export function noticeRecord(n:Notice,stored:Application|undefined) {
  if(n.kind==='support')return stored
  if(n.kind==='benefit'&&stored?.stage==='watch'&&validDay(stored.next)&&
    stored.documents===undefined&&stored.due===undefined)return stored
  return undefined
}

export function editBenefitDate(n:Notice,desk:AgendaInput,value:string) {
  if(n.kind!=='benefit'||cancelledNotice(n)||value!==''&&!validDay(value))return undefined
  const key=applicationKey(desk.company,n)
  const applications={...desk.applications}
  if(value)applications[key]={stage:'watch',next:value}
  else delete applications[key]
  return applications
}

export function noticeActivity(n: Notice, desk: AgendaInput, index?:NoticeActivityIndex) {
  const key = applicationKey(desk.company, n)
  const app = noticeRecord(n,desk.applications[key])
  const recorded = app && (app.stage !== 'watch' || validDay(app.next) || Object.keys(app.documents??{}).length>0 ||
    awardKeys.some(name => validDay(app.due?.[name])))
  return {key, app, started: recorded || (index?index.started.has(key):desk.steps.some(step=>step.startsWith(key+':')))}
}

export function cancelledNotice(n: Notice) {
  return n.status === 'cancelled' || n.local?.status === 'cancelled'
}

// The demo keeps its existing comparison behavior. Archived official editions
// remain linked to their original record keys and never inherit new tasks.
export function archivedNoticeActivity(n: Notice, desk: AgendaInput, index?:NoticeActivityIndex,requestedVersion?:number) {
  if (!noticeSource(n)) return []
  return earlierNoticeEditions(n)
    .map(notice => ({notice, ...noticeActivity(notice, desk,index)}))
    .filter(activity => activity.app || activity.started || activity.notice.version===requestedVersion)
}

function pendingApplication(application: Application | undefined): application is Application & {stage: ActiveStage} {
  return !!application && activeApplication(application.stage)
}

function makeEvent(
  item: Item & { n: Notice }, company: Company, date: string, today: string,
  kind: Kind, stage: ActiveStage, archived = false,
): AgendaEvent {
  const { n } = item
  return {
    // Keep separate calendars and notice editions distinct without including company names.
    id: 'kguard-'+companyIndex[company]+'-'+n.id+'-v'+n.version+'-'+kind,
    date, days: daysLeft(date, today), kind, stage,
    title: archived ? item.title+' · 이전 판본 v'+n.version : item.title,
    href: item.href, version: n.version, public: !!noticeSource(n),
    ...(kind==='deadline'&&n.kind==='benefit'?{benefitPeriod:true as const}:{}),
    ...(kind==='followup'&&n.kind==='benefit'?{benefitReminder:true as const}:{}),
    ...(archived ? {archived: true as const} : {}),
    ...(cancelledNotice(n) ? {cancelled:true as const,withdrawal:withdrawalLabel(n)} : {}),
    ...(n.source?{sourceReview:noticeSourceReview(n,today)}:{}),
  }
}

export function buildAgenda(items: Item[], desk: AgendaInput, today = dateToday(), activity=noticeActivityIndex(desk)): AgendaEvent[] {
  if (!validDay(today)) return []
  const saved = new Set(desk.saved)
  const events = new Map<string, AgendaEvent>()
  function addNotice(item: Item & {n:Notice}, archived = false) {
    const { n } = item
    const isSaved = !archived && saved.has(desk.company+':'+item.id)
    const {key, app:application, started} = noticeActivity(n,desk,activity)
    if (application && !pendingApplication(application)) return
    if (!isSaved && !started) return

    const stage = application?.stage ?? 'watch'
    const sourceDateUsable=!n.source||noticeSourceReview(n,today).status!=='unverified'
    if (!archived && !cancelledNotice(n) && (stage === 'watch' || stage === 'preparing') && validDay(n.end)
      && sourceDateUsable
      && (n.local?.status!=='closed'||n.end<today)
      && (n.start===undefined || validDay(n.start) && n.start <= n.end)) {
      const event = makeEvent(item, desk.company, n.end, today, 'deadline', stage)
      events.set(event.id, event)
    }
    if (pendingApplication(application) && validDay(application.next)) {
      const kind = application.stage === 'awarded' ? 'award' : 'followup'
      const event = makeEvent(item, desk.company, application.next, today, kind, application.stage, archived)
      events.set(event.id, event)
    }
    if (application?.stage === 'awarded') {
      for (const [index, obligation] of awardKeys.entries()) {
        const date = application.due?.[obligation]
        if (!validDay(date) || activity.steps.has(key+':'+(100+index))) continue
        const event = makeEvent(item, desk.company, date, today, obligation, application.stage, archived)
        events.set(event.id, event)
      }
    }
  }
  for (const item of items) {
    if (item.kind === 'law' || item.kind === 'policy') continue
    addNotice(item)
    for (const {notice} of archivedNoticeActivity(item.n,desk,activity))
      addNotice({...item,n:notice,title:notice.title},true)
  }
  return [...events.values()].sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

// Keep the event ID stable for existing read receipts. An announced benefit
// period ending is distinct from a recruitment cutoff.
export function agendaLabel(event:AgendaEvent) {
  return event.benefitPeriod?'이용 기간 종료':event.benefitReminder?'제도 확인일':agendaKinds[event.kind]
}

export function agendaWorkHref(event:AgendaEvent) {
  if(event.archived)return workHref(event.href,event.version)
  let target:WorkTarget
  if(event.cancelled)target='record'
  else if(event.kind==='deadline')target=event.days>=0&&event.href.startsWith('/support/')?'stage':'record'
  else if(event.kind==='followup'||event.kind==='award')target='next'
  else target=`due-${event.kind}`
  return workHref(event.href,event.version,target)
}

function urgencyMatches(event: {days:number}, urgency: AgendaUrgency) {
  if (urgency === 'overdue') return event.days < 0
  if (urgency === 'today') return event.days === 0
  if (urgency === 'soon') return event.days > 0 && event.days <= 7
  return true
}

export function summarizeAgenda(events: {days:number}[]) {
  return {
    overdue: events.filter(e => urgencyMatches(e, 'overdue')).length,
    today: events.filter(e => urgencyMatches(e, 'today')).length,
    soon: events.filter(e => urgencyMatches(e, 'soon')).length,
  }
}

export function filterAgenda<T extends {days:number;stage:Exclude<AgendaFilter,'all'>}>(events: T[], filter: AgendaFilter, urgency: AgendaUrgency = 'all') {
  return events.filter(event => (filter === 'all' || event.stage === filter) && urgencyMatches(event, urgency))
}

// ICS uses CRLF and escapes text values. Lines fold on UTF-8 octet boundaries
// so a Korean title is preserved even by clients enforcing the 75-octet limit.
const encoder = new TextEncoder()
function escapeText(value: string) {
  return value.replaceAll('\\', '\\\\').replace(/\r\n|[\r\n]/g, '\\n')
    .replaceAll(',', '\\,').replaceAll(';', '\\;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
}

function foldLine(value: string) {
  const lines: string[] = []
  let part = ''
  let bytes = 0
  for (const character of value) {
    const size = encoder.encode(character).length
    if (bytes + size > 75) {
      lines.push(part)
      part = ' '
      bytes = 1
    }
    part += character
    bytes += size
  }
  lines.push(part)
  return lines.join('\r\n')
}

function compactDate(date: string) {
  return date.replaceAll('-', '')
}

export function exportableAgenda(events: AgendaEvent[]) {
  return events.filter(event => event.public && validDay(event.date) && /^[a-z0-9-]+$/.test(event.id))
}

export function calendarFile(events: AgendaEvent[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').split('.')[0]+'Z'
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Kguard//Agenda//KO','CALSCALE:GREGORIAN']
  const visited = new Set<string>()
  for (const event of exportableAgenda(events)) {
    if (visited.has(event.id)) continue
    visited.add(event.id)
    const nextDate = new Date(Date.parse(event.date)+day).toISOString().slice(0,10)
    lines.push('BEGIN:VEVENT','UID:'+event.id+'@calendar.kguard.invalid','DTSTAMP:'+stamp,
      'DTSTART;VALUE=DATE:'+compactDate(event.date),'DTEND;VALUE=DATE:'+compactDate(nextDate),
      'SUMMARY:'+escapeText(agendaLabel(event)+' · '+event.title),
      'TRANSP:TRANSPARENT','END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n')+'\r\n'
}
