import test from 'node:test'
import assert from 'node:assert/strict'
import { advise, createMentorAdvisor } from '../src/mentor.ts'
import { forMentor, library } from '../src/library.ts'
import { assessMentor } from './web-mentor.mjs'
import editions from '../data/official.json' with {type:'json'}

const today='2026-12-26'
const items=library({revision:1,editions},false).filter(forMentor)
const result=({intent,suggestions,blocked})=>({intent,ids:suggestions.map(item=>item.id),blocked})

test('catalog feature construction is lazy and reused for the same catalog',()=>{
  let indexed=0
  const observed=items.map(item=>({
    ...item,
    // The outer agency is indexed for retrieval. Notice field matching
    // reads the inner record instead, distinguishing feature construction.
    get agency(){indexed++;return item.agency},
  }))
  const search=createMentorAdvisor(observed)
  assert.equal(indexed,0)
  assert.equal(search('sample@example.invalid',undefined,today).blocked,true)
  assert.equal(search('오늘 신청 가능한 지원사업',undefined,today).intent,'current')
  assert.equal(search('언제까지야?','seoul-ir',today).suggestions[0]?.id,'seoul-ir')
  assert.equal(indexed,0)

  assert.equal(search('서울 AI 투자 유치 지원',undefined,today).suggestions[0]?.id,'seoul-ir')
  const count=items.filter(item=>item.kind!=='law').length
  const regional=indexed
  assert.ok(regional>0&&regional<count)
  search('서울 AI 투자 유치 지원',undefined,today)
  assert.equal(indexed,regional)
  search('모두의 창업 2차 신청 방법',undefined,today)
  search('2027 모두의 창업 접수 기간',undefined,today)
  search('예비창업자가 이용할 수 있는 지원을 알려줘',undefined,today)
  const afterSpecific=indexed
  assert.ok(afterSpecific>=regional&&afterSpecific<=count)
  search('예비창업자가 이용할 수 있는 지원을 알려줘',undefined,today)
  assert.equal(indexed,afterSpecific)
  search('개인정보 처리방침은 무엇을 점검해?',undefined,today)
  search('AI 기본법 고지 의무',undefined,today)
  search('정부 정책',undefined,today)
  assert.equal(indexed,items.length)
})

test('on-demand catalog scoring preserves results across specific date, law and category filters',()=>{
  const examples=[
    ['정부 정책'],['정책 지원'],
    ['2027 모두의 창업 접수 기간'],['모두의 창업 2차 신청 방법'],
    ['개인정보 보호법 제30조'],['AI 기본법 고지 의무'],
    ['개인정보 보호법 시행령 제30조'],['개인정보 보호법 제999조'],
    ['서울 AI 투자 유치 지원'],['사업 지원'],['지원제도'],
    ['언제까지야?','seoul-ir'],['언제까지야?','modoo-round-two'],
    ['점심 메뉴 추천해줘'],
  ]
  for(const ordered of [examples,examples.toReversed()]){
    const search=createMentorAdvisor(items)
    for(const [question,context] of ordered){
      assert.deepEqual(result(search(question,context,today)),result(advise(question,items,context,today)))
    }
  }
  const search=createMentorAdvisor(items)
  for(const date of ['2026-12-26','2027-01-02','2027-01-31']){
    const question='오늘 신청 가능한 지원사업'
    assert.deepEqual(result(search(question,undefined,date)),result(advise(question,items,undefined,date)))
  }
  assert.deepEqual(assessMentor(),{topResult:23,abstention:8,period:6})
})

test('a new catalog advisor reads the revised edition of the same record and excludes removed records',()=>{
  const original=items.find(item=>item.id==='seoul-ir')
  const old=createMentorAdvisor([original])
  const oldQuestion='서울 AI 투자 유치'
  assert.equal(old(oldQuestion,undefined,today).suggestions[0]?.id,original.id)

  const changed={
    ...original,title:'달나라 감귤 온실 설비 연구',agency:'가상 연구기관',
    n:{...original.n,version:original.n.version+1,title:'달나라 감귤 온실 설비 연구',
      agency:'가상 연구기관',summary:'감귤 온실 설비 연구',benefit:'온실 설비',
      rules:{},checklist:['설비 연구 계획 확인'],
      guide:{target:'온실 농업',method:'감귤 설비 연구',keywords:['감귤','온실'],purposes:['tech'],details:[]}},
  }
  const updated=createMentorAdvisor([changed])
  assert.equal(updated('달나라 감귤 온실 설비 연구',undefined,today).suggestions[0],changed)
  assert.deepEqual(updated(oldQuestion,undefined,today).suggestions,[])
  assert.equal(updated('언제까지야?',original.id,today).suggestions[0],changed)
  const removed=createMentorAdvisor([])
  assert.deepEqual(removed('언제까지야?',original.id,today).suggestions,[])
  assert.equal(old(oldQuestion,undefined,today).suggestions[0],original)
})

