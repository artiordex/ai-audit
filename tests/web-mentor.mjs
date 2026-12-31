import assert from 'node:assert/strict'
import { items } from '../scripts/web-catalog.mjs'
import { advise, articleMatches } from '../src/mentor.ts'

// Frozen synthetic examples for the initial release, independent of today's clock.
// They test retrieval and refusal to guess, never applicant eligibility.
const prompts={
  'seoul-ir':'서울 AI 투자 유치 지원',
  'gangwon-ir':'강원 특구 배치 프로그램',
  'startup-policy':'중앙부처 지방정부 창업지원 통합공고',
  'export-policy':'수출 지원 통합공고',
  'industry-voucher':'2027년 수출바우처 신청 기한',
  'modoo-round-two':'2026 모두의 창업 2차 접수 기간',
  'finance-plan':'2027 중소기업 정책자금 융자계획',
  'modoo-year':'2027 모두의 창업',
  'modoo-tools':'모두의 창업 AI 도구',
  'sinchon-youth-store':'서울에서 음식점 창업을 준비해',
  'expressway-research':'도로공사 중소기업 기술개발',
  'standard-patent':'표준특허 지원',
  'busan-energy-voucher':'부산 소상공인 지원',
  'startup-onestop':'원스톱 창업 상담',
  'startup-education':'예비창업자 창업 교육',
  'field-clinic':'현장클리닉',
  'technology-escrow':'기술자료 임치',
  'test-equipment':'시험 장비 이용',
  'self-employed-insurance':'소상공인 고용보험료',
  'law:법령:282791':'AI 기본법 제31조',
  'law:법령:288781':'AI 기본법 시행령 제23조',
  'law:법령:283839':'개인정보 보호법 제30조',
  'law:법령:291731':'개인정보 보호법 시행령 제31조',
}
const unanswered=['서울 청년수당','온통청년 청년주택','반려동물 치료비 지원','취업 활동비','미국 비자','서울 결혼지원금','개인정보 보호법 제99조','2027 모두의 창업 2차 마감일']
const schedules=[
  ['오늘 신청 가능한 사업 추천','2026-12-26','busan-energy-voucher'],
  ['7일 이내 마감하는 지원사업','2026-12-26','busan-energy-voucher'],
  ['지금 모집 중인 공고','2027-01-01','seoul-ir'],
  ['마감 임박 지원사업','2027-01-03','seoul-ir'],
  ['이번 주 마감하는 지원사업','2026-12-26',undefined],
  ['오늘 신청 가능한 사업 추천','2035-02-01',undefined],
]
export function assessMentor(){
  const today='2026-12-26'
  for(const [id,q] of Object.entries(prompts)){
    const [first]=advise(q,items,undefined,today).suggestions
    assert.equal(first?.id,id)
    if(first.kind==='law'){
      const found=articleMatches(q,first)
      const article=q.match(/제\d+조/)[0]
      assert.ok(found.length>0&&found.every(c=>c.article.startsWith(article)))
    }
  }
  for(const q of unanswered)assert.equal(advise(q,items,undefined,today).suggestions.length,0)
  for(const [q,date,expected] of schedules){
    const result=advise(q,items,undefined,date)
    assert.equal(result.intent,'current')
    assert.equal(result.suggestions[0]?.id,expected)
    assert.ok(result.suggestions.every(i=>i.kind==='support'&&i.n.start<=date&&date<=i.n.end))
  }
  return {topResult:Object.keys(prompts).length,abstention:unanswered.length,period:schedules.length}
}
