import type { Notice } from './company.ts'
import { describe } from './discovery.ts'
import { regionEvidence, type SearchRegion } from './searchFilters.ts'
import { individualOnlyTarget, individualTargetEvidence, targetRegionEvidence } from './recommendationTarget.ts'

export const compactMentorText=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

export function sensitiveMentorQuestion(value:string) {
  const q=value.normalize('NFKC').replace(/\p{Cf}/gu,'')
  return /[\p{L}\p{N}.+_-]+@[\p{L}\p{N}.-]+\.[a-z]{2,}/iu.test(q)
    || /(?:\+82[ .-]?|0)1[016789][ .(-]?\d{3,4}[ .)-]?\d{4}(?!\d)/.test(q)
    || /(?:^|\D)\d{6}[ -]?[1-8]\d{6}(?!\d)/.test(q)
    || /(?:^|\D)\d{3}-\d{2}-\d{5}(?!\d)/.test(q)
    || /(?:^|\D)(?:\d[ -]?){13,19}(?!\d)/.test(q)
    || /(?:주민\s*(?:등록\s*)?번호|생년월일)\s*(?:은|는|[:=])?\s*(?:\d{6}[ -]?\d[*xX\d]{3,6}|\d{8})(?!\d)/.test(q)
    || /(?:사업자\s*(?:등록\s*)?번호|계좌\s*번호|은행\s*계좌)\s*(?:은|는|[:=])?\s*(?:\d[ .-]?){8,19}(?!\d)/.test(q)
    || /(?:인증\s*(?:번호|코드)|otp|일회용\s*비밀번호)\s*(?:[:=]|은|는)?\s*\d{4,8}(?!\d)/i.test(q)
    || /(?:bearer\s+\S+|sk-[\w-]{4,}|(?:api[ _-]?key|access[ _-]?token|secret|password|passwd|passcode|otp|비밀번호|패스워드|인증\s*(?:키|토큰|코드|번호)|접근\s*토큰|액세스\s*토큰)\s*(?:[:=]|은|는)\s*(?!어떻게|무엇|뭐|필요|어디|왜|제출|확인|변경|재설정)\S+|(?:api[ _-]?key|access[ _-]?token)\s+[\w.-]{6,})/i.test(q)
    || /(?:제|내|저의|나의|신청자(?:의)?)\s*(?:이름|성명)\s*(?:은|는|이|가|[:=])\s*(?!무엇|뭐|어떻게|어디|왜|기입|입력)[\p{L}]{2,}/u.test(q)
    || /(?:이름|성명)\s*[:=]\s*(?!무엇|뭐|어떻게|기입|입력)[\p{L}]{2,}/u.test(q)
    || /(?:집\s*주소|상세\s*주소|거주\s*주소)\s*(?:은|는|[:=])?[^\n]{0,45}\d{1,5}(?:번지|동|호|[-\s]|$)/.test(q)
}

export function mentorArticle(text:string) {
  const match=/제?(\d{1,4})조(?:의(\d{1,4}))?(?!원|억|규모)/.exec(text)
  return match?'제'+match[1]+'조'+(match[2]?'의'+match[2]:''):undefined
}

export function lawFamily(text:string) {
  const privacyNamed=/개인정보보호법/.test(text)
  const aiNamed=/(?:ai|인공지능)기본법|인공지능발전과신뢰기반/.test(text)
  const privacy=privacyNamed||!aiNamed&&/개인정보/.test(text)
  const ai=aiNamed||!privacyNamed&&/고영향인공지능/.test(text)
  return {privacy,ai,level:/시행령/.test(text)?'decree' as const:
    /개인정보보호법|(?:ai|인공지능)기본법|인공지능발전과신뢰기반/.test(text)?'act' as const:undefined}
}

