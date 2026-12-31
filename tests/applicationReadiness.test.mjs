import test from 'node:test'
import assert from 'node:assert/strict'
import { applicationReadiness, outstandingAwards } from '../src/applicationReadiness.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { applicationKey } from '../src/company.ts'

const today='2027-01-03'
const notice=(patch={})=>({
  id:'synthetic',kind:'support',version:2,title:'합성 공고',agency:'가상 시험기관',published:'2026-12-26',
  start:'2027-01-01',end:'2027-01-10',summary:'합성 요약',benefit:'합성 지원',
  rules:{verify:['별도 자격 확인']},checklist:['공고 확인','사업계획서 검토','추가 안내 확인'],...patch,
})

test('a reminder on or after closing is called out only during active preparation',()=>{
  const n=notice()
  const desk=initialDesk()
  const app={stage:'preparing',next:'2027-01-09',documents:{tax:'missing',business:'ready',form:'missing'}}
  desk.applications[applicationKey(desk.company,n)]=app
  const readiness=(change={})=>applicationReadiness({...n,...change},desk,today)
  assert.equal(readiness().deadline,undefined)
  assert.deepEqual(readiness().missing,['신청서','납세증명서'])
  app.next=n.end
  assert.equal(readiness().deadline,n.end)
  app.next='2027-01-11'
  assert.equal(readiness().deadline,n.end)
  assert.equal(readiness({end:'2027-01-02'}).deadline,undefined)
  assert.equal(readiness({source:{checked:'2027-01-12'}}).deadline,undefined)
  assert.equal(readiness({start:undefined}).deadline,undefined)
  app.stage='applied'
  assert.equal(readiness().deadline,undefined)
  assert.deepEqual(readiness().missing,['신청서','납세증명서'])
  assert.equal(app.next,'2027-01-11')
})

test('an award uses only the current edition, with outstanding dated checks before unknown dates',()=>{
  const key='early:synthetic:2'
  const due={settlement:'2027-02-29',agreement:'2027-01-11',spending:'2027-01-03'}
  const app={stage:'awarded',due,next:today}
  const steps=new Set(['growth:synthetic:2:101','early:synthetic:1:101',key+':1'])
  const actions=()=>outstandingAwards(app,steps,key).map(a=>[a.target,a.due])
  assert.deepEqual(actions(),[['award-check-1',today],['award-check-0','2027-01-11'],['due-settlement',undefined]])
  steps.add(key+':101')
  assert.equal(actions()[0][0],'award-check-0')
  steps.add(key+':100')
  steps.add(key+':102')
  assert.deepEqual(actions(),[])
  steps.delete(key+':101')
  assert.deepEqual(actions(),[['award-check-1',today]])
  assert.deepEqual(outstandingAwards({...app,stage:'done'},steps,key),[])
})

test('readiness uses only the recorded current notice checklist and step indexes',()=>{
  const n=notice()
  const desk=initialDesk()
  const key=applicationKey(desk.company,n)
  desk.steps=[key+':1','early:synthetic:1:0','growth:synthetic:2:2','early:synthetic:2:100']
  const result=applicationReadiness(n,desk,today)
  assert.deepEqual(result,{
    stage:'watch',timing:'open',checked:1,total:3,
    pending:[{index:0,text:'공고 확인'},{index:2,text:'추가 안내 확인'}],nextStatus:'none',
  })
  assert.ok(!result.pending.some(item=>item.text==='별도 자격 확인'))
  desk.steps.push(key+':0',key+':2')
  assert.deepEqual(applicationReadiness(n,desk,today).pending,[])
  assert.equal(applicationReadiness(n,desk,today).checked,3)
})

test('applied and preparing stages preserve unfinished checks and explicitly recorded follow-up dates',()=>{
  const n=notice()
  const desk=initialDesk()
  const key=applicationKey(desk.company,n)
  desk.applications[key]={stage:'preparing',next:'2027-01-02'}
  let result=applicationReadiness(n,desk,today)
  assert.equal(result.stage,'preparing')
  assert.equal(result.next,'2027-01-02')
  assert.equal(result.nextStatus,'overdue')
  desk.applications[key]={stage:'applied',next:today}
  result=applicationReadiness(n,desk,today)
  assert.equal(result.stage,'applied')
  assert.equal(result.pending.length,3)
  assert.equal(result.nextStatus,'today')
  desk.applications[key].next='2027-01-04'
  assert.equal(applicationReadiness(n,desk,today).nextStatus,'upcoming')
  desk.applications[key].next='2027-02-30'
  assert.equal(applicationReadiness(n,desk,today).nextStatus,'none')
})

test('checklist gaps remain historical on ended notices and no invented items appear for empty data',()=>{
  const desk=initialDesk()
  assert.equal(applicationReadiness(notice({end:'2027-01-02'}),desk,today).timing,'closed')
  assert.equal(applicationReadiness(notice({start:'2027-01-04'}),desk,today).timing,'soon')
  assert.equal(applicationReadiness(notice({end:undefined}),desk,today).timing,'undated')
  const noChecks=applicationReadiness(notice({checklist:[]}),desk,today)
  assert.equal(noChecks.total,0)
  assert.equal(noChecks.checked,0)
  assert.deepEqual(noChecks.pending,[])
})

test('cancelled, declined, awarded, completed and non-program records do not list application preparation gaps',()=>{
  const n=notice()
  const desk=initialDesk()
  const key=applicationKey(desk.company,n)
  for(const stage of ['declined','awarded','done']) {
    desk.applications[key]={stage,next:today}
    assert.equal(applicationReadiness(n,desk,today),undefined)
  }
  delete desk.applications[key]
  assert.equal(applicationReadiness(notice({status:'cancelled'}),desk,today),undefined)
  assert.equal(applicationReadiness(notice({kind:'benefit'}),desk,today),undefined)
  assert.equal(applicationReadiness(notice({kind:'policy'}),desk,today),undefined)
})
