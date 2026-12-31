import { archivedNoticeActivity, cancelledNotice, noticeActivity, noticeActivityIndex } from './agenda.ts'
import {
  documentLabels, screen, validCalendarDate,
  type Application, type Notice, type Verdict,
} from './company.ts'
import { outstandingAwards } from './applicationReadiness.ts'
import type { Desk } from './deskBackup.ts'
import type { Item } from './library.ts'
import { dateToday, daysLeft, fmt } from './logic.ts'
import type { Service } from './model.ts'
import { noticeSource } from './notices.ts'
import { noticeSourceReview, type SourceReview } from './sourceDates.ts'
import { workHref, type WorkTarget } from './workLinks.ts'
import { withdrawalLabel } from './noticeLabels.ts'

type ProgramItem=Item & {n:Notice}
type Group='active'|'review'|'finished'
type Stage=Application['stage']|'interest'
type Kind='conditions'|'documents'|'checklist'|'followup'|'deadline'|'award'|'cancelled'|'closed'|'archived'|'finished'

type Action = {
  kind:Kind
  label:string
  task:string
  target:WorkTarget
  date?:string
  dateLabel?:string
}
export type NextWorkRecord = {
  id:string
  itemId:string
  title:string
  version:number
  group:Group
  stage:Stage
  public:boolean
  verdict?:Verdict
  archived?:true
  sourceReview?:SourceReview
  primary:Action & {href:string}
  secondary:(Action & {href:string})[]
}
export type NextWorkSummary = Record<Group,NextWorkRecord[]>

function date(value?:string) {
  return validCalendarDate(value)?value:undefined
}

function before(a:Action,b:Action) {
  return (a.date??'9999-12-31').localeCompare(b.date??'9999-12-31')
}

function withDate(action:Action,value:string|undefined,label:string):Action {
  return value?{...action,date:value,dateLabel:label}:action
}

function row(item:ProgramItem,n:Notice,stage:Stage,group:Group,primary:Action,
  secondary:Action[]=[],verdict?:Verdict,archived=false):NextWorkRecord {
  const link=(action:Action)=>({...action,href:workHref(item.href,n.version,archived?undefined:action.target)})
  return {
    id:item.id+':'+n.version,itemId:item.id,title:n.title,version:n.version,group,stage,
    public:!!noticeSource(n),...(verdict?{verdict}:{}),...(archived?{archived:true as const}:{}),
    primary:link(primary),secondary:secondary.map(link),
  }
}