export function ambiguousMentorQuestion(text:string) {
  if(/선정(?:확률|가능성)|당첨(?:확률|가능성)|지원금(?:확정|보장)|얼마(?:를|나)?(?:확정|보장)/.test(text))return 'estimate' as const
  const legal=/(?:ai|인공지능)기본법|개인정보보호법|법령|법률|시행령|법적의무/.test(text)
  const program=/지원사업|지원제도|청년월세|청년수당|창업지원|소상공인지원|주거지원|지원금|모집중|접수중|신청가능한공고/.test(text)
  if(legal&&program)return 'mixed' as const
  if(/^(?:법령|법률|규정)(?:이|가|은|는)?(?:궁금해|궁금해요|알려줘|알려주세요|뭐야)?$/.test(text))return 'topic' as const
  const detailKinds=[
    /서류|신청서|제출자료|준비자료|첨부(?:자료|파일)|(?:신청|제출)?양식|증빙자료/.test(text),
    /(?:신청|접수|이용)(?:방법|경로|절차|처|창구|사이트|시스템)|어디서(?:신청|접수|이용)|어디로(?:신청|접수|제출|이용)|온라인접수/.test(text),
    /결과|처리(?:기간|일정|상태)|진행상태|후속일정/.test(text),
    /마감|기한|기간/.test(text),
    /준비항목|준비할항목|준비해야할항목|준비사항|준비할사항|무엇을준비|뭐부터준비|선정후(?:의무|정산|협약|보고)/.test(text),
  ].filter(Boolean).length
  if(detailKinds>1)return 'detail' as const
}

export function mentorOverlapQuestion(text:string) {
  return /(?:중복(?:수혜|지원|참여|이용|신청)?|동시(?:수혜|지원|참여|이용|신청)?|동시에(?:수혜|지원|참여|이용|신청)|(?:같이|함께)(?:수혜|지원|참여|이용|신청))/.test(text)
}

export type MentorDetailIntent='documents'|'application'|'outcome'|'prepare'
type Followup='eligibility'|'deadline'|'benefit'|'prepare'|'documents'|'application'|'outcome'|'law'
export function mentorFollowup(text:string,law:boolean):Followup|undefined {
  const q=compactMentorText(text).replace(/^(?:그러면|그렇다면|그럼|그런데|그사업|이사업|그공고|이공고|그제도|이제도|이자료|해당자료|해당공고|그거|이거|그건|이건|우리기업도|우리회사도|우리기업은|우리회사는|내가|저도|저는)+/,'')
  if(/^(?:(?:신청|접수|심사|선정)후)?(?:(?:신청|접수|심사|선정)?결과|처리|진행상태|후속일정)(?:발표|일정|확인|통보|기간|상태|일)*(?:은|는|이|가)?(?:언제(?:나와|발표돼|확인돼)?요?|어떻게(?:돼|돼요|되나요)|알려줘|알려주세요|인가요|야|요)?$/.test(q))return 'outcome'
  if(/^(?:어떻게(?:신청|접수|이용)(?:해요|해|하나요|방법|절차|하는법)?|(?:(?:어디서|어디에|어디로)(?:신청|접수|이용)?|(?:신청|접수|이용))(?:방법|경로|절차|처|창구|사이트|시스템|해요|해|하나요)?(?:은|는|이|가|을|를)?(?:어디서|어디에|어디로|어떻게(?:해요|해|돼요)|알려줘|알려주세요|인가요|야|요)?)$/.test(q))return 'application'
  if(/^(?:(?:필요(?:한)?|필수|제출|신청|준비|첨부|구비)?서류|신청서(?:류|양식)?|제출자료|준비자료|첨부파일|(?:신청|제출|첨부)(?:자료|서식|양식))(?:은|는|이|가|을|를)?(?:어떻게|뭐야|무엇인가요|무엇이야|뭐|무엇|필요해|필요한가요|인가요|야|요|알려줘|알려주세요)?$/.test(q))return 'documents'
  if(/^(?:언제(?:까지)?(?:마감)?|(?:접수|신청|모집)?(?:마감(?:일|시각)?|기한|기간)|시행일|시작일|종료일)(?:은|는|이|가)?(?:언제(?:야|인가요)?|인가요|이에요|이야|야|이죠|죠|요|알려줘|알려주세요)?$/.test(q))return 'deadline'
  if(/^(?:얼마(?:나|까지)?(?:지원받(?:아|을수있(?:나요|어|을까))?|받(?:아|을수있(?:나요|어|을까))?|지원돼요?)?|혜택|지원내용|지원금(?:액|한도)?)(?:은|는|이|가)?(?:얼마(?:야|인가요)?|어떻게(?:돼요|돼|되나요)|있(?:어|나요)|인가요|야|요|알려줘|알려주세요)?$/.test(q))return 'benefit'
  if(/^(?:(?:신청|이용|지원받)(?:할수있(?:을까|나요|어|어요|는지)|을수있(?:을까|나요|어))|받을수있(?:을까|나요|어)|지원가능|신청가능|신청대상|지원대상|신청자격|자격요건|자격|대상|조건)(?:은|는|이|가)?(?:어떻게돼요|인가요|이야|야|요|알려줘|알려주세요)?$/.test(q))return 'eligibility'
  if(/^(?:준비항목|무엇을준비(?:해야해|해)?|뭐부터준비(?:해야해|해)?|선정후(?:의무(?:사항)?|정산|협약|보고)|사업자등록번호)(?:은|는|이|가|을|를)?(?:필요해|필요한가요|어떻게(?:해요|해|돼요)|인가요|야|요|알려줘|알려주세요)?$/.test(q))return 'prepare'
  if(/^(?:무엇을점검(?:해야해|해)?|무엇을검토(?:해야해|해)?|점검사항|검토사항|의무사항|의무)(?:은|는|이|가)?(?:뭐야|인가요|요|알려줘|알려주세요)?$/.test(q))return law?'law':'prepare'
}

