import test from 'node:test'
import assert from 'node:assert/strict'
import { age, audiences, isProfile, noticeChanges, presets, screen } from '../src/company.ts'
import { purposes } from '../src/discovery.ts'

const today = '2026-12-26'
const services = [
  {id:'SVC-001', name:'가상 생성형 AI 서비스', team:'product', tags:['generative']},
  {id:'SVC-002', name:'가상 개인정보 서비스', team:'security', tags:['personal']},
  {id:'SVC-003', name:'가상 클라우드 서비스', team:'engineering', tags:['cloud']},
]
const profile = (overrides = {}) => ({
  region:'서울', sector:'digital', size:'small', founded:'2023-12-26', services:['SVC-001'], ...overrides,
})
const notice = (overrides = {}) => ({
  id:'SAMPLE-001', kind:'support', title:'가상 창업 지원사업', agency:'가상 지원 기관',
  summary:'가상 지원사업 조건을 대조하는 예시', published:'2026-12-01', start:'2026-12-10', end:today,
  benefit:'가상 지원 내용', rules:{}, checklist:['사업계획서'], version:1, ...overrides,
})
const check = (rules, overrides = {}) => screen(notice({rules}),profile(overrides),services,today)

test('region and industry conditions match together and known mismatches take precedence over unknowns', () => {
  const rules = {region:'서울',sector:'digital'}
  assert.equal(check(rules).verdict,'match')
  assert.deepEqual(check(rules,{region:'부산',sector:'unknown'}).reasons.map(r => r.verdict),['miss','unknown'])
  assert.equal(check(rules,{region:'부산',sector:'unknown'}).verdict,'miss')
  assert.equal(check(rules,{sector:'industry'}).verdict,'miss')
  assert.equal(check(rules,{region:'unknown'}).verdict,'unknown')
})

test('the founding date range includes both endpoints and excludes dates outside', () => {
  const rules = {since:'2023-12-26',asOf:'2026-12-26'}
  assert.equal(check(rules,{founded:'2023-12-26'}).verdict,'match')
  assert.equal(check(rules,{founded:'2026-12-26'}).verdict,'match')
  assert.equal(check(rules,{founded:'2023-12-25'}).verdict,'miss')
  assert.equal(check(rules,{founded:'2026-12-27'}).verdict,'miss')
  assert.equal(check(rules,{founded:''}).verdict,'unknown')
  assert.equal(check(rules,{size:'planned',founded:''}).verdict,'miss')
})

test('partial founding-date conditions require further confirmation', () => {
  assert.equal(check({region:'서울',since:'2023-12-26'}).verdict,'unknown')
  assert.equal(check({region:'서울',asOf:'2026-12-26'}).verdict,'unknown')
})

test('a single inclusive founding bound excludes only known dates outside it, including leap day',()=>{
  const day='2024-02-29'
  for(const [key,earlier,later,label] of [
    ['since','miss','unknown','이후(포함)'],
    ['asOf','unknown','miss','이전(포함)'],
  ]){
    const rules={region:'서울',[key]:day}
    for(const [founded,expected] of [
      ['2024-02-28',earlier],[day,'unknown'],['2024-03-01',later],['','unknown'],['2023-02-29','unknown'],
    ]){
      const result=check(rules,{founded})
      assert.equal(result.verdict,expected)
      const reason=result.reasons.find(r=>r.label==='창업일')
      assert.equal(reason.verdict,expected)
      assert.ok(reason.detail.includes('2024.02.29 '+label))
      assert.match(reason.detail,expected==='miss'?/기준 범위 밖/:/전체 범위 확인 필요/)
    }
    const outside=key==='since'?'2024-02-28':'2024-03-01'
    for(const audience of ['founder','individual','youth']){
      const result=check(rules,{founded:outside,preferences:{audience,interests:[]}})
      assert.equal(result.verdict,'unknown')
      assert.match(result.reasons.at(-1).detail,/창업일 미확인/)
    }
    assert.equal(check(rules,{size:'planned',founded:''}).verdict,'unknown')
  }
  const exact={since:day,asOf:day}
  assert.equal(check(exact,{founded:day}).verdict,'match')
  for(const founded of ['2024-02-28','2024-03-01'])assert.equal(check(exact,{founded}).verdict,'miss')
})

