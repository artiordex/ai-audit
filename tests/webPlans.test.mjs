import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlan } from '../src/plans/psst.ts'
import {
  readOnlyWebPlan, readWebPlan, savedWebPlans, selectWebPlan, webPlanChoices, webPlanIdentity, webPlanKey, writeWebPlan,
} from '../src/plans/webStore.ts'

const workspace='a'.repeat(32)
const otherWorkspace='b'.repeat(32)
const source={bizinfo:'PBLN_000000000000001',checked:'2026-12-27'}
const notice={
  id:'sample-plan',version:1,kind:'support',title:'합성 지원사업',agency:'가상 기관',
  source,published:'2026-12-26',start:'2026-12-27',end:'2027-01-10',summary:'합성 안내',
  benefit:'가상 지원',rules:{},checklist:['신청 조건 확인'],
}
const plan={answers:{purpose:'grant',stage:'idea',focus:'outline',title:'합성 초안',customer:'가상 사용자',grant:'0',self:'0'},checks:[true,false,false]}
const item=(n=notice)=>({...n,n,href:'/support/'+n.id+'/'})
function memory(){
  const values=new Map()
  return {
    getItem:key=>values.get(key)??null,
    setItem:(key,value)=>{values.set(key,value)},
    removeItem:key=>{values.delete(key)},
  }
}

test('only exact public support notice and edition links may open a draft',()=>{
  const revised={...notice,version:2,previous:notice}
  const choices=webPlanChoices([
    item(revised),
    item({...notice,id:'demo',source:undefined}),
    item({...notice,id:'benefit',kind:'benefit'}),
    item({...notice,id:'unknown',source:{...source,bizinfo:'bad'}}),
  ])
  assert.deepEqual(choices.map(({notice,historical})=>[notice.id,notice.version,historical]),[
    ['sample-plan',2,false],['sample-plan',1,true],
  ])
  assert.equal(selectWebPlan('?notice=sample-plan&v=1',choices).choice?.historical,true)
  assert.equal(selectWebPlan('?notice=sample-plan&v=2',choices).choice?.notice.version,2)
  assert.deepEqual(selectWebPlan('',choices),{choice:undefined,invalid:false})
  for(const query of ['?notice=sample-plan','?v=1','?notice=sample-plan&v=05','?notice=sample-plan&v=99',
    '?notice=unknown&v=1','?notice=sample-plan&v=1&v=2','?notice=sample-plan&notice=unknown&v=1'])
    assert.deepEqual(selectWebPlan(query,choices),{choice:undefined,invalid:true})
})

test('resume list checks only public catalog keys for the active member and company',t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-12-27T01:00:00Z'))
  const storage=memory()
  const revised={...notice,version:2,previous:notice}
  const expired={...notice,id:'past-plan',start:'2026-12-26',end:'2026-12-26'}
  const cancelled={...notice,id:'cancelled-plan',status:'cancelled'}
  const empty={...notice,id:'empty-plan'}
  const damaged={...notice,id:'damaged-plan'}
  const otherAccount={...notice,id:'other-account'}
  const otherCompany={...notice,id:'other-company'}
  const outside={...notice,id:'unpublished-plan'}
  const choices=webPlanChoices([revised,expired,cancelled,empty,damaged,otherAccount,otherCompany].map(item))
  for(const n of [revised,notice,expired,cancelled,outside])
    assert.equal(writeWebPlan(storage,webPlanIdentity(workspace,'early',n),null,plan).status,'saved')
  assert.equal(writeWebPlan(storage,webPlanIdentity(workspace,'early',empty),null,emptyPlan()).status,'saved')
  storage.setItem(webPlanKey(webPlanIdentity(workspace,'early',damaged)),'{')
  assert.equal(writeWebPlan(storage,webPlanIdentity(otherWorkspace,'early',otherAccount),null,plan).status,'saved')
  assert.equal(writeWebPlan(storage,webPlanIdentity(workspace,'growth',otherCompany),null,plan).status,'saved')
  storage.setItem('kguard.plans.v1.early','legacy')
  const read=[]
  const resumed=savedWebPlans({getItem(key){read.push(key);return storage.getItem(key)}},workspace,'early',choices)
  assert.deepEqual(read,choices.map(({notice})=>webPlanKey(webPlanIdentity(workspace,'early',notice))))
  assert.deepEqual(resumed.map(choice=>[choice.notice.id,choice.notice.version,readOnlyWebPlan(choice)]),[
    [revised.id,2,false],[notice.id,1,true],[expired.id,1,true],[cancelled.id,1,true],
  ])
  assert.ok(resumed.every(choice=>!Object.hasOwn(choice,'plan')&&!Object.hasOwn(choice,'raw')))
  assert.ok(!JSON.stringify(resumed).includes(plan.answers.title))
  assert.deepEqual(savedWebPlans({getItem(){throw new Error('unavailable')}},workspace,'early',choices),[])
  assert.equal(writeWebPlan(storage,webPlanIdentity(workspace,'early',empty),
    readWebPlan(storage,webPlanIdentity(workspace,'early',empty)).raw,{answers:{},checks:[false,true,false]}).status,'saved')
  assert.ok(savedWebPlans(storage,workspace,'early',choices).some(choice=>choice.notice.id===empty.id))
})