const detailHeadings:Record<MentorDetailIntent,RegExp>={
  documents:/서류|신청서|제출자료|준비자료|첨부|구비서류|증빙자료|신청서식|제출서식|신청양식|제출양식/,
  application:/(?:신청|접수|이용).*(?:방법|경로|절차|처|창구|시스템|사이트)|(?:온라인|이메일|전자)\s*접수/,
  outcome:/(?:신청|접수|심사|선정).*결과|결과.*(?:발표|확인|통보|일정)|처리.*(?:일정|기간|상태)|(?:진행|후속).*일정/,
  prepare:/(?:준비|사전).*(?:사항|항목|자료|계획)|(?:신청|접수)\s*전.*(?:확인|준비)/,
}

export function mentorDetailChapter(details:readonly [string,string][],intent:MentorDetailIntent) {
  const pattern=detailHeadings[intent]
  return details.find(([heading])=>pattern.test(heading))
}

export type MentorRegion=Exclude<SearchRegion,'all'>
const queryRegions:Record<MentorRegion,RegExp>={
  서울:/서울/,경기:/경기도|경기지역|경기소재|경기에서|경기창업|경기기업|경기개인|경기구직자|경기근로자|경기재직자|경기가구|경기청년/,인천:/인천/,강원:/강원/,
  부산:/부산/,울산:/울산/,경남:/경남|경상남도/,경북:/경북|경상북도/,대구:/대구/,대전:/대전/,
  충남:/충남|충청남도/,충북:/충북|충청북도/,세종:/세종/,광주:/광주/,전남:/전남|전라남도/,
  전북:/전북|전라북도|전북특별자치도/,제주:/제주/,
}
export function mentorRegions(text:string) {
  const compact=compactMentorText(text)
  return (Object.keys(queryRegions) as MentorRegion[]).filter(region=>region==='대전'?
    /(?:^|[\s·,(])대전(?:광역시|시|지역|소재|에서|에|의|창업|기업|소상공인|청년|대학생|개인|구직자|재직자|근로자|가구|취업|주거|(?=$|[\s·,)]))/u.test(text.normalize('NFKC')):queryRegions[region].test(compact))
}

