import type { Edition } from './catalog.ts'
import type { Notice } from './company.ts'
import { purposes, regions, sectors, sizes, type Purpose } from './company.ts'
import { tags, topics } from './logic.ts'

export const categories = {support:'지원사업',benefit:'지원제도',policy:'정책 소식',law:'법령·규정'} as const
export type Category = keyof typeof categories
export { purposes, type Purpose }

interface Description {
  purposes: Purpose[]
  target: string
  method: string
  keywords: string[]
}

// Descriptors summarize the curated notice. Purpose tags describe what an
// applicant seeks, while method describes what the notice actually offers.
const descriptions: Readonly<Record<string, Description>> = {
  'seoul-ir': {
    purposes:['startup','global','funds'], target:'서울 AI·딥테크 스타트업',
    method:'해외 공동 전시 및 투자 발표', keywords:['투자 유치','4YFN','바르셀로나','해외 투자자','전시회'],
  },
  'gangwon-ir': {
    purposes:['startup','mentoring','funds'], target:'강원 연구개발특구 창업·이전 계획 기업 및 예비창업자',
    method:'기업 진단 및 모의 투자 발표 피드백', keywords:['투자 유치 준비','배치 프로그램','기업 진단','특구','춘천','원주','강릉'],
  },
  'startup-policy': {
    purposes:['startup','funds','tech','space'], target:'예비창업자·창업기업',
    method:'사업화·연구개발·보육 공간·자금 분야 통합 안내', keywords:['창업지원','통합공고','R&D','사업화','연구개발','보육','자금','융자'],
  },
  'export-policy': {
    purposes:['global','funds'], target:'중소기업·소상공인',
    method:'해외 전시회·온라인 판로·수출 바우처 안내', keywords:['수출 지원','해외 시장','전시회','판로','바우처','통합공고'],
  },
  'demo-ai': {
    purposes:['startup','tech','funds'], target:'생성형 AI 초기 창업기업',
    method:'제품 실증 비용 지원', keywords:['AI','생성형','초기 창업','제품 실증','실증 계획','비용 지원'],
  },
  'demo-make': {
    purposes:['tech','space','funds'], target:'부산 소재 제조 중소기업',
    method:'공정 진단 및 장비 연동 비용 지원', keywords:['제조','공정 개선','장비','공장','바우처','디지털 기술'],
  },
  'demo-team': {
    purposes:['startup','mentoring'], target:'예비창업팀',
    method:'사업모델 워크숍 및 멘토링', keywords:['예비창업','아이디어 검증','교육','사업모델','고객 인터뷰'],
  },
  'demo-advice': {
    purposes:['startup','mentoring'], target:'예비·초기 창업자',
    method:'창업 상담 및 멘토링', keywords:['가상 제도','창업 상담','창업 자문','멘토링','예비창업','초기 창업'],
  },
  'demo-facility': {
    purposes:['tech','space'], target:'중소기업',
    method:'공동 장비 이용료 감면', keywords:['가상 제도','공동 장비','장비 이용','비용 감면','이용료 감면','연구개발','기술개발'],
  },
}

function companyType(n: Notice) {
  const size = n.rules.size
  return size === 'operating' ? '기창업' : size ? sizes[size] : ''
}

export function describe(n: Notice): Description {
  if (n.guide) return {...n.guide,purposes:[...n.guide.purposes],keywords:[...n.guide.keywords]}
  if (Object.hasOwn(descriptions,n.id)) {
    const d = descriptions[n.id]
    return {...d,purposes:[...d.purposes],keywords:[...d.keywords]}
  }
  const target = [n.rules.region && regions[n.rules.region], n.rules.sector && sectors[n.rules.sector], companyType(n)]
    .filter(Boolean).join(' · ')
  return {purposes:[],target:target || '대상 확인',method:n.benefit || '지원 방식 확인',keywords:[]}
}

const all: Category[] = ['support','benefit','policy','law']
const aliases: Readonly<Record<string,Category[]>> = {
  정부정책:all,
  정책지원:['support','benefit'],
  사업지원:['support'],
}

