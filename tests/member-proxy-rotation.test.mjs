import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {before,test} from 'node:test'
import {localCertificate,proxyTo,switchOnDeskWrite} from './member-https.mjs'
import {domain,loopback,loopbackAgent,loopbackRequest} from './member-test-transport.mjs'

let credentials
before(async()=>{credentials=await localCertificate()})

async function fixture(t,previous,replacement){
  const servers=[]
  const agent=loopbackAgent({keepAlive:true,maxSockets:5},credentials.cert)
  t.after(async()=>{
    agent.destroy()
    await Promise.all(servers.map(server=>new Promise(resolve=>{
      if(!server.listening)return resolve()
      server.close(resolve)
      server.closeAllConnections()
    })))
  })
  async function listen(server){
    servers.push(server)
    server.listen(0,loopback)
    await once(server,'listening')
    return server
  }
  function origin(handler){
    return listen(createServer((req,res)=>{
      if(req.headers.host!==loopback+':'+req.socket.localPort||req.headers['x-forwarded-host']!==domain||
        req.headers['x-forwarded-proto']!=='https')return res.writeHead(400).end()
      handler(req,res)
    }))
  }
  const old=await origin(previous)
  const next=await origin(replacement)
  const proxy=await listen(proxyTo(old.address().port,credentials,{rolling:true}))
  const port=proxy.address().port
  function send(path,signal=AbortSignal.timeout(5000),method='GET'){
    return new Promise(resolve=>{
      const interrupted=()=>resolve({status:0})
      const request=loopbackRequest({agent,port,path,method,signal},response=>{
        response.once('error',interrupted)
        response.once('end',()=>resolve({status:response.complete?response.statusCode:0,reused:request.reusedSocket}))
        response.resume()
      })
      request.once('error',interrupted)
      request.end()
    })
  }
  return {old,next,proxy,send,listen}
}

test('the TLS listener counts public hops separately across origin changes',{timeout:8000},async t=>{
  const reply=(_req,res)=>res.writeHead(204).end()
  const {proxy,next,send}=await fixture(t,reply,reply)
  await send('/member/check')
  await send('/sources/')
  await proxy.switchOrigin(next)
  await send('/search/?source=bizinfo')
  await send('/member/check')
  const {socketMaxMs,headersMaxMs,finishMaxMs,...counts}=proxy.publicTraffic.stats()
  assert.deepEqual(counts,{requests:2,assigned:2,headers:2,completed:2,aborted:0})
  assert.ok(socketMaxMs<=headersMaxMs&&headersMaxMs<=finishMaxMs)
  proxy.publicTraffic.reset()
  assert.equal(proxy.publicTraffic.stats().requests,0)
})

test('only the next desk write triggers rotation and it finishes on the previous server',{timeout:8000},async t=>{
  const held=Promise.withResolvers()
  const {proxy,next,send}=await fixture(t,(req,res)=>{
    if(req.method==='PUT'&&req.url==='/member/desk')held.resolve(res)
    else res.writeHead(201).end()
  },(_req,res)=>res.writeHead(204).end())
  const listeners=proxy.listenerCount('request')
  const wait=new AbortController()
  const cancelled=switchOnDeskWrite(proxy,next,wait.signal)
  wait.abort()
  await assert.rejects(cancelled,{name:'AbortError'})
  assert.equal(proxy.listenerCount('request'),listeners)
  const rotation=switchOnDeskWrite(proxy,next)
  assert.equal((await send('/member/desk')).status,201)
  assert.equal((await send('/other',undefined,'PUT')).status,201)
  assert.equal((await send('/')).status,201)
  const writing=send('/member/desk',undefined,'PUT')
  const previous=await held.promise
  assert.equal((await send('/')).status,204)
  previous.writeHead(200).end()
  assert.equal((await writing).status,200)
  assert.equal((await rotation).pending,1)
  assert.equal(proxy.listenerCount('request'),listeners)
})

