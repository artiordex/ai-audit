import { awardKeys, documentLabels } from './company.ts'

export type WorkTarget='record'|'conditions'|'stage'|'next'|'documents'|
  `check-${number}`|`award-check-${number}`|`due-${typeof awardKeys[number]}`|
  `document-${keyof typeof documentLabels}`

export function readWorkVersion(value:string|null):number|undefined {
  if(!value||!/^[1-9][0-9]{0,3}$/.test(value)) return undefined
  return Number(value)
}

export function readWorkTarget(value:string|null):WorkTarget|undefined {
  if(!value) return undefined
  if(['record','conditions','stage','next','documents'].includes(value)) return value as WorkTarget
  if(/^check-\d{1,3}$/.test(value)||/^award-check-[012]$/.test(value)) return value as WorkTarget
  if(value.startsWith('due-')&&awardKeys.some(key=>value==='due-'+key)) return value as WorkTarget
  if(value.startsWith('document-')&&Object.hasOwn(documentLabels,value.slice('document-'.length))) return value as WorkTarget
  return undefined
}

export function requestedWorkVersion(search:string) {
  const query=new URLSearchParams(search)
  const work=query.getAll('work'),versions=query.getAll('version')
  return work.length===1&&work[0]==='1'&&versions.length===1?readWorkVersion(versions[0]):undefined
}

export type NoticeWorkAddress={
  mode:'standard'|'current'|'archived'|'invalid';version?:number;exactCurrent:boolean;focus?:WorkTarget;invalidFocus:boolean
}

export function resolveNoticeWorkAddress(search:string,currentVersion:number,knownPreviousVersions:readonly number[]):NoticeWorkAddress {
  const query=new URLSearchParams(search)
  const work=query.getAll('work'),versions=query.getAll('version'),focuses=query.getAll('focus')
  const base={exactCurrent:false,invalidFocus:false}
  if(!work.length&&!versions.length&&!focuses.length)return {...base,mode:'standard'}
  if(work.length!==1||work[0]!=='1')return {...base,mode:'invalid'}
  if(!versions.length)return {...base,mode:focuses.length?'invalid':'current'}
  const version=requestedWorkVersion(search)
  if(version===undefined)return {...base,mode:'invalid'}
  if(version===currentVersion){
    const focus=focuses.length===1?readWorkTarget(focuses[0]):undefined
    return {mode:'current',version,exactCurrent:true,focus,invalidFocus:!!focuses.length&&!focus}
  }
  return {...base,mode:knownPreviousVersions.includes(version)?'archived':'invalid',version}
}

export function workHref(href:string,version:number,target?:WorkTarget) {
  const query=new URLSearchParams({work:'1',version:String(version)})
  if(target)query.set('focus',target)
  return href+'?'+query.toString()
}
