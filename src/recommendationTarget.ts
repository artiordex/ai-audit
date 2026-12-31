import type { Audience, Notice, Profile, Purpose, Reason } from './company.ts'

export function personalAudience(audience?:Audience) {
  return audience==='youth'||audience==='individual'
}

type PersonalRole='jobseeker'|'worker'|'household'|'selfEmployedPerson'
type TargetKind=Audience|PersonalRole|'student'|'business'|'selfEmployed'|'large'|'institution'|'everyone'
type Region=Exclude<Profile['region'],'unknown'>
type Token<K extends string>={kind:K;start:number;end:number}
type TokenGroup<K extends string>={kinds:K[];start:number;end:number}
type Relation='match'|'unknown'|'miss'

// The longest business terms precede personal ones so, for example,
// a student-owned enterprise is not treated as a student personally.
const targetPatterns:Record<Exclude<TargetKind,'selfEmployedPerson'>,RegExp>={
  founder:/예비\s*창업(?:자|팀|기업)?|창업\s*준비(?:자|팀)?|사업자\s*등록\s*(?:전|예정|하지\s*않은)/,
  startup:/(?:청년|대학생)\s*창업\s*(?:기업|법인)|초기\s*창업(?:\s*(?:기업|팀))?|창업\s*기업|스타트업/,
  sme:/중소\s*기업|소기업|중소(?=\s*[·,/]?\s*중견기업)/,
  micro:/소상공인|자영업자/,
  selfEmployed:/개인\s*사업자/,
  large:/대기업|중견기업/,
  business:/기\s*창업(?:자|기업)?|법인\s*사업자|(?:(?:청년|대학생)\s*)?(?:개인\s*)?(?:기업|사업자|사업주|고용주|사업장|사업체|법인)/,
  student:/대학생\s*개인|대학생/,
  youth:/청년\s*개인|청년층|청년/,
  everyone:/(?:대한민국\s*)?(?:일반\s*)?국민\s*누구나|누구나/,
  individual:/일반\s*국민|대한민국\s*국민|국민(?!\s*(?:연금|보험|건강보험|기초생활보장|내일배움카드|취업지원제도))|(?:일반\s*)?개인(?!\s*(?:정보|사업자|사업주|사업장|사업체|고용주|기업|법인|별|화|명의|계좌))/,
  jobseeker:/취업\s*준비생|구직자|실업자|미\s*취업자/,
  worker:/특수\s*형태\s*근로\s*종사자|특수\s*고용\s*종사자|재직자|근로자|노동자|직장인|취업자|(?:재직\s*)?직원/,
  household:/가구(?!\s*(?:제조|산업|업체|기업|가공|디자인|업종|소매|판매))|세대(?!\s*(?:교체|융합|공감))|한부모\s*가정/,
  institution:/연구기관|공공기관|단체|기관/,
}

const personalRoles=new Set<TargetKind>(['jobseeker','worker','household','selfEmployedPerson'])
const personalKinds=new Set<TargetKind>(['individual','youth','student',...personalRoles])
const organizationKinds=new Set<TargetKind>(['startup','sme','micro','selfEmployed','large','business','institution'])
export const individualProgramPurpose=(purpose:Purpose)=>purpose==='employment'||purpose==='living'

const regionalPatterns:Record<Region,RegExp>={
  서울:/서울(?:특별시|시(?!민))?/,경기:/경기도|경기(?=\s*(?:지역|소재|내\s|거주|주민|개인|구직자|근로자|재직자|가구|청년|기업))/,인천:/인천(?:광역시|시(?!민))?/,
  강원:/강원(?:특별자치도|도)?/,부산:/부산(?:광역시|시(?!민))?/,울산:/울산(?:광역시|시(?!민))?/,경남:/경남|경상남도/,
  경북:/경북|경상북도/,대구:/대구(?:광역시|시(?!민))?/,대전:/대전(?:광역시|시(?!민))?/,충남:/충남|충청남도/,
  충북:/충북|충청북도/,세종:/세종(?:특별자치시|시(?!민))?/,광주:/광주(?:광역시|시(?!민))?/,전남:/전남|전라남도/,
  전북:/전북(?:특별자치도)?|전라북도/,제주:/제주(?:특별자치도|도)?/,
}