test('new TLS requests switch immediately and only outstanding old responses hold the drain',{timeout:8000},async t=>{
  const member=Promise.withResolvers(),page=Promise.withResolvers(),slow=Promise.withResolvers()
  const {proxy,next,send}=await fixture(t,(req,res)=>{
    if(req.url==='/member/hold')member.resolve(res)
    else if(req.url==='/hold')page.resolve(res)
    else res.writeHead(201).end()
  },(req,res)=>{
    if(req.url==='/hold')slow.resolve(res)
    else res.writeHead(204).end()
  })
  const first=send('/member/hold'),second=send('/hold')
  const [firstResponse,secondResponse]=await Promise.all([member.promise,page.promise])
  assert.equal((await send('/ready')).status,201)
  let complete=false
  const switching=proxy.switchOrigin(next).then(result=>{complete=true;return result})
  const immediate=await send('/member/check')
  assert.equal(immediate.status,204)
  assert.ok(immediate.reused)
  await assert.rejects(proxy.switchOrigin(next),/한 번/)
  const later=send('/hold')
  const held=await slow.promise
  firstResponse.writeHead(200).end()
  assert.equal((await first).status,200)
  assert.equal(complete,false)
  secondResponse.writeHead(201).end()
  assert.equal((await second).status,201)
  const {pending,drainMs}=await switching
  assert.equal(pending,2)
  assert.ok(Number.isFinite(drainMs)&&drainMs>=0&&drainMs<8000)
  assert.equal(held.writableEnded,false)
  held.writeHead(204).end()
  assert.equal((await later).status,204)
  await assert.rejects(proxy.switchOrigin(next),/한 번/)
})

test('a client abort retires the old response without interrupting new requests',{timeout:8000},async t=>{
  const entered=Promise.withResolvers()
  const {proxy,next,send}=await fixture(t,(_,res)=>entered.resolve(res),(_,res)=>res.writeHead(204).end())
  const stop=new AbortController()
  const old=send('/member/hold',stop.signal)
  const closed=once(await entered.promise,'close')
  const switching=proxy.switchOrigin(next)
  stop.abort()
  assert.equal((await old).status,0)
  assert.equal((await switching).pending,1)
  await closed
  assert.equal((await send('/')).status,204)
})

test('rotation is opt-in, accepts only a different live loopback HTTP origin and is single-use',{timeout:8000},async t=>{
  const {proxy,old,next,send,listen}=await fixture(t,(_,res)=>res.writeHead(201).end(),(_,res)=>res.writeHead(204).end())
  const plain=await listen(proxyTo(old.address().port,credentials))
  assert.equal(plain.switchOrigin,undefined)
  const stopped=await listen(createServer())
  await new Promise(resolve=>stopped.close(resolve))
  for(const invalid of [old,proxy,plain,null,next.address().port,stopped,createServer(),{listening:true,address:()=>next.address()}])
    await assert.rejects(proxy.switchOrigin(invalid))
  const {port}=next.address()
  const wrongHost=t.mock.method(next,'address',()=>({address:'::1',port}))
  await assert.rejects(proxy.switchOrigin(next))
  wrongHost.mock.restore()
  assert.equal((await send('/')).status,201)
  assert.equal((await proxy.switchOrigin(next)).pending,0)
  assert.equal((await send('/')).status,204)
  await assert.rejects(proxy.switchOrigin(old),/한 번/)
  await new Promise(resolve=>proxy.close(resolve))
  await assert.rejects(proxy.switchOrigin(next))
})

test('a stalled origin fails the drain at eight seconds',{timeout:8000},async t=>{
  const entered=Promise.withResolvers()
  const {proxy,next,send}=await fixture(t,(_,res)=>entered.resolve(res),(_,res)=>res.writeHead(204).end())
  const old=send('/hold')
  const response=await entered.promise
  // Advance only the fixture timer after the loopback request has arrived.
  t.mock.timers.enable({apis:['setTimeout']})
  try{
    let failed=false
    const rejection=assert.rejects(proxy.switchOrigin(next),/시간 초과/).then(()=>{failed=true})
    t.mock.timers.tick(7999)
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(failed,false)
    t.mock.timers.tick(1)
    await rejection
  }finally{t.mock.timers.reset()}
  response.writeHead(200).end()
  assert.equal((await old).status,200)
  await assert.rejects(proxy.switchOrigin(next))
})
