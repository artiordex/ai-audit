import assert from 'node:assert/strict'
import test from 'node:test'
import { registeredLaw, registeredNotice } from '../src/companyImpact.ts'
import { lawEditionStatus, lawEditionSuccessors, lawImpact } from '../src/lawImpact.ts'
import { formatCheckedDate, sourceReview } from '../src/sourceDates.ts'
import editions from '../data/official.json' with {type:'json'}

const today='2026-12-27'
const base=editions[0]

test('source eligibility and displayed checked dates use the same Korean calendar day',()=>{
  const sameDay={...base,record:{...base.record,published:today,effective:today,checked_at:'2026-12-26T16:00:00Z'}}
  assert.equal(registeredLaw(sameDay,today),true)
  assert.equal(sourceReview(sameDay.record.checked_at,today,sameDay.record.published).status,'fresh')
  assert.equal(formatCheckedDate(sameDay.record.checked_at),'2026.12.27')
  const future={...sameDay,record:{...sameDay.record,checked_at:'2026-12-27T16:00:00Z'}}
  assert.equal(registeredLaw(future,today),false)
  assert.equal(sourceReview(future.record.checked_at,today,future.record.published).status,'unverified')
  assert.equal(formatCheckedDate(future.record.checked_at),'2026.12.28')
  assert.equal(formatCheckedDate('2027-02-30'),'미확인')

  const notice={kind:'benefit',published:today,source:{bizinfo:'PBLN_000000000000001',checked:sameDay.record.checked_at}}
  assert.ok(registeredNotice(notice,today))
  assert.equal(registeredNotice({...notice,source:{...notice.source,checked:future.record.checked_at}},today),undefined)
})

function edition(serial,patch={}) {
  return {...base,record:{...base.record,serial,law_id:'0001234',title:'합성 참고 법령',published:'2026-01-01',effective:'2026-01-02',...patch}}
}

test('legal identity across title revisions preserves the edition relation without transferring criteria',()=>{
  const previous=edition('999991')
  const revised=edition('999992',{law_id:'1234',title:'합성 참고 법령 개정 명칭',published:'2026-11-01',effective:'2026-12-01'})
  const upcoming=edition('999993',{law_id:'01234',title:'합성 참고 법령 개정 명칭',published:'2026-12-20',effective:'2027-01-01'})
  const other=edition('999994',{law_id:'7777',published:'2026-12-01',effective:'2026-12-10'})
  const scope=[previous,revised,upcoming,other]
  assert.equal(lawEditionStatus(scope,previous,today),'historical')
  assert.equal(lawEditionStatus(scope,revised,today),'registered')
  assert.equal(lawEditionStatus(scope,upcoming,today),'upcoming')
  assert.deepEqual(lawEditionSuccessors(scope,previous,today),[upcoming,revised])
  assert.equal(lawImpact(scope,revised,[]).previous,previous)
  assert.equal(lawImpact(scope,revised,[]).basis,revised)
  assert.ok(lawImpact(scope,revised,[]).changes.some(change=>change.label==='법령명'))
})

test('invalid, future-published or date-conflicting records cannot establish an automatic successor',()=>{
  const previous=edition('999991')
  const invalid=edition('999992',{published:'2026-12-01',effective:'2027-02-30'})
  const future=edition('999993',{published:'2026-12-28',effective:'2027-01-01'})
  const first=edition('999994',{published:'2026-12-01',effective:'2026-12-10'})
  const second=edition('999995',{published:first.record.published,effective:first.record.effective})
  const unknown=edition('999996',{law_id:''})
  assert.equal(lawEditionStatus([previous,invalid],invalid,today),'ambiguous')
  assert.equal(lawEditionStatus([previous,invalid],previous,today),'registered')
  assert.deepEqual(lawEditionSuccessors([previous,invalid,future,first,second],previous,today),[])
  assert.deepEqual(lawEditionSuccessors([unknown,first],unknown,today),[])
})
