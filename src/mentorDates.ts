import type { Notice } from './company.ts'
import { noticePeriodState, noticeSourceReview, validCalendarDate } from './sourceDates.ts'

export type RecruitmentRange={
  mode:'deadline'|'application'|'opening'
  from:string
  until:string
  current:boolean
}
type RecruitmentRequest=RecruitmentRange|{ambiguous:true}

const relative=/이번주말|다음주말|이번주|다음주|이번달|다음달|오늘|내일(?!배움카드)|모레|올해|금년|내년|7일이내|일주일(?:이)?내|주말/g
const past=/어제|지난주|지난달|지난해|작년/
const actions=/신청|접수|모집|마감/
const dateOnly=/^(?:이번주말|다음주말|이번주|다음주|이번달|다음달|오늘|내일|모레|올해|금년|내년|주말|어제|지난주|지난달|지난해|작년)(?:은|는|요|알려줘)?$/
const program=/지원|사업|공고|교육프로그램/

export function mentorRecruitmentFollowup(text:string) {
  const clean=text.replace(/^(?:그러면|그렇다면|그럼|그사업|이사업|그공고|이공고|그거|이거)/,'')
  const term='(?:오늘|내일|모레|이번주|다음주|이번달|다음달|올해|내년)'
  return new RegExp('^'+term+'(?:에|까지)?(?:신청|접수|모집|마감)(?:일|중|가능|할수있)?(?:이야|야|인가요|인거야|해|할까|가능해|가능한가요|할수있어|을수있어|돼|되나요|맞아|요)?$').test(clean)||
    new RegExp('^마감(?:일)?(?:이|은|는)?'+term+'(?:이야|야|인가요|인거야|맞아|요)?$').test(clean)
}

function dayAfter(day:string,days:number) {
  return new Date(Date.parse(day)+days*86400000).toISOString().slice(0,10)
}

function calendarRange(term:string,today:string):[string,string] {
  const [year,month]=today.split('-').map(Number)
  const weekStart=dayAfter(today,-((new Date(today).getUTCDay()+6)%7))
  const weekDay=(offset:number)=>dayAfter(weekStart,offset)
  const monthDay=(offset:number,day:number)=>new Date(Date.UTC(year,month-1+offset,day)).toISOString().slice(0,10)
  switch(term) {
    case '내일':return [dayAfter(today,1),dayAfter(today,1)]
    case '모레':return [dayAfter(today,2),dayAfter(today,2)]
    case '이번주':return [today,weekDay(6)]
    case '다음주':return [weekDay(7),weekDay(13)]
    case '주말':case '이번주말':return [weekDay(5)>today?weekDay(5):today,weekDay(6)]
    case '다음주말':return [weekDay(12),weekDay(13)]
    case '이번달':return [today,monthDay(1,0)]
    case '다음달':return [monthDay(1,1),monthDay(2,0)]
    case '올해':case '금년':return [today,`${year}-12-31`]
    case '내년':return [`${year+1}-01-01`,`${year+1}-12-31`]
    case '7일이내':case '일주일내':case '일주일이내':return [today,dayAfter(today,7)]
    default:return [today,today]
  }
}

// Relative dates are anchored to the caller's Korean calendar day. A range
// without an application/deadline interpretation requires clarification.
export function requestedRecruitment(text:string,today:string):RecruitmentRequest|undefined {
  const dates=[...new Set([...text.matchAll(relative)].map(match=>match[0]))]
  const dateLike=dates.length>0&&/^(?:와|과|또는|은|는|요|알려줘|까지|부터|이후)*$/.test(text.replace(relative,''))
  const soon=/마감임박/.test(text)
  const current=/현재|지금/.test(text)
  const standalone=/^(?:오늘|지금|현재)?(?:신청가능한|접수가능한|모집중인?|접수중인?)(?:지원사업|사업|공고)(?:를|을|이|가)?(?:추천(?:해줘)?|알려줘|찾아줘|보여줘|알려주세요)?$/.test(text)
  const currentAction=/(?:오늘|지금|현재)(?:신청가능한|접수가능한|신청할수있는|접수할수있는)|모집중인?|접수중인?|(?:신청|접수)(?:가능한|할수있는).*(?:지원사업|공고|사업)/.test(text)
  const deadline=/마감/.test(text)
  const opening=/(?:신청|접수|모집)(?:시작|개시)|(?:접수|모집)예정/.test(text)
  const calendarQuestion=dates.length>0&&(actions.test(text)||program.test(text)||dateLike||dateOnly.test(text))
  const unsupportedDate=(past.test(text)||/\d{1,2}월(?:\d{1,2}일)?|(?:월|화|수|목|금|토|일)요일/.test(text))&&(actions.test(text)||program.test(text)||dateLike||dateOnly.test(text))
  if(!calendarQuestion&&!soon&&!standalone&&!currentAction&&!unsupportedDate)return undefined
  const historical=/신청(?:했|했던|한공고|예정|하지)|접수(?:했|했던|한공고|하지|종료|끝난)|마감(?:된|됐|되었|한공고)|모집(?:종료|마감된)|지난모집|이미(?:마감|종료)|종료된공고/.test(text)
  const unbounded=dates.some(term=>text.includes(term+'부터')||text.includes(term+'이후'))
  if(!validCalendarDate(today)||unsupportedDate||dates.length>1||opening&&(deadline||current)||historical||unbounded||!dates.length&&currentAction&&/20\d{2}/.test(text))return {ambiguous:true}
  if(/지원제도|정책안내|정책소식/.test(text)&&!/지원사업|공고/.test(text))return {ambiguous:true}
  if(!deadline&&!actions.test(text))return {ambiguous:true}
  if(soon&&dates.length&& !['7일이내','일주일내','일주일이내','이번주'].includes(dates[0]))return {ambiguous:true}
  if(!dates.length&&!deadline&&!currentAction&&!standalone)return undefined
  const term=dates[0]??(soon?'7일이내':'오늘')
  const [start,until]=calendarRange(term,today)
  const from=text.includes(term+'까지')?today:start
  const mode=deadline?'deadline':opening?'opening':'application'
  return {mode,from,until,current:current||mode==='application'&&from===today&&until===today}
}

export function recruitmentMatches(n:Notice,range:RecruitmentRange,today:string) {
  if(n.kind!=='support'||noticeSourceReview(n,today).status!=='fresh')return false
  const period=noticePeriodState(n,today).state
  if(period!=='open'&&period!=='upcoming'||range.current&&period!=='open'||!n.start||!n.end)return false
  if(range.mode==='deadline')return n.end>=range.from&&n.end<=range.until
  if(range.mode==='opening')return n.start>=range.from&&n.start<=range.until
  return n.start<=range.until&&n.end>=range.from
}

// Remove date syntax before matching the user's subject against catalog text.
// Remaining words still have to match the requested industry or material.
export function mentorRecruitmentTopic(topic:string) {
  const core=topic.replace(relative,'').replace(/(?:현재|지금|임박|모집중인?|접수중인?|마감일|마감|모집|접수|신청|가능한?|할수있는|공고|사업(?!화|자|장|계획|비)|기한|일정|기간|까지|부터|예정(?:인|된)?|시작|개시)/g,'')
  return /^(?:이|가|은|는|인|한|할|하|을|를|에|에서|으로|로|중)*$/.test(core)?'':core
}
