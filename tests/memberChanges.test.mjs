import assert from 'node:assert/strict'
import test from 'node:test'
import {initialDesk} from '../src/deskBackup.ts'
import {extractRecord,memberWriteFits,validRecord} from '../src/memberRecord.ts'
import {compareMemberChanges,resolveUnconfirmedWrite} from '../src/memberChanges.ts'
import {changeReceipts} from '../src/alerts.ts'
import {nearLimitRecord} from './member-write-fixture.mjs'

const app='early:seoul-ir:1'
const review='early:policy:finance-plan:1:0'
const field={stage:'reviewing',due:'2028-02-29',next:'',followup:'none'}
const ack='review-due:'+review+':2028-02-29:today'
const sample=()=>({
  ...extractRecord(initialDesk(),'early'),saved:['early:seoul-ir'],steps:[app+':0'],
  applications:{[app]:{stage:'preparing',next:''}},impactReviews:{[review]:{...field}},readAlerts:[ack],
})
const compare=(...rows)=>compareMemberChanges('early',...rows)

test('when a receipt is lost, a retry reconciles the exact committed write before sending any queued edit',()=>{
  const known=sample(),sent=sample(),queued=sample()
  sent.saved.push('early:gangwon-ir')
  queued.saved.push('early:gangwon-ir')
  queued.applications[app].stage='applied'
  const resolve=(revision,current,server)=>resolveUnconfirmedWrite(3,revision,known,sent,current,structuredClone(server))
  assert.equal(resolve(2,queued,known),'invalid')
  assert.equal(resolve(3,sent,sent),'invalid')
  assert.equal(resolve(3,sent,known),'retry')
  assert.equal(resolve(4,sent,sent),'confirmed')
  assert.equal(resolve(4,queued,sent),'continue')
  assert.equal(resolve(4,queued,queued),'confirmed')
  assert.equal(resolve(5,queued,sent),'compare')
  const other=structuredClone(sent)
  other.readAlerts=[]
  assert.equal(resolve(4,queued,other),'compare')
  assert.equal(resolve(4,sent,other),'compare')
  assert.equal(resolve(4,known,sent),'continue')
})

test('combines independent changes and deletions without retaining caller-owned objects',()=>{
  const base=sample(),mine=sample(),server=sample()
  mine.saved.push('early:gangwon-ir')
  mine.impactReviews[review].stage='recorded'
  delete mine.readAlerts
  server.saved=[]
  server.steps.push(app+':1')
  server.applications[app].documents={form:'ready'}
  server.readAlerts.unshift('deadline:seoul-ir:1:2027-01-03:week')
  const {summary,merged}=compare(base,mine,server)
  assert.equal(summary.outcome,'merge')
  assert.ok(validRecord(merged,'early'))
  assert.deepEqual(merged.saved,['early:gangwon-ir'])
  assert.deepEqual(merged.steps,server.steps)
  assert.deepEqual(merged.readAlerts,['deadline:seoul-ir:1:2027-01-03:week'])
  assert.equal(merged.impactReviews[review].stage,'recorded')
  merged.applications[app].documents.form='missing'
  assert.equal(server.applications[app].documents.form,'ready')
  for(const id of ['seoul-ir',review,'SVC','2028-02-29'])assert.ok(!JSON.stringify(summary).includes(id))
})

test('keeps the remote newest receipt first before a later read evicts the oldest one',()=>{
  const base=sample()
  const receipt=n=>'effective:law:'+n+':2027-01-01:week'
  base.readAlerts=Array.from({length:499},(_,index)=>receipt(index+1))
  const local=structuredClone(base),remote=structuredClone(base)
  local.applications[app].stage='applied'
  const today='deadline:seoul-ir:2:2026-12-28:tomorrow'
  remote.readAlerts=changeReceipts(remote.readAlerts,[today],true)
  const {summary,merged}=compare(base,local,remote)
  assert.equal(summary.outcome,'merge')
  assert.equal(merged.readAlerts.length,500)
  assert.deepEqual(merged.readAlerts.slice(0,3),[today,receipt(1),receipt(2)])
  const next='deadline:seoul-ir:3:2026-12-29:tomorrow'
  const afterRead=changeReceipts(merged.readAlerts,[next],true)
  assert.equal(afterRead.length,500)
  assert.deepEqual(afterRead.slice(0,3),[next,today,receipt(1)])
  assert.ok(!afterRead.includes(receipt(499)))
})