// Common search compounds have explicitly reviewed word boundaries.
// Both halves must occur in the registered material, so an unknown topic
// such as youth housing cannot become a general youth program match.
const everydayCompounds:Readonly<Record<string,string[]>> = {
  청년창업:['청년','창업'],창업자금:['창업','자금'],사업자금:['사업','자금'],
  창업지원금:['창업','지원금'],사업화자금:['사업화','자금'],창업교육:['창업','교육'],
  예비창업교육:['예비창업','교육'],온라인교육:['온라인','교육'],창업멘토링:['창업','멘토링'],
  창업상담:['창업','상담'],수출지원:['수출','지원'],소상공인지원:['소상공인','지원'],
  청년지원:['청년','지원'],청년월세:['청년','월세'],월세지원:['월세','지원'],
  청년주거:['청년','주거'],주거지원:['주거','지원'],생활비지원:['생활비','지원'],
  교육비지원:['교육비','지원'],청년교육비:['청년','교육비'],학자금지원:['학자금','지원'],
  청년카페:['청년','카페'],청년창업지원:['청년','창업','지원'],카페창업:['카페','창업'],
  취업훈련:['취업','훈련'],취업교육:['취업','교육'],직무교육:['직무','교육'],
  구직등록:['구직','등록'],주거급여신청:['주거급여','신청'],교육비신청:['교육비','신청'],
  대학생장학금:['대학생','장학금'],장학금신청:['장학금','신청'],
}
const everydaySynonyms:Readonly<Record<string,string[]>> = {
  대출:['융자'],융자:['대출'],교육:['강의','수강'],
}

const normalize = (s:string) => s.normalize('NFKC').toLowerCase().replace(/[\s·・ㆍᆞ]+/g,'')

function searchTerms(query: string) {
  const compact = normalize(query)
  if (Object.hasOwn(aliases,compact)) return [compact]
  const words = query.normalize('NFKC').split(/[\s·・ㆍᆞ,]+/).map(normalize).filter(Boolean)
  // Recognize category aliases both with and without whitespace.
  const terms: string[] = []
  for (let i = 0; i < words.length; i++) {
    const combined = words[i] + (words[i+1] ?? '')
    if (i+1 < words.length && Object.hasOwn(aliases,combined)) {
      terms.push(combined)
      i++
    } else terms.push(words[i])
  }
  return terms
}

function fieldMatch(term:string,fields:string[]) {
  const match=(word:string)=>[word,...(Object.hasOwn(everydaySynonyms,word)?everydaySynonyms[word]:[])]
    .some(candidate=>fields.some(field=>field.includes(candidate)))
  return match(term)||Object.hasOwn(everydayCompounds,term)&&everydayCompounds[term].every(match)
}

function search(category: Category, query:string, fields:string[]) {
  const normalized = fields.map(normalize)
  return searchTerms(query).every(term => Object.hasOwn(aliases,term)
    ? aliases[term].includes(category)
    : fieldMatch(term,normalized))
}

function noticeSearch(n:Notice,query:string,includePurposeLabels:boolean) {
  const d = describe(n)
  const r = n.rules
  return search(n.kind,query,[n.title,n.agency,n.summary,n.benefit,n.id,categories[n.kind],
    d.target,d.method,...d.keywords,...(includePurposeLabels?d.purposes.map(p=>purposes[p]):[]),
    n.published,n.start ?? '',n.end ?? '',n.source && 'bizinfo' in n.source?n.source.bizinfo:'',
    ...n.guide?.details.flat() ?? [],
    r.region ? regions[r.region] : '',r.sector ? sectors[r.sector] : '',companyType(n),
    r.service ? tags[r.service] : '',r.since ?? '',r.asOf ?? '',...r.verify ?? [],
  ])
}

export function searchNotice(n: Notice,query:string): boolean {
  return noticeSearch(n,query,true)
}

// Visitor text search uses registered textual evidence. Purpose tags remain
// available through the dedicated purpose filter and mentor categorization.
export function searchPublicNotice(n:Notice,query:string):boolean {
  return noticeSearch(n,query,false)
}

export function searchLaw(e: Edition,query:string): boolean {
  const r = e.record
  const p = e.pack
  return search('law',query,[categories.law,purposes.compliance,'컴플라이언스','법규','국가법령정보센터',
    r.title,r.agency,r.kind,r.serial,r.law_id,r.number,r.change,r.url,r.effective,r.published,r.checked_at,
    p ? topics[p.topic] : '',p?.summary ?? '',
    ...(p?.criteria.flatMap(c=>[c.id,c.article,c.question,c.action,tags[c.tag]]) ?? []),
  ])
}
