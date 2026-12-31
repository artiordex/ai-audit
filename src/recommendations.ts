import { personalAudience, screen, type Notice, type Profile, type Reason } from './company.ts'
import { describe, type Purpose } from './discovery.ts'
import type { Item } from './library.ts'
import { dateToday } from './logic.ts'
import type { Service } from './model.ts'
import { noticeSource } from './notices.ts'
import { currentProgramCandidate } from './sourceDates.ts'
import { individualProgramPurpose, recommendationTarget } from './recommendationTarget.ts'

type ProgramItem = Item & { kind: 'support' | 'benefit'; n: Notice }

export interface Recommendation {
  item: ProgramItem
  interests: Purpose[]
  audienceReference: boolean
  matched: Reason[]
  unverified: Reason[]
  basis:'conditions'|'target'|'interest'
  structuredUnknown:number
  targetConflict:boolean
  targetUnknown:number
}

const basisOrder={conditions:0,target:1,interest:2}
function compare(a: Recommendation, b: Recommendation) {
  return Number(a.targetConflict)-Number(b.targetConflict)||Number(b.interests.length>0)-Number(a.interests.length>0) ||
    basisOrder[a.basis]-basisOrder[b.basis] ||
    a.targetUnknown-b.targetUnknown ||
    b.interests.length-a.interests.length ||
    b.matched.length-a.matched.length ||
    a.structuredUnknown-b.structuredUnknown ||
    Number(b.audienceReference)-Number(a.audienceReference) ||
    (a.item.n.end ?? '9999-12-31').localeCompare(b.item.n.end ?? '9999-12-31') ||
    a.item.id.localeCompare(b.item.id)
}

export function recommend(items: Item[], profile: Profile, services: Service[], today=dateToday()): Recommendation[] {
  if (!profile.preferences) return []
  const preferences=profile.preferences
  const audience=preferences.audience
  const personal=personalAudience(audience)
  const results:Recommendation[]=[]

  for (const item of items) {
    if (item.kind!=='support' && item.kind!=='benefit') continue
    const n=item.n
    const source=noticeSource(n)
    if (!source||!currentProgramCandidate(n,today)) continue

    const description=describe(n)
    const {reasons}=screen(n,profile,services,today)
    if (reasons.some(reason=>reason.verdict==='miss')) continue
    const matched=reasons.filter(r=>r.verdict==='match')
    const target=recommendationTarget(description.target,n,profile,matched.some(reason=>reason.label==='기업 유형'))
    if(target.mismatch)continue
    const {audienceReference}=target
    // For youth and individual audiences, a program must explicitly mention
    // a corresponding personal target, and must not require an operating company.
    if (personal && (!audienceReference || n.rules.size==='small' || n.rules.size==='operating')) continue
    if (audience==='founder' && !audienceReference && n.rules.size!=='planned') continue

    const interests=preferences.interests.filter(p=>description.purposes.includes(p))
    // Personal service interests are explicit choices. A broadly matching
    // applicant type cannot introduce an unrelated employment or living topic.
    if(personal&&preferences.interests.length&&!interests.length&&
      (preferences.interests.some(individualProgramPurpose)||description.purposes.some(individualProgramPurpose)))continue
    if (!interests.length && !matched.length && !audienceReference) continue

    const basis=matched.length?'conditions':audienceReference?'target':'interest'
    const structured=reasons.filter(r=>r.verdict==='unknown')
    const structuredUnknown=structured.filter(reason=>reason.label!=='추가 확인').length
    const unverified=[...structured,...target.unverified]
    if(basis==='interest'&&!target.unverified.some(reason=>reason.label==='대상 안내'))unverified.push({
      label:'대상 안내',verdict:'unknown',detail:'등록된 지원 대상과 설정한 유형의 일치 여부를 원문에서 확인하세요.',
    })
    results.push({item:{...item,kind:item.kind},interests,audienceReference,matched,unverified,basis,structuredUnknown,
      targetConflict:target.conflict,targetUnknown:unverified.length-structured.length})
  }
  return results.sort(compare)
}
