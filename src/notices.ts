import type { Notice } from './company.ts'
import { withdrawalLabel } from './noticeLabels.ts'
import { curatedPublications, programIdentity } from './curated-notices.ts'
import { programRecords, previousCount, loadPrevious } from './programArchive.ts'
import { checkedDate, validCalendarDate } from './sourceDates.ts'

// Only one card per notice. Edition-specific application records keep their original keys.
export function programEditions(archive:Notice[],curated:readonly Notice[]=curatedPublications) {
  const editions=new Map<string,Notice[]>()
  for(const notice of archive) {
    const list=editions.get(notice.id)??[]
    if(!list.length&&notice.source&&'bizinfo' in notice.source) {
      const identity=programIdentity(notice.source.bizinfo,notice.kind,curated)
      if(identity?.id===notice.id&&identity.baseline)list.push(...noticeEditionChain(identity.baseline))
    }
    list.push(notice)
    editions.set(notice.id,list)
  }
  for(const list of editions.values())list.sort((a,b)=>b.version-a.version)
  return editions
}
const latestEdition=([latest,previous]:Notice[])=>previous?{...latest,previous}:latest
export function programPublications(editions:Map<string,Notice[]>,curated:readonly Notice[]=curatedPublications):Notice[] {
  const known=new Set(curated.map(original=>original.id))
  return [
    ...curated.map(original=>{
      const versions=editions.get(original.id)
      return versions?latestEdition(versions):original
    }),
    ...Array.from(editions.values())
      .filter(([latest])=>!known.has(latest.id))
      .map(latestEdition),
  ]
}
export const importedPrograms = programEditions(programRecords)
export const publications = programPublications(importedPrograms)

// Stage every group before changing a single live lookup. Never reuse current
// content as a substitute for an edition missing from a historical record.
export function combineProgramHistory(index:Map<string,Notice[]>,older:Notice[],expected:number) {
  if(!Array.isArray(older)||older.length!==expected)throw Error('공고 판본 수 확인 필요')
  const additions=new Map<string,Notice[]>()
  const seen=new Set<string>()
  for(const record of older){
    const recent=index.get(record.id)
    const key=record.id+':'+record.version
    if(!recent||recent.length<2||!sameEarlierNoticeEdition(recent[0],record)||record.previous!==undefined||record.local!==undefined||
       record.version>=recent[1].version||recent.some(item=>item.version===record.version)||seen.has(key)||
       !bizinfoLink(record)||!validCalendarDate(record.published))
      throw Error('공고 판본 연결 확인 필요')
    seen.add(key)
    const list=additions.get(record.id)??recent.slice()
    list.push(record)
    additions.set(record.id,list)
  }
  for(const list of additions.values()){
    list.sort((a,b)=>b.version-a.version)
    if(!publicationSequence(list))throw Error('공고 게시일 순서 확인 필요')
  }
  return additions
}

let historyReady=previousCount===0
let loading:Promise<void>|undefined
export function programHistoryReady(){return historyReady}
export function needsEarlierEdition(key:string){
  const [,id,version]=key.split(':')
  const registered=importedPrograms.get(id)
  return !!registered&&Number(version)<registered[0].version&&
    !registered.some(n=>n.version===Number(version))
}
export function ensureProgramHistory():Promise<void>{
  if(historyReady)return Promise.resolve()
  return loading??=loadPrevious().then(older=>{
    const additions=combineProgramHistory(importedPrograms,older,previousCount)
    for(const [key,versions] of additions)importedPrograms.set(key,versions)
    historyReady=true
  }).finally(()=>{loading=undefined})
}

