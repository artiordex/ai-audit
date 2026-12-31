import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultImpactReview,impactReviewLimit } from '../src/impactReview.ts'
import { clearImpactReviewDrafts,discardImpactReviewDraft,editImpactReviewDraft,hasImpactReviewDrafts,impactReviewDraftConflict,
  impactReviewDraftSnapshot,ownsImpactReviewDrafts,rebaseImpactReviewDraft,reconcileImpactReviewDrafts,rejectImpactReviewSubmission,
  setImpactReviewDraftOwner,submitImpactReviewDraft,subscribeImpactReviewDrafts } from '../src/impactReviewDrafts.ts'

const owner={sessionMarker:'a'.repeat(24),workspaceId:'b'.repeat(32),company:'early'}
const other={sessionMarker:'c'.repeat(24),workspaceId:'d'.repeat(32),company:'growth'}
const key='early:policy:synthetic-policy:1:0'
const second='early:policy:synthetic-policy:1:1'
const saved={stage:'reviewing',due:'2026-12-30',followup:'none',next:''}
const read=key=>impactReviewDraftSnapshot().entries.get(key)
function reset(t) {
  setImpactReviewDraftOwner(owner)
  clearImpactReviewDrafts()
  t.after(()=>setImpactReviewDraftOwner(null))
}

test('document memory retains individual editing drafts while an unrelated record is acknowledged',t=>{
  reset(t)
  let notifications=0
  const unsubscribe=subscribeImpactReviewDrafts(()=>notifications++)
  t.after(unsubscribe)
  assert.ok(editImpactReviewDraft(owner,key,saved,{due:'2027-01-04'}))
  assert.equal(read(key).value.due,'2027-01-04')
  assert.equal(saved.due,'2026-12-30')
  assert.ok(editImpactReviewDraft(owner,second,undefined,{stage:'reviewing'}))
  const before=impactReviewDraftSnapshot()
  reconcileImpactReviewDrafts({[key]:saved},'saved')
  assert.equal(impactReviewDraftSnapshot(),before)
  assert.ok(hasImpactReviewDrafts())
  assert.ok(editImpactReviewDraft(owner,key,saved,{due:saved.due}))
  assert.equal(read(key),undefined)
  assert.ok(discardImpactReviewDraft(owner,second))
  assert.equal(hasImpactReviewDrafts(),false)
  assert.equal(notifications,4)
})

test('submitted drafts survive an optimistic snapshot and leave memory only after actual acknowledgement',t=>{
  reset(t)
  editImpactReviewDraft(owner,key,saved,{due:'2027-01-05'})
  const edited=read(key).value
  assert.ok(submitImpactReviewDraft(owner,key,saved,edited))
  assert.equal(read(key).submitted,true)
  assert.equal(discardImpactReviewDraft(owner,key),false)
  assert.equal(editImpactReviewDraft(owner,key,edited,{due:'2027-01-06'}),false)
  assert.equal(hasImpactReviewDrafts(),true)
  reconcileImpactReviewDrafts({[key]:edited},'saved')
  assert.equal(read(key),undefined)
  assert.ok(impactReviewDraftSnapshot().completed.has(key))
  assert.equal(hasImpactReviewDrafts(),false)
  reconcileImpactReviewDrafts({[key]:saved},'saved')
  assert.equal(impactReviewDraftSnapshot().completed.has(key),false)
  reconcileImpactReviewDrafts({[key]:edited},'saved')
  editImpactReviewDraft(owner,key,edited,{due:'2027-01-06'})
  assert.equal(impactReviewDraftSnapshot().completed.has(key),false)
})

test('failed saves and remote conflicts retain the editing baseline and require explicit rebase',t=>{
  reset(t)
  editImpactReviewDraft(owner,key,saved,{due:'2027-01-07'})
  const local=read(key).value
  assert.ok(submitImpactReviewDraft(owner,key,saved,local))
  rejectImpactReviewSubmission(owner,key)
  assert.equal(read(key).submitted,false)
  assert.ok(submitImpactReviewDraft(owner,key,saved,local))
  const remote={...saved,due:'2027-01-08'}
  reconcileImpactReviewDrafts({[key]:remote},'saved')
  assert.equal(read(key).submitted,false)
  assert.equal(read(key).value.due,local.due)
  assert.equal(read(key).baseline.due,saved.due)
  assert.ok(impactReviewDraftConflict(read(key),remote))
  assert.equal(submitImpactReviewDraft(owner,key,remote,local),false)
  assert.ok(rebaseImpactReviewDraft(owner,key,remote))
  assert.equal(impactReviewDraftConflict(read(key),remote),false)
  assert.ok(submitImpactReviewDraft(owner,key,remote,local))
  reconcileImpactReviewDrafts({[key]:local},'saved')
  assert.ok(impactReviewDraftSnapshot().completed.has(key))
})

test('owner transitions and document departure clear even hidden or submitted drafts',t=>{
  reset(t)
  editImpactReviewDraft(owner,key,undefined,{stage:'reviewing'})
  submitImpactReviewDraft(owner,key,undefined,read(key).value)
  setImpactReviewDraftOwner({...owner})
  assert.ok(hasImpactReviewDrafts())
  assert.equal(editImpactReviewDraft(other,key,undefined,{stage:'recorded'}),false)
  setImpactReviewDraftOwner(other)
  assert.equal(hasImpactReviewDrafts(),false)
  assert.equal(ownsImpactReviewDrafts(owner),false)
  assert.equal(submitImpactReviewDraft(owner,key,undefined,defaultImpactReview()),false)
  const otherKey='growth:policy:synthetic-policy:1:0'
  assert.ok(editImpactReviewDraft(other,otherKey,undefined,{due:'2027-01-08'}))
  clearImpactReviewDrafts()
  assert.equal(hasImpactReviewDrafts(),false)
  assert.ok(ownsImpactReviewDrafts(other))
  assert.ok(editImpactReviewDraft(other,otherKey,undefined,{stage:'recorded'}))
  setImpactReviewDraftOwner(null)
  assert.equal(hasImpactReviewDrafts(),false)
})

test('drafts accept only owned canonical keys, enumerated records and bounded entries',t=>{
  reset(t)
  assert.equal(editImpactReviewDraft(owner,key,undefined,{followup:'none',next:'2027-01-01'}),false)
  assert.equal(editImpactReviewDraft(owner,'growth:policy:synthetic-policy:1:0',undefined,{stage:'reviewing'}),false)
  assert.equal(editImpactReviewDraft(owner,'invalid',undefined,{stage:'reviewing'}),false)
  for(let version=1;version<=impactReviewLimit;version++) {
    assert.ok(editImpactReviewDraft(owner,'early:policy:synthetic-policy:'+version+':0',undefined,{stage:'reviewing'}))
  }
  assert.equal(editImpactReviewDraft(owner,'early:policy:synthetic-policy:501:0',undefined,{stage:'reviewing'}),false)
  assert.ok(discardImpactReviewDraft(owner,key))
  assert.ok(editImpactReviewDraft(owner,'early:policy:synthetic-policy:501:0',undefined,{stage:'reviewing'}))
})
