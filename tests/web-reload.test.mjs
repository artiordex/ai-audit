import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createWebOrigin, webManifest } from '../scripts/web-origin.mjs'
import { checkRelease } from '../scripts/check-release.mjs'

const html=label=>`<!doctype html><head><meta content="connect-src 'none'"></head><body>${label}</body>`
const asset=id=>'/assets/section-'+id.padEnd(8,'0')+'.js'

async function project(t) {
  const root=await mkdtemp(join(tmpdir(),'kguard-reload-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'assets'))
  const replace=(name,value)=>writeFile(join(root,name),value)
  const install=manifest=>replace('.web-manifest.json',JSON.stringify(manifest))
  async function build(label,id=label,catalog,ledger) {
    const path='/support/'+label+'/'
    await mkdir(join(root,path),{recursive:true})
    await replace('index.html',html(label))
    await replace(path+'index.html',html('support '+label))
    for(const file of ['404.html','logo.svg','licenses.txt','robots.txt'])await replace(file,'public '+label)
    await replace(asset(id),'export default "'+label+'"')
    const manifest=await webManifest(root,['/',path],[asset(id)],catalog,ledger)
    await install(manifest)
    return manifest
  }
  return {root,replace,install,build}
}

test('a replacement with new valid bytes cannot rewrite an edition already used by an open tab',async t=>{
  const {root,build}=await project(t)
  const row=['sample',1,'A'.repeat(43),'2026-12-25']
  const catalog='K'.repeat(43)
  const release=await build('first','first',catalog,[row])
  const {server,get}=await serve(t,root)
  for(const ledger of [[],[['sample',1,'B'.repeat(43),'2026-12-26']],undefined]){
    await build('second','second',catalog,ledger)
    await assert.rejects(server.reloadWeb(),/판본 이력/)
    assert.equal((await get('/')).release,release.release)
    assert.equal((await get(asset('second'))).status,404)
  }
  const updated=await build('second','second',catalog,[row,['sample',2,'B'.repeat(43),'2026-12-26']])
  assert.ok(await server.reloadWeb())
  assert.equal((await get('/')).release,updated.release)
})

async function serve(t,root,memberHandler,assetClock) {
  const server=await createWebOrigin({root,memberHandler,assetClock})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const base='http://127.0.0.1:'+server.address().port
  async function get(path){
    const reply=await fetch(base+path,{redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(5000)})
    return {status:reply.status,body:await reply.text(),release:reply.headers.get('x-kguard-release')}
  }
  return {server,get,port:server.address().port}
}

test('rapid releases keep assets for six minutes each without retaining stale routes or extending old deadlines',async t=>{
  const {root,build}=await project(t)
  let now=0
  const first=await build('one')
  const {get,server}=await serve(t,root,undefined,()=>now)
  const initial=await get('/')
  assert.deepEqual(initial,{status:200,body:html('one'),release:first.release})
  assert.equal((await get('/support/one')).status,308)
  const second=await build('two')
  assert.deepEqual(await get('/'),initial)
  assert.equal((await get('/support/two/')).status,404)
  const switched=server.reloadWeb()
  assert.equal(switched,server.reloadWeb())
  assert.equal(await switched,true)
  assert.equal(await server.reloadWeb(),false)
  assert.deepEqual(await get('/'),{status:200,body:html('two'),release:second.release})
  assert.equal((await get('/support/two/')).body,html('support two'))
  assert.equal((await get('/support/one/')).status,404)
  assert.equal((await get('/support/one')).status,404)
  assert.equal((await get(asset('one'))).body,'export default "one"')
  assert.equal((await get(asset('two'))).body,'export default "two"')
  assert.equal((await get('/.web-manifest.json')).status,404)
  assert.equal((await get('/reload')).status,404)
  now=120_000
  await build('three')
  assert.equal(await server.reloadWeb(),true)
  now=359_999
  assert.equal((await get(asset('one'))).status,200)
  assert.equal((await get(asset('two'))).status,200)
  assert.equal((await get('/support/two/')).status,404)
  now=360_000
  assert.equal((await get(asset('one'))).status,404)
  assert.equal((await get(asset('two'))).status,200)
  now=480_000
  assert.equal((await get(asset('two'))).status,404)
  assert.equal((await get(asset('three'))).status,200)
})

test('a partial copy, an unverified legacy candidate and reuse of an immutable name fail without affecting traffic',async t=>{
  const {root,build,install,replace}=await project(t)
  await build('one')
  const {server,get}=await serve(t,root)
  const initial=await get('/')
  for(const path of ['index.html','support/two/index.html',asset('two'),'404.html','licenses.txt']){
    await build('two')
    await replace(path,'mixed content')
    await assert.rejects(createWebOrigin({root}),/does not match/)
    await assert.rejects(server.reloadWeb(),/does not match/)
    assert.deepEqual(await get('/'),initial)
    assert.equal((await get(asset('two'))).status,404)
  }
  const {release,...candidate}=await build('two')
  await install({...candidate,version:1})
  await assert.rejects(server.reloadWeb(),/verified build/)
  await build('two','one')
  await assert.rejects(server.reloadWeb(),/Immutable asset/)
  assert.deepEqual(await get('/'),initial)
  await build('two')
  await server.reloadWeb()
  await build('three','one')
  await assert.rejects(server.reloadWeb(),/Immutable asset/)
  assert.equal((await get('/')).release,release)
  assert.equal((await get(asset('one'))).body,'export default "one"')
})

test('a pending member check and the stale page agree on their catalog after an atomic cutover',async t=>{
  const {root,build}=await project(t)
  const old='A'.repeat(43),current='B'.repeat(43)
  const started=Promise.withResolvers(),resume=Promise.withResolvers()
  const handler=async(req,res)=>{
    if(req.url==='/member/check'){
      started.resolve()
      await resume.promise
    }
    res.writeHead(204,{'Cache-Control':'private, no-store'}).end()
  }
  await build('one','one',old,[])
  const {server,port}=await serve(t,root,handler)
  const base='http://127.0.0.1:'+port
  const catalog=response=>response.headers.get('x-kguard-catalog')
  const html=await fetch(base+'/')
  assert.equal(catalog(html),old)
  assert.ok((await html.text()).includes('<meta name="kguard-catalog" content="'+old+'">'))
  const check=fetch(base+'/member/check',{signal:AbortSignal.timeout(5000)})
  try{
    await started.promise
    await build('two','two',current,[])
    await server.reloadWeb()
    assert.equal(catalog(await fetch(base+'/',{method:'HEAD'})),current)
    const latest=await fetch(base+'/support/two/')
    assert.ok((await latest.text()).includes('<meta name="kguard-catalog" content="'+current+'">'))
    for(const path of ['session','desk'])assert.equal(catalog(await fetch(base+'/member/'+path)),current)
    assert.equal(catalog(await fetch(base+'/member/login')),null)
  }finally{resume.resolve()}
  assert.equal(catalog(await check),old)
})

test('a member request already in progress completes once while the public snapshot changes',async t=>{
  const {root,build}=await project(t)
  const started=Promise.withResolvers()
  const resume=Promise.withResolvers()
  let calls=0
  const memberHandler=async(_req,res)=>{
    ++calls
    started.resolve()
    await resume.promise
    res.writeHead(204,{'Cache-Control':'private, no-store'})
    res.end()
  }
  memberHandler.social='demo kakao'
  await build('one')
  const {server,get}=await serve(t,root,memberHandler)
  const inFlight=get('/member/check')
  try {
    await started.promise
    const second=await build('two')
    await server.reloadWeb()
    const next=await get('/')
    assert.equal(next.release,second.release)
    assert.match(next.body,/kguard-members/)
    assert.match(next.body,/demo kakao/)
    assert.equal((await get('/healthz')).status,200)
  } finally {
    resume.resolve()
  }
  assert.deepEqual(await inFlight,{status:204,body:'',release:null})
  assert.equal(calls,1)
})

test('preflight catches old content, a running release behind disk and files changed after verification',async t=>{
  const {root,build,replace}=await project(t)
  let version='a'.repeat(43)
  let release=await build('one','one',version)
  const handler=async(_req,res)=>{
    res.writeHead(401,{'Cache-Control':'private, no-store'})
    res.end('{}')
  }
  handler.ready=()=>true
  const {server,port}=await serve(t,root,handler)
  let verified=0,requests=0,invalid=false
  const catalog=async()=>({version,paths:release.pages,verify:async()=>{verified++}})
  const request=(url,options)=>{
    requests++
    if(new URL(url).origin!=='http://127.0.0.1:'+port||options.credentials!=='omit'||
      options.redirect!=='error'||!['HEAD','GET'].includes(options.method??'GET')||
      Object.keys(options.headers??{}).some(name=>/cookie|authorization/i.test(name)))invalid=true
    return fetch(url,options)
  }
  const check=()=>checkRelease({root,port,catalog,request})
  const result=await check()
  assert.equal(result.ok,true)
  assert.deepEqual(result.resources,{passed:6,total:6})
  assert.equal(verified,1)
  assert.ok(!JSON.stringify(result).includes(release.release))
  const missingCatalog=await checkRelease({root,port,catalog,request:async(url,options)=>{
    const response=await request(url,options)
    if(options.method!=='HEAD'||new URL(url).pathname!=='/')return response
    const fields=new Headers(response.headers)
    fields.delete('x-kguard-catalog')
    return new Response(null,{headers:fields,status:response.status})
  }})
  assert.equal(missingCatalog.ok,false)
  assert.deepEqual(missingCatalog.resources,{passed:5,total:6})
  version='b'.repeat(43)
  assert.equal((await check()).ok,false)
  release=await build('two','two',version)
  assert.equal((await check()).ok,false)
  await server.reloadWeb()
  assert.equal((await check()).ok,true)
  await replace('index.html','content changed')
  assert.equal((await check()).ok,false)
  assert.equal(invalid,false)
  const count=requests
  await assert.rejects(checkRelease({root,port:port+'/path',catalog,request}))
  assert.equal(requests,count)
  const failed=await checkRelease({root,port,catalog,request:async()=>{throw Error('private diagnostic')}})
  assert.equal(failed.ok,false)
  assert.ok(!JSON.stringify(failed).includes('diagnostic'))
})