export function mentorSubjectForRegion(topic:string,region:MentorRegion|undefined) {
  if(!region)return topic
  const name=region==='경기'?/경기도|경기/:queryRegions[region]
  return topic.replace(new RegExp('(?:'+name.source+')(?:특별자치도|특별자치시|광역시|특별시|시(?=구직|취업|주거|교육비|가구|근로자|재직자))?(?:에서|소재|지역)?','gu'),'')
}

export function mentorRegionEvidence(notice:Notice,region:MentorRegion) {
  const target=describe(notice).target
  const evidence=targetRegionEvidence(target,notice,region)
  if(evidence==='mismatch')return 'none'
  if(evidence!=='unknown')return evidence
  return regionEvidence(notice,region)==='none'?'none':'mention'
}

export type MentorAudience='founder'|'personal'|'student'|'jobseeker'|'worker'|'household'|'selfEmployedPerson'|'youth'|'youthBusiness'
export function mentorAudiences(text:string):MentorAudience[] {
  const result:MentorAudience[]=[]
  if(/예비창업|사업자등록전|사업자등록없이|사업자등록번호없이|창업전/.test(text))result.push('founder')
  if(/대학생|대학재학생/.test(text))result.push('student')
  if(/취업준비생|구직자|미취업자|실업자|구직중|취업희망|취업을희망|취업하고싶|일자리를찾/.test(text))result.push('jobseeker')
  if(/재직자|근로자|노동자|직장인|특수형태근로종사자|특수고용종사자/.test(text))result.push('worker')
  if(/자영업자|개인사업자/.test(text)&&/직업훈련|직무훈련|직업교육|내일배움카드|직업능력개발|훈련비/.test(text))result.push('selfEmployedPerson')
  if(/가구(?!제조|산업|업체|기업|가공|디자인|업종|소매|판매)|(?<!차)세대(?!교체|융합|공감)|한부모가정/.test(text))result.push('household')
  const youthBusiness=/청년(?:창업기업|기업|사업자|자영업자|법인)/g
  if(text.replace(youthBusiness,'')!==text)result.push('youthBusiness')
  if(/청년/.test(text.replace(youthBusiness,'')))result.push('youth')
  const personal=/(?:일반)?개인(?!정보|사업자|기업|법인|별|화|명의|계좌)/.test(text)
  const narrower=result.some(kind=>kind==='student'||kind==='jobseeker'||kind==='worker'||kind==='household'||kind==='selfEmployedPerson'||kind==='youth')
  const separatePersonal=/(?:일반)?개인(?:과|와|또는|및)|(?:구직자|재직자|근로자|가구|청년|대학생)(?:과|와|또는|및)(?:일반)?개인/.test(text)
  if(personal&&(!narrower||separatePersonal))result.push('personal')
  return result
}

function audienceMention(target:string,pattern:RegExp) {
  const matches=[...target.matchAll(new RegExp(pattern.source,'gu'))]
  const excludedTail=/^\s*(?:(?:·|,|및|과|와|또는)\s*(?:청년|대학생|취업\s*준비생|일반\s*개인|예비\s*창업(?:자|팀)?|일반\s*국민)\s*)*(?:은|는|이|가|만)?\s*(?:제외|신청\s*불가|지원\s*불가|대상\s*아님)/
  const providerTail=/^\s*(?:전용\s*)?(?:서비스|프로그램|교육|시설|공간|제품)\s*(?:을|를)?\s*(?:제공|운영|개발)[^;。\n]{0,20}(?:기업|사업자|법인|기관)/
  const mentioned=matches.some(match=>{
    const tail=target.slice(match.index+match[0].length)
    return !excludedTail.test(tail)&&!providerTail.test(tail)
  })
  return {mentioned,excluded:matches.length>0&&!mentioned}
}

