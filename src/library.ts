import { officialLink, type Catalog, type Edition } from './catalog.ts'
import type { Notice } from './company.ts'
import type { Category } from './discovery.ts'
import { notices, noticeSource } from './notices.ts'

export const paths = {
  support:'/support',benefit:'/benefits',policy:'/policy',law:'/laws',
  saved:'/saved',search:'/search',mentor:'/mentor',home:'/',mypage:'/mypage',alerts:'/notifications',plans:'/plans',
  company:'/company',sources:'/sources',
} as const
export type Section = keyof typeof paths
export type Item = {id:string;title:string;agency:string;href:string} & (
  {kind:Notice['kind'];n:Notice} | {kind:'law';edition:Edition}
)

export function section(path:string):Section {
  const segment = '/'+path.split('/')[1]
  return (Object.keys(paths) as Section[]).find(key=>paths[key]===segment) ?? 'home'
}

export function library(catalog:Catalog, simulation:boolean):Item[] {
  const result:Item[] = notices(simulation).map(n=>({
    id:n.id, kind:n.kind, title:n.title, agency:n.agency, href:paths[n.kind]+'/'+n.id, n,
  }))
  for(const edition of catalog.editions.toSorted((a,b)=>b.record.effective.localeCompare(a.record.effective))) {
    const r=edition.record
    result.push({id:'law:'+r.kind+':'+r.serial,kind:'law',title:r.title,agency:r.agency,
      href:'/laws/'+(r.kind==='법령'?'law-':'rule-')+r.serial,edition})
  }
  return result
}

export function webPath(path:string) {
  return import.meta.env?.MODE==='web'&&!path.endsWith('/')?path+'/':path
}

export function mentorLink(item:Item) {
  return webPath(paths.mentor)+'?item='+encodeURIComponent(item.id)
}

export const sectionHelp:Record<Category,string> = {
  support:'모집 기간과 지원 대상을 확인하고 신청에 필요한 자료를 준비하세요.',
  benefit:'취업·주거·교육부터 창업 상담과 장비 이용까지, 지원 조건과 신청 방법을 살펴보세요.',
  policy:'부처별 발표와 통합공고를 읽고 우리 사업에 필요한 지원 분야를 살펴보세요.',
  law:'법률과 시행령의 시행일을 비교하고 조문별 검토 사항을 확인하세요.',
}

export function publicItem(item:Item) {
  return item.kind==='law' ? item.edition.origin==='reference' && !!item.edition.pack && !!officialLink(item.edition.record)
    : !!noticeSource(item.n)
}

export function forMentor(item:Item) {
  return publicItem(item) && (item.kind==='law'||item.n.status!=='cancelled')
}