test('drafts are isolated by workspace, company, notice and edition and never read legacy storage',()=>{
  const storage=memory()
  const owner=webPlanIdentity(workspace,'early',notice)
  storage.setItem('kguard.plans.v1.early','unrelated legacy data')
  assert.equal(readWebPlan(storage,owner).raw,null)
  const saved=writeWebPlan(storage,owner,null,plan)
  assert.equal(saved.status,'saved')
  assert.deepEqual(readWebPlan(storage,owner).plan,plan)
  for(const another of [
    webPlanIdentity(otherWorkspace,'early',notice),
    webPlanIdentity(workspace,'growth',notice),
    webPlanIdentity(workspace,'early',{...notice,version:2}),
    webPlanIdentity(workspace,'early',{...notice,id:'different-plan'}),
  ]){
    assert.notEqual(webPlanKey(another),webPlanKey(owner))
    assert.deepEqual(readWebPlan(storage,another).plan,emptyPlan())
    storage.setItem(webPlanKey(another),saved.raw)
    assert.equal(readWebPlan(storage,another).status,'invalid')
  }
  assert.equal(storage.getItem('kguard.plans.v1.early'),'unrelated legacy data')
  assert.throws(()=>webPlanKey({...owner,workspaceId:'incorrect'}))
  assert.throws(()=>webPlanKey({...owner,noticeId:'unsafe/notice'}))
  assert.throws(()=>webPlanKey({...owner,version:0}))
})

test('strict draft validation allows known answer fields and rejects photos, unsupported or oversized values',()=>{
  const storage=memory()
  const owner=webPlanIdentity(workspace,'early',notice)
  assert.equal(writeWebPlan(storage,owner,null,{answers:{},checks:[true,false,false]}).status,'saved')
  const previous=readWebPlan(storage,owner).raw
  const full={...plan,answers:{
    ...plan.answers,ev0Evidence:'합성 증빙 위치',budgetStage1:'0',budgetAmount1:'0',
    finTam:'0',finY3Cost:'0',dgArtifact:'가상 산출물',ask:'합성 공고 기준',limit:'2',pages:'3',
  }}
  assert.equal(writeWebPlan(storage,owner,previous,full).status,'saved')
  const raw=readWebPlan(storage,owner).raw
  for(const invalid of [
    {...plan,photo:'unused'},
    {...plan,answers:{...plan.answers,photo:'data:image/png;base64,aaaa'}},
    {...plan,answers:{...plan.answers,caption:'synthetic'}},
    {...plan,answers:{...plan.answers,unknown:'synthetic'}},
    {...plan,answers:{...plan.answers,purpose:'loan'}},
    {...plan,answers:{...plan.answers,grant:'not-a-number'}},
    {...plan,answers:{...plan.answers,budgetStage1:'4'}},
    {...plan,answers:{...plan.answers,title:'x'.repeat(121)}},
    {...plan,checks:[true,false]},
    {...plan,checks:[true,false,'unknown']},
  ])assert.equal(writeWebPlan(storage,owner,raw,invalid).status,'invalid')
  assert.deepEqual(readWebPlan(storage,owner).plan,full)
})

test('stale writes and stale deletes preserve another tab’s work, explicit deletion affects only one exact key',()=>{
  const storage=memory()
  const owner=webPlanIdentity(workspace,'early',notice)
  const later=webPlanIdentity(workspace,'early',{...notice,version:2})
  const saved=writeWebPlan(storage,owner,null,plan)
  const edit={...plan,answers:{...plan.answers,title:'갱신된 합성 초안'}}
  const second=writeWebPlan(storage,owner,saved.raw,edit)
  assert.equal(second.status,'saved')
  assert.equal(writeWebPlan(storage,owner,saved.raw,plan).status,'conflict')
  assert.equal(writeWebPlan(storage,owner,saved.raw,null).status,'conflict')
  assert.equal(writeWebPlan(storage,later,null,plan).status,'saved')
  assert.deepEqual(readWebPlan(storage,owner).plan,edit)
  assert.deepEqual(writeWebPlan(storage,owner,second.raw,null),{status:'saved',raw:null})
  assert.equal(readWebPlan(storage,owner).raw,null)
  assert.deepEqual(readWebPlan(storage,later).plan,plan)
})

test('unreadable records remain until their exact snapshot is deliberately removed',()=>{
  const storage=memory()
  const owner=webPlanIdentity(workspace,'early',notice)
  storage.setItem(webPlanKey(owner),'{')
  assert.equal(readWebPlan(storage,owner).status,'invalid')
  assert.equal(writeWebPlan(storage,owner,null,plan).status,'conflict')
  const invalid=readWebPlan(storage,owner)
  assert.equal(writeWebPlan(storage,owner,invalid.raw,plan).status,'invalid')
  assert.deepEqual(writeWebPlan(storage,owner,invalid.raw,null),{status:'saved',raw:null})
  const unavailable={getItem(){throw new Error('unavailable')}}
  assert.equal(readWebPlan(unavailable,owner).status,'unavailable')
  assert.equal(writeWebPlan(unavailable,owner,null,plan).status,'unavailable')
})
