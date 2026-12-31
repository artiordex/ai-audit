import test from 'node:test'
import assert from 'node:assert/strict'
import { lawImpact } from '../src/lawImpact.ts'

const criterion = (id, tag, overrides = {}) => ({
  id, tag, article:'합성 기준', priority:'medium', question:'확인할 항목', action:'검토 기록 확인', ...overrides,
})
const edition = (serial, effective, criteria, overrides = {}) => ({
  origin:criteria ? 'reference' : 'kpick',
  record:{
    kind:'법령', serial, law_id:'1', title:'합성 정책', agency:'시험 기관',
    url:`https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=${serial}`,
    published:effective, effective, number:`제${serial}호`, change:'일부개정', checked_at:'2026-12-26T00:00:00Z',
    ...overrides,
  },
  pack:criteria ? {topic:'ai', summary:'합성 검토 기준', criteria} : null,
})
const services = [
  {id:'SVC-001', name:'합성 생성형 서비스', team:'product', tags:['generative']},
  {id:'SVC-002', name:'합성 개인정보 서비스', team:'security', tags:['personal']},
  {id:'SVC-003', name:'합성 클라우드 서비스', team:'engineering', tags:['cloud']},
]

test('a metadata-only revision uses a previous available pack for provisional matching without criterion diffs', () => {
  const older = edition('1','2026-01-01',[criterion('CHK-01','personal')])
  const middle = edition('2','2026-04-01',[criterion('CHK-02','ai_use')])
  const prior = edition('3','2026-07-01',null)
  const current = edition('4','2027-01-01',null)
  const later = edition('5','2028-01-01',[criterion('CHK-03','cloud')])
  const result = lawImpact([later,older,current,prior,middle],current,services)
  assert.equal(result.previous,prior)
  assert.equal(result.basis,middle)
  assert.deepEqual(result.services,[{service:services[0],criteria:middle.pack.criteria}])
  assert.deepEqual(result.changes.find(c => c.label === '시행일'),{
    label:'시행일', before:'2026.07.01', after:'2027.01.01',
  })
  assert.ok(result.changes.every(c => !c.label.includes('기준')))
})

test('registered packs compare checks by ID independently of array order and match the current pack', () => {
  const unchanged = criterion('CHK-01','ai_use')
  const removed = criterion('CHK-02','cloud')
  const old = criterion('CHK-03','ai_use')
  const revised = criterion('CHK-03','personal',{priority:'high',action:'변경된 검토 기록 확인'})
  const added = criterion('CHK-04','personal')
  const prior = edition('1','2026-01-01',[unchanged,removed,old])
  const current = edition('2','2027-01-01',[added,revised,unchanged])
  const result = lawImpact([current,prior],current,services)
  assert.equal(result.previous,prior)
  assert.equal(result.basis,current)
  assert.deepEqual(result.services,[
    {service:services[0],criteria:[unchanged]},
    {service:services[1],criteria:[added,revised]},
  ])
  const changes = result.changes.filter(c => c.label.includes('기준'))
  assert.deepEqual(changes.map(c => c.label),['삭제 기준 CHK-02','변경 기준 CHK-03','추가 기준 CHK-04'])
  assert.match(changes[1].after,/개인정보 처리.*변경된 검토 기록 확인.*높음/)
})

test('effective date takes precedence and publication date breaks ties, with identity and missing-date exclusions', () => {
  const criteria = [criterion('CHK-01','cloud')]
  const current = edition('9','2027-01-01',null,{law_id:'0001',published:'2026-12-15'})
  const best = edition('1','2027-01-01',criteria,{published:'2026-12-14'})
  const unrelated = [
    edition('2','2027-01-01',criteria,{published:'2026-12-14',law_id:'2'}),
    edition('3','2027-01-01',criteria,{published:'2026-12-14',title:'다른 정책',law_id:'3'}),
    edition('4','2027-01-01',criteria,{published:'2026-12-14',kind:'행정규칙'}),
    edition('5','2027-01-01',criteria,{published:''}),
    edition('6','2027-01-01',criteria,{published:'2026-12-14',law_id:''}),
    edition('7','2026-12-31',criteria,{published:'2026-12-15'}),
  ]
  const result = lawImpact([current,best,...unrelated],current,services)
  assert.equal(result.previous,best)
  assert.equal(result.basis,best)
  assert.deepEqual(result.services,[{service:services[2],criteria}])
})

test('ambiguous earlier editions prevent a predecessor claim, but an unambiguous older pack can screen candidates', () => {
  const criteria = [criterion('CHK-01','personal')]
  const older = edition('1','2026-01-01',criteria)
  const tied = edition('2','2026-02-01',criteria)
  const tiedWithoutPack = edition('3','2026-02-01',null)
  const current = edition('4','2027-01-01',null)
  const result = lawImpact([tied,current,older,tiedWithoutPack],current,services)
  assert.equal(result.previous,undefined)
  assert.equal(result.basis,older)
  assert.deepEqual(result.changes,[])
  assert.deepEqual(result.services,[{service:services[1],criteria}])
})

test('missing dates or ambiguous stable law identity never fabricate candidates', () => {
  const criteria = [criterion('CHK-01','personal')]
  const first = edition('1','2026-01-01',criteria)
  const second = edition('2','2026-02-01',criteria,{law_id:'2'})
  const blankId = edition('3','2027-01-01',null,{law_id:''})
  const missingDate = edition('4','',null)
  for (const current of [blankId,missingDate]) {
    const result = lawImpact([first,second,current],current,services)
    assert.equal(result.previous,undefined)
    assert.equal(result.basis,undefined)
    assert.deepEqual(result.changes,[])
    assert.deepEqual(result.services,[])
  }
})
