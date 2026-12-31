import { companies, readApplications, type Application, type Company, type Notice } from './company.ts'
import type { Desk } from './deskBackup.ts'
import type { Item } from './library.ts'
import { earlierNoticeEditions, validPublicNoticeEdition } from './notices.ts'

export interface CleanupRow {
  key:string
  company:Company
  id:string
  version:number
  title:string
  kind:'support'|'benefit'|'unknown'
  edition:'current'|'previous'|'unknown'
  application:Application
}

const selected=Symbol()
const keyPattern=/^([a-z]+):([a-z-]{1,40}):([1-9][0-9]{0,3})$/

// Object field order can change during a server round trip. Missing fields
// and empty fields remain distinct, including every date and document.
function sameContent(a:unknown,b:unknown):boolean {
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)||Array.isArray(b))return false
  const fields=Object.entries(a)
  return fields.length===Object.keys(b).length&&fields.every(([key,value])=>
    Object.hasOwn(b,key)&&sameContent(value,(b as Record<string,unknown>)[key]))
}

function identify(row:CleanupRow|undefined,notice:Notice,edition:'current'|'previous'){
  if(!row||row.id!==notice.id||notice.kind==='policy'||!notice.title?.trim())return
  row.title=notice.title
  row.kind=notice.kind
  row.edition=edition
}

export function cleanupRows(desk:Desk,items:Item[]):CleanupRow[] {
  const {company,applications}=desk
  if(!Object.hasOwn(companies,company))return []
  const rows:CleanupRow[]=[]
  const wanted=new Map<string,Map<number,CleanupRow>>()
  // readApplications copies nested data. Reject any entry that needed a
  // repair so the confirmation never omits part of what would be removed.
  for(const [key,application] of Object.entries(readApplications(applications))){
    const match=keyPattern.exec(key)
    if(!match||match[1]!==company||!/[a-z]/.test(match[2])||!sameContent(application,applications[key]))continue
    const id=match[2],version=Number(match[3])
    const row:CleanupRow={key,company,id,version,title:id,kind:'unknown',edition:'unknown',application}
    const versions=wanted.get(id)??new Map<number,CleanupRow>()
    versions.set(version,row)
    wanted.set(id,versions)
    rows.push(row)
  }
  if(!rows.length)return rows
  // One catalog pass, then at most one history lookup per requested ID.
  // An ambiguous ID or an unavailable edition keeps only its stored ID.
  const current=new Map<string,Notice|null>()
  for(const item of items){
    if(!wanted.has(item.id))continue
    if(current.has(item.id)||item.kind==='law'||item.kind==='policy'||item.id!==item.n.id||
      item.kind!==item.n.kind||item.n.source&&!validPublicNoticeEdition(item.n)){
      current.set(item.id,null)
    }else current.set(item.id,item.n)
  }
  for(const [id,notice] of current){
    if(!notice)continue
    const versions=wanted.get(id)!
    identify(versions.get(notice.version),notice,'current')
    if(versions.size===1&&versions.has(notice.version))continue
    for(const previous of earlierNoticeEditions(notice))identify(versions.get(previous.version),previous,'previous')
  }
  for(const row of rows){
    // The dialog keeps this exact selection. A spread copy with a different
    // key cannot authorize removal of a second, otherwise identical record.
    Object.defineProperty(row,selected,{value:row})
    Object.freeze(row.application.due)
    Object.freeze(row.application.documents)
    Object.freeze(row.application)
    Object.freeze(row)
  }
  return rows
}

export function removeApplicationRecord(desk:Desk,row:CleanupRow):Partial<Desk>|undefined {
  if(!row||Object.getOwnPropertyDescriptor(row,selected)?.value!==row||desk.company!==row.company||
    !Object.hasOwn(desk.applications,row.key)||!sameContent(row.application,desk.applications[row.key]))return
  const applications={...desk.applications}
  delete applications[row.key]
  return {applications}
}