const original:Notice = {
  id:'demo-ai',kind:'support',title:'초기 창업기업 AI 실증 지원',agency:'가상 창업지원센터',
  version:1, published:'2026-12-01',start:'2026-12-10',end:'2027-01-08',
  summary:'생성형 AI를 활용하는 초기 기업의 제품 실증 비용을 지원하는 가상 사업입니다.',
  benefit:'최대 3,000만 원',
  rules:{size:'small', sector:'digital', since:'2023-12-02', asOf:'2026-12-01', service:'generative'},
  checklist:['창업일과 기업 유형 확인','실증 계획서 준비','실증 비용 산출표 검토'],
}
export const revision:Notice = {
  ...original, previous:original, version:2, published:'2026-12-23', end:'2027-01-15',
  benefit:'최대 4,000만 원', checklist:[...original.checklist,'데이터 보호 계획서 준비'],
}
const samples:Notice[] = [
  {
    id:'demo-advice', kind:'benefit', title:'예비·초기 창업자 상담 이용제도', agency:'가상 창업지원센터',
    version:1, published:'2026-12-01', summary:'예비창업자와 초기 기업이 창업 과정에서 필요한 상담을 예약하는 가상 제도입니다.',
    benefit:'사업계획과 초기 운영에 관한 전문가 상담',
    rules:{verify:['예비창업 또는 초기 기업에 해당하는지 확인','상담 가능 분야와 잔여 이용 횟수 확인']},
    checklist:['창업 단계 확인','상담 주제 정리','이용 가능 시간과 예약 절차 확인'],
  },
  {
    id:'demo-facility', kind:'benefit', title:'중소기업 공동 장비 이용료 감면', agency:'가상 기술지원센터',
    version:1, published:'2026-12-02', summary:'중소기업이 시제품 개발용 공동 장비를 이용할 때 비용 감면을 받는 상황을 연습하는 가상 제도입니다.',
    benefit:'공동 장비 사용료 일부 감면',
    rules:{size:'small',verify:['보유 장비와 감면 대상 용도 확인','이용 지역과 감면 한도 확인']},
    checklist:['장비 사용 목적 확인','감면에 필요한 자료 확인','예약 가능일 확인'],
  },
  {
    id:'demo-make', kind:'support', title:'부산 제조기업 공정 개선 바우처', agency:'가상 산업지원단',
    version:1, published:'2026-12-07', start:'2026-12-10', end:'2027-01-19',
    summary:'부산 소재 제조기업이 공장 운영에 디지털 기술을 도입하는 상황을 연습하는 가상 사업입니다.',
    benefit:'공정 진단과 장비 연동 비용 지원', rules:{region:'부산',sector:'industry',size:'small'},
    checklist:['공장 소재지 확인','공정 개선 범위 정리','장비 연동 견적 비교'],
  },
  {
    id:'demo-team', kind:'support', title:'예비창업팀 아이디어 검증 과정', agency:'가상 창업지원센터',
    version:1, published:'2026-12-10', start:'2026-12-15', end:'2027-01-25',
    summary:'첫 창업을 준비하는 팀이 고객 인터뷰와 사업모델 검증을 연습하는 가상 사업입니다.',
    benefit:'사업모델 워크숍과 멘토링', rules:{size:'planned'},
    checklist:['예비창업 요건 확인','사업 아이디어 요약','고객 인터뷰 계획 작성'],
  },
]
export function notices(updated:boolean) {
  return [...publications, updated ? revision : original,...samples]
}
export function bizinfoLink(n:Notice) {
  if (!n.source || !('bizinfo' in n.source) || !/^PBLN_\d{15}$/.test(n.source.bizinfo)) return undefined
  return 'https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+n.source.bizinfo
}

// Only curated public references can be linked. No content is fetched on render.
export function noticeSource(n:Notice) {
  const source=n.source
  if (!source) return undefined
  if ('bizinfo' in source) {
    const url=bizinfoLink(n)
    return url ? {url,label:'기업마당',checked:source.checked} : undefined
  }
  const allowed = ['www.k-startup.go.kr','www.mss.go.kr','www.gov.kr','www.bizinfo.go.kr','bizinfo.go.kr','mss.go.kr','k-startup.go.kr']
  try {
    const url = new URL(source.url)
    if (!allowed.includes(url.hostname) || url.protocol!=='https:' || url.port || url.username || url.password || url.hash ||
      /token|login|api[_-]?key|session|redirect|password/i.test(url.href)) return undefined
    return source
  } catch {return undefined}
}

