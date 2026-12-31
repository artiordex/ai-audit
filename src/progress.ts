import { archivedNoticeActivity, buildAgenda, cancelledNotice, noticeActivity, noticeActivityIndex, type AgendaEvent } from './agenda.ts'
import { activeApplication, applicationStages, awardKeys, missingDocuments, postAward } from './company.ts'
import type { Desk } from './deskBackup.ts'
import type { Item } from './library.ts'
import { dateToday } from './logic.ts'
import { noticePeriodState } from './sourceDates.ts'
import { withdrawalLabel } from './noticeLabels.ts'

export const recordStages = {all:'전체 기록', interest:'관심만 저장', ...applicationStages}
export type RecordFilter = keyof typeof recordStages
export type SavedProgress = {
  stage: Exclude<RecordFilter, 'all'>
  checked: number
  total: number
  event?: AgendaEvent
  task?: string
  pendingCheck?: number
  archiveCount?: number
}

// Bookmarks follow a notice. Tasks, dates and application status belong to one edition.
export function savedProgress(items: Item[], desk: Desk, today = dateToday()) {
  const records = new Map<Item, SavedProgress>()
  const bookmarks = new Set(desk.saved)
  const activity=noticeActivityIndex(desk)
  const events = buildAgenda(items, desk, today,activity)
  const firstEvents=new Map<string,AgendaEvent>()
  for(const event of events) {
    const key=event.href+':'+event.version
    if(!(event.kind==='deadline'&&event.days<0)&&!firstEvents.has(key))firstEvents.set(key,event)
  }
  for (const item of items) {
    const saved = bookmarks.has(desk.company+':'+item.id)
    if (item.kind === 'law') {
      if (saved) records.set(item, {stage:'interest', checked:0, total:0})
      continue
    }
    const {key, app, started} = noticeActivity(item.n,desk,activity)
    const archiveCount = archivedNoticeActivity(item.n,desk,activity).length
    if (!saved && !started && !archiveCount) continue
    const stage = started ? app?.stage ?? 'watch' : 'interest'
    const awarded = stage === 'awarded' || stage === 'done'
    const list = awarded ? postAward : item.n.checklist
    const pending = list.map((_,i) => i).filter(i => !activity.steps.has(key+':'+(awarded ? i+100 : i)))
    // An expired public deadline must not hide a personal reminder set for later.
    const event = firstEvents.get(item.href+':'+item.n.version)
    const dueIndex = awardKeys.findIndex(k => k === event?.kind)
    const missing=missingDocuments(app)
    let task: string | undefined
    if (stage !== 'interest' && activeApplication(stage)) {
      if (cancelledNotice(item.n)) task = withdrawalLabel(item.n)+' · 기존 기록과 기관 안내를 확인하세요.'
      else if (stage === 'applied') task = '선정 결과와 후속 안내 확인'
      else if (!awarded && item.kind === 'support' && noticePeriodState(item.n,today).state==='past')
        task = '접수가 끝났습니다. 신청 기록을 확인하세요.'
      else if(!awarded&&missing.length)task='미준비 서류 · '+missing.join(', ')
      else task = list[dueIndex >= 0 ? dueIndex : pending[0]]
    }
    records.set(item, {stage, checked:list.length-pending.length, total:list.length, event, task,
      ...(item.kind==='benefit' && stage==='watch' && pending.length ? {pendingCheck:pending[0]} : {}),
      ...(archiveCount ? {archiveCount} : {})})
  }
  return {records, events}
}

export function compareProgress(a: SavedProgress, b: SavedProgress) {
  const rank = (record: SavedProgress) => {
    if (record.stage === 'declined' || record.stage === 'done') return 3
    if (record.event) return 0
    return record.stage === 'interest' ? 2 : 1
  }
  return rank(a) - rank(b) || (a.event?.days ?? 0) - (b.event?.days ?? 0)
}
