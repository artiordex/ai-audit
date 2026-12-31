// A bounded origin benchmark. Only a private IPC listener created by this test can be addressed.
// One real HTTP/1.1 connection per synthetic session, no external host or URL option.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { Agent, get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { performance } from 'node:perf_hooks'
import { createWebOrigin, readWebManifest } from '../scripts/web-origin.mjs'

const sessions=10_000
const intervalSeconds=30
const steps=['/','/support/','/support/seoul-ir/','/benefits/','/laws/','/policy/','/mentor/','/saved/','/search/','/support/seoul-ir/?work=1',
  '/sources/','/search/?source=bizinfo','/company/']
const round=value=>Number(value.toFixed(2))
function percentile(samples,key,p){
  const sorted=samples.map(s=>s[key]).sort((a,b)=>a-b)
  return sorted.length?round(sorted[Math.ceil(sorted.length*p)-1]):null
}

async function serve() {
  const server=await createWebOrigin({root:process.env.KGUARD_TEST_ROOT})
  let accepted=0
  let requests=0
  server.on('connection',()=>accepted++)
  server.on('request',()=>requests++)
  process.on('disconnect',()=>{
    server.close()
    server.closeAllConnections()
  })
  process.on('message',message=>{
    if(message==='stats') {
      server.getConnections((error,open)=>{
        if(error)throw error
        process.send({accepted,open,requests,rssMiB:round(process.memoryUsage().rss/1048576)})
      })
    }
  })
  server.listen(join(process.cwd(),'origin.sock'),()=>process.send('ready'))
}

function readPage(socketPath,agent,path,release) {
  return new Promise((resolve,reject)=>{
    const start=performance.now()
    const request=get({socketPath,agent,path,headers:{'Accept-Encoding':'br, gzip'}},response=>{
      let size=0
      response.on('data',chunk=>{size+=chunk.length})
      response.once('error',reject)
      response.once('end',()=>{
        if(response.statusCode!==200||!response.complete||size===0||
          response.headers['x-kguard-release']!==release||
          !response.headers['content-type']?.startsWith('text/html')||
          response.headers['content-encoding']!=='br') {
          reject(new Error('HTML 응답 또는 압축 확인 실패'))
        } else resolve({time:performance.now()-start,size,reused:request.reusedSocket})
      })
    })
    request.setTimeout(5000,()=>request.destroy(new Error('응답 시간 초과')))
    request.once('error',reject)
  })
}

