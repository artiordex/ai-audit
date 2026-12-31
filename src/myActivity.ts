import { cancelledNotice } from './agenda.ts'
import { activeApplication } from './company.ts'
import type { Item } from './library.ts'
import { dateToday } from './logic.ts'
import { compareProgress, recordStages, type SavedProgress } from './progress.ts'
import { noticePeriodState, noticeSourceReview } from './sourceDates.ts'
import { workHref } from './workLinks.ts'

// Sharing an audience setting must not erase existing work of either kind.
// A finished checklist may still have a reminder in the separate schedule.
export function myActivity(records:Map<Item,SavedProgress>,today=dateToday()) {
  const rows:{item:Item;progress:SavedProgress;href:string;label:string}[]=[]
  for(const [item,progress] of records) {
    if(item.kind==='law'||item.kind==='policy'||cancelledNotice(item.n)||
      progress.stage==='interest'||!activeApplication(progress.stage))continue
    if(item.kind==='support') {
      rows.push({item,progress,href:workHref(item.href,item.n.version,'stage'),label:recordStages[progress.stage]})
      continue
    }
    if(progress.pendingCheck===undefined)continue
    const period=noticePeriodState(item.n,today).state
    const review=period==='past'?'이용 기간 종료':
      noticeSourceReview(item.n,today).status!=='fresh'||period==='undated'?'원문 재확인':''
    rows.push({item,progress,href:workHref(item.href,item.n.version,review?'conditions':`check-${progress.pendingCheck}`),
      label:review||`제도 확인 ${progress.checked}/${progress.total}`})
  }
  return rows.sort((a,b)=>compareProgress(a.progress,b.progress))
}
