import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlan } from '../src/plans/psst.ts'
import { compareWebPlans } from '../src/plans/recoveryCompare.ts'
import {
  planPointLimit, readWebPlan, recoverWebPlan, sameWebPlan, savedWebPlans, webPlanChoices, webPlanIdentity, webPlanKey, writeWebPlan,
} from '../src/plans/webStore.ts'

const notice={id:'recovery-plan',version:1,kind:'support',title:'합성 사업',agency:'합성 기관',
  source:{bizinfo:'PBLN_000000000000001',checked:'2026-12-27'},published:'2026-12-27',
  start:'2026-12-27',end:'2027-01-01',summary:'합성 안내',benefit:'합성 지원',rules:{},checklist:[]}
const identity=webPlanIdentity('a'.repeat(32),'early',notice)
const key=webPlanKey(identity)
const moment=new Date('2026-12-27T00:00:00.000Z')
const later=new Date('2026-12-27T00:10:00.000Z')
const plan=(title='합성 초안',checks=[false,false,false])=>({
  answers:{purpose:'grant',stage:'idea',focus:'outline',title},checks,
})
function memory(){
  const values=new Map()
  return {
    getItem:key=>values.get(key)??null,
    setItem:(key,value)=>{values.set(key,value)},
    removeItem:(key)=>{values.delete(key)},
  }
}

test('format one records open intact and migrate with explicit current and restore point timestamps',()=>{
  const storage=memory()
  const initial=plan()
  const legacy=JSON.stringify({format:1,identity,plan:initial})
  storage.setItem(key,legacy)
  const loaded=readWebPlan(storage,identity)
  assert.deepEqual(loaded.plan,initial)
  assert.equal(loaded.updatedAt,null)
  assert.equal(loaded.points.length,0)
  const created=recoverWebPlan(storage,identity,legacy,{kind:'checkpoint'},moment)
  assert.equal(created.status,'saved')
  assert.equal(JSON.parse(created.raw).format,2)
  assert.equal(created.record.updatedAt,null)
  assert.equal(created.record.points[0].savedAt,moment.toISOString())
  assert.equal(created.record.points[0].id,1)
  const updated=writeWebPlan(storage,identity,created.raw,plan('수정된 합성 초안'),later)
  assert.equal(updated.status,'saved')
  const reopened=readWebPlan(storage,identity)
  assert.equal(reopened.updatedAt,later.toISOString())
  assert.deepEqual(reopened.points[0].plan,initial)
  assert.equal(reopened.points[0].savedAt,moment.toISOString())
})

test('explicit checkpoints retain three different snapshots without silently evicting or duplicating any',()=>{
  const storage=memory()
  let saved=writeWebPlan(storage,identity,null,plan('합성 초안 A'),moment)
  for(let i=0;i<planPointLimit;i++){
    const checkpoint=recoverWebPlan(storage,identity,saved.raw,{kind:'checkpoint'},moment)
    assert.equal(checkpoint.status,'saved')
    assert.equal(recoverWebPlan(storage,identity,checkpoint.raw,{kind:'checkpoint'},moment).status,'same')
    saved=writeWebPlan(storage,identity,checkpoint.raw,plan('합성 초안 '+(i+1)),moment)
  }
  const baseline=storage.getItem(key)
  assert.equal(recoverWebPlan(storage,identity,saved.raw,{kind:'checkpoint'},moment).status,'limit')
  assert.equal(storage.getItem(key),baseline)
  const points=readWebPlan(storage,identity).points
  assert.deepEqual(points.map(point=>point.id),[3,2,1])
  const removed=recoverWebPlan(storage,identity,saved.raw,{kind:'delete-point',id:2},moment)
  assert.deepEqual(removed.record.points.map(point=>point.id),[3,1])
  assert.deepEqual(removed.record.plan,saved.record.plan)
  const added=recoverWebPlan(storage,identity,removed.raw,{kind:'checkpoint'},moment)
  assert.deepEqual(added.record.points.map(point=>point.id),[4,3,1])
})

