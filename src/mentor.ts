import { publicItem, type Item } from './library.ts'
import { regions, sectors, sizes } from './company.ts'
import { noticePeriodState, noticeSourceReview, sourceReview } from './sourceDates.ts'
import { articleLabel, articleTitles } from './catalog.ts'
import { categories, describe, purposes, searchLaw, type Category, type Purpose } from './discovery.ts'
import { dateToday, tags, topics } from './logic.ts'
import { memberAdvice, mentorWork, personalMentorRequest, type MentorPersonalization, type MentorPersonalRequest, type MentorWork, type PersonalAdvice } from './mentorPersonalization.ts'
import { memberReviewAdvice, reviewMentorRequest, type MentorReviewAdvice, type MentorReviewContext } from './mentorReview.ts'
import { cancelledNotice } from './agenda.ts'
import { registeredLaw } from './companyImpact.ts'
import { lawEditionStatus } from './lawImpact.ts'
import { ambiguousMentorQuestion, compactMentorText as compact, lawFamily, mentorArticle, mentorAudiences,
  mentorAudienceEvidence, mentorAudienceTerm, mentorFollowup, mentorOverlapQuestion, mentorRegionEvidence, mentorRegions, mentorSubjectForAudience, mentorSubjectForRegion,
  sensitiveMentorQuestion, type MentorAudience, type MentorRegion } from './mentorQuery.ts'
import { mentorRecruitmentFollowup, mentorRecruitmentTopic, recruitmentMatches, requestedRecruitment, type RecruitmentRange } from './mentorDates.ts'
import { individualOnlyTarget, individualProgramPurpose, individualTargetEvidence } from './recommendationTarget.ts'

export type Intent = 'eligibility' | 'deadline' | 'benefit' | 'prepare' | 'documents' | 'application' | 'outcome' | 'overlap' | 'law' | 'recommend' | 'unknown' | 'current'
type KnownIntent = Exclude<Intent,'unknown'|'current'|'overlap'>
type Vector = Map<string,number>
export type Advice = { intent:Intent; suggestions:Item[]; blocked:boolean; personal?:PersonalAdvice; work?:MentorWork; review?:MentorReviewAdvice;
  personalRequest?:MentorPersonalRequest;clarification?:'estimate'|'mixed'|'multiple-laws'|'edition'|'topic'|'region'|'audience'|'constraints'|'updated'|'date'|'overlap'|'detail';region?:MentorRegion;audience?:MentorAudience;recruitment?:RecruitmentRange }

// Synthetic questions only. Learn intent prototypes from character n-gram
// TF-IDF vectors, allowing Korean endings and spacing to vary.
const training: Record<KnownIntent,string[]> = {
  eligibility:[
    '신청 대상과 자격은 어떻게 되나요','우리 기업도 신청할 수 있나요','지원받을 수 있는 조건을 알려줘',
    '예비창업자가 이용할 수 있는 지원을 알려줘','어떤 기업이 지원 대상인지 궁금해',
    '자격 요건이 궁금해요','개인사업자도 대상인가요','지원 가능 여부와 제한 대상은 무엇인가요',
  ],
  deadline:[
    '언제까지 신청해야 하나요','접수 마감일이 언제야','신청 기간과 일정이 궁금해',
    '언제까지야','모집 기한이 몇 일인가요','접수가 언제 시작돼요','시행일이 언제부터인가요',
  ],
  benefit:[
    '얼마나 지원받는지 알려줘','어떤 혜택이 있나요','지원금 한도와 비용 감면이 궁금해요',
    '지원 내용은 무엇인지 알려줘','제공하는 서비스는 어떤 건가요','지원 금액이 얼마인가요',
  ],
  prepare:[
    '사업계획서는 어떻게 준비해요','선정 후 협약과 정산 의무를 알려줘','신청 전에 준비할 항목을 알려줘',
    '선정된 다음 해야 하는 일을 알려줘','후속 보고와 정산을 어떻게 준비해',
  ],
  documents:[
    '제출할 서류가 무엇인가요','신청에 필요한 서류를 알려줘','필수 제출서류가 궁금해','신청서와 첨부자료가 무엇인가요',
    '어떤 증빙자료를 내야 해','준비할 서류 목록을 알려줘',
  ],
  application:[
    '어떻게 신청해','신청 방법과 절차가 궁금해','어디서 접수하나요','접수 경로를 알려줘',
    '신청 사이트와 접수처가 어디야','온라인으로 신청하는 방법',
  ],
  outcome:[
    '신청 후 결과 발표 일정이 언제인가요','접수 결과는 언제 확인해','심사 처리 기간이 궁금해',
    '선정 결과가 언제 나와','접수 후 진행 상태와 후속 일정을 알려줘',
  ],
  law:[
    '개인정보 처리방침은 무엇을 점검해','법령 적용 여부를 확인하고 싶어','시행령과 법률의 의무 사항을 알려줘',
    'AI 기본법 검토 기준과 조항이 궁금해','규정과 컴플라이언스 점검 사항은 무엇인가요',
    '개인정보 수집 이용 규정과 처리 의무','고영향 인공지능 서비스의 고지 의무',
  ],
  recommend:[
    '창업 공간을 찾고 있어','어떤 지원사업이 있는지 추천해줘','서울 AI 기업 투자 유치 지원',
    '연구개발이나 실증에 도움이 되는 사업을 찾고 싶어','해외 진출 수출 지원 프로그램을 추천해줘',
    '창업 정책을 찾아줘','멘토링과 교육 프로그램을 알아보고 싶어','정부 정책 추천',
  ],
}

