import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { lstat,mkdir,mkdtemp,rename,rm,writeFile } from 'node:fs/promises'
import { Agent,get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { stageWeb } from '../scripts/stage-web.mjs'
import { createWebOrigin,webManifest } from '../scripts/web-origin.mjs'

const shared='/assets/shared-Test1234.js'
const asset=label=>'/assets/edition-'+label.padEnd(8,'0')+'.js'
const pages=['/','/support/synthetic/']
const document=(label,path)=>Buffer.from(`<!doctype html><head><meta content="connect-src 'none'"></head><body>`+
  `<h1>${label} ${path}</h1><p>${'합성 공개 조회 시험 문장입니다. '.repeat(30)}</p>`+
  `<script type="module" src="${shared}"></script><script type="module" src="${asset(label)}"></script></body>`)
const script=label=>Buffer.from('export default "'+label+'"')
const etag=body=>'"'+createHash('sha256').update(body).digest('base64url')+'"'
const firstRow=['synthetic-release',1,'A'.repeat(43),'2026-12-26']

async function publish(project,label,ledger,move){
  let manifest
  await stageWeb(async directory=>{
    await mkdir(join(directory,'assets'))
    await mkdir(join(directory,'support','synthetic'),{recursive:true})
    for(const path of pages)await writeFile(join(directory,path.slice(1)+'index.html'),document(label,path))
    await writeFile(join(directory,shared.slice(1)),script('common'))
    await writeFile(join(directory,asset(label).slice(1)),script(label))
    for(const path of ['robots.txt','licenses.txt','logo.svg','404.html','_headers'])await writeFile(join(directory,path),'synthetic '+label)
    manifest=await webManifest(directory,pages,[shared,asset(label)],label[0].repeat(43),ledger)
    await writeFile(join(directory,'.web-manifest.json'),JSON.stringify(manifest))
  },{project,move})
  return manifest
}

function read(port,agent,path,headers={'Accept-Encoding':'br'}){
  return new Promise((resolve,reject)=>{
    const request=get({hostname:'127.0.0.1',port,agent,path,headers},response=>{
      const chunks=[]
      response.on('data',chunk=>chunks.push(chunk))
      response.once('error',reject)
      response.once('end',()=>resolve({status:response.statusCode,complete:response.complete,headers:response.headers,
        body:Buffer.concat(chunks),reused:request.reusedSocket}))
    })
    request.setTimeout(5000,()=>request.destroy(Error('합성 조회 시간 초과')))
    request.once('error',reject)
  })
}

test('persistent public requests stay coherent through a staging directory gap and a live release swap',async()=>{
  const project=await mkdtemp(join(tmpdir(),'kguard-live-reload-'))
  const output=join(project,'dist-web')
  const agents=Array.from({length:32},()=>new Agent({keepAlive:true,maxSockets:1,maxFreeSockets:1}))
  const gap=Promise.withResolvers(),proceed=Promise.withResolvers()
  let server,staging,switching
  try{
    const first=await publish(project,'first',[firstRow])
    const releases=new Map([['first',first.release]])
    server=await createWebOrigin({root:output})
    let accepted=0
    server.on('connection',()=>accepted++)
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const port=server.address().port
    const last=new Map()
    const connections=()=>new Promise((resolve,reject)=>server.getConnections((error,count)=>error?reject(error):resolve(count)))

    function verifyPage(reply,path,allowed,agent,warm=false){
      assert.equal(reply.status,200)
      assert.ok(reply.complete&&reply.headers['content-encoding']==='br')
      assert.ok(reply.headers['etag']===etag(reply.body))
      const label=allowed.find(value=>reply.headers['x-kguard-release']===releases.get(value))
      assert.ok(label)
      assert.ok(brotliDecompressSync(reply.body).equals(document(label,path)))
      assert.ok(last.get(agent)!=='second'||label==='second')
      if(!warm)assert.ok(reply.reused)
      last.set(agent,label)
      return {label,tag:reply.headers['etag']}
    }

    async function wave(allowed,warm=false){
      const responses=await Promise.all(agents.map((agent,i)=>read(port,agent,pages[i%pages.length])))
      return responses.map((response,i)=>verifyPage(response,pages[i%pages.length],allowed,agents[i],warm))
    }

    const initial=await wave(['first'],true)
    const initialTag=initial[0].tag
    assert.equal(await connections(),agents.length)
    assert.equal(accepted,agents.length)
    const commonBefore=await read(port,agents[0],shared,{'Accept-Encoding':'identity'})
    const oldBefore=await read(port,agents[0],asset('first'),{'Accept-Encoding':'identity'})
    assert.ok([commonBefore,oldBefore].every(item=>item.reused&&item.status===200&&item.complete&&item.headers.etag===etag(item.body)))
    assert.ok(commonBefore.body.equals(script('common'))&&oldBefore.body.equals(script('first')))

    // Pause immediately after moving the old directory out of the way. The
    // running process must serve complete in-memory snapshots even if an early
    // reload is requested before the candidate is at the public disk path.
    staging=publish(project,'second',[firstRow,['synthetic-release',2,'B'.repeat(43),'2026-12-27']],async(source,target)=>{
      await rename(source,target)
      if(source===output){gap.resolve();await proceed.promise}
    })
    await Promise.race([gap.promise,staging.then(()=>{throw Error('교체 구간 재현 실패')})])
    await assert.rejects(lstat(output),{code:'ENOENT'})
    await wave(['first'])
    await assert.rejects(server.reloadWeb())
    await wave(['first'])
    proceed.resolve()
    const second=await staging
    releases.set('second',second.release)
    await wave(['first'])

    // Requests begin while the new snapshot is being read and verified. Every
    // response must be one intact release, and no connection can go backward
    // once it has observed the new release.
    let finished=false
    switching=server.reloadWeb().finally(()=>{finished=true})
    switching.catch(()=>{})
    let transitionRequests=0
    do{
      transitionRequests+=agents.length
      await wave(['first','second'])
    }while(!finished&&transitionRequests<agents.length*8)
    assert.equal(await switching,true)
    assert.ok(transitionRequests>=agents.length)
    await wave(['second'])
    assert.equal(await server.reloadWeb(),false)

    // An old HTML page may fetch its own content-addressed assets after the
    // swap. The shared cache key remains intact and a stale HTML validator
    // must fetch the newly published page instead of returning 304.
    const oldAfter=await read(port,agents[0],asset('first'),{'Accept-Encoding':'identity'})
    const sharedAfter=await read(port,agents[0],shared,{'Accept-Encoding':'identity'})
    const newAfter=await read(port,agents[0],asset('second'),{'Accept-Encoding':'identity'})
    assert.ok([oldAfter,sharedAfter,newAfter].every(item=>item.reused&&item.status===200&&item.complete&&
      item.headers.etag===etag(item.body)&&item.headers['x-kguard-release']===second.release))
    assert.ok(oldAfter.body.equals(oldBefore.body)&&oldAfter.headers.etag===oldBefore.headers.etag)
    assert.ok(sharedAfter.body.equals(commonBefore.body)&&sharedAfter.headers.etag===commonBefore.headers.etag)
    assert.ok(newAfter.body.equals(script('second')))
    const updated=await read(port,agents[0],'/',{'Accept-Encoding':'br','If-None-Match':initialTag})
    const {tag}=verifyPage(updated,'/',['second'],agents[0])
    assert.ok(tag!==initialTag)
    const unchanged=await read(port,agents[0],'/',{'Accept-Encoding':'br','If-None-Match':tag})
    assert.ok(unchanged.reused&&unchanged.status===304&&unchanged.body.length===0&&unchanged.headers['x-kguard-release']===second.release)
    assert.equal(await connections(),agents.length)
    assert.equal(accepted,agents.length)
  }finally{
    proceed.resolve()
    if(staging)await staging.catch(()=>{})
    if(switching)await switching.catch(()=>{})
    for(const agent of agents)agent.destroy()
    if(server?.listening)await new Promise(resolve=>server.close(resolve))
    await rm(project,{recursive:true,force:true})
  }
})
