import assert from 'node:assert/strict'
import test from 'node:test'
import {setTimeout as sleep} from 'node:timers/promises'
import {supervise} from '../scripts/web-members.mjs'
import {checkMembers} from '../scripts/check-members.mjs'

test('member readiness coalesces checks, stops writes on outage and recovers after a failed restart',async()=>{
  let attempt=0,probes=0,fail,stops=0
  const api=await supervise(async()=>{
    if(++attempt===2)throw Error('synthetic failure')
    return {
      exited:new Promise(resolve=>{fail=resolve}),
      ready:async()=>{probes++;return true},
      memberHandler:()=>204,
      stop:async()=>{stops++},
    }
  },10)
  try{
    const ready=api.handler.ready
    assert.deepEqual(await Promise.all([ready(),ready()]),[true,true])
    assert.equal(probes,1)
    fail()
    await Promise.resolve()
    assert.equal(await ready(),false)
    let status
    await api.handler({resume(){}},{writeHead(value){status=value},end(){}})
    assert.equal(status,503)
    for(let i=0;i<100&&attempt<3;i++)await sleep(5)
    assert.equal(attempt,3)
    assert.equal(await ready(),true)
    assert.equal(await api.handler(),204)
    assert.equal(probes,2)
  }finally{await api.stop()}
  assert.equal(stops,1)
})

test('health check refuses arbitrary hosts and does not disclose error details',async()=>{
  await assert.rejects(checkMembers('4180/path'))
  const rows=await checkMembers(4180,async()=>{throw Error('private synthetic detail')})
  assert.ok(rows.every(row=>!row.ok))
  assert.ok(!JSON.stringify(rows).includes('private synthetic'))
})

test('stopping during startup waits for a pending replacement and never publishes it',async()=>{
  let exit,release,started,stopped=0,attempts=0
  const startedAgain=new Promise(resolve=>started=resolve)
  const allowStart=new Promise(resolve=>release=resolve)
  const api=await supervise(async()=>{
    if(++attempts===2){started();await allowStart}
    return {memberHandler:()=>204,ready:()=>true,exited:new Promise(resolve=>exit=resolve),stop:async()=>{stopped++}}
  },2)
  exit()
  await startedAgain
  let completed=false
  const close=api.stop().then(()=>completed=true)
  await sleep(5)
  assert.equal(completed,false)
  release()
  await Promise.all([close,api.stop()])
  assert.equal(stopped,1)
  assert.equal(attempts,2)
  assert.equal(await api.handler.ready(),false)
})
