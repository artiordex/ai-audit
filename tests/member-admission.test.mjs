import assert from 'node:assert/strict'
import { EventEmitter,once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { memberAdmission,memberQueue } from '../scripts/member-admission.mjs'
import { gateway } from '../scripts/web-members.mjs'

test('a member queue hands off in order and releases each slot exactly once',async()=>{
  const q=memberQueue({limit:1,waiting:2,bytes:128})
  const response=new EventEmitter()
  const first=q.enter(response)
  const second=q.enter(response,64)
  assert.equal(q.enter(response,65),undefined)
  const third=q.enter(response,64)
  assert.equal(q.enter(response),undefined)
  assert.equal(q.stats().waiting,2)
  first()
  first()
  const release=await second
  assert.equal(q.stats().waiting,1)
  assert.equal(q.stats().queuedBytes,64)
  release()
  ;(await third)()
  const stats=q.stats()
  assert.equal(stats.active,0)
  assert.equal(stats.admitted,3)
  assert.equal(stats.rejected,2)
  assert.equal(stats.peakActive,1)
  assert.equal(stats.peakBytes,128)
  assert.equal(response.listenerCount('close'),0)
})

test('disconnect, queue timeout and replica retirement never release old work to a new account service',async()=>{
  const q=memberQueue({limit:1,waiting:3,bytes:30,waitMs:20})
  const active=q.enter(new EventEmitter())
  const client=new EventEmitter()
  const abandoned=q.enter(client,10)
  const waiting=q.enter(new EventEmitter(),10)
  client.emit('close')
  assert.equal(await abandoned,undefined)
  assert.equal(await waiting,undefined)
  const stale=q.enter(client,10)
  q.close()
  assert.equal(await stale,undefined)
  active()
  assert.equal(q.enter(client),undefined)
  const stats=q.stats()
  assert.equal(stats.active+stats.waiting+stats.queuedBytes,0)
  assert.equal(stats.expired,1)
  assert.equal(stats.cancelled,1)
  assert.equal(stats.admitted,1)
  assert.equal(stats.rejected,2)
  assert.equal(client.listenerCount('close'),0)
})

test('a full write queue reserves independent capacity for session checks',async()=>{
  const admission=memberAdmission()
  const writes=Array.from({length:16},()=>admission.enter(new EventEmitter(),true,512*1024))
  const queued=Array.from({length:16},()=>admission.enter(new EventEmitter(),true,512*1024))
  assert.equal(admission.enter(new EventEmitter(),true,1),undefined)
  const check=admission.enter(new EventEmitter(),false,0)
  assert.equal(admission.stats().reads.active,1)
  check()
  admission.close()
  for(const release of writes)release()
  assert.ok((await Promise.all(queued)).every(release=>release===undefined))
  assert.equal(admission.stats().writes.queuedBytes,0)
})

test('a saturated loopback API returns a bounded, uncached retry response and keeps public pages available',async()=>{
  let upstreamCalls=0
  const upstream=createServer((_,res)=>{upstreamCalls++;res.writeHead(204);res.end()})
  upstream.listen(0,'127.0.0.1')
  await once(upstream,'listening')
  const admission=memberQueue({limit:1,waiting:1,waitMs:40})
  const hold=admission.enter(new EventEmitter())
  const handle=gateway(upstream.address().port,'synthetic',null,{enter:res=>admission.enter(res)})
  const web=createServer((req,res)=>{
    if(req.url==='/')return res.end('public')
    handle(req,res).catch(()=>res.destroy())
  })
  try{
    web.listen(0,'127.0.0.1')
    await once(web,'listening')
    const origin='http://127.0.0.1:'+web.address().port
    const check=()=>fetch(origin+'/member/check',{headers:{'X-Kguard-Request':'1'},signal:AbortSignal.timeout(2000)})
    const pending=check()
    const home=await fetch(origin+'/',{signal:AbortSignal.timeout(2000)})
    assert.equal(await home.text(),'public')
    const res=await pending
    assert.equal(res.status,503)
    assert.equal(res.headers.get('retry-after'),'3')
    assert.match(res.headers.get('cache-control'),/no-store/)
    assert.deepEqual(await res.json(),{})
    assert.equal(upstreamCalls,0)
    hold()
    assert.equal((await check()).status,204)
    assert.equal(upstreamCalls,1)
    assert.equal(admission.stats().active,0)
  } finally {
    hold()
    admission.close()
    web.close()
    upstream.close()
    web.closeAllConnections()
    upstream.closeAllConnections()
  }
})
