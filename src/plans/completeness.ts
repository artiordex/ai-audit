import { validCalendarDate } from '../company.ts'
import { checks } from './calendar.ts'
import { budgetKeys, budgetRows, expectedTotal, lineKeys, parseMoney } from './evidence.ts'
import { financeAmount, financeDifference, financeMarkets, financeYears } from './finance.ts'
import { classic, names, type Guide, type Section } from './guide.ts'
import { askKey, pageReview, psst, readPageCount, wantsFinance, type Answers, type Plan } from './psst.ts'

export type ReviewState = 'recorded'|'missing'|'review'|'pending'
export type ReviewTarget =
  {kind:'field';section:Section;key:string} | {kind:'source';index:number}
export type ReviewCheck = {
  id:string
  label:string
  state:ReviewState
  detail:string
  target:ReviewTarget
}
export type ReviewGroup = {
  id:string
  label:string
  checks:ReviewCheck[]
  optional?:true
  note?:string
}
const setupGuide:Guide={purpose:'grant',stage:'idea',focus:'outline'}
const text=(answers:Answers,key:string)=>(answers[key]??'').trim()
const filler=/^(?:[-—…]+|미정|미작성|미입력|보완 필요|추후 작성|todo|tbd)$/i
const amountText=(value:number)=>value.toLocaleString('ko-KR')+'만 원'
const field=(section:Section,key:string):ReviewTarget=>({kind:'field',section,key})

function check(id:string,label:string,target:ReviewTarget,state:ReviewState,detail:string):ReviewCheck {
  return {id,label,state,detail,target}
}
function textCheck(answers:Answers,section:Section,key:string,label:string,detail=''):ReviewCheck {
  const value=text(answers,key)
  return check(key,label,field(section,key),!value?'missing':filler.test(value)?'review':'recorded',
    !value?(detail||'내용을 입력해 주세요.'):filler.test(value)?'현재 메모를 구체적인 내용으로 보완해 주세요.':'내용 기록')
}

function scheduleCheck(answers:Answers,section:Section,index:number):ReviewCheck {
  const {schedule:key}=lineKeys(index)
  const finding=textCheck(answers,section,key,names[section]+' 일정','단계별 실행 시기와 산출물을 입력해 주세요.')
  if(finding.state!=='recorded')return finding
  const value=text(answers,key)
  // Date checks apply only to explicit calendar dates and recognizable ranges.
  // Plan stages may overlap, so dates in different sections need human review.
  const dates=value.match(/\b\d{4}-\d{2}-\d{2}\b/g)??[]
  if(dates.some(date=>!validCalendarDate(date)))return {...finding,state:'review',detail:'입력한 달력 날짜가 유효한지 확인해 주세요.'}
  const ranges=[...value.matchAll(/(\d{4}-\d{2}-\d{2})\s*(?:~|～|–|—|부터)\s*(\d{4}-\d{2}-\d{2})/g)]
  if(ranges.some(([,start,end])=>end<start))return {...finding,state:'review',detail:'종료일이 시작일보다 앞서 있습니다. 날짜 순서를 확인해 주세요.'}
  return finding
}

