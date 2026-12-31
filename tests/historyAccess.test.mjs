import assert from 'node:assert/strict'
import test from 'node:test'
import { initialDesk } from '../src/deskBackup.ts'
import { historyAccess } from '../src/historyAccess.ts'

const support={id:'sample',kind:'support'}
const other={id:'other',kind:'support'}
const policy={id:'policy-note',kind:'policy'}
const missing=key=>['early:sample:1','early:policy-note:1','team:sample:1'].includes(key.split(':').slice(0,3).join(':'))
const access=(desk,page,detail,version,member=false)=>historyAccess(desk,member,page,detail,version,missing)

test('browsing needs no deep history until the visitor explicitly opens an old version',()=>{
  const desk=initialDesk()
  for(const member of [false,true]){
    assert.equal(access(desk,'home',undefined,undefined,member),'none')
    assert.equal(access(desk,'support',support,4,member),'none')
    assert.equal(access(desk,'support',support,1,member),'required')
    assert.equal(access(desk,'support',other,1,member),'none')
    assert.equal(access(desk,'plans',undefined,undefined,member),member?'required':'none')
  }
})

test('an inaccessible previous version cannot block browsing unrelated public material',()=>{
  const desk=initialDesk()
  desk.steps=['team:sample:1:0','early:sample:4:1']
  assert.equal(access(desk,'saved'),'none')
  desk.steps.push('early:sample:1:0')
  assert.equal(access(desk,'home'),'none')
  assert.equal(access(desk,'saved'),'required')
  assert.equal(access(desk,'support',support),'required')
  assert.equal(access(desk,'support',other),'none')
  desk.steps=[]
  desk.applications={'early:sample:1':{stage:'awarded',next:'2026-12-27'}}
  assert.equal(access(desk,'saved'),'required')
  assert.equal(access(desk,'support',support,undefined,true),'required')
  assert.equal(access(desk,'support',other,undefined,true),'optional')
  assert.equal(access(desk,'search',undefined,undefined,true),'optional')
  assert.equal(access(desk,'alerts',undefined,undefined,true),'required')
})

test('member policy review history is requested only within the owning workspace',()=>{
  const desk=initialDesk()
  desk.impactReviews={'early:policy:policy-note:1:0':{stage:'planned',due:'',next:'',followup:'none'}}
  assert.equal(access(desk,'policy',policy,undefined,true),'required')
  assert.equal(access(desk,'home',undefined,undefined,true),'optional')
  assert.equal(access(desk,'mentor',undefined,undefined,true),'required')
  assert.equal(access(desk,'policy',policy),'none')
  desk.company='team'
  assert.equal(access(desk,'policy',policy,undefined,true),'none')
})
