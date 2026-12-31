import test from 'node:test'
import assert from 'node:assert/strict'
import { budget, pageReview, readPageCount } from '../src/plans/psst.ts'
import { budgetFeedback, budgetLines } from '../src/plans/evidence.ts'
import { assessPlan } from '../src/plans/completeness.ts'
import { nextPlanDayDelay, statusLabel } from '../src/plans/calendar.ts'
import { matchesWebPlanAddress, readOnlyWebPlan } from '../src/plans/webStore.ts'
import { initialWriterPosition, restoreWriterPosition, writerPositionAt } from '../src/plans/writerPosition.ts'
import { discoveryField, withDiscoveryField } from '../src/useDiscoveryState.ts'

const guide={purpose:'grant',stage:'idea',focus:'outline'}
const identity={noticeId:'continuity-plan',version:2}

test('budget preview and calculation checks share malformed, missing and explicit zero semantics',()=>{
  const a={grant:'0005',self:'0',budgetStage0:'0',budgetItem0:'가상',budgetAmount0:'5',budgetBasis0:'가상'}
  assert.match(budget(a,true),/신청 희망액 금액 형식 확인/)
  assert.match(budget(a,true),/자부담 0만 원/)
  assert.match(budget(a,true),/합계 산출 보류/)
  assert.match(budgetFeedback(a),/합계 비교 보류/)
  const result=assessPlan({answers:a,checks:[true,true,true]},guide)
  assert.equal(result.groups.find(group=>group.id==='budget').checks.find(check=>check.id==='grant').state,'review')
  assert.equal(result.groups.find(group=>group.id==='budget').checks.find(check=>check.id==='budget-total').state,'pending')
  const zero={...a,grant:'0',budgetAmount0:'0'}
  assert.match(budget(zero,true),/합계 0만 원/)
  assert.match(budgetFeedback(zero),/합계 일치/)
  assert.match(budget({...zero,self:''},true),/자부담 미입력.*합계 산출 보류/)
})

test('legacy-sized numbers cannot produce a misleading matching total outside safe integer range',()=>{
  const value=String(Number.MAX_SAFE_INTEGER)
  const a={grant:value,self:value,
    budgetStage0:'0',budgetItem0:'가상',budgetAmount0:value,budgetBasis0:'가상',
    budgetStage1:'1',budgetItem1:'가상',budgetAmount1:value,budgetBasis1:'가상'}
  assert.match(budget(a,true),/합계 산출 보류/)
  assert.match(budgetFeedback(a),/정수 범위/)
  assert.match(budgetLines(a).join(' '),/정수 범위 초과/)
  assert.doesNotMatch(budgetFeedback(a),/합계 일치/)
  const report=assessPlan({answers:a,checks:[false,false,false]},guide)
  assert.equal(report.groups.find(group=>group.id==='budget').checks.find(check=>check.id==='budget-total').state,'review')
})

test('page count preview and readiness use the same positive integer validation',()=>{
  for(const value of ['0','invalid','1.5','1e3','99999']){
    assert.equal(readPageCount(value).state,'invalid')
    assert.match(pageReview({limit:value,pages:'4'}),/정수/)
    const assessment=assessPlan({answers:{limit:value,pages:'4'},checks:[false,false,false]},guide)
    assert.equal(assessment.groups.find(group=>group.id==='source').checks.find(check=>check.id==='limit').state,'review')
  }
  assert.equal(readPageCount('').state,'missing')
  assert.match(pageReview({limit:'',pages:'4'}),/쪽수를 확인/)
  assert.match(pageReview({limit:'03',pages:'04'}),/1쪽 초과/)
})

test('writer position is exact to the edition and only stores permitted section field names',()=>{
  const fallback=initialWriterPosition({id:identity.noticeId,version:identity.version},{...guide,focus:'money'})
  assert.equal(fallback.section,'scale')
  const evidence=writerPositionAt(fallback,'problem','ev0Evidence')
  assert.deepEqual(evidence,{...identity,section:'problem',field:'ev0Evidence'})
  assert.deepEqual(restoreWriterPosition(evidence,fallback),evidence)
  assert.deepEqual(restoreWriterPosition({...evidence,noticeId:'other-plan'},fallback),fallback)
  assert.deepEqual(restoreWriterPosition({...evidence,version:1},fallback),fallback)
  assert.deepEqual(restoreWriterPosition({...evidence,section:'unknown'},fallback),fallback)
  assert.deepEqual(restoreWriterPosition({...evidence,field:'budgetAmount0'},fallback),{...identity,section:'problem'})
  assert.deepEqual(restoreWriterPosition({...evidence,field:'[x="private-value"]'},fallback),{...identity,section:'problem'})
  assert.deepEqual(restoreWriterPosition({...evidence,answer:'synthetic content'},fallback),fallback)
  assert.deepEqual(writerPositionAt(fallback,'summary','title'),{...identity,section:'summary',field:'title'})
  const oldMarkerPath='/plans/@synthetic-old-marker',newMarkerPath='/plans/@synthetic-new-marker'
  const state=withDiscoveryField(null,oldMarkerPath,'plan-position',evidence)
  assert.deepEqual(discoveryField(state,oldMarkerPath,'plan-position'),evidence)
  assert.equal(discoveryField(state,newMarkerPath,'plan-position'),undefined)
})

test('new input admission uses exact plan address and changes at the Korean midnight after the end day',()=>{
  const exact='?notice=continuity-plan&v=2'
  assert.ok(matchesWebPlanAddress(exact,identity))
  for(const search of ['?notice=continuity-plan&v=02','?notice=continuity-plan&v=1','?notice=other-plan&v=2',
    '?notice=continuity-plan&v=2&v=2','?notice=continuity-plan&notice=other-plan&v=2','?notice=continuity-plan'])
    assert.equal(matchesWebPlanAddress(search,identity),false)
  const current={notice:{...identity,id:identity.noticeId,kind:'support',start:'2026-12-27',end:'2027-01-03'},historical:false}
  assert.equal(readOnlyWebPlan(current,'2027-01-03'),false)
  assert.equal(statusLabel(current.notice,'2027-01-03'),'D-Day')
  assert.equal(readOnlyWebPlan(current,'2027-01-04'),true)
  assert.equal(statusLabel({...current.notice,start:'2027-02-30'},'2027-01-03'),'기한 확인')
  assert.equal(readOnlyWebPlan({...current,historical:true},'2026-12-27'),true)
  assert.equal(readOnlyWebPlan({...current,notice:{...current.notice,status:'cancelled'}},'2026-12-27'),true)
  assert.equal(nextPlanDayDelay(Date.parse('2027-01-03T14:59:59.500Z')),500)
  assert.equal(nextPlanDayDelay(Date.parse('2027-01-03T15:00:00.000Z')),86_400_000)
})