function budgetChecks(answers:Answers,schedules:ReviewCheck[]) {
  const entries=budgetRows(answers).filter(row=>!row.empty)
  const grant=parseMoney(text(answers,'grant'))
  const self=parseMoney(text(answers,'self'))
  const amount=(key:'grant'|'self',label:string,value:typeof grant)=>check(key,label,field('budget',key),
    value.state==='missing'?'missing':value.state==='invalid'?'review':'recorded',
    value.state==='missing'?'금액이 없으면 0을 직접 입력해 주세요.':
      value.state==='invalid'?'만 원 단위의 0 이상 정수를 입력해 주세요.':amountText(value.value)+' 기록')
  const grantCheck=amount('grant','신청 희망액',grant)
  const selfCheck=amount('self','자부담',self)
  const firstIncomplete=entries.find(row=>row.invalid.length||row.missing.length||filler.test(row.item)||filler.test(row.basis))
  const rowTarget=(row:typeof entries[number])=>{
    const keys=budgetKeys(row.index)
    return !row.stageName?keys.stage:
      !row.item||filler.test(row.item)?keys.item:
      row.amount.state!=='valid'?keys.amount:keys.basis
  }
  const rowsCheck=entries.length===0?
    check('budget-rows','집행 계획 행',field('budget',budgetKeys(0).stage),'missing','PSST 단계, 비목, 금액과 근거를 한 행 이상 입력해 주세요.'):
    firstIncomplete?
      check('budget-rows','집행 계획 행',field('budget',rowTarget(firstIncomplete)),
        firstIncomplete.invalid.length||filler.test(firstIncomplete.item)||filler.test(firstIncomplete.basis)?'review':'missing',
        (firstIncomplete.index+1)+'행 · '+(firstIncomplete.invalid.length?'값 형식 확인':
          firstIncomplete.missing.length?firstIncomplete.missing.join('·')+' 미입력':'비목 또는 산출 근거 보완')):
      check('budget-rows','집행 계획 행',field('budget',budgetKeys(entries[0].index).stage),'recorded',entries.length+'개 작성 행 기록')
  const firstUnknown=[grantCheck,selfCheck].find(finding=>finding.state!=='recorded')
  const amountRow=entries.find(row=>row.amount.state!=='valid')
  const expectation=expectedTotal(answers)
  const expected=expectation.total
  const total=entries.reduce((sum,row)=>sum+row.amount.value,0)
  let totalCheck:ReviewCheck
  if(expectation.overflow||!amountRow&&!Number.isSafeInteger(total))
    totalCheck=check('budget-total','예산 합계 일관성',
      field('budget',expectation.overflow?'grant':budgetKeys(entries[0]?.index??0).amount),'review','합계가 계산 가능한 정수 범위를 넘었습니다.')
  else if(firstUnknown||amountRow||!entries.length||expected.state!=='valid')
    totalCheck=check('budget-total','예산 합계 일관성',firstUnknown?.target??field('budget',budgetKeys(amountRow?.index??0).amount),
      'pending','신청 희망액, 자부담과 집행 금액을 입력하면 합계를 대조합니다.')
  else
    totalCheck=check('budget-total','예산 합계 일관성',field('budget',budgetKeys(entries[0].index).amount),
      total===expected.value?'recorded':'review',
      total===expected.value?'예산 행 합계와 신청액+자부담 합계 일치 · '+amountText(total):
        '예산 행 합계 '+amountText(total)+' · 신청액+자부담 '+amountText(expected.value)+' · 차이 '+amountText(Math.abs(total-expected.value)))

  let scheduleLink:ReviewCheck
  const unassigned=entries.find(row=>!row.stageName)
  const unlinked=entries.find(row=>row.stageName&&schedules[Number(row.stage)].state!=='recorded')
  if(!entries.length||unassigned)
    scheduleLink=check('schedule-budget','집행 단계와 일정 연결',field('budget',budgetKeys(unassigned?.index??0).stage),'pending','집행 행의 PSST 단계를 선택한 뒤 대응되는 일정을 확인합니다.')
  else if(unlinked)
    scheduleLink=check('schedule-budget','집행 단계와 일정 연결',schedules[Number(unlinked.stage)].target,'review',
      (unlinked.index+1)+'행 · '+unlinked.stageName+' 단계의 일정 메모를 확인해 주세요.')
  else
    scheduleLink=check('schedule-budget','집행 단계와 일정 연결',field(classic[Number(entries[0].stage)],lineKeys(Number(entries[0].stage)).schedule),
      'recorded','작성된 집행 행에 연결된 단계별 일정 메모가 있습니다.')
  return {checks:[grantCheck,selfCheck,rowsCheck,totalCheck],scheduleLink,totalCheck}
}

function pageChecks(a:Answers) {
  const page=(key:'limit'|'pages',label:string)=>{
    const value=readPageCount(a[key])
    return check(key,label,field('summary',key),value.state==='missing'?'missing':value.state==='valid'?'recorded':'review',
      value.state==='missing'?'확인한 쪽수를 입력해 주세요.':value.state==='valid'?'쪽수 기록':'쪽수는 1 이상 4자리 이내 정수로 입력해 주세요.')
  }
  const limit=page('limit','제한 쪽수'), pages=page('pages','최종본 쪽수')
  const waiting=[limit,pages].find(finding=>finding.state!=='recorded')
  const compare=check('page-total','분량 일관성',waiting?.target??field('summary','pages'),
    waiting?'pending':Number(a.pages)>Number(a.limit)?'review':'recorded',
    waiting?'제한 쪽수와 최종본 쪽수를 입력하면 대조합니다.':pageReview(a))
  return [limit,pages,compare]
}

