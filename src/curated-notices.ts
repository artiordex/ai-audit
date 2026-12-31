import type { Notice } from './company.ts'
import { briefings } from './briefings.ts'
import { programs } from './programs.ts'
import { benefits } from './benefits.ts'
import { individualBenefits } from './individualBenefits.ts'
import { regionalPrograms } from './regionalPrograms.ts'

// Curated facts from individual public notices. The preparation steps are Kguard suggestions.
const source = (id:string) => ({bizinfo: 'PBLN_000000000'+id, checked:'2026-12-26'})
export const curatedPublications: Notice[] = [
  {
    id:'seoul-ir', kind:'support', title:'서울 4YFN 2027 투자유치 참가기업 모집', agency:'서울특별시',
    source:source('128539'), version:1, published:'2026-12-24', start:'2026-12-21', end:'2027-01-03',
    summary:'바르셀로나 4YFN에서 해외 투자자를 만날 서울의 AI·딥테크 스타트업을 모집합니다.',
    benefit:'공동 전시 공간과 투자 발표 기회',
    rules:{region:'서울', size:'operating', verify:['AI·딥테크 해당 여부와 공고상 창업 7년 미만 기준일', '해외 자금 유치 준비 또는 투자 유치 실적', '전시 가능한 제품이나 기술의 완성도']},
    checklist:['공고에서 창업일 기준과 제외 요건 확인','투자 계획 또는 이력 정리','전시할 제품과 발표 자료 점검'],
  },
  {
    id:'gangwon-ir', kind:'support', title:'강원 특구 배치 프로그램 2기', agency:'강원특별자치도',
    source:source('128531'), version:1, published:'2026-12-24', start:'2026-12-23', end:'2027-01-13',
    summary:'강원 연구개발특구에서 창업하거나 이전을 계획하는 팀의 투자 준비를 돕습니다. 예비창업자도 검토할 수 있습니다.',
    benefit:'기업 진단과 모의 투자 발표 피드백',
    // Relocation or future establishment also qualifies for consideration. Do not exclude by current region.
    rules:{verify:['춘천·원주·강릉 특구 내 소재, 이전 또는 설립 계획','바이오 신소재, 디지털 헬스케어, 반도체 소재·부품 분야 해당 여부','투자 유치 준비 또는 진행 상황']},
    checklist:['특구 위치와 이전 일정 대조','특화 산업 연관성 정리','투자 계획 준비'],
  },
  {
    id:'startup-policy', kind:'policy', title:'2027 중앙부처·지방정부 창업지원 통합공고', agency:'중소벤처기업부',
    source:source('128529'), version:1, published:'2026-12-24',
    summary:'예비창업자와 창업기업이 사업화, 연구개발, 보육 공간, 자금 등 필요한 분야별 지원사업을 찾을 수 있는 안내입니다.',
    benefit:'세부 사업별 지원 조건과 일정 확인',
    rules:{verify:['창업 단계와 사업별 대상 요건','개별 모집 공고의 접수 기간과 지원 범위']},
    checklist:['필요한 지원 분야 선택','중앙부처와 소재지별 사업 비교','개별 모집 공고 확인'],
  },
  {
    id:'export-policy', kind:'policy', title:'2027 중소기업 수출지원 통합공고', agency:'중소벤처기업부',
    source:source('128349'), version:1, published:'2026-12-11',
    summary:'해외 진출을 준비하는 중소기업과 소상공인을 위한 정책입니다. 해외 전시회, 온라인 판로와 수출 바우처 등 사업별 일정을 확인하세요.',
    benefit:'해외 진출 단계별 지원사업 안내',
    rules:{size:'small',verify:['소상공인 포함 여부와 사업별 수출 실적 조건','세부 공고의 접수 일정과 한도']},
    checklist:['목표 시장과 수출 실적 정리','해외 전시와 판로 개척 중 우선 과제 선정','사업별 공고와 신청 방법 확인'],
  },
  ...briefings,...programs,...benefits,...regionalPrograms,...individualBenefits,
]

type CuratedOrigin = Notice & {source:NonNullable<Notice['source']>}

function sourceBizinfo(source:Notice['source']) {
  if(!source)return undefined
  if('bizinfo' in source)return /^PBLN_[0-9]{15}$/.test(source.bizinfo)?source.bizinfo:undefined
  try {
    return /^https:\/\/(?:www\.)?bizinfo\.go\.kr\/sii\/siia\/selectSIIA200Detail\.do\?pblancId=(PBLN_[0-9]{15})$/.exec(new URL(source.url).href)?.[1]
  } catch {return undefined}
}

// Keep existing public routes and application keys when a notice moves to
// the Kpick feed. New source IDs use a reversible alphabetic representation.
export function programIdentity(bizinfo:string,kind:Notice['kind'],curated:readonly Notice[]=curatedPublications) {
  if(!/^PBLN_[0-9]{15}$/.test(bizinfo))return undefined
  const matches=curated.filter((item):item is CuratedOrigin=>
    sourceBizinfo(item.source)===bizinfo)
  if(matches.length>1)return undefined
  const baseline=matches[0]
  if(baseline)return baseline.kind===kind&&curated.filter(item=>item.id===baseline.id).length===1?
    {id:baseline.id,baseline}:undefined
  const id='kp-'+[...bizinfo.slice(5)].map(digit=>'abcdefghij'[Number(digit)]).join('')
  if(curated.some(item=>item.id===id))return undefined
  return {id,baseline:undefined}
}