test('merges both tabs reading and clearing receipts while preserving nested newest-first order',()=>{
  const receipt=n=>'effective:law:'+n+':2027-01-01:week'
  const soloBase=sample()
  soloBase.readAlerts=[receipt(1),receipt(2),receipt(3),receipt(4)]
  const soloLocal=structuredClone(soloBase)
  soloLocal.readAlerts=changeReceipts(soloLocal.readAlerts,[receipt(4)],true)
  const solo=compare(soloBase,soloLocal,structuredClone(soloBase))
  assert.equal(solo.summary.outcome,'merge')
  assert.deepEqual(solo.merged.readAlerts,[receipt(4),receipt(1),receipt(2),receipt(3)])

  const base=sample()
  base.readAlerts=[receipt(1),receipt(2),receipt(3),receipt(4)]
  const local=structuredClone(base),remote=structuredClone(base)
  const localNew='deadline:seoul-ir:2:2026-12-28:tomorrow'
  const remoteNew='deadline:seoul-ir:3:2026-12-29:tomorrow'
  local.readAlerts=changeReceipts(local.readAlerts,[receipt(4),localNew],true)
  remote.readAlerts=changeReceipts(remote.readAlerts,[remoteNew],true)
  let result=compare(base,local,remote)
  assert.equal(result.summary.outcome,'merge')
  assert.deepEqual(result.merged.readAlerts,
    [remoteNew,receipt(4),localNew,receipt(1),receipt(2),receipt(3)])

  const nestedBase=result.merged
  const nestedLocal=structuredClone(nestedBase),nestedRemote=structuredClone(nestedBase)
  nestedLocal.applications[app].stage='applied'
  nestedRemote.readAlerts=changeReceipts(nestedRemote.readAlerts,[receipt(3)],true)
  result=compare(nestedBase,nestedLocal,nestedRemote)
  assert.equal(result.summary.outcome,'merge')
  assert.deepEqual(result.merged.readAlerts,
    [receipt(3),remoteNew,receipt(4),localNew,receipt(1),receipt(2)])

  const clearingBase=sample()
  clearingBase.readAlerts=[receipt(1),receipt(2),receipt(3),receipt(4)]
  const clearA=structuredClone(clearingBase),clearB=structuredClone(clearingBase)
  clearA.readAlerts=changeReceipts(clearA.readAlerts,[receipt(1)],false)
  clearB.readAlerts=changeReceipts(clearB.readAlerts,[receipt(3)],false)
  const cleared=compare(clearingBase,clearA,clearB)
  assert.equal(cleared.summary.outcome,'merge')
  assert.deepEqual(cleared.merged.readAlerts,[receipt(2),receipt(4)])

  const conflictBase=sample()
  conflictBase.readAlerts=[receipt(2),receipt(1)]
  const clear=structuredClone(conflictBase),reread=structuredClone(conflictBase)
  clear.readAlerts=changeReceipts(clear.readAlerts,[receipt(1)],false)
  reread.readAlerts=changeReceipts(reread.readAlerts,[receipt(1)],true)
  assert.equal(compare(conflictBase,clear,reread).summary.outcome,'overlap')
})

test('does not mix a stage and checklist or edits and deletion of one review',()=>{
  const base=sample(),mine=sample(),server=sample()
  mine.applications[app].stage='awarded'
  server.steps.push(app+':1')
  mine.impactReviews[review].stage='recorded'
  delete server.impactReviews
  const {summary,merged}=compare(base,mine,server)
  assert.equal(merged,undefined)
  assert.equal(summary.outcome,'overlap')
  assert.deepEqual(summary.groups,[{group:'work',local:1,remote:1,overlap:1},{group:'reviews',local:1,remote:1,overlap:1}])
  server.steps=[app+':0']
  delete server.applications[app]
  assert.equal(compare(base,mine,server).summary.outcome,'overlap')
})