// The two official Bizinfo reference forms identify the same public detail.
// Other reviewed sources retain their exact canonical URL (including query).
export function canonicalNoticeFamily(n:Notice) {
  const reference=noticeSource(n)
  if(!reference)return undefined
  if(n.source&&'bizinfo' in n.source)return 'bizinfo:'+n.source.bizinfo
  const url=new URL(reference.url).href
  const bizinfo=/^https:\/\/(?:www\.)?bizinfo\.go\.kr\/sii\/siia\/selectSIIA200Detail\.do\?pblancId=(PBLN_[0-9]{15})$/.exec(url)
  return bizinfo?'bizinfo:'+bizinfo[1]:url
}

function publicEditionFamily(n:Notice) {
  const source=n.source
  const checked=checkedDate(source?.checked)
  const published=validCalendarDate(n.published)
  if(!source||!['support','benefit','policy'].includes(n.kind)||!n.id||!Number.isInteger(n.version)||
    n.version<1||n.version>9999||!checked||(!published&&!(n.kind==='benefit'&&n.published===''))||
    published&&n.published>checked)return undefined
  return canonicalNoticeFamily(n)
}

export function validPublicNoticeEdition(n:Notice) {return !!publicEditionFamily(n)}

function matchesEarlierFamily(current:Notice,older:Notice,family:string) {
  return older.id===current.id&&older.kind===current.kind&&older.version<current.version&&
    publicEditionFamily(older)===family
}

// An older edition can be independently rechecked after the newer one. Its
// own source check date and the publication sequence determine this boundary.
export function sameEarlierNoticeEdition(current:Notice,older:Notice) {
  const family=publicEditionFamily(current)
  return !!family&&matchesEarlierFamily(current,older,family)&&
    (!older.published||!current.published||older.published<=current.published)
}

// A dated edition may only constrain the sequence of other dated editions.
// A missing institutional publication date is never filled from a check date.
function publicationSequence(editions:Notice[]) {
  let newer=''
  for(const edition of editions){
    if(!edition.published)continue
    if(newer&&edition.published>newer)return false
    newer=edition.published
  }
  return true
}

// Manually registered guides can keep their previous public editions in a
// linked chain. Strictly descending validated version numbers also stop a
// cycle or a duplicate identity before it can cross into another notice.
export function noticeEditionChain(current:Notice) {
  const chain=[current]
  let newer=current
  while(newer.previous){
    const older=newer.previous
    if(chain.length>=5001||!sameEarlierNoticeEdition(newer,older))throw Error('공고 판본 연결 확인 필요')
    chain.push(older)
    newer=older
  }
  if(!publicationSequence(chain))throw Error('공고 게시일 순서 확인 필요')
  return chain
}

export function earlierNoticeEditions(current:Notice,index:ReadonlyMap<string,Notice[]>=importedPrograms) {
  const family=publicEditionFamily(current)
  if(!family)return []
  let linked:Notice[]|undefined
  try {if(current.previous)linked=noticeEditionChain(current).slice(1)} catch {return []}
  const candidates=index.get(current.id)??linked??[]
  const occurrences=new Map<number,number>()
  for(const edition of candidates)if(edition.id===current.id)
    occurrences.set(edition.version,(occurrences.get(edition.version)??0)+1)
  const earlier=candidates.filter(edition=>matchesEarlierFamily(current,edition,family)&&occurrences.get(edition.version)===1)
    .sort((a,b)=>b.version-a.version)
  return publicationSequence([current,...earlier])?earlier:[]
}