test('an invalid or reversed founding range never becomes a single usable bound',()=>{
  for(const rules of [
    {since:'2024-02-30'},{asOf:'2023-02-29'},{since:'2025-01-01',asOf:''},
    {since:'2025-01-01',asOf:'2025-02-30'},{since:'2025-01-01',asOf:'2024-01-01'},
  ]){
    const result=check({region:'서울',...rules})
    assert.equal(result.verdict,'unknown')
    assert.match(result.reasons.at(-1).detail,/범위를 확인/)
  }
})

test('small, planned, and operating company types are distinct eligibility conditions', () => {
  const types = ['small','other','planned','unknown']
  const expected = {
    small:['match','miss','miss','unknown'],
    planned:['miss','miss','match','unknown'],
    operating:['match','match','miss','unknown'],
  }
  for (const [type, verdicts] of Object.entries(expected)) {
    const results = types.map(size => check({size:type},{size,founded:size === 'planned' ? '' : '2025-01-01'}).verdict)
    assert.deepEqual(results,verdicts)
  }
})

test('screening considers only services selected for the company and recognizes derived AI usage', () => {
  assert.equal(check({service:'ai_use'}).verdict,'match')
  assert.equal(check({service:'personal'}).verdict,'miss')
  assert.equal(check({service:'personal'},{services:['SVC-001','SVC-002']}).verdict,'match')
  assert.equal(check({service:'personal'},{services:['SVC-003']}).verdict,'miss')
  assert.equal(check({service:'personal'},{services:['SVC-999']}).verdict,'unknown')
  assert.equal(check({service:'personal'},{services:[]}).verdict,'unknown')
})

test('unverified conditions stay unknown even when structured requirements all match', () => {
  const rules = {region:'서울',size:'small',verify:['사업자 자격 서류 확인','중복 지원 이력 확인']}
  const result = check(rules)
  assert.equal(result.verdict,'unknown')
  assert.deepEqual(result.reasons.filter(r => r.verdict === 'unknown').map(r => r.detail),rules.verify)
  assert.equal(check(rules,{region:'부산'}).verdict,'miss')
  assert.equal(check({}).verdict,'unknown')
})

test('receipt period has inclusive start and end boundaries and distinguishes undated notices', () => {
  const n = notice({start:'2026-12-25',end:'2026-12-27'})
  const cases = [
    ['2026-12-24','soon',3], ['2026-12-25','open',2], ['2026-12-27','open',0], ['2026-12-28','closed',-1],
  ]
  for (const [date,timing,days] of cases) {
    const result = screen(n,profile(),services,date)
    assert.equal(result.timing,timing)
    assert.equal(result.days,days)
  }
  const result = screen(notice({start:undefined,end:undefined}),profile(),services,today)
  assert.equal(result.timing,'undated')
  assert.equal(result.days,undefined)
})

test('default deadline rollover uses Korea date at UTC 15:00', t => {
  const n = notice({end:'2026-12-26'})
  let timestamp = Date.parse('2026-12-26T14:59:59Z')
  t.mock.method(Date,'now',() => timestamp)
  assert.equal(screen(n,profile(),services).timing,'open')
  assert.equal(screen(n,profile(),services).days,0)
  timestamp = Date.parse('2026-12-26T15:00:00Z')
  assert.equal(screen(n,profile(),services).timing,'closed')
  assert.equal(screen(n,profile(),services).days,-1)
})

test('policy guidance has its own timing even if a period is present', () => {
  const n = notice({kind:'policy',rules:{service:'ai_use'},end:'2026-12-01'})
  const result = screen(n,profile(),services,today)
  assert.equal(result.timing,'guide')
  assert.equal(result.verdict,'match')
})