export function mentorAudienceEvidence(notice:Notice,audience:MentorAudience) {
  const target=describe(notice).target
  if(audience==='personal'||audience==='jobseeker'||audience==='worker'||audience==='household'||audience==='selfEmployedPerson')return individualTargetEvidence(target,notice,audience)
  if(audience==='youth')return individualOnlyTarget(target,notice)&&audienceMention(target,/청년(?!\s*(?:창업\s*기업|기업|사업자|자영업자|법인))/).mentioned
  if(audience==='youthBusiness')return notice.rules.size!=='planned'&&audienceMention(target,/청년\s*(?:창업\s*기업|기업|사업자|자영업자|법인)/).mentioned
  if(notice.rules.size==='operating'||notice.rules.size==='small')return false
  const patterns={founder:/예비\s*창업(?:자|팀)?|창업\s*준비/,
    student:/(?:대학생|대학\s*재학생)(?!\s*(?:창업\s*기업|기업|사업자|법인))/,youth:/청년(?!\s*(?:창업\s*기업|기업|사업자|법인))/}
  const evidence=audienceMention(target,patterns[audience])
  return !evidence.excluded&&(evidence.mentioned||audienceMention(target,/누구나|일반\s*국민/).mentioned||audience==='founder'&&notice.rules.size==='planned')
}

export function mentorAudienceTerm(word:string,audience:MentorAudience) {
  const terms:Record<MentorAudience,RegExp>={founder:/^예비창업(?:자|팀)?$/,personal:/^(?:일반)?개인$/,
    student:/^(?:(?:대학생|대학재학생)(?:개인)?|개인)$/,jobseeker:/^(?:(?:일반)?개인)?(?:취업준비생|구직자|실업자|미취업자)(?:개인)?$|^개인$/,
    worker:/^(?:(?:일반)?개인)?(?:재직자|근로자|노동자|직장인|특수형태근로종사자|특수고용종사자)(?:개인)?$|^개인$/,household:/^(?:개인)?(?:가구|세대|한부모가정)$/,
    selfEmployedPerson:/^(?:자영업자|개인사업자)$/,
    youth:/^(?:청년(?:개인)?|개인)$/,
    youthBusiness:/^청년(?:창업기업|기업|사업자|자영업자|법인)$/}
  return terms[audience].test(word)
}

export function mentorSubjectForAudience(topic:string,audience:MentorAudience|undefined) {
  if(!audience)return topic
  const qualifiers:Record<MentorAudience,RegExp>={founder:/예비창업(?:자|팀)?/,personal:/(?:일반)?개인/,
    student:/(?:대학생|대학재학생)(?:개인)?/,jobseeker:/(?:(?:일반)?개인)?(?:취업준비생|구직자|실업자|미취업자)(?:개인)?|취업(?:을)?희망(?:하는)?/,
    worker:/(?:(?:일반)?개인)?(?:재직자|근로자|노동자|직장인|특수형태근로종사자|특수고용종사자)/,household:/(?:개인)?(?:가구|세대|한부모가정)/,selfEmployedPerson:/자영업자|개인사업자/,youth:/청년(?:개인)?/,
    youthBusiness:/청년(?:창업기업|기업|사업자|자영업자|법인)/}
  const core=topic.replace(new RegExp('(?:'+qualifiers[audience].source+')(?:에게|은|는|이|가|도|을|를)?','gu'),'')
  const individualRole=audience==='jobseeker'||audience==='worker'||audience==='household'||audience==='selfEmployedPerson'
  const scoped=individualRole?core.replace(/(?:일반)?개인(?:에게|은|는|이|가|도|을|를)?/g,''):core
  if(scoped.length>=2)return scoped
  if(audience==='jobseeker'&&/취업(?:을)?희망/.test(topic))return '취업'
  return topic
}