function tokenReader<K extends string>(patterns:Record<K,RegExp>) {
  const keys=Object.keys(patterns) as K[]
  const pattern=new RegExp(keys.map((key,index)=>`(?<t${index}>${patterns[key].source})`).join('|'),'gu')
  return (text:string):Token<K>[]=>[...text.matchAll(pattern)].map(match=>({
    kind:keys.find((_,index)=>match.groups?.['t'+index]!==undefined)!,start:match.index,end:match.index+match[0].length,
  }))
}
const readAudiences=tokenReader(targetPatterns)
const readRegions=tokenReader(regionalPatterns)

function grouped<K extends string>(text:string,tokens:Token<K>[]) {
  const groups:TokenGroup<K>[]=[]
  for(const token of tokens) {
    const previous=groups.at(-1)
    if(previous&&/^[\s·,/]*(?:및|또는|과|와|그리고)?[\s·,/]*$/.test(text.slice(previous.end,token.start))) {
      previous.kinds.push(token.kind);previous.end=token.end
    } else groups.push({kinds:[token.kind],start:token.start,end:token.end})
  }
  return groups
}

const exclusion=/^\s*(?:은|는|을|를|이|가)?\s*(?:만\s*)?(?:제외|신청\s*불가|지원\s*불가|대상\s*아님|아닌|이외(?:의)?)/
const exclusive=/^\s*(?:은|는|이|가)?\s*(?:전용|만(?:을)?(?=$|\s|신청|지원|대상|이용|참여|해당|가능)|에\s*한(?:함|해|하여)|(?:으로|로)\s*한정|대상\s*한정)/
const negated=/^\s*(?:(?:은|는|이|가)\s*)?(?:(?:하지|되지는?|하지는|대상(?:이|은)?|대상으로\s*하지)\s*)?(?:않|아니|아님|없음)/
const subgroup=/(?:포기|체납|중복\s*(?:수혜|지원)|기\s*선정|선정\s*이력|수혜\s*이력|휴\s*폐업|휴업|폐업|부정\s*수급|제재|일부)[^;。,，\n]{0,24}$/
const nonexclusive=/^\s*(?:이|가)?\s*아니(?:어도|라도)/
function inclusiveException(tail:string,marker:string) {
  return /아닌|이외/.test(marker)&&/^[^;。\n]{0,30}도\s*(?:포함|신청|참여|지원|이용|가능)/.test(tail.slice(marker.length))
}

function relation(kind:TargetKind,audience:Audience,profile:Profile):Relation {
  if(kind==='everyone'||kind===audience)return 'match'
  const personal=personalAudience(audience)
  if(kind==='individual')return personal?'match':audience==='founder'?'unknown':'miss'
  if(kind==='youth'||kind==='student')return personal||audience==='founder'?'unknown':'miss'
  if(personalRoles.has(kind))return personal?'unknown':'miss'
  if(kind==='founder')return personal?'unknown':'miss'
  if(personal||audience==='founder')return 'miss'
  if(kind==='business')return 'match'
  if(kind==='sme')return profile.size==='small'?'match':profile.size==='other'?'miss':'unknown'
  if(kind==='large')return profile.size==='small'?'miss':'unknown'
  return 'unknown'
}

// In "중소기업 소속 근로자" the company describes the worker. In
// "근로자에게 주거비를 지급하는 중소기업" it is the applicant.
const affiliation=/^\s*(?:의|소속|내|(?:에|에서)\s*(?:근무|재직)\s*(?:하는|중인))?\s*$/
const employerAction=/(?:채용|고용|제공|운영|실시|개발|공급|설치|지원|지급|부담|개선|임대)(?:\s*$|\s*(?:하는|한|할|하려는|중인|예정인?|하고\s*있는)(?=\s|$))/