test('does not duplicate acknowledged writes or treat JSON property ordering as edits',()=>{
  const base=sample(),mine=sample(),server=sample()
  mine.steps.push(app+':1')
  server.steps=[app+':1',app+':0']
  server.applications[app]={next:'',stage:'preparing'}
  server.saved.push('early:gangwon-ir')
  const {summary,merged}=compare(base,mine,server)
  assert.equal(summary.outcome,'already-saved')
  assert.equal(merged,undefined)
  assert.equal(summary.groups.find(row=>row.group==='work').overlap,0)
})

test('keeps separate versions independent and rechecks eligibility after changed profile scope',()=>{
  const base=sample(),mine=sample(),server=sample()
  mine.applications[app].documents={budget:'missing'}
  server.applications['early:seoul-ir:2']={stage:'watch',next:''}
  const combined=compare(base,mine,server)
  assert.equal(combined.summary.outcome,'merge')
  assert.equal(Object.keys(combined.merged.applications).length,2)
  server.profile.preferences={audience:'individual',interests:[]}
  assert.equal(compare(base,mine,server).summary.outcome,'profile')
  assert.equal(compare(base,server,mine).summary.outcome,'profile')
  mine.profile.preferences=server.profile.preferences
  assert.equal(compare(base,server,mine).summary.outcome,'merge')
})

test('refuses foreign or schema-over-limit collections without silently evicting records',()=>{
  const base=sample(),mine=sample(),server=sample()
  server.saved=['team:seoul-ir']
  assert.throws(()=>compare(base,mine,server))
  const review=n=>'early:policy:sample:'+n+':0'
  const overflowBase=sample()
  overflowBase.impactReviews=Object.fromEntries(Array.from({length:499},(_,index)=>[
    review(index+1),{...field},
  ]))
  const overflowMine=structuredClone(overflowBase),remote=structuredClone(overflowBase)
  overflowMine.impactReviews[review(500)]={...field}
  remote.impactReviews[review(501)]={...field}
  assert.ok(validRecord(overflowMine,'early')&&validRecord(remote,'early'))
  const result=compare(overflowBase,overflowMine,remote)
  assert.equal(result.summary.outcome,'limit')
  assert.equal(result.merged,undefined)
})

test('refuses a combined member write that would exceed the 512 KiB request limit',()=>{
  const base=nearLimitRecord()
  const local=structuredClone(base),remote=structuredClone(base)
  const localKey='early:'+'a'.repeat(40)
  const remoteKey='early:'+'b'.repeat(40)
  local.saved.push(localKey)
  remote.saved.push(remoteKey)
  assert.ok(validRecord(base,'early'))
  assert.ok(validRecord(local,'early')&&memberWriteFits(local))
  assert.ok(validRecord(remote,'early')&&memberWriteFits(remote))
  const combined=structuredClone(base)
  combined.saved.push(localKey,remoteKey)
  assert.ok(validRecord(combined,'early'))
  assert.equal(memberWriteFits(combined),false)
  const result=compare(base,local,remote)
  assert.equal(result.summary.outcome,'limit')
  assert.equal(result.merged,undefined)
})

test('uses the actual remote revision when checking the merged member request size',()=>{
  const base=nearLimitRecord(100,1)
  const local=structuredClone(base),remote=structuredClone(base)
  const localKey='early:'+'a'.repeat(40)
  const remoteKey='early:'+'b'.repeat(40)
  local.saved.push(localKey)
  remote.saved.push(remoteKey)
  const combined=structuredClone(base)
  combined.saved.push(localKey,remoteKey)
  assert.equal(memberWriteFits(combined,1),true)
  assert.equal(memberWriteFits(combined),false)
  assert.equal(compareMemberChanges('early',base,local,remote,1).summary.outcome,'merge')
  assert.equal(compareMemberChanges('early',base,local,remote).summary.outcome,'limit')
})