test('comparison and restoration preserve the complete selected draft including its source checks',()=>{
  const storage=memory()
  const first=plan('합성 초안 A')
  const second={answers:{...plan('합성 초안 B').answers,ev0Evidence:'가상 증빙 위치'},checks:[true,false,true]}
  const stored=writeWebPlan(storage,identity,null,first,moment)
  const point=recoverWebPlan(storage,identity,stored.raw,{kind:'checkpoint'},moment)
  const changed=writeWebPlan(storage,identity,point.raw,second,later)
  const differences=compareWebPlans(point.record.points[0].plan,changed.record.plan)
  assert.deepEqual(differences.map(change=>[change.key,change.type]),[
    ['title','changed'],['ev0Evidence','added'],['check-0','added'],['check-2','added'],
  ])
  assert.equal(differences[0].stored,first.answers.title)
  assert.equal(differences[0].current,second.answers.title)
  const restored=recoverWebPlan(storage,identity,changed.raw,{kind:'restore',id:1},later)
  assert.equal(restored.status,'saved')
  assert.deepEqual(restored.record.plan,first)
  assert.deepEqual(restored.record.priorRestore.plan,second)
  assert.deepEqual(restored.record.points,changed.record.points)
  const reversed=recoverWebPlan(storage,identity,restored.raw,{kind:'restore',id:restored.record.priorRestore.id},later)
  assert.deepEqual(reversed.record.plan,second)
  assert.deepEqual(reversed.record.priorRestore.plan,first)
  assert.deepEqual(compareWebPlans(second,second),[])
  assert.ok(sameWebPlan({...second,answers:{...second.answers,problem:''}},second))
})

test('restarting the current draft preserves recoverable work and complete deletion removes that edition only',()=>{
  const storage=memory()
  const other={...identity,version:2}
  const original=plan()
  const started=writeWebPlan(storage,identity,null,original,moment)
  assert.equal(writeWebPlan(storage,other,null,plan('다른 판본'),moment).status,'saved')
  const checkpoint=recoverWebPlan(storage,identity,started.raw,{kind:'checkpoint'},moment)
  const restarted=recoverWebPlan(storage,identity,checkpoint.raw,{kind:'restart'},later)
  assert.deepEqual(restarted.record.plan,emptyPlan())
  assert.deepEqual(restarted.record.priorRestore.plan,original)
  const choices=webPlanChoices([{id:notice.id,title:notice.title,agency:notice.agency,href:'/support/'+notice.id+'/',kind:'support',n:notice}])
  assert.equal(savedWebPlans(storage,identity.workspaceId,identity.company,choices).length,1)
  const restored=recoverWebPlan(storage,identity,restarted.raw,{kind:'restore',id:restarted.record.priorRestore.id},later)
  assert.deepEqual(restored.record.plan,original)
  assert.deepEqual(writeWebPlan(storage,identity,restored.raw,null),{status:'saved',raw:null})
  assert.equal(readWebPlan(storage,identity).raw,null)
  assert.equal(savedWebPlans(storage,identity.workspaceId,identity.company,choices).length,0)
  assert.deepEqual(readWebPlan(storage,other).plan,plan('다른 판본'))
})

test('another tab history changes invalidate stale saves, restores, and point deletions',()=>{
  const storage=memory()
  const first=writeWebPlan(storage,identity,null,plan(),moment)
  const snapshot=recoverWebPlan(storage,identity,first.raw,{kind:'checkpoint'},moment)
  const updated=writeWebPlan(storage,identity,snapshot.raw,plan('다른 탭 초안'),later)
  assert.equal(writeWebPlan(storage,identity,first.raw,plan(),moment).status,'conflict')
  for(const action of [{kind:'restore',id:1},{kind:'delete-point',id:1},{kind:'restart'},{kind:'checkpoint'}])
    assert.equal(recoverWebPlan(storage,identity,snapshot.raw,action,later).status,'conflict')
  assert.equal(storage.getItem(key),updated.raw)
})

test('storage quota failure and invalid history preserve the exact original record',()=>{
  const storage=memory()
  const saved=writeWebPlan(storage,identity,null,plan(),moment)
  const blocked={...storage,setItem(){throw new Error('synthetic quota failure')}}
  assert.equal(recoverWebPlan(blocked,identity,saved.raw,{kind:'checkpoint'},moment).status,'unavailable')
  assert.equal(writeWebPlan(blocked,identity,saved.raw,plan('변경 초안'),later).status,'unavailable')
  assert.equal(storage.getItem(key),saved.raw)
  const checkpoint=recoverWebPlan(storage,identity,saved.raw,{kind:'checkpoint'},moment)
  const damaged=JSON.parse(checkpoint.raw)
  damaged.points[0].savedAt='not-a-date'
  const invalid=JSON.stringify(damaged)
  storage.setItem(key,invalid)
  assert.equal(readWebPlan(storage,identity).status,'invalid')
  assert.equal(recoverWebPlan(storage,identity,invalid,{kind:'restore',id:1},later).status,'invalid')
  assert.equal(writeWebPlan(storage,identity,invalid,plan(),later).status,'invalid')
  assert.equal(storage.getItem(key),invalid)
  assert.deepEqual(writeWebPlan(storage,identity,invalid,null),{status:'saved',raw:null})
})