function targetAudiences(target:string,n:Notice) {
  const employment=n.guide?.purposes.includes('employment')
  const individualTraining=employment&&/개인\s*(?:중|으로서)|직업\s*훈련을\s*희망하는\s*개인/.test(target)
  const tokens:Token<TargetKind>[]=readAudiences(target).filter((token,index,all)=>{
    const next=all[index+1]
    return !(organizationKinds.has(token.kind)&&next?.kind==='worker'&&affiliation.test(target.slice(token.end,next.start)))
  }).map(token=>{
    if(individualTraining&&(token.kind==='selfEmployed'||token.kind==='micro'&&/자영업자/.test(target.slice(token.start,token.end)))){
      return {...token,kind:'selfEmployedPerson' as const}
    }
    return token
  })
  const groups=grouped(target,tokens)
  const allowed:TargetKind[]=[]
  const restricted:TargetKind[]=[]
  const denied:TargetKind[]=[]
  let uncertain=false
  for(const group of groups) {
    const specific=group.kinds.filter(kind=>kind!=='everyone')
    const qualifiedEveryone=specific.length>0&&group.kinds.includes('everyone')
    const kinds=qualifiedEveryone?specific:group.kinds
    const tail=target.slice(group.end)
    const deny=exclusion.exec(tail)
    const only=exclusive.exec(tail)
    // A restriction on people who have withdrawn or otherwise meet an
    // extra subgroup condition cannot establish exclusion of the full type.
    if(deny&&!negated.test(tail.slice(deny[0].length))&&!inclusiveException(tail,deny[0])&&!subgroup.test(target.slice(0,group.start))) {
      denied.push(...kinds);continue
    }
    if(deny){allowed.push(...kinds);uncertain=true;continue}
    const provider=groups.find(next=>next.start>group.end&&next.kinds.some(kind=>organizationKinds.has(kind)))
    const activity=provider&&target.slice(group.end,provider.start)
    const offering=activity&&!/[;。,，\n]|또는|혹은/.test(activity)&&
      (only||kinds.every(kind=>personalKinds.has(kind)))&&employerAction.test(activity)
    if(offering){uncertain=true;continue}
    if(nonexclusive.test(tail)||only&&negated.test(tail.slice(only[0].length)))uncertain=true
    else if(only||qualifiedEveryone)restricted.push(...kinds)
    allowed.push(...kinds)
  }
  const remainder=tokens.reduceRight((text,token)=>text.slice(0,token.start)+' '.repeat(token.end-token.start)+text.slice(token.end),target)
  const plain=!remainder.replace(/(?:대한민국|전국|대상|신청|이용|지원|참여|가능|전용|한정|만|및|또는|과|와|세|이상|이하|미만)/g,'')
    .replace(/[\s\d~～·,()/\-]/g,'')
  return {allowed,restricted,denied,uncertain,plain}
}

function audienceReview(target:string,n:Notice,profile:Profile,audience:Audience,structured:boolean) {
  const {allowed,restricted,denied,plain,uncertain:ambiguous}=targetAudiences(target,n)
  const personal=personalAudience(audience)
  const individualCategory=n.guide?.purposes.some(individualProgramPurpose)
  const personalOnly=explicitlyPersonal(allowed,target)&&(individualCategory||allowed.some(kind=>personalRoles.has(kind)))
  const roleUnverified=personal&&allowed.some(kind=>personalRoles.has(kind))
  const disputed=allowed.some(kind=>denied.includes(kind)&&relation(kind,audience,profile)!=='miss')
  const reference=allowed.includes(audience)||audience==='youth'&&allowed.includes('student')||allowed.includes('everyone')||roleUnverified
  const explicitMismatch=denied.some(kind=>!allowed.includes(kind)&&relation(kind,audience,profile)==='match')||
    (restricted.length>0&&restricted.every(kind=>relation(kind,audience,profile)==='miss')&&!allowed.includes('everyone'))||
    (plain&&allowed.length>0&&allowed.every(kind=>relation(kind,audience,profile)==='miss'))||!personal&&personalOnly
  const conflict=explicitMismatch&&structured
  const uncertain=ambiguous||conflict||disputed||denied.some(kind=>relation(kind,audience,profile)==='unknown')||
    restricted.length>0&&!restricted.some(kind=>relation(kind,audience,profile)==='match')||
    allowed.length>0&&!allowed.some(kind=>relation(kind,audience,profile)==='match')||
    /(?:중\s*일부|포기|체납|중복\s*(?:수혜|지원))[^;。\n]{0,24}제외/.test(target)||
    !personalAudience(audience)&&/(?:청년|대학생)\s*(?:창업\s*)?(?:기업|사업자|법인)/.test(target)
  return {reference,mismatch:explicitMismatch&&!conflict,conflict,uncertain,roleUnverified,householdUnverified:roleUnverified&&allowed.includes('household')}
}

function explicitlyPersonal(allowed:TargetKind[],target:string) {
  return allowed.length>0&&allowed.every(kind=>personalKinds.has(kind)||kind==='everyone'&&/국민|개인/.test(target))
}