function grams(text:string): Vector {
  const s = [...compact(text)]
  const features:Vector = new Map()
  for (const size of [2,3]) {
    for(let i=0;i+size<=s.length;i++) {
      const gram = s.slice(i,i+size).join('')
      features.set(gram,(features.get(gram) ?? 0)+1)
    }
  }
  return features
}

function documentWeights(documents:Vector[]) {
  const df:Vector = new Map()
  for(const doc of documents) for(const term of doc.keys()) df.set(term,(df.get(term) ?? 0)+1)
  return inverseDocumentWeights(df,documents.length)
}

function inverseDocumentWeights(frequencies:Vector,count:number):Vector {
  return new Map([...frequencies].map(([term,freq])=>[term,1+Math.log((count+1)/(freq+1))]))
}

function unit(v:Vector):Vector {
  const length = Math.sqrt([...v.values()].reduce((sum,x)=>sum+x*x,0))
  return new Map([...v].map(([term,x])=>[term,length ? x/length : 0]))
}
function weighted(v:Vector,idf:Vector) {
  return unit(new Map([...v].filter(([term])=>idf.has(term)).map(([term,n])=>[term,(1+Math.log(n))*idf.get(term)!])))
}
function dot(a:Vector,b:Vector) {
  return [...a].reduce((score,[term,x])=>score+x*(b.get(term) ?? 0),0)
}
const model = (() => {
  const groups = Object.entries(training).map(([intent,utterances])=>({intent:intent as KnownIntent, docs:utterances.map(grams)}))
  const idf = documentWeights(groups.flatMap(g=>g.docs))
  const centroids = groups.map(({intent,docs})=>{
    const sum:Vector = new Map()
    for(const doc of docs) for(const [term,weight] of weighted(doc,idf)) {
      sum.set(term,(sum.get(term) ?? 0)+weight/docs.length)
    }
    return {intent,vector:unit(sum)}
  })
  return {idf,centroids}
})()

// Explicit linguistic cues handle short follow-up questions that contain very
// few n-grams. The learned prototypes cover the broader phrasing.
const cues:Record<KnownIntent,RegExp> = {
  eligibility:/대상|자격|요건|지원가능|신청가능|받을수|이용할수|지원받을수|해당되|신청할수/,
  deadline:/언제|몇일까지|마감|접수기간|신청기한|시행일|시작일|종료일|모집기한/,
  benefit:/얼마|혜택|지원금액|지원내용|지원금한도|지원규모|무엇을받|어떤지원.*받/,
  prepare:/사업계획서|선정후|정산|협약|후속보고|준비항목|무엇을준비/,
  documents:/서류|신청서|첨부자료|제출자료|준비자료|구비서류|증빙자료|신청서식|제출서식|신청양식|제출양식/,
  application:/신청방법|신청경로|접수방법|접수경로|접수처|신청절차|접수절차|이용방법|이용경로|이용절차|어디서신청|어디로제출|온라인접수|이메일접수/,
  outcome:/신청결과|접수결과|심사결과|선정결과|결과발표|결과일정|결과.*(?:언제|확인|나오|발표)|발표일|처리일정|처리기간|진행상태|후속일정/,
  law:/개인정보|처리방침|인공지능기본법|ai기본법|법령|법률|시행령|컴플라이언스|의무사항|규정|고영향|조항|법적의무|제\d+조/,
  recommend:/추천|찾고있|찾아줘|어떤지원|알아보고|지원사업|지원제도|지원정책/,
}
function classify(q:string):Intent {
  const text = compact(q)
  if(cues.outcome.test(text)&&!/(?:마감|접수기간|신청기간|모집기한)/.test(text))return 'outcome'
  if(cues.application.test(text))return 'application'
  if(cues.documents.test(text))return 'documents'
  if(/준비항목|준비할항목|준비해야할항목|준비사항|준비할사항|무엇을준비|뭐부터준비|선정후|후속보고|정산|협약/.test(text))return 'prepare'
  const v = weighted(grams(text),model.idf)
  const scores = model.centroids.map(({intent,vector})=>({
    intent, score:dot(v,vector)+(cues[intent].test(text) ? 0.42 : 0),
  })).sort((a,b)=>b.score-a.score)
  return scores[0].score >= 0.12 ? scores[0].intent : 'unknown'
}

