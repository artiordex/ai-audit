import { personalAudience, type Company, type Notice } from './company.ts'
import { registeredLaw, registeredNotice } from './companyImpact.ts'
import type { Edition } from './catalog.ts'
import type { Desk } from './deskBackup.ts'
import { parseImpactReviewKey, validImpactReviews, type ImpactReviews } from './impactReview.ts'
import { lawEditionStatus } from './lawImpact.ts'
import type { Item } from './library.ts'
import { tagMatch } from './logic.ts'
import type { Service } from './model.ts'
import { earlierNoticeEditions } from './notices.ts'

interface ArchiveContext {
  title:string
  task:string
  reason:string
  href?:string
}

function findNoticeVersion(notice:Notice,version:number,today:string) {
  if(!registeredNotice(notice,today)||version>notice.version)return undefined
  // The common edition lookup validates each source-family link and checks
  // dated editions across any undated entries in the stored history.
  const candidate=[notice,...earlierNoticeEditions(notice)].find(item=>item.version===version)
  return candidate&&registeredNotice(candidate,today)?candidate:undefined
}

export function impactReviewArchiveContext(key:string,items:Item[],editions:Edition[],desk:Desk,services:Service[],today:string):ArchiveContext {
  const parsed=parseImpactReviewKey(key)
  if(!parsed||parsed.company!==desk.company)return {title:'이전 검토 기록',task:'',reason:'현재 검토 범위 밖'}
  const profile=desk.profiles[desk.company]
  const personal=personalAudience(profile.preferences?.audience)
  if(parsed.kind==='law'){
    const registered=editions.filter(edition=>registeredLaw(edition,today))
    const edition=registered.find(({record})=>record.kind===parsed.recordKind&&record.serial===parsed.serial)
    const criterion=edition?.pack?.criteria.find(item=>item.id===parsed.criterionId)
    const service=services.find(service=>service.id===parsed.serviceId)
    const status=edition?lawEditionStatus(registered,edition,today):undefined
    const reason=personal?'개인 유형의 기업 기록':
      !edition?'공개 판본 확인 필요':
        status==='historical'?'이전 등록 판본':status==='ambiguous'?'판본 관계 확인 필요':
          !criterion?'조문 검토 기준 미등록':
            !profile.services.includes(parsed.serviceId)?'선택 서비스 범위 밖':
              !service||!tagMatch(service,criterion.tag)?'서비스 특성 확인 필요':'현재 검토 후보 범위 밖'
    const item=edition&&items.find(item=>item.kind==='law'&&item.edition.record.kind===parsed.recordKind&&
      item.edition.record.serial===parsed.serial&&!!item.edition.pack?.criteria.length)
    return {title:edition?.record.title??'이전 법령 판본 '+parsed.serial,
      task:[edition?.record.number||'일련번호 '+parsed.serial,criterion?.article||parsed.criterionId,
        service?.name||parsed.serviceId].join(' · '),
      reason,...(item?{href:item.href}:{})}
  }
  const current=items.filter(item=>item.kind==='policy'&&item.id===parsed.noticeId)
    .sort((a,b)=>a.kind==='policy'&&b.kind==='policy'?b.n.version-a.n.version:0)[0]
  const latest=current?.kind==='policy'?current.n:undefined
  const known=latest&&findNoticeVersion(latest,parsed.version,today)
  const notice=known&&registeredNotice(known,today)?known:undefined
  const reason=personal?'개인 유형의 기업 기록':
    !latest||!registeredNotice(latest,today)?'공개 정책 확인 필요':
      latest.version!==parsed.version?'이전 등록판':latest.status==='cancelled'?'취소된 정책 안내':
        !notice?.checklist[parsed.index]?'등록 확인 항목 변경':'기업 조건 또는 검토 범위 변경'
  const title=notice?.title??(latest&&registeredNotice(latest,today)?
    '이전 정책 기록 · 현재 자료명 '+latest.title:'이전 정책 '+parsed.noticeId)
  return {title,
    task:'등록판 v'+parsed.version+' · '+(notice?.checklist[parsed.index]??'확인 항목 '+(parsed.index+1)),
    reason,...(current&&notice&&latest?.version===parsed.version?{href:current.href}:{})}
}

export function deleteArchivedImpactReview(records:ImpactReviews,key:string,company:Company,activeKeys:ReadonlySet<string>) {
  if(!validImpactReviews(records,company)||activeKeys.has(key)||parseImpactReviewKey(key)?.company!==company||
    !Object.hasOwn(records,key))return
  const updated={...records}
  delete updated[key]
  return updated
}
