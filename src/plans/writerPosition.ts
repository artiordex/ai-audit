import type { Notice } from '../company.ts'
import { diagramFields } from './diagram.ts'
import { budgetKeys, lineKeys, stageNames } from './evidence.ts'
import { financeMarkets, financeYears } from './finance.ts'
import { classic, names, writingOrder, type Guide, type Section } from './guide.ts'
import { psst } from './psst.ts'

export type WriterPosition={noticeId:string;version:number;section:Section;field?:string}
const allowed:Record<Section,Set<string>>={
  problem:new Set(['title']),solution:new Set(['title']),scale:new Set(['title']),team:new Set(['title']),
  budget:new Set(['title','grant','self']),finance:new Set(['title','finLtv','finCac','finLtvBasis','finCacBasis','finRisk','finResponse']),
  summary:new Set(['title','summary','ask','format','limit','pages']),
}
for(const [i,section] of classic.entries()){
  for(const [key] of psst[i].items)allowed[section].add(key)
  for(const key of Object.values(lineKeys(i)))allowed[section].add(key)
}
for(const [section,kind] of [['solution','build'],['scale','bm']] as const)
  for(const {nodes} of diagramFields[kind].groups)for(const {key} of nodes)allowed[section].add(key)
for(const [i] of stageNames.entries())for(const key of Object.values(budgetKeys(i)))allowed.budget.add(key)
for(const {key,formula,source} of financeMarkets)
  for(const field of [key,formula,source])allowed.finance.add(field)
for(const {revenue,cost,basis} of financeYears)
  for(const field of [revenue,cost,basis])allowed.finance.add(field)

export function initialWriterPosition(notice:Pick<Notice,'id'|'version'>,guide?:Guide):WriterPosition {
  return {noticeId:notice.id,version:notice.version,section:guide?writingOrder(guide)[0]:'problem'}
}

export function writerPositionAt(position:WriterPosition,section:Section,field?:string):WriterPosition {
  return {noticeId:position.noticeId,version:position.version,section,
    ...(field&&allowed[section].has(field)?{field}:{})}
}

export function restoreWriterPosition(raw:unknown,fallback:WriterPosition):WriterPosition {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Object.hasOwn(raw,'noticeId')||
    !Object.hasOwn(raw,'version')||!Object.hasOwn(raw,'section')||
    !Object.keys(raw).every(key=>['noticeId','version','section','field'].includes(key)))return fallback
  const position=raw as Partial<WriterPosition>
  if(position.noticeId!==fallback.noticeId||position.version!==fallback.version||
    typeof position.section!=='string'||!Object.hasOwn(names,position.section))return fallback
  return writerPositionAt(fallback,position.section,typeof position.field==='string'?position.field:undefined)
}
