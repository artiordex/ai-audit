import test from 'node:test'
import assert from 'node:assert/strict'
import { assessPlan, reviewCounts } from '../src/plans/completeness.ts'
import { lineKeys } from '../src/plans/evidence.ts'
import { emptyPlan, psst } from '../src/plans/psst.ts'

const guide={purpose:'grant',stage:'idea',focus:'outline'}
const withAnswers=(answers,checks=[false,false,false])=>({answers:{...guide,...answers},checks})
const group=(assessment,id)=>assessment.groups.find(group=>group.id===id)
const finding=(assessment,id)=>assessment.groups.flatMap(group=>group.checks).find(check=>check.id===id)

test('blank drafts expose individual missing fields and checks waiting for input',()=>{
  const report=assessPlan(emptyPlan())
  assert.deepEqual(report.counts,{recorded:0,missing:36,review:0,pending:3,total:39})
  assert.deepEqual(report.groups.map(group=>group.id),['psst','evidence','schedule','budget','summary','source'])
  assert.equal(group(report,'psst').checks.length,12)
  assert.equal(group(report,'evidence').checks.length,8)
  assert.deepEqual(report.next.target,{kind:'field',section:'problem',key:'customer'})
  assert.equal(finding(report,'budget-total').state,'pending')
  assert.equal(finding(report,'page-total').state,'pending')
  assert.deepEqual(finding(report,'source-1').target,{kind:'source',index:1})
})

test('actual answers and evidence counts distinguish whitespace and explicit incomplete placeholders',()=>{
  const report=assessPlan(withAnswers({customer:'가상 고객 1개 유형',problem:'  ',evidence:'미정',
    ev0Criteria:'가상 공고 기준',ev0Evidence:'TODO'}),guide)
  assert.deepEqual(reviewCounts(group(report,'psst').checks),{recorded:1,missing:10,review:1,pending:0,total:12})
  assert.deepEqual(reviewCounts(group(report,'evidence').checks),{recorded:1,missing:6,review:1,pending:0,total:8})
  assert.equal(finding(report,'customer').state,'recorded')
  assert.equal(finding(report,'problem').state,'missing')
  assert.equal(finding(report,'evidence').state,'review')
  assert.deepEqual(finding(report,'ev0Evidence').target,{kind:'field',section:'problem',key:'ev0Evidence'})
  assert.equal(report.next.id,'evidence')
  assert.ok(!JSON.stringify(report).includes('가상 고객 1개 유형'))
})

test('explicit zero amounts are recorded and budget calculations share existing money validation',()=>{
  const a={grant:'0',self:'0',budgetStage0:'0',budgetItem0:'가상 비목',budgetAmount0:'0',
    budgetBasis0:'가상 견적 근거',ev0Schedule:'1차 검토 일정'}
  const report=assessPlan(withAnswers(a),guide)
  assert.deepEqual(reviewCounts(group(report,'budget').checks),{recorded:4,missing:0,review:0,pending:0,total:4})
  assert.match(finding(report,'grant').detail,/0만 원/)
  assert.match(finding(report,'budget-total').detail,/합계 일치/)
  assert.equal(finding(report,'schedule-budget').state,'recorded')
  const missing=assessPlan(withAnswers({...a,self:''}),guide)
  assert.equal(finding(missing,'self').state,'missing')
  assert.equal(finding(missing,'budget-total').state,'pending')
  const mismatch=assessPlan(withAnswers({...a,grant:'1000',budgetAmount0:'500'}),guide)
  assert.equal(finding(mismatch,'budget-total').state,'review')
  assert.match(finding(mismatch,'budget-total').detail,/차이 500만 원/)
  assert.deepEqual(finding(mismatch,'budget-total').target,{kind:'field',section:'budget',key:'budgetAmount0'})
  const invalid=assessPlan(withAnswers({...a,budgetAmount0:'1,,0'}),guide)
  assert.equal(finding(invalid,'budget-rows').state,'review')
  assert.equal(finding(invalid,'budget-total').state,'pending')
})

