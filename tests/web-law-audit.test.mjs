import assert from 'node:assert/strict'
import test from 'node:test'
import official from '../data/official.json' with {type:'json'}
import { lawLedger, validatePublicLawEditions } from '../scripts/web-law-audit.mjs'

const today='2026-12-26'
const options={today,editorialTitles:{}}
const lawURL=serial=>'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq='+serial
const ruleURL=serial=>'https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq='+serial
function edition(serial='9000001',patch={}) {
  return {
    origin:'reference',record:{kind:'법령',serial,law_id:'90001',title:'합성 검증 법령',agency:'가상 기관',url:lawURL(serial),
      published:'2026-12-20',effective:'2027-01-01',number:'제900호',change:'제정',checked_at:'2026-12-24T10:00:00+09:00',...patch},
    pack:{topic:'ai',summary:'공개 형식 검증을 위한 합성 검토 요약',criteria:[{
      id:'SYN-0101',article:'제1조제1항',tag:'ai_use',priority:'medium',question:'합성 시험 여부를 확인했습니까?',action:'시험 절차를 확인하세요.',
    }]},
  }
}
const criterion=(article,patch={})=>({...edition().pack.criteria[0],article,...patch})
const withCriteria=(entry,criteria)=>({...entry,pack:{...entry.pack,criteria}})
const audit=(...entries)=>validatePublicLawEditions(entries,options)

test('current public bundle satisfies the shared format and editorial metadata contract',()=>{
  const summary=validatePublicLawEditions(official)
  assert.equal(summary.editions,official.length)
  assert.ok(summary.criteria>=summary.editions)
  assert.doesNotMatch(JSON.stringify(summary),/https?:|PBLN_|법령|기관/)
})

test('valid future-effective reference editions, empty optional metadata and recognized locations pass',()=>{
  const law=withCriteria(edition('009000001',{law_id:'',agency:'',change:''}),[
    criterion('제 1 조 제1항·제2항, 제2조',{id:'SYN-0101'}),
    criterion('제31조의2 제1항 제1호 가목',{id:'SYN-0102'}),
    criterion('부칙 제1조',{id:'SYN-0103'}),
    criterion('[별표 1]',{id:'SYN-0104'}),
    criterion('별지 제2호서식',{id:'SYN-0105'}),
    criterion('제1조~제3조',{id:'SYN-0106'}),
    criterion('제1조제1항부터제3항까지',{id:'SYN-0107'}),
    criterion('제1조 제1항 각 호 외의 부분',{id:'SYN-0108'}),
    criterion('제1조제1항 본문',{id:'SYN-0109'}),
  ])
  const rule=edition('9000002',{kind:'행정규칙',law_id:'90002',title:'합성 검증 규칙',url:ruleURL('9000002')})
  const result=audit(law,rule)
  assert.equal(result.editions,2)
  assert.equal(result.criteria,10)
  assert.equal(result.effectiveBeforePublished,0)
  assert.equal(result.ambiguousEditions,0)
  assert.equal(result.missingEditorialTitles,2)
})

test('only the exact reviewed public shape, source path and matching nonzero identifiers are accepted',()=>{
  const entry=edition()
  const invalid=[
    {...entry,origin:'kpick'}, {...entry,pack:null}, {...entry,original:'합성 원문 자리표시자'},
    {...entry,record:{...entry.record,source:'합성 출처'}},
    {...entry,record:{...entry.record,kind:'기타',url:ruleURL(entry.record.serial)}},
    {...entry,record:{...entry.record,url:lawURL('9000002')}},
    {...entry,record:{...entry.record,url:ruleURL(entry.record.serial)}},
    {...entry,record:{...entry.record,url:entry.record.url+'&extra=placeholder'}},
    {...entry,record:{...entry.record,url:'https://example.invalid'}},
    edition('0'),edition('0000'),edition('９００１'),edition('1'.repeat(33)),
    edition('9000001',{law_id:'000'}),edition('9000001',{law_id:'example'}),
    edition('9000001',{title:''}),edition('9000001',{number:''}),
    edition('9000001',{title:'합성 안내 example@example.invalid'}),
    edition('9000001',{agency:'합성 token=placeholder'}),
    {...entry,pack:{...entry.pack,raw:'합성 원문 자리표시자'}},
  ]
  for(const candidate of invalid)assert.throws(()=>audit(candidate),error=>{
    assert.doesNotMatch(error.message,/9000001|합성|placeholder|example\.invalid/)
    return true
  })
  assert.throws(()=>audit(),/판본 수/)
  assert.throws(()=>validatePublicLawEditions(Array(501).fill(entry),options),/판본 수/)
  assert.throws(()=>audit(entry,edition('09000001',{title:'합성 다른 제목'})),/중복/)
  const independentRule=edition(entry.record.serial,{kind:'행정규칙',url:ruleURL(entry.record.serial)})
  assert.equal(audit(entry,independentRule).editions,2)
  assert.throws(()=>validatePublicLawEditions([entry,independentRule],{...options,
    editorialTitles:{[entry.record.serial]:{'제1조':'합성 조문 제목'}}}),/제목의 판본이 서로 충돌/)
})

