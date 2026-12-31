import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewNavigationLifetime, reviewNavigationState, takeReviewNavigationState } from '../src/reviewNavigation.ts'

const key='early:law:법령:282791:AIA-3101:SVC-001'
const marker='b'.repeat(24)
const now=1_800_000_000_000

test('review navigation handoff removes itself once and preserves unrelated navigation state',()=>{
  const unrelated={unchanged:['a','b']}
  const state={...unrelated,...reviewNavigationState(key,marker,now)}
  const first=takeReviewNavigationState(state,marker,'early',now+12)
  assert.equal(first.key,key)
  assert.equal(first.consumed,true)
  assert.deepEqual(first.state,unrelated)
  assert.ok(!JSON.stringify(first.state).includes(marker))
  assert.ok(!JSON.stringify(first.state).includes(key))
  const repeated=takeReviewNavigationState(first.state,marker,'early',now+15)
  assert.equal(repeated.key,undefined)
  assert.equal(repeated.consumed,false)
})

test('expired, cross-account and malformed navigation state is discarded without a review target',()=>{
  const state=reviewNavigationState(key,marker,now)
  for(const [session,company,time] of [
    [marker,'early',now+reviewNavigationLifetime],[marker,'early',now-1],
    ['c'.repeat(24),'early',now+1],[marker,'growth',now+1],['',undefined,now+1],
  ]) {
    const result=takeReviewNavigationState(state,session,company,time)
    assert.equal(result.key,undefined)
    assert.equal(result.state,null)
    assert.equal(result.consumed,true)
  }
  const namespace=Object.keys(state)[0]
  for(const raw of [{key,marker,expires:now+60001},{key,marker,expires:now+1,other:'unapproved'},
    {key:'free text',marker,expires:now+1},{key,marker,expires:'2026-12-27'}]) {
    const result=takeReviewNavigationState({[namespace]:raw,keep:true},marker,'early',now)
    assert.deepEqual(result.state,{keep:true})
    assert.equal(result.key,undefined)
  }
  assert.equal(reviewNavigationState('invalid',marker,now),undefined)
  assert.equal(reviewNavigationState(key,'invalid',now),undefined)
  assert.equal(reviewNavigationState(key,marker,Number.MAX_SAFE_INTEGER),undefined)
})