test('explicit schedule dates and budget stage links identify the right section to review',()=>{
  const a={ev0Schedule:'2027-03-31 ~ 2027-03-01',ev1Schedule:'2027-02-30 실험',
    ev2Schedule:'1~2개월 차 가상 산출물',budgetStage0:'0',budgetItem0:'합성 비목',budgetAmount0:'1',budgetBasis0:'가상'}
  const assessment=assessPlan(withAnswers(a),guide)
  assert.equal(finding(assessment,'ev0Schedule').state,'review')
  assert.match(finding(assessment,'ev0Schedule').detail,/종료일/)
  assert.equal(finding(assessment,'ev1Schedule').state,'review')
  assert.equal(finding(assessment,'ev2Schedule').state,'recorded')
  assert.equal(finding(assessment,'schedule-budget').state,'review')
  assert.deepEqual(finding(assessment,'schedule-budget').target,{kind:'field',section:'problem',key:'ev0Schedule'})
  const corrected=assessPlan(withAnswers({...a,ev0Schedule:'2027-03-01 ~ 2027-03-31',
    ev1Schedule:'2027-02-28 ~ 2027-04-02'}),guide)
  assert.equal(finding(corrected,'ev0Schedule').state,'recorded')
  assert.equal(finding(corrected,'ev1Schedule').state,'recorded')
  assert.equal(finding(corrected,'schedule-budget').state,'recorded')
  const missing=assessPlan(withAnswers({...a,budgetStage0:'3'}),guide)
  assert.equal(finding(missing,'schedule-budget').state,'review')
  assert.deepEqual(finding(missing,'schedule-budget').target,{kind:'field',section:'team',key:'ev3Schedule'})
})

test('source checks remain user marks and page limits distinguish invalid, missing and excessive values',()=>{
  const report=assessPlan(withAnswers({format:'합성 지정 서식',limit:'3',pages:'4'},[true,false,true]),guide)
  assert.equal(finding(report,'source-0').state,'recorded')
  assert.match(finding(report,'source-0').detail,/직접 확인 표시/)
  assert.equal(finding(report,'source-1').state,'missing')
  assert.equal(finding(report,'page-total').state,'review')
  assert.match(finding(report,'page-total').detail,/1쪽 초과/)
  assert.deepEqual(finding(report,'page-total').target,{kind:'field',section:'summary',key:'pages'})
  const invalid=assessPlan(withAnswers({limit:'0',pages:'0'}),guide)
  assert.equal(finding(invalid,'limit').state,'review')
  assert.equal(finding(invalid,'pages').state,'review')
  assert.equal(finding(invalid,'page-total').state,'pending')
})

test('complete core records remain separate from optional financial review and no input text is included in analysis',()=>{
  const answers={...guide,title:'합성 아이템',summary:'합성 요약',ask:'합성 공고 부합성',format:'가상 서식',
    limit:'8',pages:'8',grant:'100',self:'0',budgetStage0:'0',budgetItem0:'가상 연구',budgetAmount0:'100',budgetBasis0:'가상 근거'}
  psst.forEach((section,index)=>{
    section.items.forEach(([key])=>{answers[key]='합성 질문 응답'})
    for(const key of Object.values(lineKeys(index)))answers[key]='가상 메모'
  })
  const base=assessPlan({answers,checks:[true,true,true]},guide)
  assert.equal(base.counts.recorded,39)
  assert.equal(base.counts.total,39)
  assert.equal(base.next,undefined)
  const optional=assessPlan({answers:{...answers,finTam:'1',finSam:'2',finLtv:'3',finCac:'0',
    finY1Revenue:'5',finY1Cost:'8'},checks:[true,true,true]},guide)
  assert.deepEqual(optional.counts,base.counts)
  assert.equal(group(optional,'finance').optional,true)
  assert.equal(finding(optional,'market-order-1').state,'review')
  assert.equal(finding(optional,'fin-ratio').state,'review')
  assert.equal(finding(optional,'finY1Revenue-margin').state,'review')
  assert.equal(optional.next.target.section,'finance')
  assert.doesNotMatch(JSON.stringify(optional),/합성 질문 응답|합성 요약|가상 근거/)
})
