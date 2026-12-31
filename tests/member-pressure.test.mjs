import { strict as assert } from 'node:assert'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { observeLoop, observeResponses, publicHop } from './member-pressure.mjs'

test('public hop timings separate a missing upstream reply from a client abort',()=>{
  const monitor=publicHop()
  function task(){
    const upstream=new EventEmitter(),response=new EventEmitter()
    monitor.track(upstream,response)
    return {upstream,response}
  }
  const old=task()
  monitor.reset()
  old.response.emit('close')
  const first=task(),second=task()
  first.upstream.emit('socket')
  first.upstream.emit('response')
  first.response.writableFinished=true
  first.response.emit('close')
  second.upstream.emit('socket')
  second.response.emit('close')
  const {socketMaxMs,headersMaxMs,finishMaxMs,...counts}=monitor.stats()
  assert.deepEqual(counts,{requests:2,assigned:2,headers:1,completed:1,aborted:1})
  assert.ok(socketMaxMs>=0&&headersMaxMs>=0&&finishMaxMs>=headersMaxMs)
})

test('response stats count completed responses once and discard warm-up and aborted work separately',()=>{
  const server=new EventEmitter()
  const monitor=observeResponses(server)
  function issue(statusCode,writableFinished=true){
    const response=Object.assign(new EventEmitter(),{statusCode,writableFinished})
    const request=new Proxy({},{get:()=>assert.fail('metrics must not inspect request data')})
    server.emit('request',request,response)
    return ()=>response.emit('close')
  }
  const warm=issue(400)
  monitor.reset()
  warm()
  const done=issue(204)
  done()
  done()
  const saved=monitor.stats()
  issue(503)()
  issue(500,false)()
  const {peakMs,...counts}=monitor.stats()
  assert.ok(peakMs>=0)
  assert.deepEqual(counts,{count:3,atLeast1s:0,failures:1,aborted:1})
  assert.equal(saved.count,1)
  monitor.close()
  assert.equal(server.listenerCount('request'),0)
})

test('a new measurement excludes the generator preparation interval',()=>{
  const monitor=observeLoop()
  try{
    monitor.reset()
    const {busyPercent,...snapshot}=monitor.stats()
    assert.ok(busyPercent>=0&&busyPercent<=100)
    assert.deepEqual(snapshot,{samples:0,peakMs:0,p99Ms:null})
  }finally{monitor.close()}
})