async function main() {
  // Keep the socket and the two file descriptor tables private to this run.
  if(process.platform==='win32')throw new Error('Unix 소켓이 있는 로컬 시험 환경이 필요합니다.')
  const attempt=new Date().toISOString()
  await mkdir('.local/web-proof',{recursive:true})
  await writeFile('.local/web-proof/capacity-attempt.json',JSON.stringify({attempt})+'\n',{mode:0o600})
  const {manifest:{release:webRelease}}=await readWebManifest('dist-web')
  if(!webRelease)throw new Error('현재 웹 빌드의 버전을 확인할 수 없습니다.')
  const temp=await mkdtemp(join(tmpdir(),'kguard-origin-'))
  const socketPath=join(temp,'origin.sock')
  const agents=[]
  const child=fork(new URL(import.meta.url),['--origin'],{
    cwd:temp,env:{KGUARD_TEST_ROOT:join(process.cwd(),'dist-web')},
    stdio:['ignore','inherit','inherit','ipc'],
  })
  const exited=once(child,'exit')
  const reply=()=>Promise.race([
    once(child,'message',{signal:AbortSignal.timeout(15000)}).then(([value])=>value),
    exited.then(()=>{throw new Error('시험 원본이 중지되었습니다.')}),
  ])
  async function stats(){
    const result=reply()
    child.send('stats')
    return await result
  }
  const close=()=>{if(child.connected)child.disconnect()}
  try {
    assert.equal(await reply(),'ready')
    // Establish persistent HTTP sessions gradually, capped at 50 in-flight warm-ups.
    for(let i=0;i<sessions;i+=50){
      const batch=Array.from({length:50},()=>new Agent({keepAlive:true,maxSockets:1,maxFreeSockets:1}))
      agents.push(...batch)
      await Promise.all(batch.map(agent=>readPage(socketPath,agent,'/',webRelease)))
      await sleep(45)
    }
    const before=await stats()
    assert.equal(before.open,sessions,'측정 전 동시 연결 수 부족')
    console.log('HTTP 연결',before.open,'개 유지 확인')
    const start=performance.now()
    const samples=[]
    let maxInFlight=0
    let inFlight=0
    let failures=0
    // A single spread-out navigation per open session, with scheduled latency including client lag.
    const pending=[]
    for(let i=0;i<sessions;i+=5){
      const scheduled=start+i*intervalSeconds*1000/sessions
      const delay=scheduled-performance.now()
      if(delay>0)await sleep(delay)
      if(inFlight>100)throw new Error('시험 동시 처리 한도 초과')
      for(let j=i;j<i+5;j++){
        const agent=agents[j]
        inFlight++
        maxInFlight=Math.max(maxInFlight,inFlight)
        pending.push(readPage(socketPath,agent,steps[j%steps.length],webRelease).then(r=>{
          samples.push({...r,elapsed:performance.now()-scheduled})
        },()=>{failures++}).finally(()=>{inFlight--}))
      }
    }
    await Promise.all(pending)
    const seconds=(performance.now()-start)/1000
    const after=await stats()
    // One fixed flash crowd on the same isolated listener. Report arrival spread
    // separately from completion time rather than claiming simultaneous arrivals.
    const release=performance.now()
    const surge=agents.map(agent=>readPage(socketPath,agent,'/support/seoul-ir/',webRelease)
      .then(result=>({...result,elapsed:performance.now()-release})))
    const dispatchMs=performance.now()-release
    const results=await Promise.allSettled(surge)
    const completedMs=performance.now()-release
    const successful=results.filter(r=>r.status==='fulfilled').map(r=>r.value)
    const end=await stats()
    const burst={
      submitted:surge.length,received:end.requests-after.requests,
      success:successful.length,failures:results.length-successful.length,
      dispatchMs:round(dispatchMs),completedMs:round(completedMs),
      releaseToP95Ms:percentile(successful,'elapsed',.95),
      openAfter:end.open,reconnected:end.accepted-after.accepted,
    }
    const goal={minRps:330,maxP95Ms:100,maxBurstP95Ms:2000,errors:0}
    const report={
      attempt,measuredAt:new Date().toISOString(),webRelease,transport:'HTTP/1.1 over private Unix socket',
      scope:'preconnected HTML navigation, Brotli, one origin, no TLS/CDN or browser assets',
      sessions,intervalSeconds,openBefore:before.open,openAfter:after.open,
      reconnected:after.accepted-before.accepted,reused:samples.filter(s=>s.reused).length,
      maxInFlight,warmupRequests:before.requests,measuredRequests:after.requests-before.requests,
      success:samples.length,failures,seconds:round(seconds),rps:round(samples.length/seconds),
      p50Ms:percentile(samples,'time',.50),p95Ms:percentile(samples,'time',.95),p99Ms:percentile(samples,'time',.99),
      scheduledP95Ms:percentile(samples,'elapsed',.95),htmlBytes:samples.reduce((sum,s)=>sum+s.size,0),
      burst,endOriginRssMiB:end.rssMiB,goal,
    }
    console.log(JSON.stringify(report,null,2))
    assert.equal(report.measuredRequests,sessions)
    assert.equal(report.success,sessions)
    assert.equal(report.failures,goal.errors)
    assert.equal(report.openAfter,sessions)
    assert.equal(report.reconnected,0)
    assert.equal(report.reused,sessions)
    assert.ok(report.rps>=goal.minRps && report.scheduledP95Ms<=goal.maxP95Ms,'원본 응답 목표 미달')
    assert.equal(burst.received,sessions)
    assert.equal(burst.success,sessions)
    assert.equal(burst.openAfter,sessions)
    assert.equal(burst.reconnected,0)
    assert.ok(burst.releaseToP95Ms<=goal.maxBurstP95Ms,'일시 집중 요청 목표 미달')
    await writeFile('.local/web-proof/capacity.json',JSON.stringify(report,null,2)+'\n')
  } finally {
    for(const agent of agents)agent.destroy()
    close()
    await exited
    await rm(temp,{recursive:true,force:true})
  }
}

if(process.argv[2]==='--origin' && process.send) await serve()
else await main().catch(async error=>{
  const failure={at:new Date().toISOString()}
  await mkdir('.local/web-proof',{recursive:true})
  await writeFile('.local/web-proof/capacity-failed.json',JSON.stringify({failure})+'\n',{mode:0o600})
  throw error
})