test('invalid date and confirmation chronology fail while a retroactive effective date is surfaced for review',()=>{
  const invalid=[
    {published:'2026-02-30'},{effective:'2026-02-30'},{effective:'0000-01-01'},{published:''},{effective:''},
    {checked_at:'2026-12-24'},{checked_at:'2026-12-24T10:00:00'},{checked_at:'2026-02-30T10:00:00+09:00'},
    {checked_at:'0000-12-31T23:00:00Z'},
    {checked_at:'2026-12-26T16:00:00Z'},{checked_at:'2026-12-19T23:00:00+09:00'},
    {checked_at:'2026-12-24T10:00:00+24:00'},{published:'2026-12-27'},
  ]
  for(const patch of invalid)assert.throws(()=>audit(edition('9000001',patch)),/날짜/)
  assert.throws(()=>validatePublicLawEditions([edition()],{...options,today:'2026-02-30'}),/기준일/)
  const retroactive=edition('9000001',{effective:'2026-12-01'})
  assert.equal(audit(retroactive).effectiveBeforePublished,1)
  const koreanDay=edition('9000001',{published:'2026-12-26',checked_at:'2026-12-25T16:00:00Z'})
  assert.equal(audit(koreanDay).editions,1)
})

test('malformed clause anchors, enum values and duplicate IDs fail within a single pack',()=>{
  const entry=edition()
  for(const article of ['제0조','제01조','제1조제0항','제1항','제1조 불확실한 문장','제1조·','제1조의0','임의 안내']) {
    assert.throws(()=>audit(withCriteria(entry,[criterion(article)])),/조문·검토 기준/)
  }
  for(const patch of [{id:'S-1'},{id:'SYN-ABCDE'},{tag:'custom'},{priority:'urgent'},
    {question:''},{action:'https://example.invalid'},{title:'합성 알 수 없는 필드'}]) {
    assert.throws(()=>audit(withCriteria(entry,[criterion('제1조',patch)])),/조문·검토 기준/)
  }
  assert.throws(()=>audit(withCriteria(entry,[criterion('제1조'),criterion('제2조')])),/ID가 중복/)
  assert.throws(()=>audit(withCriteria(entry,[])),/기준 묶음/)
  assert.throws(()=>audit(withCriteria(entry,Array(13).fill(criterion('제1조')))),/기준 묶음/)
  assert.throws(()=>audit({...entry,pack:{...entry.pack,topic:'none'}}),/기준 묶음/)
  assert.equal(audit(withCriteria(entry,[criterion('제1조'),criterion('제1조',{id:'SYN-0102'})])).duplicateCriteria,1)
})

test('ambiguous related editions and shared titles are counted, without treating other law IDs as a single document',()=>{
  const first=edition('9000001')
  const sameIdentity=edition('9000002',{law_id:'090001'})
  const otherIdentity=edition('9000003',{law_id:'90002'})
  const unresolved=edition('9000004',{law_id:''})
  const result=audit(first,sameIdentity,otherIdentity,unresolved)
  assert.equal(result.ambiguousEditions,3)
  assert.equal(result.sharedTitleGroups,1)
  assert.equal(result.criteria,4)
  const historical=edition('9000005',{published:'2026-11-10',effective:'2026-12-01'})
  assert.equal(audit(first,historical).ambiguousEditions,0)
  // Matching official identities and identical dates still conflict when
  // the title changes. A different legal identity is a separate document.
  assert.equal(audit(first,edition('9000006',{title:'합성 변경 제목'})).ambiguousEditions,2)
  assert.equal(audit(first,edition('9000007',{title:'합성 변경 제목',law_id:'90002'})).ambiguousEditions,0)
})

test('editorial titles are checked against their actual edition and clause groups, with optional labels for new editions',()=>{
  const entry=withCriteria(edition(),[criterion('제1조'),criterion('제2조',{id:'SYN-0102'})])
  const next=edition('9000010',{title:'합성 신규 제목'})
  const result=validatePublicLawEditions([entry,next],{...options,editorialTitles:{
    [entry.record.serial]:{'제1조':'합성 조문 제목','제2조':'합성 조문 제목','제3조':'합성 미수록 조문'},
    '9000099':{'제1조':'합성 미등록판 제목'},
  }})
  assert.equal(result.missingEditorialTitles,1)
  assert.equal(result.orphanEditorialTitles,1)
  assert.equal(result.unmatchedEditorialGroups,1)
  assert.equal(result.duplicateEditorialLabels,1)
  assert.throws(()=>validatePublicLawEditions([entry],{...options,editorialTitles:{'0':{'제1조':'합성 제목'}}}),/판본 식별자/)
  assert.throws(()=>validatePublicLawEditions([entry],{...options,editorialTitles:{[entry.record.serial]:{'제1조':'https://example.invalid'}}}),/제목 형식/)
  assert.throws(()=>validatePublicLawEditions([entry],{...options,editorialTitles:{[entry.record.serial]:{'임의 안내':'합성 제목'}}}),/제목 형식/)
})

