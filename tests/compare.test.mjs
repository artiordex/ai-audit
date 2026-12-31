import test from 'node:test'
import assert from 'node:assert/strict'
import { compareItems, comparisonLimit, comparisonTimings, retainedSelection, toggleComparison } from '../src/compare.ts'
import { presets } from '../src/company.ts'

const today='2026-12-26'
const services=[
  {id:'SVC-001',name:'가상 AI 서비스',team:'product',tags:['generative']},
  {id:'SVC-002',name:'가상 클라우드 서비스',team:'engineering',tags:['cloud']},
]
const profile=presets.early
const item=(id,overrides={})=>{
  const n={
    id,kind:'support',title:'가상 사업 '+id,agency:'가상 지원기관',summary:'합성 비교 표본',
    published:'2026-12-01',start:'2026-12-10',end:'2027-01-08',
    benefit:'가상 사업화 자금',rules:{region:'서울'},checklist:['사업계획서'],version:1,
    ...overrides,
  }
  return {id:n.id,title:n.title,agency:n.agency,kind:n.kind,href:'/'+n.kind+'/'+n.id,n}
}
const rank=items=>compareItems(items,profile,services,today)

test('priority first uses timing, then known condition comparison and deadline',()=>{
  const candidates=[
    item('miss',{rules:{region:'부산',verify:['이력 확인']},end:today}),
    item('later',{end:'2027-01-15'}),
    item('missing',{rules:{verify:['이력 확인']}}),
    item('unknown-date',{end:undefined}),
    item('closed',{end:'2026-12-25'}),
    item('future',{start:'2026-12-27'}),
    item('today',{end:today}),
    item('earlier',{end:'2026-12-27'}),
  ]
  assert.deepEqual(rank(candidates).map(c=>c.item.id),
    ['today','earlier','later','missing','future','unknown-date','miss','closed'])
  assert.equal(rank(candidates).find(c=>c.item.id==='missing').result.verdict,'unknown')
  assert.equal(rank(candidates).find(c=>c.item.id==='miss').result.verdict,'miss')
  assert.deepEqual(candidates.map(c=>c.id),['miss','later','missing','unknown-date','closed','future','today','earlier'])
})

test('recruitment and benefit date boundaries preserve closed, upcoming and undated states',()=>{
  const candidates=rank([
    item('ends-today',{end:today}),
    item('starts-today',{start:today}),
    item('past-benefit',{kind:'benefit',end:'2026-12-25'}),
    item('next-benefit',{kind:'benefit',start:'2026-12-27'}),
    item('dated-benefit',{kind:'benefit'}),
    item('undated-benefit',{kind:'benefit',start:undefined,end:undefined}),
    item('start-only',{end:undefined}),
    item('end-only',{start:undefined}),
  ])
  const byId=Object.fromEntries(candidates.map(c=>[c.item.id,c]))
  assert.equal(byId['ends-today'].timing,'open')
  assert.equal(byId['starts-today'].timing,'open')
  assert.equal(byId['past-benefit'].timing,'closed')
  assert.equal(byId['next-benefit'].timing,'soon')
  assert.equal(byId['dated-benefit'].timing,'open')
  assert.equal(byId['undated-benefit'].timing,'undated')
  assert.equal(byId['start-only'].timing,'undated')
  assert.match(byId['start-only'].period,/2026\.12\.10 시작/)
  assert.equal(byId['end-only'].timing,'undated')
  assert.match(byId['end-only'].period,/2027\.01\.08 마감/)
})

test('cancelled recruitment stays after closed items even with a future deadline and matching conditions',()=>{
  const candidates=rank([
    item('cancelled',{status:'cancelled'}),
    item('closed',{end:'2026-12-25'}),
    item('open'),
  ])
  assert.deepEqual(candidates.map(candidate=>candidate.timing),['open','closed','cancelled'])
  const cancelled=candidates.at(-1)
  assert.equal(cancelled.result.verdict,'match')
  assert.equal(cancelled.result.timing,'closed')
  assert.equal(comparisonTimings[cancelled.timing],'모집 취소')
  assert.equal(cancelled.period,'모집 취소')
})

test('company conditions and manual requirements retain the original screening reasons',()=>{
  const n=item('verification',{rules:{region:'서울',service:'ai_use',verify:['중복 선정 확인']}})
  const [candidate]=rank([n])
  assert.equal(candidate.result.verdict,'unknown')
  assert.deepEqual(candidate.result.reasons.map(({label,verdict,detail})=>({label,verdict,detail})),[
    {label:'소재지',detail:'서울 소재 · 서울',verdict:'match'},
    {label:'서비스',detail:'AI 활용 · 1개 일치',verdict:'match'},
    {label:'추가 확인',detail:'중복 선정 확인',verdict:'unknown'},
  ])
  assert.equal(compareItems([n],presets.growth,services,today)[0].result.verdict,'miss')
  assert.equal(rank([item('none',{rules:{}})])[0].result.verdict,'unknown')
})

test('policy items and duplicates are excluded while revised editions have a distinct selection identity',()=>{
  const old=item('revised')
  const revised=item('revised',{version:2})
  const law={id:'law:test:1',kind:'law',title:'가상 법령',agency:'가상 기관',href:'/laws/test',edition:{}}
  const before=rank([old,old,item('policy',{kind:'policy'}),law])
  assert.deepEqual(before.map(c=>c.key),['revised:1'])
  assert.deepEqual(rank([revised]).map(c=>c.key),['revised:2'])
  assert.deepEqual(retainedSelection(rank([revised]),['revised:1']),[])
})

test('selection excludes hidden items, caps at three and supports replacement',()=>{
  const candidates=rank(['a','b','c','d'].map(id=>item(id)))
  let selected=[]
  for(const candidate of candidates) selected=toggleComparison(candidates,selected,candidate.key)
  assert.equal(selected.length,comparisonLimit)
  assert.deepEqual(selected,['a:1','b:1','c:1'])
  assert.deepEqual(toggleComparison(candidates,selected,'unknown:1'),selected)
  selected=toggleComparison(candidates,selected,'b:1')
  selected=toggleComparison(candidates,selected,'d:1')
  assert.deepEqual(selected,['a:1','c:1','d:1'])
  const filtered=candidates.filter(c=>c.item.id!=='c')
  assert.deepEqual(retainedSelection(filtered,selected),['a:1','d:1'])
  assert.deepEqual(retainedSelection(candidates,['a:1','a:1','b:1','c:1','d:1']),['a:1','b:1','c:1'])
})

test('comparison preserves source labels and uses the existing link validator',()=>{
  const valid=item('valid',{source:{url:'https://www.gov.kr/test',label:'가상 출처',checked:today}})
  const invalid=item('invalid',{source:{url:'http://www.gov.kr/test',label:'가상 출처',checked:today}})
  const [candidate]=rank([valid])
  assert.deepEqual(candidate.source,valid.n.source)
  assert.equal(candidate.item.href,valid.href)
  assert.equal(candidate.item.n.benefit,valid.n.benefit)
  assert.deepEqual(candidate.item.n.checklist,valid.n.checklist)
  assert.equal(rank([invalid])[0].source,undefined)
  assert.equal(rank([item('demo')])[0].source,undefined)
})