export function individualTargetEvidence(target:string,n:Notice,role:'personal'|PersonalRole) {
  if(n.rules.size)return false
  const {allowed,restricted,denied}=targetAudiences(target.normalize('NFKC'),n)
  const relevant=role==='personal'?(kind:TargetKind)=>kind==='individual'||personalRoles.has(kind):
    (kind:TargetKind)=>kind===role
  if(role==='personal'?denied.includes('individual')&&!allowed.includes('individual'):denied.some(relevant))return false
  if(role!=='personal'&&allowed.some(kind=>personalRoles.has(kind))&&!allowed.some(relevant))return false
  if(restricted.length&&!restricted.some(kind=>relevant(kind)||kind==='individual'||kind==='everyone'))return false
  return allowed.some(kind=>relevant(kind)||kind==='everyone'||kind==='individual'&&role!=='household')
}

export function individualOnlyTarget(target:string,n:Notice) {
  const {allowed}=targetAudiences(target.normalize('NFKC'),n)
  return explicitlyPersonal(allowed,target)
}

function districtTarget(target:string,n:Notice) {
  const agency=n.agency.normalize('NFKC')
  for(const province of readRegions(agency)){
    const district=/^\s+([가-힣]{1,8}(?:시|군|구))(?=$|\s|청(?:$|\s))/.exec(agency.slice(province.end))?.[1]
    if(!district)continue
    const index=target.indexOf(district)
    if(index<0)continue
    const following=target.slice(index+district.length)
    const address=/^\s*(?:거주|주민등록|주민|주소|소재)/.test(following)
    const venue=/^\s*(?:에서|내\s|내에서|로\s*이전|입점)/.test(following)
    if((address||venue)&&!/(?:제외|신청\s*불가|대상\s*아님)/.test(following.slice(0,30)))return {region:province.kind,address}
  }
}

function regionTargetConditions(target:string,n:Notice) {
  const groups=grouped(target,readRegions(target))
  const unspecifiedException=/일부\s*지역\s*제외|지역별\s*(?:제한|예외)/.test(target)
  const required:Region[]=[],excluded:Region[]=[],targeted:Region[]=[]
  let mentioned=false,ambiguous=false
  for(const group of groups) {
    const tail=target.slice(group.end)
    const specialArea=/^\s*(?:석탄산업전환지역|폐광지역)/.exec(tail)
    if(specialArea){
      const remainder=tail.slice(specialArea[0].length).replace(/^\s*(?:관련\s*)?(?:주민|기업|단체|법인)?\s*/,'')
      const denied=exclusion.exec(remainder)
      if(denied){
        if(negated.test(remainder.slice(denied[0].length))||inclusiveException(remainder,denied[0])||subgroup.test(target.slice(0,group.start)))ambiguous=true
        else excluded.push(...group.kinds)
      }else{targeted.push(...group.kinds);mentioned=true}
      continue
    }
    const condition=/^\s*(?:지역\s*)?(?:소재(?:의)?|(?:지역\s*)?내(?=\s|$)|거주(?:하는|자)?|시민|도민|주민|(?:연구개발\s*)?특구(?:\s*내)?|에\s*(?:본점|사업장|주소|거주지)(?:을|를)?\s*(?:둔|등록|보유))/.exec(tail)
    const remainder=condition?tail.slice(condition[0].length).replace(/^\s*(?:중소\s*기업|기업|사업자|법인|주민|개인|구직자|재직자|근로자|가구|청년|예비\s*창업자)\s*/,''):tail
    const denied=exclusion.exec(remainder)
    if(denied) {
      if(negated.test(remainder.slice(denied[0].length))||inclusiveException(remainder,denied[0])||subgroup.test(target.slice(0,group.start)))ambiguous=true
      else excluded.push(...group.kinds)
    } else if(nonexclusive.test(remainder))ambiguous=true
    else if(condition)required.push(...group.kinds)
    else {
      mentioned=true
      const adjacent=readAudiences(tail)[0]
      if(adjacent&&/^[\s]*(?:지역\s*)?$/.test(tail.slice(0,adjacent.start)))targeted.push(...group.kinds)
    }
  }
  const district=districtTarget(target,n)
  if(district){
    if(district.address)required.push(district.region)
    else{targeted.push(district.region);mentioned=true}
  }
  const national=/지역\s*(?:제한|구분)\s*(?:없음|없이)|지역\s*무관|(?:전국|전\s*지역)\s*(?:(?:의|에\s*있는|소재)\s*)?(?:(?:무주택|저소득|취업\s*희망|구직\s*희망)\s*)?(?:대상|기업|중소|소기업|소상공인|사업자|법인|스타트업|창업|예비|청년|대학생|개인|구직자|취업\s*준비생|실업자|재직자|근로자|가구|세대|일반\s*국민|국민|누구나|$)/.test(target)&&
    !/(?:전국|전\s*지역)\s*(?:대상)?\s*(?:은|는|이|가)?\s*(?:제외|아님)|지역\s*제한\s*없음\s*(?:이|가)?\s*아님/.test(target)
  const alternative=/이전\s*(?:예정|희망|계획|가능)|설립\s*예정|타\s*지역(?:도|에)?\s*(?:신청|지원|참여)?\s*가능/.test(target)&&
    !/(?:이전|설립)\s*예정\s*(?:기업|자)?\s*(?:은|는)?\s*제외(?!\s*하지)/.test(target)
  return {required,excluded,targeted,mentioned,ambiguous,unspecifiedException,national,alternative}
}