type CompanySizeRequest='sme'|'nonSme'
function explicitCompanySizeRequest(question:string,intent:Intent):CompanySizeRequest|undefined {
  const text=compact(question)
  if(!text.includes('중소기업'))return undefined
  // Keep the boundary after 외 so 외국인, 외식업 and 외주 remain topics.
  const exclusion=/중소기업[은는이가을를도]?\s*(?:이?외(?=$|\s|[의에엔도,])|제외|아닌|아니라|아님)/u.test(question.normalize('NFKC'))
  if(intent==='eligibility')return exclusion?undefined:'sme'
  if(intent==='recommend'&&/(?:추천|찾아|찾고|보여|목록)/u.test(text))return exclusion?'nonSme':'sme'
}

// Keep the subject of a question and remove generic request phrases. In
// particular, deadline/eligibility wording alone does not establish relevance.
const requestParts = [
  '안녕하세요','어떻게 신청해요','어떻게 신청해','어떻게 신청','어떻게 접수',
  '신청할 수 있는','이용할 수 있는','지원받을 수 있는','신청할 수 있나요','이용할 수 있나요',
  '받을 수 있나요','신청할 수 있어','이용할 수 있어','받을 수 있어',
  '언제까지야','언제까지인지','언제까지','몇 일까지','마감일','마감','접수 기간','신청 기간','신청 기한',
  '모집 기한','시행일','접수 마감일','지원 대상','자격 요건','신청 방법','접수 방법','신청 절차',
  '지원 내용','지원 혜택','어떤 혜택','어떤 지원','무슨 지원','무엇을 점검해','무엇을 준비해',
  '뭐가 필요해','알려주세요','알려줘','설명해줘','추천해줘','찾아주세요','찾아줘','찾고 있어요',
  '찾고 있어','궁금해요','궁금해','신청 가능','준비 서류','필요 서류','제출 서류','어떻게',
  '무엇인가요','무엇인지','뭔가요','뭐야','가능한가요','얼마나','얼마','언제','지원사업',
  '지원제도','정부정책','정책지원','사업지원','정책 소식','받아','받는','받을','신청','지원',
  '추천','조건','대상','자격','준비','서류','혜택','의무사항','점검사항','그 사업','그 제도','에게 맞는','에 맞는','맞는','적합한',
  '그건','이 사업','이 제도','이건','이거','그거',
  '오늘 신청 가능한','오늘 접수 가능한','지금 신청 가능한','지금 접수 가능한','현재 신청 가능한','현재 접수 가능한',
  '현재 모집 중인','지금 모집 중인','모집 중인','접수 중인','7일 이내 마감하는','일주일 내 마감하는','이번 주 마감하는','마감 임박',
  '사업자등록 전','사업자등록 없이','사업자등록번호 없이','에 있는','그럼','그러면','신청할 수 있을까','신청 가능해',
  '적용되나요','적용돼요','적용돼','적용되나','적용되는지','법 조항','법적 의무','조항',
  '준비 항목','준비할 항목','준비해야 할 항목','준비 사항','준비할 사항',
  '오늘','내일','모레','이번 주','다음 주','이번 달','다음 달','올해','내년',
  '신청 후 결과','접수 후 결과','선정 결과','심사 결과','접수 결과','신청 결과','결과 발표 일정','결과 발표','결과 일정','결과 확인',
  '처리 일정','처리 기간','진행 상태','후속 일정','언제 결과','결과는 언제 나와','결과가 언제 나와','결과','처리','발표 일정','발표일','나오는지','나와요','나와','발표돼',
  '어디서 신청','어디에 신청','어디로 신청','어디서 접수','어디에 접수','어디로 접수','신청 경로','접수 경로','접수처','신청 방법','접수 방법','신청 절차','접수 절차',
  '필수 서류','제출 서류','신청 서류','준비 서류','첨부 서류','구비 서류','증빙 자료','제출 자료','준비 자료','신청서 양식','신청 서식','제출 서식','첨부 자료',
].map(compact).sort((a,b)=>b.length-a.length)
const requestPattern = new RegExp(requestParts.join('|'),'gu')

function subject(q:string) {
  return compact(q).replace(requestPattern,'')
    .replace(/(?:인가요|있나요|있어요|인가|이야|나요|일까요|해요|에서|해|야|어|아|는|은|을|를|가|이|의|에|도|좀)+$/u,'')
}

const purposeCues:Record<Purpose,RegExp> = {
  startup:/창업|예비기업/,
  funds:/투자|자금|융자|대출|지원금/,
  tech:/기술개발|연구개발|rnd|실증|공정개선|시제품/,
  space:/공간|시설|장비|입주|보육/,
  global:/해외|수출|글로벌|전시회|해외진출/,
  mentoring:/멘토링|상담|자문|교육|워크숍/,
  compliance:cues.law,
  employment:/취업|구직|직업훈련|직무훈련|직업교육|실업|이직|일자리|내일배움카드|직업능력개발/,
  living:/주거|월세|전세|임대주택|주택지원|주택임차|생활비|생활안정|생활지원|교육비|학비|장학금|급식비|방과후/,
}