test('notice revisions list changed deadlines, benefit and checklist content', () => {
  const previous = notice({end:'2026-12-20',benefit:'가상 지원 확대 전',checklist:['사업계획서','초기 계획 증빙']})
  const current = notice({version:2,previous,benefit:'가상 지원 확대 후',checklist:['사업계획서','보완 계획 증빙']})
  const changes = noticeChanges(current)
  assert.deepEqual(changes.find(c=>c.label==='접수 마감'),{
    label:'접수 마감',before:'2026.12.20',after:'2026.12.26',
  })
  assert.deepEqual(changes.find(c=>c.label==='지원 내용'),{
    label:'지원 내용',before:'가상 지원 확대 전',after:'가상 지원 확대 후',
  })
  assert.deepEqual(changes.find(c=>c.label==='준비 항목'),{
    label:'준비 항목',before:'초기 계획 증빙',after:'보완 계획 증빙',
  })
  assert.deepEqual(noticeChanges(notice()),[])
  assert.deepEqual(noticeChanges({...previous,version:2,previous,checklist:[...previous.checklist].reverse()}),[
    {label:'준비 항목 순서',before:'사업계획서\n초기 계획 증빙',after:'초기 계획 증빙\n사업계획서'},
  ])
})

test('notice revisions detect changes in the submission start and regional eligibility', () => {
  const previous = notice({start:'2026-12-20',rules:{region:'서울'}})
  const current = {...previous,previous,version:2,start:'2026-12-22',rules:{region:'경기'}}
  const changes = noticeChanges(current)
  assert.ok(changes.some(c => c.before.includes('2026.12.20') && c.after.includes('2026.12.22')))
  assert.ok(changes.some(c => c.before.includes('서울') && c.after.includes('경기')))
  assert.equal(screen(previous,profile(),services,today).verdict,'match')
  assert.equal(screen(current,profile(),services,today).verdict,'miss')
})

test('profile validation handles enums, dates, service identifiers, duplicate IDs and extra fields', t => {
  t.mock.method(Date,'now',() => Date.parse('2026-12-26T01:00:00Z'))
  for (const p of Object.values(presets)) assert.ok(isProfile(p))
  assert.ok(isProfile(profile({region:'unknown',sector:'unknown',size:'unknown',founded:'',services:[]})))
  const invalid = [
    null, {}, profile({region:'없는 지역'}), profile({region:'constructor'}),
    profile({sector:'없는 업종'}), profile({size:'없는 유형'}), profile({size:'planned'}),
    profile({founded:'2026-02-30'}), profile({founded:'2026-12-27'}), profile({founded:'1799-12-31'}),
    profile({services:['잘못된 ID']}), profile({services:['SVC-001','SVC-001']}),
    profile({services:['SVC-1']}), profile({services:Array.from({length:501},(_,i)=>'SVC-'+(100+i))}),
    profile({services:'SVC-001'}), profile({extra:'허용되지 않은 추가 필드'}),
  ]
  for (const p of invalid) assert.equal(isProfile(p),false)
  assert.ok(isProfile(profile({founded:'2024-02-29'})))
})

test('optional preferences accept the public audience and unique interests only', () => {
  assert.ok(isProfile(profile()))
  for (const audience of Object.keys(audiences)) {
    assert.ok(isProfile(profile({preferences:{audience,interests:[]}})))
    assert.ok(isProfile(profile({preferences:{audience,interests:Object.keys(purposes)}})))
  }
  const invalid = [
    null, undefined, [], {},
    {audience:'founder'},
    {interests:['funds']},
    {audience:'constructor',interests:['funds']},
    {audience:'other',interests:['funds']},
    {audience:'founder',interests:null},
    {audience:'founder',interests:'funds'},
    {audience:'founder',interests:['other']},
    {audience:'founder',interests:['constructor']},
    {audience:'founder',interests:[null]},
    {audience:'founder',interests:new Array(1)},
    {audience:'founder',interests:['funds','funds']},
    {audience:'founder',interests:[...Object.keys(purposes),'funds']},
    {audience:'founder',interests:[],note:'synthetic sample'},
  ]
  for (const preferences of invalid) assert.equal(isProfile(profile({preferences})),false)
})

test('age counts only completed years and handles missing or future dates', () => {
  assert.equal(age('2023-12-27',today),2)
  assert.equal(age('2023-12-26',today),3)
  assert.equal(age('2023-12-25',today),3)
  assert.equal(age(today,today),0)
  assert.equal(age('',today),null)
  assert.equal(age('2026-12-27',today),null)
})