function nextDate(app?:Application) {
  const entered=date(app?.next)
  return withDate({
    kind:'followup',label:entered?'다음 확인일':'다음 확인일 기록',
    task:entered?'기록한 확인일에 기관 안내와 진행 상태 확인':'확인할 날짜를 직접 기록',
    target:'next',
  },entered,'다음 확인일')
}
function benefitCheck(value:string):Action {
  return {kind:'followup',label:'제도 확인일',task:'직접 정한 날짜에 제도 안내와 이용 절차 확인',
    target:'next',date:value,dateLabel:'제도 확인일'}
}
function publicDateLabel(n:Notice) {
  return n.kind==='benefit'?'안내상 이용 기간 종료':'공고상 접수 마감'
}
function considerTask(n:Notice,verdict:Verdict,deadline?:string):Action {
  return withDate({
    kind:'conditions',label:'지원 조건 확인',
    task:verdict==='miss'?'설정한 조건과 일치하지 않는 항목 확인':
      verdict==='unknown'?'추가 확인이 필요한 지원 대상과 조건 확인':'공고 대상과 실제 신청 조건 확인',
    target:'conditions',
  },deadline,publicDateLabel(n))
}
function sourceTask(n:Notice,review:SourceReview,deadline?:string):Action {
  return withDate({
    kind:'conditions',label:review.status==='stale'?'원문 재확인':'출처 날짜 확인',
    task:'수록 원문과 현재 접수·이용 상태 확인',target:'conditions',
  },deadline,n.kind==='benefit'?'수록 당시 이용 기간 종료':'수록 공고 마감일')
}
function missingDocumentAction(app?:Application,deadline?:string):Action|undefined {
  const missing=(Object.keys(documentLabels) as (keyof typeof documentLabels)[])
    .filter(key=>app?.documents?.[key]==='missing')
  if(!missing.length)return undefined
  return withDate({
    kind:'documents',label:'미준비 서류 '+missing.length+'개',
    task:missing.map(key=>documentLabels[key]).join(', '),
    target:`document-${missing[0]}`,
  },deadline,'공고상 접수 마감')
}
function checkAction(n:Notice,steps:Set<string>,key:string,deadline?:string):Action|undefined {
  const pending=n.checklist.map((_,index)=>index).filter(index=>!steps.has(key+':'+index))
  if(!pending.length)return undefined
  return withDate({
    kind:'checklist',label:'미확인 준비 항목 '+pending.length+'개',
    task:n.checklist[pending[0]],target:`check-${pending[0]}`,
  },deadline,publicDateLabel(n))
}
function awardActions(app:Application,steps:Set<string>,key:string) {
  return outstandingAwards(app,steps,key).map(({label,task,target,due})=>withDate({
    kind:'award',label:label+(due?' 확인':' 기한 기록'),task,target,
  },due,label+' 기한'))
}
function recordAction(kind:'closed'|'cancelled'|'finished'|'archived',label:string,task:string):Action {
  return {kind,label,task,target:'record'}
}
function reviewRecord(item:ProgramItem,n:Notice,stage:Stage,app:Application|undefined,cancelled:boolean) {
  const action=recordAction(cancelled?'cancelled':'closed',cancelled?withdrawalLabel(n):n.kind==='benefit'?'이용 기간 종료':'접수 종료',
    cancelled||n.kind==='benefit'?'기존 기록과 기관의 최근 안내 확인':'기존 신청 기록과 후속 안내 확인')
  if(n.kind==='benefit'){
    const next=date(app?.next)
    if(next&&!cancelled)return row(item,n,stage,'review',benefitCheck(next),[action])
    return row(item,n,stage,'review',withDate(action,next,'기록한 제도 확인일'))
  }
  const missing=missingDocumentAction(app)
  const secondary=missing?[{...missing,label:'당시 '+missing.label,target:'documents' as const}]:[]
  return row(item,n,stage,'review',withDate(action,date(app?.next),'기록한 다음 확인일'),secondary)
}