function regionReview(target:string,n:Notice,profile:Profile,audience:Audience) {
  const {required,excluded,mentioned,ambiguous,unspecifiedException,national,alternative}=regionTargetConditions(target,n)
  const known=!personalAudience(audience)&&audience!=='founder'&&profile.region!=='unknown'
  const opposite=known&&(excluded.includes(profile.region as Region)||required.length>0&&!required.includes(profile.region as Region)&&!national&&!alternative)
  const conflict=opposite&&n.rules.region===profile.region
  const uncertain=conflict||ambiguous||unspecifiedException||!n.rules.region&&(required.length>0||excluded.length>0||mentioned&&!national)
  return {mismatch:opposite&&!n.rules.region,conflict,uncertain}
}

// A region named in the event venue or organizer is insufficient to answer
// a question seeking programs for applicants in that region.
export function targetRegionEvidence(target:string,n:Notice,region:Region) {
  const {required,excluded,targeted,ambiguous,unspecifiedException,national,alternative}=regionTargetConditions(target.normalize('NFKC'),n)
  const opposite=excluded.includes(region)||required.length>0&&!required.includes(region)&&!national&&!alternative
  if(n.rules.region&&n.rules.region!==region||opposite)return 'mismatch' as const
  if(n.rules.region===region)return ambiguous||unspecifiedException?'unknown' as const:'condition' as const
  if(!ambiguous&&!unspecifiedException){
    if(required.includes(region)||targeted.includes(region))return 'target' as const
    if(national)return 'national' as const
  }
  return 'unknown' as const
}

export function recommendationTarget(target:string,n:Notice,profile:Profile,structuredSizeMatch:boolean) {
  const audience=profile.preferences!.audience
  const targetText=target.normalize('NFKC')
  const audienceResult=audienceReview(targetText,n,profile,audience,structuredSizeMatch)
  const regionResult=regionReview(targetText,n,profile,audience)
  const unverified:Reason[]=[]
  if(audienceResult.uncertain)unverified.push({label:'대상 안내',verdict:'unknown',detail:audienceResult.conflict?
    '등록된 기업 유형 조건과 대상 안내의 제한이 다릅니다. 원문에서 해당 유형을 확인하세요.':
    '대상별 제한과 예외, 실제 신청 유형을 원문에서 확인하세요.'})
  if(audienceResult.roleUnverified)unverified.push({label:'개인 신청 조건',verdict:'unknown',detail:audienceResult.householdUnverified?
    '개인·가구의 대상자 및 가구 구성에 관한 세부 요건을 원문에서 확인하세요.':
    '원문에 적힌 신청자의 구직·고용 상태와 발급·신청 세부 요건에 해당하는지 확인하세요.'})
  if(regionResult.uncertain)unverified.push({label:'지역 안내',verdict:'unknown',detail:regionResult.conflict?
    '등록된 지역 조건과 대상 안내의 지역 제한이 다릅니다. 원문에서 소재지 기준을 확인하세요.':
    '대상 안내의 지역 언급, 전국 대상 및 이전·거주 등 예외 조건을 원문에서 확인하세요.'})
  return {audienceReference:audienceResult.reference,mismatch:audienceResult.mismatch||regionResult.mismatch,
    conflict:audienceResult.conflict||regionResult.conflict,unverified}
}
