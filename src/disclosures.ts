import { dateToday } from './logic.ts'
import { validCalendarDate } from './sourceDates.ts'

export type Disclosure={
  companyId:string
  name:string
  year:number
  month:number
  scope:'CFS'|'OFS'
  receipt:string
  filed:string
  replaces?:string
  revenue:number|null
  operatingProfit:number|null
  assets:number|null
  liabilities:number|null
  equity:number|null
}
export type DisclosureInput=Disclosure & {reviewed:true;period:'annual';currency:'KRW';unit:'원'}

const required=['companyId','name','year','month','scope','receipt','filed',
  'revenue','operatingProfit','assets','liabilities','equity','reviewed','period','currency','unit']
const demoId=/^DEMO-[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const companyCode=/^(?!0{8}$)\d{8}$/
const receiptCode=/^(?!0{14}$)\d{14}$/

function companyName(value:unknown):value is string {
  if(typeof value!=='string'||!value||value.length>120||value.trim()!==value)return false
  const text=value.normalize('NFKC')
  return !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>@\\]|:\/\/|www\./iu.test(text)&&
    !/(?:\d{2,4}[- .]\d{3,4}[- .]\d{4}|\d{6}[- ]?[1-8]\d{6}|\d{3}[- ]\d{2}[- ]\d{5})/.test(text)
}

function amount(value:unknown):value is number|null {
  return value===null||Number.isSafeInteger(value)
}

function balanced(assets:number|null,liabilities:number|null,equity:number|null){
  if(assets!==null&&assets<0||liabilities!==null&&liabilities<0)return false
  if(equity===null)return true
  if(assets===null)return liabilities===null||liabilities>=-equity
  if(liabilities===null)return assets>=equity
  return assets-liabilities===equity
}

// Only the agreed public fields cross this boundary. Never interpolate input
// values into errors or convert formatted strings, blank fields or units.
function parseRow(input:unknown,today:string):Disclosure {
  if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||
    !required.every(key=>Object.hasOwn(input,key))||
    Reflect.ownKeys(input).some(key=>typeof key!=='string'||key!=='replaces'&&!required.includes(key)||
      !Object.hasOwn(Object.getOwnPropertyDescriptor(input,key)!,'value')))
    throw new Error('연간 공시 입력 항목을 확인하세요.')
  const row=input as Record<string,unknown>
  if(row.reviewed!==true||row.period!=='annual'||row.currency!=='KRW'||row.unit!=='원')
    throw new Error('검토 완료된 연간 원화 공시만 원 단위로 입력하세요.')
  const {companyId,name,year,month,scope,receipt,filed,revenue,operatingProfit,assets,liabilities,equity}=row
  const replaces=Object.hasOwn(row,'replaces')?row.replaces:undefined
  if(typeof companyId!=='string'||!demoId.test(companyId)&&!companyCode.test(companyId)||!companyName(name))
    throw new Error('기업 식별자와 공개 기업명을 확인하세요.')
  const receiptPattern=demoId.test(companyId)?demoId:receiptCode
  if(typeof receipt!=='string'||!receiptPattern.test(receipt)||
    Object.hasOwn(row,'replaces')&&(typeof replaces!=='string'||!receiptPattern.test(replaces)||replaces===receipt))
    throw new Error('공시 접수번호와 정정 대상을 확인하세요.')
  if(typeof year!=='number'||!Number.isInteger(year)||year<1900||year>9999||
    typeof month!=='number'||!Number.isInteger(month)||month<1||month>12||
    scope!=='CFS'&&scope!=='OFS'||!validCalendarDate(filed)||filed>today||
    filed.slice(0,7)<=year+'-'+String(month).padStart(2,'0'))
    throw new Error('결산 연월, 연결·별도 기준과 접수일을 확인하세요.')
  if(!amount(revenue)||!amount(operatingProfit)||!amount(assets)||!amount(liabilities)||!amount(equity)||
    !balanced(assets,liabilities,equity))
    throw new Error('원 단위 정수 금액과 재무상태표의 자산·부채·자본 합계를 확인하세요.')
  return {companyId,name,year,month,scope,receipt,filed,...(typeof replaces==='string'?{replaces}:{}),
    revenue,operatingProfit,assets,liabilities,equity}
}

