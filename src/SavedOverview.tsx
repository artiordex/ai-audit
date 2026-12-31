import type { Item } from './library'
import type { useDesk } from './Profile'
import type { ScheduleEvent } from './reviewSchedule'
import { useApp } from './ui'
import { SavedAgenda } from './SavedAgenda'
import { SavedNextWork } from './SavedNextWork'
import { DeskBackup } from './DeskBackup'
import { RecordCleanup } from './ApplicationRecords'

// Keep scheduling and browser restore controls together. The saved cards,
// filters and sync status remain usable even if this optional chunk fails.
export function SavedOverview({store,items,today,schedule}:{
  store:ReturnType<typeof useDesk>;items:Item[];today:string;schedule:ScheduleEvent[]
}){
  const {desk,account}=store
  const {data}=useApp()
  return <>
    <SavedNextWork key={desk.company} items={items} desk={desk} services={data.services} today={today}/>
    <SavedAgenda key={desk.company} company={desk.company} events={schedule} marker={account?.member?.sessionMarker}/>
    <RecordCleanup key={(account?.member?.sessionMarker??'guest')+desk.company} store={store} items={items}/>
    {!account?.member&&<DeskBackup store={store}/>}
  </>
}