// Shared personal-purpose categories still contain distinct services. A
// household or an employment-status reference alone cannot establish that
// the program provides the specific service the question asks about.
const individualTopics=[
  /주거|월세|전세|임대주택|임대차|주택지원|주택임차/,
  /교육비|급식비|방과후|초등학교|중학교|고등학교|초중고/,
  /장학금|국가근로|근로장학|장학재단|장학생/,
  /직업훈련|직무훈련|내일배움카드|직업능력개발|직업교육|훈련비/,
  /구직촉진수당|국민취업지원제도|국취제/,
  /구직등록|직업소개|취업알선/,
]

function itemText(item:Item): {high:string[]; low:string[]; purposes:Purpose[]; searchFields?:string[]} {
  if(item.kind==='law') {
    const r = item.edition.record
    const p = item.edition.pack
    return {
      high:[item.title,item.agency,r.number,r.serial,r.kind,purposes.compliance,p ? topics[p.topic] : ''],
      low:[r.effective,r.published,p?.summary ?? '',...(p?.criteria.flatMap(c=>[c.article,c.id,c.question,c.action,tags[c.tag]]) ?? [])],
      purposes:['compliance'],
    }
  }
  const n = item.n
  const d = describe(n)
  const r = n.rules
  return {
    high:[item.title,item.agency,d.target,d.method,...d.keywords,...d.purposes.map(p=>purposes[p])],
    low:[n.summary,n.benefit,n.rules.region ?? '',...n.rules.verify ?? [],...n.guide?.details.flat() ?? [],...n.checklist],
    purposes:d.purposes,
    searchFields:[n.title,n.agency,n.summary,n.benefit,n.id,categories[n.kind],
      d.target,d.method,...d.keywords,...d.purposes.map(p=>purposes[p]),n.published,n.start ?? '',n.end ?? '',
      n.source&&'bizinfo' in n.source?n.source.bizinfo:'',...n.guide?.details.flat() ?? [],
      r.region?regions[r.region]:'',r.sector?sectors[r.sector]:'',
      r.size==='operating'?'기창업':r.size?sizes[r.size]:'',r.service?tags[r.service]:'',r.since ?? '',r.asOf ?? '',...r.verify ?? []],
  }
}

type CatalogDocument = {
  item:Item
  highText:string
  lowText:string
  fields:string[]
  purposes:Purpose[]
  title:string
  searchText?:string
}

const discoveryNormalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[\s·・ㆍᆞ]+/g,'')
const noticeCompounds:Readonly<Record<string,readonly string[]>>={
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
const noticeSynonyms:Readonly<Record<string,readonly string[]>>={대출:['융자'],융자:['대출'],교육:['강의','수강']}

// The catalog is immutable for the lifetime of one advisor. Retain its field
// text only; query-specific features and candidate sets are short lived.
function catalogIndex() {
  const documents = new Map<Item,CatalogDocument>()
  const noticeDates=new WeakMap<Item,{today:string;period:string;fresh:boolean;current:boolean}>()
  function document(item:Item) {
    const existing=documents.get(item)
    if(existing) return existing
    const fields=itemText(item)
    const highFields=fields.high.map(compact)
    const lowFields=fields.low.map(compact)
    const entry={
      item,highText:highFields.join('\u0000'),lowText:lowFields.join('\u0000'),
      fields:[...highFields,...lowFields],
      purposes:fields.purposes,
      title:highFields[0],
      ...(fields.searchFields?{searchText:fields.searchFields.map(discoveryNormalize).join('\u0000')}:{ }),
    }
    documents.set(item,entry)
    return entry
  }
  function noticeTerm(item:Item,word:string) {
    if(item.kind==='law')return searchLaw(item.edition,word)
    const term=discoveryNormalize(word)
    if(term==='정부정책')return true
    if(term==='정책지원')return item.kind==='support'||item.kind==='benefit'
    if(term==='사업지원')return item.kind==='support'
    const entry=document(item)
    const contains=(value:string)=>entry.searchText?.includes(value)||!!noticeSynonyms[value]?.some(alias=>entry.searchText?.includes(alias))
    const compound=noticeCompounds[term]
    return compound?compound.every(contains):contains(term)
  }
  function noticeFacts(item:Item,today:string) {
    if(item.kind==='law')return undefined
    const existing=noticeDates.get(item)
    if(existing?.today===today)return existing
    const period=noticePeriodState(item.n,today).state
    const fresh=noticeSourceReview(item.n,today).status==='fresh'
    const facts={today,period,fresh,current:fresh&&(
      item.kind==='support'&&period==='open'||item.kind==='benefit'&&period==='benefit')}
    noticeDates.set(item,facts)
    return facts
  }
  function weights(docs:CatalogDocument[],terms:string[]) {
    // Only the current query's n-grams are needed for scoring. Count those
    // directly instead of materializing and retaining every catalog gram.
    const frequencies:Vector=new Map()
    for(const term of terms) {
      const count=docs.reduce((sum,doc)=>sum+Number(doc.highText.includes(term)||doc.lowText.includes(term)),0)
      if(count>0) frequencies.set(term,count)
    }
    return inverseDocumentWeights(frequencies,docs.length)
  }
  return {document,weights,noticeTerm,noticeFacts}
}

function restriction(q:string,intent:Intent): Category[] {
  if(/정책지원/.test(q)) return ['support','benefit']
  if(/사업지원|지원사업/.test(q)) return ['support']
  if(/지원제도/.test(q)) return ['benefit']
  if(/정책소식|정책안내|정책발표|정책브리핑/.test(q)) return ['policy']
  if(/정부정책/.test(q)) return ['support','benefit','policy','law']
  if(/교육프로그램|교육지원|상담지원|멘토링프로그램|창업지원/.test(q)&&!/(?:ai|인공지능)기본법|개인정보보호법|법령|법률|시행령|제\d+조/.test(q))return ['support','benefit','policy']
  if(cues.law.test(q) || intent==='law') return ['law']
  return ['support','benefit','policy']
}

function officialPreference(item:Item,today:string,intent:Intent,text:string,index?:ReturnType<typeof catalogIndex>) {
  if(item.kind==='law') {
    const r=item.edition.record
    const named=/개인정보보호법|(?:ai|인공지능)기본법|시행령/.test(text)
    const sameLevel=text.includes('시행령')===item.title.includes('시행령')
    return (item.edition.pack ? 0.19 : 0)+(r.effective && r.effective<=today ? 0.08 : -0.08)
      +(named && sameLevel ? 0.4 : 0)+(sourceReview(r.checked_at,today,r.published).status==='fresh'?0.08:-0.08)
  }
  const facts=index?.noticeFacts(item,today)
  const period=facts?.period??noticePeriodState(item.n,today).state
  if(period==='past')return -0.19
  if(period==='undated')return -0.10
  if(item.n.source) {
    const guidance = item.n.guide?.method ?? ''
    const limited = ['prepare','documents','application','outcome','eligibility','deadline'].includes(intent) && /참여자|진출자|선정자/.test(guidance)
      && !compact(item.title).includes(text) && !/도구|선정|참여자|진출/.test(text)
    const freshness=(facts?.fresh??(noticeSourceReview(item.n,today).status==='fresh'))?(period==='upcoming'?0.10:0.22):-0.10
    return freshness-(limited ? 0.25 : 0)
  }
  return 0
}

function overlapRecords(question:string,items:Item[],withdrawn:Item[],context?:Item) {
  const text=compact(question)
  const candidates=[...items,...withdrawn].filter(item=>item.kind==='support'||item.kind==='benefit')
  const matches=candidates.filter(item=>compact(item.title).length>=5&&text.includes(compact(item.title)))
  const names=[...new Set(matches.map(item=>compact(item.title)))]
  const explicitNames=names.filter(name=>!names.some(other=>other.length>name.length&&other.includes(name)&&(text.split(name).length-1)<2))
    .toSorted((a,b)=>text.indexOf(a)-text.indexOf(b))
  const named=explicitNames.flatMap(name=>{
    const item=items.find(candidate=>compact(candidate.title)===name)||withdrawn.find(candidate=>compact(candidate.title)===name)
    return item?[item]:[]
  })
  const namedTitles=new Set(named.map(item=>compact(item.title)))
  const rows=named.length<2&&context&&(context.kind==='support'||context.kind==='benefit')&&!namedTitles.has(compact(context.title))?
    [context,...named]:named
  const unique=rows.filter((item,index)=>rows.findIndex(other=>compact(other.title)===compact(item.title))===index)
  return unique.length<=3?unique:[]
}

type Advisor = (question:string,contextId?:string,today?:string,personal?:MentorPersonalization,review?:MentorReviewContext)=>Advice

export function createMentorAdvisor(items:Item[]):Advisor {
  const index=catalogIndex()
  const active=items.filter(item=>item.kind==='law'||!cancelledNotice(item.n))
  const withdrawn=items.filter(item=>item.kind!=='law'&&cancelledNotice(item.n))
  return (question,contextId,today=dateToday(),personal,review)=>{
    const advice=adviseCatalog(question,active,withdrawn,index,contextId,today,personal,review)
    if (!personal||advice.personal||advice.review||advice.blocked||!['prepare','documents','application','outcome'].includes(advice.intent)||!advice.suggestions.length) return advice
    const profile=personal.desk.profiles[personal.desk.company]
    const afterClose=advice.intent==='outcome'||/선정후|선정결과|신청결과|정산|협약|후속|보고/.test(compact(question))
    const work=profile.preferences?mentorWork(advice.suggestions[0],personal.desk,today,afterClose):undefined
    return work?{...advice,work}:advice
  }
}

export function advise(question:string,items:Item[],contextId?:string,today=dateToday()):Advice {
  return createMentorAdvisor(items)(question,contextId,today)
}

function adviseCatalog(question:string,items:Item[],withdrawn:Item[],index:ReturnType<typeof catalogIndex>,contextId:string|undefined,today:string,personal?:MentorPersonalization,review?:MentorReviewContext):Advice {
  const empty = {intent:'unknown' as const,suggestions:[],blocked:false}
  if(sensitiveMentorQuestion(question)) return {...empty,blocked:true}
  if(!question.trim() || question.length>500) return empty
  const text = compact(question).replace(/^정부정책지원$/,'정책지원')
  const ambiguity=ambiguousMentorQuestion(text)
  if(ambiguity)return {...empty,clarification:ambiguity}
  const reviewMode=reviewMentorRequest(text,contextId)
  if(reviewMode)return {intent:reviewMode==='deadline'?'deadline':reviewMode==='next'?'prepare':'law',
    suggestions:[],blocked:false,review:memberReviewAdvice(reviewMode,items,review,today)}
  if (personal?.desk.profiles[personal.desk.company].preferences) {
    const request=personalMentorRequest(text,contextId)
    if (request) {
      const answer=memberAdvice(request,items,personal,today)
      return {intent:request.mode==='recommend'?'recommend':'prepare',suggestions:answer.rows.map(row=>row.work.item),blocked:false,personal:answer,personalRequest:request}
    }
  }
  const context=items.find(item=>item.id===contextId)??withdrawn.find(item=>item.id===contextId)
  if(mentorOverlapQuestion(text))return {intent:'overlap',suggestions:overlapRecords(question,items,withdrawn,context),blocked:false,clarification:'overlap'}
  const followup=mentorFollowup(text,context?.kind==='law')
  if(followup)return context?{intent:followup,suggestions:[context],blocked:false}:
    ['documents','application','outcome','prepare'].includes(followup)?{...empty,intent:followup,clarification:'topic'}:empty
  if(context&&context.kind!=='law'&&mentorRecruitmentFollowup(text))return {intent:'deadline',suggestions:[context],blocked:false}
  const article=mentorArticle(text)
  const family=lawFamily(text)
  if(family.privacy&&family.ai)return {...empty,clarification:'multiple-laws'}
  if(article&&context?.kind==='law'&&!family.privacy&&!family.ai&&!family.level)return {intent:'law',suggestions:[context],blocked:false}
  if(article&&!family.privacy&&!family.ai&&!family.level&&/^제?\d+조/.test(text))return {...empty,clarification:'topic'}
  const predictedIntent=classify(question)
  const recruitment=predictedIntent==='outcome'&&!/(?:마감|접수기간|신청기간|모집기한)/.test(text)?undefined:requestedRecruitment(text,today)
  if(recruitment&&'ambiguous' in recruitment)return {...empty,clarification:'date'}
  // An explicitly named withdrawn record is historical evidence. It cannot
  // enter general recommendations or current recruitment results.
  const old=withdrawn.find(item=>subject(item.title).length>=4&&text.includes(compact(item.title)))
  if(old&&!recruitment) {
    const intent=classify(question)
    return {intent:intent==='unknown'?'recommend':intent,suggestions:[old],blocked:false}
  }
  if (!items.length&&!recruitment) return empty
  let intent = predictedIntent
  const audiences=mentorAudiences(text)
  if(audiences.length>1)return {...empty,clarification:'audience'}
  const audience=audiences[0]
  const regions=mentorRegions(question)
  if(regions.length>1)return {...empty,clarification:'region'}
  const region=regions[0]
  const normalizeTopic=(value:string)=>mentorSubjectForAudience(recruitment?mentorRecruitmentTopic(subject(value)):subject(value),audience)
  const originalTopic=normalizeTopic(text)
  const specificTopic=mentorSubjectForRegion(originalTopic,region)
  const topic=recruitment||specificTopic.length>=2?specificTopic:originalTopic
  if(!context&&topic.length<2&&['documents','application','outcome','prepare'].includes(intent))return {...empty,intent,clarification:'topic'}
  const placeQuestion=region&&!audience&&text.includes(region+'에서')&&/창업|입점|점포|공간|시설|장비|교육|상담|행사/.test(text)&&
    !/거주|소재|기업(?:이|가|도)?(?:신청|이용)|사업자(?:이|가|도)?(?:신청|이용)/.test(text)
  if(!recruitment&&context && topic.length<2 && intent!=='unknown' && intent!=='recommend') {
    return {intent,suggestions:[context],blocked:false}
  }

  const requested = (Object.keys(purposeCues) as Purpose[]).filter(p=>purposeCues[p].test(text))
  const individualRequested=requested.filter(individualProgramPurpose)
  const individualSubjects=individualTopics.filter(pattern=>pattern.test(text))
  const explicitEmployer=/기업|법인|사업주|고용주|소상공인|개인사업자/.test(text)
  const practicalIndividual=individualRequested.length>0&&!/정책소식|정책안내|정책발표|정책브리핑|법령|법률|시행령/.test(text)
  const categoriesAllowed:Category[]=recruitment?['support']:restriction(text,intent)
  const allowed=practicalIndividual&&categoriesAllowed.some(category=>category==='support'||category==='benefit')?
    categoriesAllowed.filter(category=>category==='support'||category==='benefit'):categoriesAllowed
  if(intent==='law'&&!allowed.includes('law'))intent='recommend'
  const constrained=region!==undefined||audience!==undefined
  const noMatch=constrained?{...empty,clarification:'constraints' as const,region,audience}:empty
  const round=topic.match(/\d+차/)?.[0]
  const year=topic.match(/20\d{2}/)?.[0]
  const activeRecommendation=!recruitment&&intent==='recommend'&&/추천|찾아|찾고있/.test(text)&&!round&&!year
  const lawScope=items.flatMap(item=>item.kind==='law'&&registeredLaw(item.edition,today)?[item.edition]:[])
  const companySizeRequest=explicitCompanySizeRequest(question,intent)
  const historicalRequest=!!year||/이전판본|구판|과거판본/.test(text)
  const population = items.filter(i=>allowed.includes(i.kind))
  const candidates = population.filter(i=>{
    if(i.kind!=='law') {
      const size=i.n.rules.size
      // `operating` includes SMEs, while a missing size does not prove a
      // conflict. Only explicit opposing size rules remove a candidate.
      if((companySizeRequest==='sme'&&size==='planned')||
        (companySizeRequest==='nonSme'&&size==='small'))return false
      const named=(practicalIndividual||region!==undefined)&&text.includes(compact(i.title))
      if(practicalIndividual&&!named){
        const description=describe(i.n)
        if(!individualRequested.some(purpose=>description.purposes.includes(purpose)))return false
        const offering=compact([i.title,description.method,...description.keywords,i.n.benefit].join(' '))
        if(individualSubjects.length&&!individualSubjects.some(pattern=>pattern.test(offering)))return false
        if(!audience&&explicitEmployer&&individualOnlyTarget(description.target,i.n))return false
        if(!audience&&!explicitEmployer){
          const genericEmployment=individualRequested.includes('employment')&&!individualRequested.includes('living')&&!individualSubjects.length
          if(!individualTargetEvidence(description.target,i.n,'personal')&&(genericEmployment||!individualOnlyTarget(description.target,i.n)))return false
        }
      }
      if(region){
        const evidence=mentorRegionEvidence(i.n,region)
        const localVenue=placeQuestion&&compact(i.title).includes(region)
        if(evidence==='none'||evidence==='mention'&&!named&&!localVenue)return false
      }
      if(audience&&!mentorAudienceEvidence(i.n,audience))return false
      if(recruitment&&(!publicItem(i)||!recruitmentMatches(i.n,recruitment,today)))return false
      if(activeRecommendation&&i.n.source&&(i.kind==='policy'?!index.noticeFacts(i,today)?.fresh:!index.noticeFacts(i,today)?.current))return false
      if(round&&!([i.title,i.n.period,...i.n.guide?.keywords??[]].some(field=>compact(field??'').includes(round))))return false
      return !year || [i.title,i.n.period,i.n.start,i.n.end,i.n.published].some(field=>field?.includes(year))
    }
    if(family.privacy&&i.edition.pack?.topic!=='privacy')return false
    if(family.ai&&i.edition.pack?.topic==='privacy')return false
    if(!historicalRequest&&lawEditionStatus(lawScope,i.edition,today)==='historical')return false
    if(year&&![i.edition.record.effective,i.edition.record.published].some(date=>date?.startsWith(year)))return false
    if(article && !i.edition.pack?.criteria.some(c=>articleLabel(c.article).split(' · ').includes(article))) return false
    if(family.level&&((family.level==='decree')!==i.title.includes('시행령')))return false
    return true
  })
  if(article&&(family.privacy||family.ai)) {
    const matching=candidates.filter(item=>item.kind==='law').sort((a,b)=>
      officialPreference(b,today,'law',text,index)-officialPreference(a,today,'law',text,index))
    return matching.length?{intent:intent==='deadline'?'deadline':'law',suggestions:matching.slice(0,3),blocked:false}:
      year?{...empty,clarification:'edition'}:empty
  }
  const recruitmentAdvice=(suggestions:Item[]):Advice=>({intent:'current',suggestions,blocked:false,region,audience,recruitment})
  const byRecruitmentDate=(a:Item,b:Item)=>a.kind!=='law'&&b.kind!=='law'?
    (recruitment?.mode==='opening'?(a.n.start??'').localeCompare(b.n.start??''):(a.n.end??'').localeCompare(b.n.end??'')):0
  if(recruitment&&(topic.length<2||audience&&mentorAudienceTerm(topic,audience))) {
    return recruitmentAdvice(candidates.toSorted(byRecruitmentDate).slice(0,3))
  }
  const categoryQuery = /^(정부정책|정책지원|사업지원|지원사업|지원제도|정책소식)$/.test(text)
  const generic = topic.length<2 && (categoryQuery || /추천|찾아/.test(text) && /지원|정책|창업|사업|제도|법령/.test(text))
  if(!candidates.length || topic.length<2 && !generic) return recruitment?recruitmentAdvice([]):
    year&&allowed.length===1&&allowed[0]==='law'?{...empty,clarification:'edition'}:noMatch
  const documents = candidates.map(index.document)
  const qgrams = [...grams(topic).keys()]
  const idf = index.weights(documents,qgrams)
  const maxIdf = 1+Math.log(documents.length+1)
  const total = qgrams.reduce((sum,g)=>sum+(idf.get(g) ?? maxIdf),0)
  const words=question.normalize('NFKC').split(/\s+/).map(word=>mentorSubjectForRegion(normalizeTopic(word),recruitment||specificTopic.length>=2?region:undefined)).filter(w=>w.length>=2&&topic.includes(w))
  const wordTerms=words.map(word=>({word,features:[...grams(word).keys()]}))
  const ranked=documents.map(({item,fields,highText,lowText,purposes,title})=>{
    const lexical = total ? qgrams.reduce((sum,g)=>sum+(idf.get(g) ?? maxIdf)*(highText.includes(g) ? 1 : lowText.includes(g) ? 0.70 : 0),0)/total : 0
    let termHits=0,coveredTerms=0
    for(const {word,features} of wordTerms) {
      const termMatch=!!audience&&mentorAudienceTerm(word,audience)||index.noticeTerm(item,word)
      if(termMatch) {
        termHits++
        coveredTerms++
      } else if(features.filter(g=>highText.includes(g)||lowText.includes(g)).length>=features.length*0.55) {
        coveredTerms++
      }
    }
    const exact = topic.length>=3 && fields.some(f=>f.includes(topic))
    const purpose = requested.length ? requested.filter(p=>purposes.includes(p)).length/requested.length : 0
    const relevance = lexical+0.24*(words.length ? termHits/words.length : 0)+0.20*purpose+(exact ? 0.35 : 0)
    const matchesRound=round && title.includes(round)
    const wantsApplication=intent==='deadline' || (matchesRound && ['prepare','documents','application','outcome','eligibility'].includes(intent))
    const priority=item.kind==='support' && wantsApplication ? (matchesRound ? 1 : 0.55) : 0
    const score = relevance+priority+officialPreference(item,today,intent,text,index)+(item.id===contextId ? 0.04 : 0)
      +(topic===title ? 0.28 : 0)+(generic && item.kind!=='law' ? 0.10 : 0)
    return {item,relevance,score,covered:exact||lexical>=0.60||words.length>0&&coveredTerms===words.length}
  }).filter(({item,relevance,covered})=>generic
    ? (item.kind==='law'?sourceReview(item.edition.record.checked_at,today,item.edition.record.published).status==='fresh':publicItem(item)&&(item.kind==='policy'
      ? index.noticeFacts(item,today)?.fresh: index.noticeFacts(item,today)?.current))
    : relevance>=0.30 && covered).sort((a,b)=>b.score-a.score || a.item.id.localeCompare(b.item.id,'ko'))

  if(!ranked.length)return recruitment?recruitmentAdvice([]):noMatch
  const best = ranked[0].relevance
  const suggestions:Item[]=[]
  const seen = new Set<string>()
  const mixed = generic && allowed.length>2
  const seenCategories = new Set<Category>()
  const ordered = recruitment?ranked.toSorted((a,b)=>byRecruitmentDate(a.item,b.item)):mixed ? [...ranked.filter(({item})=>{
    if(seenCategories.has(item.kind)) return false
    seenCategories.add(item.kind)
    return true
  }),...ranked] : ranked
  for(const {item,relevance} of ordered) {
    if(!generic && relevance<best*0.45) continue
    const key=item.kind==='law' ? item.edition.record.kind+':'+item.title : item.id
    if(seen.has(key)) continue
    seen.add(key)
    suggestions.push(item)
    if(suggestions.length===3) break
  }
  // A concrete matching subject supports discovery even when its question
  // ending is unfamiliar to the intent classifier.
  if(intent==='unknown') intent='recommend'
  return recruitment?recruitmentAdvice(suggestions):{intent,suggestions,blocked:false,...(region?{region}:{}),...(audience?{audience}:{})}
}

// Rank questions inside the selected edition only. Never infer another article.
export function articleMatches(question:string,item:Item) {
  if(item.kind!=='law') return []
  const criteria=item.edition.pack?.criteria??[]
  const ref=mentorArticle(compact(question))
  if(ref) return criteria.filter(c=>articleLabel(c.article).split(' · ').includes(ref))
  const focus=subject(question).replace(compact(item.title),'')
    .replace(/개인정보(?:보호법)?|(?:ai|인공지능)기본법|시행령|의무|규정|검토기준/g,'')
    .replace(/유출/g,'사고')
  if(focus.length<2) return criteria.slice(0,2)
  const terms=[...grams(focus).keys()]
  const rows=criteria.map(c=>{
    const title=articleTitles[item.edition.record.serial]?.[articleLabel(c.article)]??''
    const heading=grams(title)
    const fields=grams([c.question,c.action].join(' '))
    const score=terms.reduce((sum,t)=>sum+(heading.has(t)?3:0)+(fields.has(t)?1:0),0)
    return {c,score}
  }).sort((a,b)=>b.score-a.score)
  return rows.filter(row=>row.score>0 && row.score>=rows[0].score*0.8).slice(0,2).map(row=>row.c)
}
