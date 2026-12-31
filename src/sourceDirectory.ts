import { publicItem, type Item } from './library.ts'
import { noticeSource } from './notices.ts'
import { noticeSourceReview, sourceReview } from './sourceDates.ts'
import { registeredSource, sourceHosts, sourceNames, type SourceKey } from './sourceRegistry.ts'

export { sourceNames, type SourceKey }

export function sourceKey(item:Item):SourceKey|undefined {
  if(item.kind==='law')return publicItem(item)?'law':undefined
  const source=noticeSource(item.n)
  if(!source)return
  if(item.n.source&&'bizinfo' in item.n.source)return 'bizinfo'
  return registeredSource(new URL(source.url).hostname)
}

export type SourceRow={
  key:SourceKey
  name:string
  host:string
  total:number
  byKind:Partial<Record<Item['kind'],number>>
  latestChecked?:string
  needsReview:number
}

// Operate on the same current catalog as search. Earlier editions, example
// records, user bookmarks and the raw handoff files are not separate results.
export function sourceSummary(items:readonly Item[],today:string):SourceRow[] {
  const rows=new Map<SourceKey,SourceRow>()
  for(const item of items){
    const key=sourceKey(item)
    if(!key)continue
    let row=rows.get(key)
    if(!row){
      row={key,name:sourceNames[key],host:sourceHosts[key],total:0,byKind:{},needsReview:0}
      rows.set(key,row)
    }
    row.total++
    row.byKind[item.kind]=(row.byKind[item.kind]??0)+1
    const review=item.kind==='law'
      ?sourceReview(item.edition.record.checked_at,today,item.edition.record.published)
      :noticeSourceReview(item.n,today)
    if(review.status!=='fresh')row.needsReview++
    if(review.status!=='unverified'&&review.checked&&(!row.latestChecked||review.checked>row.latestChecked))
      row.latestChecked=review.checked
  }
  return [...rows.values()].sort((a,b)=>b.total-a.total||a.key.localeCompare(b.key))
}