export function noticePeriod(n:Notice) {
  if(n.status==='cancelled'||n.local?.status==='cancelled')return withdrawalLabel(n)
  if(n.start!==undefined&&!validCalendarDate(n.start)||n.end!==undefined&&!validCalendarDate(n.end)||
    n.start&&n.end&&n.start>n.end)return '일정 미확인'
  if(n.period) return n.period
  if(n.start && n.end) return n.start.replaceAll('-','.')+' ~ '+n.end.replaceAll('-','.')
  if(n.kind==='benefit'&&n.start)return '시작일 '+n.start.replaceAll('-','.')+' · 종료일은 기관에 확인'
  if(n.kind==='benefit'&&n.end)return '시작일은 기관에 확인 · 종료일 '+n.end.replaceAll('-','.')
  return n.kind==='benefit'?'이용기관에 확인':'개별 공고에서 확인'
}

const reading:Record<string,[string,string][]> = {
  'seoul-ir':[
    ['모집 대상','서울에 기반을 둔 창업 7년 미만의 AI·딥테크 기업 중 해외 투자 유치를 준비하거나 국내외에서 투자를 받은 경험이 있는 기업을 찾습니다. 전시할 수 있을 만큼 제품이나 기술 개발이 진행됐는지도 확인하세요.'],
    ['행사에서 받는 지원','바르셀로나 4YFN 공동 부스에 기업별 전시 공간을 마련하고 현지에서 짧은 투자 발표 기회를 제공합니다. 항공·숙박 같은 다른 경비의 지원 여부는 원문에서 따로 확인하세요.'],
    ['접수 전 준비','서울투자진흥재단의 안내에 따라 온라인으로 접수합니다. 전시 제품의 작동 방식과 잠재 투자자에게 설명할 핵심 지표를 정리한 뒤 공고에 연결된 양식을 확인하세요.'],
  ],
  'gangwon-ir':[
    ['참여 요건','춘천·원주·강릉 연구개발특구 안에 있거나 특구로 이전·설립할 계획이 있고 투자 유치를 준비 또는 진행 중인 팀이 대상입니다. 현재 주소만으로 신청 여부를 판단하기 어렵습니다.'],
    ['모집 분야','바이오 신소재, 디지털 헬스케어, 반도체 센서 관련 소재와 부품이 주요 분야입니다. 기술과 해당 특화 산업의 관련성을 설명할 근거를 정리하세요.'],
    ['투자 준비 과정','강원창조경제혁신센터의 심사역이 기업을 진단하고 모의 발표에 의견을 제공합니다. 투자 심의 절차가 있으므로 실제 투자 여부는 별도로 확인해야 합니다.'],
  ],
  'startup-policy':[
    ['대상과 범위','중앙부처와 지방정부가 예비창업자와 창업기업을 위해 운영하는 사업을 한데 모은 자료입니다. 사업화, 연구개발, 융자와 보증, 공간, 교육 등의 분야가 있습니다.'],
    ['우선순위 정하기','시제품을 준비하면 사업화와 연구개발을, 입주가 급하면 공간과 보육을 먼저 살펴보세요. 업력, 소재지, 주관기관을 비교해 관심 사업을 좁힐 수 있습니다.'],
    ['신청은 개별 공고에서','통합공고에 포함된 사업들은 지원 대상과 일정이 서로 다릅니다. 사업명과 운영기관을 기록하고 각 모집의 공고문에서 일정과 신청 창구를 확인하세요.'],
  ],
  'export-policy':[
    ['해외 진출 준비','수출을 시작하거나 판매 지역을 넓히려는 중소기업과 소상공인 대상 정책을 모았습니다. 기업 유형과 수출 경험에 따라 살펴볼 사업이 달라집니다.'],
    ['유형별 선택지','중소기업은 바우처와 수출 컨소시엄, 창업기업은 해외 전시 및 현지 성장 지원, 소상공인은 해외 온라인 판로 사업을 살펴볼 수 있습니다.'],
    ['일정 확인','대상 국가와 품목, 바이어 확보 여부, 해외 인증 준비 상황을 정리해 두세요. 접수 기간과 지원 금액은 개별 사업별로 대조하세요.'],
  ],
}
export function chapters(n:Notice):[string,string][] {
  return n.guide?.details ?? reading[n.id] ?? []
}