function financeChecks(a:Answers) {
  const findings:ReviewCheck[]=[]
  const numeric=(key:string,label:string)=>{
    const value=financeAmount(a,key)
    findings.push(check(key,label,field('finance',key),value.state==='missing'?'missing':value.state==='error'?'review':'recorded',
      value.state==='missing'?'추정 금액을 입력해 주세요. (0도 입력 가능)':
        value.state==='error'?'만 원 단위의 0 이상 정수를 입력해 주세요.':'금액 기록'))
    return value
  }
  const markets=financeMarkets.map(({key,name,formula,source})=>{
    const amount=numeric(key,name+' 규모')
    findings.push(textCheck(a,'finance',formula,name+' 산식'),textCheck(a,'finance',source,name+' 출처·기준일'))
    return amount
  })
  const foundAmount=(value:ReturnType<typeof financeAmount>)=>value.state==='zero'||value.state==='value'?value.value:undefined
  for(let i=1;i<markets.length;i++){
    const outer=foundAmount(markets[i-1]), inner=foundAmount(markets[i])
    const name=financeMarkets[i].name, previous=financeMarkets[i-1].name
    const unresolved=outer===undefined||inner===undefined
    const outside=outer!==undefined&&inner!==undefined&&inner>outer
    findings.push(check('market-order-'+i,previous+'·'+name+' 규모 비교',field('finance',financeMarkets[i].key),
      unresolved?'pending':outside?'review':'recorded',
      unresolved?'두 시장 규모를 입력한 뒤 비교합니다.':outside?name+'이 '+previous+'보다 큽니다. 범위와 산식을 확인해 주세요.':'입력한 시장 규모 순서 확인'))
  }
  const ltv=numeric('finLtv','LTV 고객 생애 가치')
  const cac=numeric('finCac','CAC 고객 획득 비용')
  findings.push(textCheck(a,'finance','finLtvBasis','LTV 근거'),textCheck(a,'finance','finCacBasis','CAC 근거'))
  const missingRatio=foundAmount(ltv)===undefined||foundAmount(cac)===undefined
  findings.push(check('fin-ratio','LTV/CAC 산출 확인',field('finance','finCac'),
    cac.state==='zero'?'review':missingRatio?'pending':'recorded',
    cac.state==='zero'?'고객 획득 비용 0으로는 비율을 산출할 수 없습니다.':missingRatio?'두 단위 금액을 입력한 뒤 비율을 확인합니다.':'입력한 금액으로 비율 산출 가능'))
  for(const {name,revenue,cost,basis} of financeYears){
    const margin=financeDifference(numeric(revenue,name+' 매출'),numeric(cost,name+' 비용'))
    findings.push(textCheck(a,'finance',basis,name+' 매출·비용 근거'))
    findings.push(check(revenue+'-margin',name+' 매출·비용 비교',field('finance',cost),
      margin===undefined?'pending':margin<0?'review':'recorded',
      margin===undefined?'매출과 비용을 입력한 뒤 차액을 대조합니다.':margin<0?'비용이 매출보다 큽니다. 가정과 대응 계획을 검토해 주세요.':'입력한 금액의 차액 확인'))
  }
  findings.push(textCheck(a,'finance','finRisk','주요 위험'),textCheck(a,'finance','finResponse','위험 대응'))
  return findings
}

export function reviewCounts(findings:ReviewCheck[]) {
  return {
    recorded:findings.filter(finding=>finding.state==='recorded').length,
    missing:findings.filter(finding=>finding.state==='missing').length,
    review:findings.filter(finding=>finding.state==='review').length,
    pending:findings.filter(finding=>finding.state==='pending').length,
    total:findings.length,
  }
}

export function assessPlan(plan:Plan,guide:Guide=setupGuide) {
  const a=plan.answers
  const core=psst.flatMap((section,i)=>section.items.map(([key,label])=>textCheck(a,classic[i],key,section.name+' · '+label)))
  const evidence=classic.flatMap((section,i)=>{
    const {criteria,evidence}=lineKeys(i)
    return [
      textCheck(a,section,criteria,names[section]+' 공고 기준','원문에서 확인할 평가 기준을 기록해 주세요.'),
      textCheck(a,section,evidence,names[section]+' 증빙 위치','문서명, 출처와 쪽수 등 확인할 위치를 기록해 주세요.'),
    ]
  })
  const schedules=classic.map((section,i)=>scheduleCheck(a,section,i))
  const budget=budgetChecks(a,schedules)
  const source=checks.map((label,index)=>check('source-'+index,label,{kind:'source',index},
    plan.checks[index]?'recorded':'missing',plan.checks[index]?'직접 확인 표시':'공고 원문에서 확인한 뒤 표시해 주세요.'))
  const groups:ReviewGroup[]=[
    {id:'psst',label:'PSST 핵심 질문',checks:core},
    {id:'evidence',label:'공고 기준·증빙',checks:evidence},
    {id:'schedule',label:'일정·집행 단계',checks:[...schedules,budget.scheduleLink],
      note:'문장형 일정의 실행 시기와 실현 가능성은 직접 확인해 주세요.'},
    {id:'budget',label:'예산 계획',checks:budget.checks,note:budget.totalCheck.detail},
    {id:'summary',label:'첫 장·요약',checks:[
      textCheck(a,'problem','title','아이템 이름'),
      textCheck(a,'summary','summary','핵심 요약'),
      textCheck(a,'summary',askKey(guide),'공고 부합성'),
    ]},
    {id:'source',label:'원문·제출 형식',checks:[...source,textCheck(a,'summary','format','지정 서식'),...pageChecks(a)]},
  ]
  if(wantsFinance(a,guide))groups.push({id:'finance',label:'시장·재무 (추가 검토)',checks:financeChecks(a),optional:true})
  const required=groups.filter(group=>!group.optional).flatMap(group=>group.checks)
  const optional=groups.filter(group=>group.optional).flatMap(group=>group.checks)
  const nextIn=(list:ReviewCheck[])=>list.find(finding=>finding.state==='review')??list.find(finding=>finding.state==='missing')??
    list.find(finding=>finding.state==='pending')
  return {groups,counts:reviewCounts(required),next:nextIn(required)??nextIn(optional)}
}
