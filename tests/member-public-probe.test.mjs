import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { pageCache } from '../scripts/web-policy.mjs'
import { startPublicProbe } from './member-public-probe.mjs'

test('the anonymous probe checks every loopback origin without sending cookies or requesting member endpoints',async t=>{
  const responses=Promise.withResolvers()
  const routes=new Set()
  const webRelease='a'.repeat(43)
  let visits=0,unexpected=0
  const servers=await Promise.all([0,1].map(async()=>{
    const server=createServer((req,res)=>{
      if(req.headers.cookie||req.headers.authorization||req.headers['x-kguard-request']||
         req.method!=='GET'||req.url.startsWith('/member/'))unexpected++
      const page='<p>synthetic</p>'
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':pageCache,'Content-Length':page.length,
        ETag:'"synthetic"','X-Kguard-Release':webRelease})
      res.end(page)
      routes.add(req.url)
      if(++visits>=18)responses.resolve()
    })
    t.after(()=>server.close())
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    return server
  }))
  const stop=await startPublicProbe(servers,true,undefined,webRelease)
  t.after(stop)
  await Promise.race([responses.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('probe timeout')),3500).unref())])
  const result=await stop()
  assert.equal(await stop(),result)
  assert.equal(result.served,visits)
  assert.equal(result.webRelease,webRelease)
  assert.deepEqual(result.perOrigin,[result.cycles,result.cycles])
  assert.equal(result.errors+unexpected,0)
  assert.deepEqual(result.failures,{timeout:0,transport:0,response:0})
  assert.equal(result.skippedBy.timer+result.skippedBy.capacity,result.missed)
  assert.ok(result.stages.reused>0)
  assert.ok(result.stages.headersMaxMs>=result.stages.socketMaxMs)
  assert.equal(result.intervalMs,100)
  assert.equal(result.routes,9)
  for(const route of ['/sources/','/search/?source=bizinfo','/company/'])assert.ok(routes.has(route))
  assert.ok(result.max>=result.p99&&result.p99>=result.p95)
  const wrong=await startPublicProbe(servers,true,undefined,'b'.repeat(43))
  const mismatch=await wrong()
  assert.equal(mismatch.served,0)
  assert.ok(mismatch.errors>0)
  assert.equal(mismatch.failures.response,mismatch.errors)
  assert.equal(mismatch.webRelease,undefined)
})

test('a public page that never responds still fails at the original deadline',{timeout:8500},async t=>{
  const received=Promise.withResolvers()
  const server=createServer(()=>received.resolve())
  t.after(()=>{server.closeAllConnections();server.close()})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const stop=await startPublicProbe([server])
  t.after(stop)
  await received.promise
  const result=await stop()
  assert.equal(result.served,0)
  assert.ok(result.errors>0)
  assert.equal(result.failures.timeout,result.errors)
  assert.equal(result.failures.transport+result.failures.response,0)
  assert.equal(result.webRelease,undefined)
})

test('the public probe counts early disconnects without storing any request details',async t=>{
  const server=createServer((_req,res)=>res.destroy())
  t.after(()=>server.close())
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const stop=await startPublicProbe([server])
  const result=await stop()
  assert.ok(result.errors>0)
  assert.equal(result.failures.transport,result.errors)
  assert.doesNotMatch(JSON.stringify(result),/127\.0\.0\.1|ECONN|https?:|stack|\/support/)
})

test('public inspection rejects a private cookie without persisting it',async t=>{
  const server=createServer((req,res)=>{
    res.writeHead(200,{'Content-Type':'text/html','Content-Length':2,'Cache-Control':pageCache,'Set-Cookie':'synthetic=value',
      ETag:'"test"','X-Kguard-Release':'fixed'})
    res.end('ok')
  })
  t.after(()=>server.close())
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const stop=await startPublicProbe([server])
  const result=await stop()
  assert.equal(result.served,0)
  assert.ok(result.errors>=1)
  assert.doesNotMatch(JSON.stringify(result),/synthetic|fixed|cookie|127\.0\.0\.1/i)
})

test('the same public release must be served by every replica',async t=>{
  const servers=await Promise.all(['first','second'].map(async release=>{
    const server=createServer((req,res)=>{
      res.writeHead(200,{'Content-Type':'text/html','Content-Length':2,'Cache-Control':pageCache,
        ETag:'"same"','X-Kguard-Release':release})
      res.end('ok')
    })
    t.after(()=>server.close())
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    return server
  }))
  const stop=await startPublicProbe(servers)
  const result=await stop()
  assert.equal(result.served,result.cycles)
  assert.equal(result.errors,result.cycles)
})

test('anonymous load inspection rejects unavailable, repeated or non-loopback fixtures before starting',async()=>{
  const local={listening:true,address:()=>({address:'127.0.0.1',port:4000})}
  for(const servers of [[],[{...local,listening:false}],[local,local],
    [{...local,address:()=>({address:'192.0.2.1',port:4000})}],
    [{...local,address:()=>({address:'127.0.0.1',port:70000})}]]){
    await assert.rejects(startPublicProbe(servers))
  }
})