export function buildNextWork(items:Item[],desk:Desk,services:Service[],today=dateToday()):NextWorkSummary {
  const result:NextWorkSummary={active:[],review:[],finished:[]}
  const bookmarks=new Set(desk.saved),activity=noticeActivityIndex(desk)
  const {steps}=activity
  const profile=desk.profiles[desk.company]
  for(const candidate of items) {
    if(candidate.kind==='law')continue
    const item=candidate as ProgramItem
    const {n}=item
    const collect=(record:NextWorkRecord,notice=n)=>result[record.group].push({
      ...record,...(notice.source?{sourceReview:noticeSourceReview(notice,today)}:{}),
    })
    const {app,key,started}=noticeActivity(n,desk,activity)
    const stage:Stage=started?app?.stage??'watch':'interest'
    const saved=bookmarks.has(desk.company+':'+item.id)
    for(const previous of archivedNoticeActivity(n,desk,activity)){
      const previousStage=previous.app?.stage??'watch'
      const action=recordAction('archived','이전 판본 기록',n.kind==='support'?'당시 신청 단계와 준비 기록 확인':'당시 안내와 확인 기록 보기')
      collect(row(item,previous.notice,previousStage,'review',
        withDate(action,date(previous.app?.next),n.kind==='benefit'?'당시 제도 확인일':'당시 다음 확인일'),[],undefined,true),previous.notice)
    }
    if(!saved&&!started)continue
    const screened=screen(n,profile,services,today)
    const {verdict,timing,sourceReview}=screened
    const needsSourceReview=sourceReview&&sourceReview.status!=='fresh'
    if(cancelledNotice(n)) {
      collect(reviewRecord(item,n,stage,app,true))
      continue
    }
    if(stage==='done'||stage==='declined') {
      collect(row(item,n,stage,'finished',recordAction('finished',stage==='done'?'관리 종료 기록':'미선정 기록','기록한 당시 신청 상태 확인')))
      continue
    }
    if(stage==='awarded'&&app) {
      const actions=awardActions(app,steps,key)
      if(date(app.next))actions.push(nextDate(app))
      actions.sort(before)
      if(actions.length)collect(row(item,n,stage,'active',actions[0],actions.slice(1)))
      else collect(row(item,n,stage,'finished',recordAction('finished','등록 의무 확인 완료','협약 및 후속 보고 기록 확인')))
      continue
    }
    if(stage==='applied') {
      const action=nextDate(app)
      action.task='선정 결과와 후속 안내 확인'
      const missing=missingDocumentAction(app)
      const secondary=missing?[{...missing,label:'당시 '+missing.label,target:'documents' as const}]:[]
      collect(row(item,n,stage,'active',action,secondary))
      continue
    }
    const deadline=screened.days===undefined||sourceReview?.status==='unverified'?undefined:date(n.end)
    const ended=timing==='closed'||n.local?.status==='closed'||!!deadline&&deadline<today
    if(ended) {
      collect(reviewRecord(item,n,stage,app,false))
      continue
    }
    const conditions=considerTask(n,verdict,deadline)
    if(stage==='interest') {
      collect(row(item,n,stage,verdict==='miss'||needsSourceReview?'review':'active',
        needsSourceReview?sourceTask(n,sourceReview,deadline):conditions,[],verdict))
      continue
    }
    const documents=missingDocumentAction(app,deadline)
    const checklist=checkAction(n,steps,key,deadline)
    const actions=[documents,checklist].filter((action):action is Action=>!!action)
    if(n.kind==='benefit'&&app?.next)actions.push(benefitCheck(app.next))
    if(n.kind==='support') {
      if(date(app?.next))actions.push(nextDate(app))
      if(!actions.some(action=>action.kind==='documents'||action.kind==='checklist')) {
        actions.push(withDate({kind:'deadline',label:'신청 상태 확인',task:'등록된 준비 기록과 실제 신청 상태 확인',target:'stage'},deadline,'공고상 접수 마감'))
      }
      if(!date(app?.next))actions.push(nextDate(app))
    }
    if(!actions.length) {
      collect(row(item,n,stage,'finished',recordAction('finished','등록 항목 확인 완료','기록한 확인 항목과 기관 안내 확인')))
      continue
    }
    actions.sort(before)
    if(verdict==='miss') {
      collect(row(item,n,stage,'review',conditions,actions,verdict))
      continue
    }
    if(needsSourceReview)actions.push(sourceTask(n,sourceReview,deadline))
    else if(verdict==='unknown')actions.push(conditions)
    collect(row(item,n,stage,'active',actions[0],actions.slice(1),verdict))
  }
  for(const records of Object.values(result))records.sort((a,b)=>before(a.primary,b.primary)||a.title.localeCompare(b.title,'ko')||a.id.localeCompare(b.id))
  return result
}

export function workDateLabel(action:Action,today:string) {
  if(!action.date)return ''
  const days=daysLeft(action.date,today)
  const status=days===0?' · 오늘'+(action.dateLabel==='공고상 접수 마감'||action.dateLabel==='수록 공고 마감일'?' · 시각 확인':''):
    days<0?' · '+(-days)+'일 경과':days<=7?' · D-'+days:''
  return (action.dateLabel??'기한')+' · '+fmt(action.date)+status
}
