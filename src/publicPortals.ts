import type { CollectionFilters } from './useDiscoveryState.ts'
import { compactMentorText, mentorRegions, sensitiveMentorQuestion } from './mentorQuery.ts'

// These are home pages for independent searches. They are never imported as
// notices, counted as matches or used as evidence of availability or eligibility.
export const portals={
  youth:{label:'온통청년',href:'https://www.youthcenter.go.kr/'},
  seoul:{label:'청년몽땅정보통',href:'https://youth.seoul.go.kr/'},
  welfare:{label:'복지로',href:'https://www.bokjiro.go.kr/'},
  services:{label:'정부24',href:'https://plus.gov.kr/'},
  policy:{label:'대한민국 정책브리핑',href:'https://www.korea.kr/'},
  startup:{label:'K-Startup',href:'https://www.k-startup.go.kr/'},
  business:{label:'기업마당',href:'https://www.bizinfo.go.kr/'},
  laws:{label:'국가법령정보센터',href:'https://www.law.go.kr/'},
  dart:{label:'전자공시시스템 DART',href:'https://dart.fss.or.kr/'},
} as const

export function searchPortals({term,kind,purpose,region}:Pick<CollectionFilters,'term'|'kind'|'purpose'|'region'>) {
  const q=compactMentorText(term)
  if(!q||sensitiveMentorQuestion(term))return []
  if(/(?:^|[^a-z])(?:open)?dart(?:$|[^a-z])|^다트$|전자공시|기업공시|기업분석|사업보고서|재무제표|재무상태표|손익계산서|재무분석|영업이익|부채비율/.test(q))return [portals.dart]
  if(kind==='law'||purpose==='compliance'||/법령|규정|법률|시행령|시행규칙|기본법|보호법|법제\d+조/.test(q))return [portals.laws]
  const keys=new Set<keyof typeof portals>()
  if(/청년|대학생|취준생|취업준비생/.test(q)){
    keys.add('youth')
    const locations=new Set(mentorRegions(term))
    if(region!=='all')locations.add(region)
    if(locations.size===1&&locations.has('서울')&&!/서울(?:시)?(?:은|을)?(?:제외|빼고)/.test(q))keys.add('seoul')
  }
  if(/창업|스타트업|예비사업자|startup/.test(q)||purpose==='startup')keys.add('startup')
  if(/복지|돌봄|생계|주거|임대|월세|장애인|육아|출산|보육|기초생활|노인/.test(q)||purpose==='living')keys.add('welfare')
  if(/소상공인|자영업|중소기업|사업자|기업지원|수출|사업화|정책자금/.test(q)||kind==='support')keys.add('business')
  if(kind==='policy'||/정책소식|정책뉴스|정책브리핑/.test(q))keys.add('policy')
  if(!keys.size||kind==='benefit'||keys.has('welfare'))keys.add('services')
  return [...keys].slice(0,3).map(key=>portals[key])
}