test('law continuity rows retain exact edition and criterion keys and allow independent confirmation and ordering',()=>{
  const serial='009000001'
  const law=withCriteria(edition(serial),[criterion('제2조',{id:'SYN-0102'}),criterion('제1조')])
  const rule=edition(serial,{kind:'행정규칙',law_id:'90002',url:ruleURL(serial)})
  const ledger=lawLedger([rule,law],options)
  assert.deepEqual(ledger.map(row=>row.slice(0,3)),[
    ['법령',serial,''],['법령',serial,'SYN-0101'],['법령',serial,'SYN-0102'],
    ['행정규칙',serial,''],['행정규칙',serial,'SYN-0101'],
  ])
  assert.ok(ledger.every(row=>row.length===5&&/^[A-Za-z0-9_-]{43}$/.test(row[3])&&row[4]==='2026-12-24'))
  const reordered={...law,record:Object.fromEntries(Object.entries(law.record).reverse()),
    pack:{...law.pack,criteria:[...law.pack.criteria].reverse().map(item=>Object.fromEntries(Object.entries(item).reverse()))}}
  assert.deepEqual(lawLedger([reordered,rule],options),ledger)
  const refreshed={...reordered,record:{...reordered.record,checked_at:'2026-12-25T16:00:00Z'}}
  const later=lawLedger([refreshed,rule],options)
  assert.deepEqual(later.map(row=>row.slice(0,4)),ledger.map(row=>row.slice(0,4)))
  assert.ok(later.filter(row=>row[0]==='법령').every(row=>row[4]==='2026-12-26'))
  assert.ok(later.filter(row=>row[0]==='행정규칙').every(row=>row[4]==='2026-12-24'))
})

test('new criteria and their own editorial group labels add new rows without changing existing evidence meanings',()=>{
  const law=edition()
  const serial=law.record.serial
  const initialOptions={...options,editorialTitles:{[serial]:{'제1조':'합성 조문 제목'}}}
  const before=lawLedger([law],initialOptions)
  const added=withCriteria(law,[criterion('제2조',{id:'SYN-0102'}),...law.pack.criteria])
  const nextOptions={...options,editorialTitles:{[serial]:{'제1조':'합성 조문 제목','제2조':'새 합성 조문 제목'}}}
  const after=lawLedger([added],nextOptions)
  assert.deepEqual(after.slice(0,2),before)
  assert.equal(after.length,before.length+1)
  assert.equal(after[2][2],'SYN-0102')
  const changedLabel=lawLedger([law],{...options,editorialTitles:{[serial]:{'제1조':'수정된 조문 제목'}}})
  assert.deepEqual(changedLabel[0],before[0])
  assert.notEqual(changedLabel[1][3],before[1][3])
  const unmatched=lawLedger([law],{...options,editorialTitles:{[serial]:{'제1조':'합성 조문 제목','제3조':'현재 미수록 제목'}}})
  assert.deepEqual(unmatched,before)
})

test('a changed criterion ID or meaning, changed official metadata and edition deletion are visible to the release guard',()=>{
  const law=edition()
  const before=lawLedger([law],options)
  for(const patch of [
    {article:'제2조'}, {tag:'personal'}, {priority:'high'},
    {question:'수정된 합성 확인 질문'}, {action:'수정된 합성 검토 절차'},
  ]){
    const changed=lawLedger([withCriteria(law,[{...law.pack.criteria[0],...patch}])],options)
    assert.deepEqual(changed[0],before[0])
    assert.notEqual(changed[1][3],before[1][3])
    assert.deepEqual(changed[1].slice(0,3),before[1].slice(0,3))
  }
  const reidentified=lawLedger([withCriteria(law,[{...law.pack.criteria[0],id:'SYN-0102'}])],options)
  assert.ok(!reidentified.some(row=>row[2]===before[1][2]))
  for(const patch of [{law_id:'90002'}, {title:'수정된 법령 제목'}, {agency:'수정된 기관'},
    {published:'2026-12-21'}, {effective:'2027-01-02'}, {number:'제901호'}, {change:'일부개정'}]){
    const changed=lawLedger([{...law,record:{...law.record,...patch}}],options)
    assert.notEqual(changed[0][3],before[0][3])
    assert.deepEqual(changed[1],before[1])
  }
  for(const patch of [{topic:'privacy'}, {summary:'수정된 검토 자료 요약'}]){
    const changed=lawLedger([{...law,pack:{...law.pack,...patch}}],options)
    assert.notEqual(changed[0][3],before[0][3])
    assert.deepEqual(changed[1],before[1])
  }
  const next=edition('9000002')
  const extended=lawLedger([law,next],options)
  const removed=lawLedger([next],options)
  assert.equal(removed.length,extended.length-before.length)
  assert.ok(!removed.some(row=>row[1]===law.record.serial))
  assert.throws(()=>lawLedger([law,law],options),/중복/)
  assert.throws(()=>lawLedger([{...law,record:{...law.record,checked_at:'2026-12-27T00:00:00+09:00'}}],options),/날짜/)
})