// Validate one complete chain per company, fiscal close and statement scope.
// Explicit edges resolve same-day amendments. Dates alone never choose a winner.
function latest(rows:Map<string,Disclosure>):Disclosure {
  const next=new Map<string,Disclosure>()
  let first:Disclosure|undefined
  for(const row of rows.values()){
    if(!row.replaces){
      if(first)throw new Error('같은 결산 기준에 최초 공시가 중복됩니다.')
      first=row
    }else{
      const prior=rows.get(row.replaces)
      if(!prior||next.has(row.replaces)||row.filed<prior.filed)
        throw new Error('정정 대상, 중복 정정 또는 접수일 순서를 확인하세요.')
      next.set(row.replaces,row)
    }
  }
  // A cycle may be disconnected from an otherwise valid chain.
  let current=first
  for(let count=1;current&&count<rows.size;count++)current=next.get(current.receipt)
  if(!current)throw new Error('최초 공시부터 이어지는 정정 이력을 확인하세요.')
  return current
}

export function parseDisclosures(input:unknown,today=dateToday()):Disclosure[] {
  if(!Array.isArray(input)||!validCalendarDate(today))throw new Error('연간 공시 목록을 확인하세요.')
  const filings=new Map<string,Disclosure>()
  const groups=new Map<string,Map<string,Disclosure>>()
  for(const raw of input){
    const row=parseRow(raw,today)
    // A single filing can contain both CFS and OFS statements.
    const other=filings.get(row.receipt)
    if(other&&(row.companyId!==other.companyId||row.name!==other.name||row.year!==other.year||
      row.month!==other.month||row.filed!==other.filed||row.replaces!==other.replaces))
      throw new Error('같은 접수번호의 공시 기준이 서로 다릅니다.')
    filings.set(row.receipt,row)
    const key=[row.companyId,row.year,row.month,row.scope].join(':')
    let group=groups.get(key)
    if(!group){group=new Map();groups.set(key,group)}
    if(group.has(row.receipt))throw new Error('같은 공시의 동일 기준 재무제표가 중복됩니다.')
    group.set(row.receipt,row)
  }
  return Array.from(groups.values(),latest)
}

export function parsePublicDisclosures(input:unknown,today=dateToday()):Disclosure[] {
  if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||
    Reflect.ownKeys(input).length!==4||!['schemaVersion','source','checked','records'].every(key=>
      Object.getOwnPropertyDescriptor(input,key)?.enumerable&&Object.hasOwn(Object.getOwnPropertyDescriptor(input,key)!,'value')))
    throw new Error('공시 인계 형식을 확인하세요.')
  const {schemaVersion,source,checked,records}=input as Record<string,unknown>
  if(schemaVersion!==1||source!=='DART'||!validCalendarDate(today)||!validCalendarDate(checked)||checked>today||
    !Array.isArray(records)||!records.length||records.length>4000)
    throw new Error('공시 인계 유형과 확인일, 자료 수를 확인하세요.')
  const rows=parseDisclosures(records,checked)
  // Require the real filing namespace on every revision, including replaced ones.
  if(records.some(row=>!companyCode.test(row.companyId)||!receiptCode.test(row.receipt)))
    throw new Error('공개 공시와 가상 자료를 분리하세요.')
  return rows
}

export function filingUrl(receipt:string) {
  return receiptCode.test(receipt)?'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+receipt:undefined
}

function percent(value:number|null,base:number|null){
  if(value===null||base===null||base<=0)return null
  return value===0?0:value*100/base
}

export function metrics(row:Disclosure,prior?:Disclosure){
  const previous=prior&&prior.companyId===row.companyId&&prior.scope===row.scope&&
    prior.month===row.month&&prior.year===row.year-1?prior.revenue:null
  return {
    revenueGrowth:previous!==null&&row.revenue!==null?percent(row.revenue-previous,previous):null,
    operatingMargin:percent(row.operatingProfit,row.revenue),
    debtRatio:percent(row.liabilities,row.equity),
  }
}
