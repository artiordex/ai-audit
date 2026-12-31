// Opt-in only. The PostgreSQL fixture owns all loopback servers and the
// disposable database. Neither host names nor account details are arguments.
import {loopbackAgent,loopbackOrigin,loopbackRequest} from './member-test-transport.mjs'
import {randomBytes} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'
import {performance} from 'node:perf_hooks'
import {setTimeout as wait} from 'node:timers/promises'
import {isDeepStrictEqual} from 'node:util'
import {initialDesk} from '../src/deskBackup.ts'
import {extractRecord} from '../src/memberRecord.ts'
import {startPublicProbe} from './member-public-probe.mjs'
import {observeLoop} from './member-pressure.mjs'
import {readWebManifest} from '../scripts/web-origin.mjs'
import {validRotations} from '../scripts/check-capacity.mjs'

class Failure extends Error {}
function check(ok,message){if(!ok)throw new Failure(message)}
const report=(stage,fields={})=>console.log(JSON.stringify({at:new Date().toISOString(),stage,...fields}))
const elapsed=started=>Math.round(performance.now()-started)
const rss=()=>Math.round(process.memoryUsage.rss()/1048576)
const connectionsPerWave=10_000
const requestLimit=100
const backlogLimitMs=2000
const companies=['early','growth','team']
const pct=(values,p)=>values.length?values[Math.ceil(values.length*p)-1]:null

// Counts by scheduled millisecond let us compute percentiles for the whole
// test without retaining individual request samples across all 120 waves.
function histogram(){
  const buckets=new Map()
  let count=0
  function quantile(p){
    let remaining=Math.ceil(count*p)
    for(const [ms,n] of [...buckets.entries()].sort(([a],[b])=>a-b)){
      remaining-=n
      if(remaining<=0)return ms
    }
    return null
  }
  return {
    add(ms){count++;buckets.set(ms,(buckets.get(ms)??0)+1)},
    result(){return {count,p50:quantile(.50),p95:quantile(.95),p99:quantile(.99),max:quantile(1)}},
  }
}

function sampleRecord(company,index,revision){
  const record=extractRecord(initialDesk(),company)
  const key=company+':seoul-ir:1'
  const review=company+':policy:finance-plan:1:0'
  record.saved=[company+':seoul-ir',company+':law:법령:282791']
  record.profile.preferences={audience:'startup',interests:['funds','compliance']}
  record.steps=revision%2?[key+':0']:[key+':0',key+':100']
  record.applications={[key]:{stage:'awarded',next:'2027-02-14',
    due:{agreement:'2027-01-21',spending:'2027-02-01'},
    documents:{form:'ready',plan:revision%2?'missing':'ready'}}}
  record.impactReviews={[review]:{stage:revision%2?'reviewing':'recorded',
    due:'2027-01-11',followup:'scope',next:'2027-01-12'}}
  record.readAlerts=index%2?['review-due:'+review+':2027-01-11:tomorrow']:[]
  return record
}

function send(port,action,agent,cookie,body,trace){
  const origin=loopbackOrigin(port,agent)
  const payload=body?Buffer.from(JSON.stringify(body)):null
  return new Promise((resolve,reject)=>{
    const failed=error=>reject(new Failure(['EADDRNOTAVAIL','EMFILE','ECONNRESET','ETIMEDOUT'].includes(error?.code)
      ?'loopback-'+error.code:'loopback-transport'))
    const req=loopbackRequest({port,path:'/member/'+action,agent,
      method:action==='session'||action==='check'?'GET':action==='desk'?'PUT':'POST',
      headers:{Origin:origin,'X-Kguard-Request':'1',...(cookie?{Cookie:cookie}:{}),
        ...(payload?{'Content-Type':'application/json','Content-Length':payload.length}:{})},
    },response=>{
      trace?.received()
      const chunks=[]
      let length=0
      response.on('data',chunk=>{
        length+=chunk.length
        if(length>16384)response.destroy()
        else chunks.push(chunk)
      })
      response.once('error',failed)
      response.once('end',()=>{
        try{
          check(response.statusCode===(action==='check'?204:200),'status-'+response.statusCode)
          check(response.headers['cache-control']?.includes('no-store'),'cache-policy')
          const cookies=response.headers['set-cookie']??[]
          if(agent.protocol==='https:')check(cookies.every(s=>/; Secure(?:;|$)/i.test(s)&&!s.includes('Domain=')),'secure-session')
          const session=cookies.find(s=>s.startsWith('kg_session='))?.split(';')[0]
          check(action==='register'?/^kg_session=[a-f0-9]{64}$/.test(session):!session,'unexpected-session')
          if(action==='check')check(length===0,'check-response')
          resolve({data:action==='check'?null:JSON.parse(Buffer.concat(chunks).toString('utf8')),session,reused:req.reusedSocket})
        }catch(error){reject(error instanceof Failure?error:new Failure('response-format'))}
      })
    })
    if(trace)req.once('finish',trace.sent)
    req.setTimeout(trace?15000:8000,()=>req.destroy())
    req.once('error',failed)
    req.end(payload)
  })
}

function verify(data,member,revision,expected){
  check(data.username===member.username&&data.company===member.company&&data.workspaceId===member.workspaceId,
    'workspace-mismatch')
  check(data.revision===revision&&isDeepStrictEqual(data.record,expected),'revision-or-record-mismatch')
}

async function register(ports,shared,index){
  const username='load_'+randomBytes(9).toString('hex')
  const company=companies[index%companies.length]
  const {data,session}=await send(ports[index%ports.length],'register',shared,null,
    {username,company,password:randomBytes(20).toString('hex')})
  check(/^[a-f0-9]{32}$/.test(data.workspaceId),'workspace-format')
  const member={username,company,workspaceId:data.workspaceId,session,index,revision:1,
    record:sampleRecord(company,index,1)}
  verify(data,member,0,null)
  const saved=await send(ports[(index+1)%ports.length],'desk',shared,session,
    {workspaceId:member.workspaceId,revision:0,record:member.record})
  verify(saved.data,member,1,member.record)
  return member
}

async function wave(ports,members,round,duration,{shared,createClient},readOnly,latency,signal,burst=false,replace){
  const cross=round===-1
  const heartbeat=burst&&round===2
  const started=performance.now()
  const pending=new Set()
  const times={read:[],write:[]}
  let dispatched=0,answered=0,unansweredPeak=0,dispatchMs=0
  const trace=burst?{
    sent(){
      dispatched++
      dispatchMs=elapsed(started)
      unansweredPeak=Math.max(unansweredPeak,dispatched-answered)
    },
    received(){answered++},
  }:undefined
  let reused=0,peak=0,pauses=0,lateMs=0,failure
  let switching,rotation,before=0,after=0
  async function handle(member,planned){
    const {index,company,workspaceId,revision,session}=member
    // Wave 3 distributes writes across replicas, wave 4 sends all writes
    // through the same replica. The read-only rehearsal reuses 100 identities.
    const save=!readOnly&&round>0&&(!burst||round>2)&&
      (index+round+(burst&&round===3?Math.floor(index/20):0))%20===0
    const record=save?sampleRecord(company,index,revision+1):member.record
    const port=ports[(index+(cross?1:0))%ports.length]
    if(save&&replace){
      check(index%ports.length===replace.slot,'rotation-not-writer')
      if(rotation?.ok)after++
    }
    if(round===0)member.agent=createClient()
    const result=await send(port,save?'desk':heartbeat?'check':'session',cross?shared:member.agent,session,
      save?{workspaceId,revision,record}:null,trace)
    if(result.reused)reused++
    if(!heartbeat)verify(result.data,member,revision+Number(save),record)
    if(save){
      if(replace&&!switching)before++
      member.revision++
      member.record=record
    }
    const type=save?'write':'read'
    const ms=Math.max(0,elapsed(planned))
    times[type].push(ms)
    if(round>0){
      latency[type].add(ms)
      latency.all.add(ms)
    }
  }
  // In burst mode the fixed set of already-warmed clients sends exactly
  // one wave at a time. No retry, new client or extended backlog is allowed.
  const batch=burst?members.length:members.length<1000?1:5
  const limit=burst?members.length:requestLimit
  for(let i=0;i<members.length;i+=batch){
    if(signal?.aborted){failure=new Failure('interrupted');break}
    const planned=started+i*duration/members.length
    const delay=planned-performance.now()
    if(delay>0)await wait(delay)
    // Stop issuing requests at the fixed in-flight limit. Scheduling delay is
    // included in every latency sample and a sustained backlog fails the run.
    while(pending.size+batch>limit&&!failure&&performance.now()-planned<=backlogLimitMs){
      pauses++
      await Promise.race(pending)
    }
    if(failure)break
    lateMs=Math.max(lateMs,elapsed(planned))
    if(pending.size+batch>limit||lateMs>backlogLimitMs){
      report('pressure',{round,issued:i,pending:pending.size,lateMs,pauses,rssMiB:rss()})
      failure=new Failure('backlog-limit')
      break
    }
    if(replace&&!switching&&i>=members.length/2){
      // Do not pause the load generator while the private upstream changes.
      switching=replace.server.rotate().then(result=>{rotation=result},()=>{rotation=null})
    }
    for(const member of members.slice(i,i+batch)){
      const work=handle(member,planned).catch(error=>{failure??=error}).finally(()=>pending.delete(work))
      pending.add(work)
    }
    peak=Math.max(peak,pending.size)
  }
  await Promise.all(pending)
  if(switching)await switching
  if(failure)throw failure
  if(replace)check(rotation?.ok&&rotation.trigger==='desk-write'&&rotation.pending>0&&
    before>0&&after>0&&before+after<times.write.length,'incomplete-rotation')
  const ms=elapsed(started)
  for(const values of Object.values(times))values.sort((a,b)=>a-b)
  const aggregate=[...times.read,...times.write].sort((a,b)=>a-b)
  const result={round,ms,reads:times.read.length,writes:times.write.length,peak,reused,pauses,lateMs,
    ...(burst?{heartbeat,dispatched,answered,dispatchMs,unansweredPeak}:{}),
    ...(replace?{rotation:{...rotation,slot:replace.slot,before,after}}:{}),
    rps:Math.round(1000*aggregate.length/ms),readP95:pct(times.read,.95),writeP95:pct(times.write,.95),
    p95:pct(aggregate,.95),p99:pct(aggregate,.99),max:aggregate.at(-1),nodeRssMiB:rss()}
  check(aggregate.length===members.length,'incomplete-wave')
  if(burst)check(dispatched===members.length&&answered===dispatched,'incomplete-dispatch')
  if(round>0)check(reused===members.length,'connection-changed')
  return result
}

export async function measureMemberCapacity(servers,{smoke=false,soak=false,rehearsal=false,burst=false,rolling=false,publicProbe=false,signal,ca,beforeWarmup}={}){
  check(servers.length===4&&servers.every(s=>s.listening&&s.address().address==='127.0.0.1'),'fixture-required')
  const ports=servers.map(server=>server.address().port)
  check(new Set(ports).size===ports.length&&ports.every(port=>port>0),'fixture-ports')
  const total=smoke?120:connectionsPerWave
  const accounts=rehearsal?100:total
  // Each of the four origins sees at most ~89 signups/minute under its normal
  // limit. The rehearsal measures only connection capacity with repeated reads.
  const interval=Math.ceil(680/ports.length)
  const rounds=rolling?6:burst?4:smoke||rehearsal?2:soak?120:6
  const shared=loopbackAgent({keepAlive:true,maxSockets:64,maxFreeSockets:8},ca)
  const pools={shared,createClient:()=>loopbackAgent({keepAlive:true,maxSockets:1,maxFreeSockets:1,timeout:62000},ca)}
  const transport=ca?'https':'http'
  const members=[]
  const results=[]
  const latency={read:histogram(),write:histogram(),all:histogram()}
  const started=performance.now()
  const generator=observeLoop()
  const label='member-capacity'+(ca?'-tls':'')+(smoke?'-smoke':rehearsal?'-rehearsal':soak?'-soak':'')+(burst?'-burst':rolling?'-rolling':'')
  const persist=async(suffix,payload)=>{
    await mkdir('.local/web-proof',{recursive:true})
    await writeFile('.local/web-proof/'+label+suffix+'.json',JSON.stringify(payload,null,2)+'\n',{mode:0o600})
  }
  let registeredMs,stopProbe,measuredPressure,measuredLoop
  try{
    // An abrupt process exit may never reach catch. Keep the latest attempt
    // distinct from a previous successful report in that case, too.
    const attempt=new Date().toISOString()
    await persist('-attempt',{attempt})
    const webRelease=publicProbe?(await readWebManifest('dist-web')).manifest.release:undefined
    if(publicProbe)check(Boolean(webRelease),'web-release')
    report('start',{total,accounts,replicas:ports.length,rounds,interval,rehearsal,burst,rolling,publicProbe,transport})
    for(let i=0;i<accounts;i++){
      check(!signal?.aborted,'interrupted')
      const before=performance.now()
      members.push(await register(ports,shared,i))
      if((i+1)%500===0)report('registered',{members:i+1,ms:elapsed(started)})
      await wait(Math.max(0,interval-elapsed(before)))
    }
    registeredMs=elapsed(started)
    for(const field of ['username','workspaceId','session']){
      check(new Set(members.map(m=>m[field])).size===accounts,'duplicate-identity')
    }
    report('distinct-sessions',{accounts,registeredMs})
    if(beforeWarmup)await beforeWarmup(signal)
    if(rehearsal){
      for(let index=accounts;index<total;index++)members.push({...members[index%accounts],index})
    }
    const duration=smoke?31000:30000
    // Spread initial TLS handshakes within the client's 62s idle window.
    // Warm-up is unmeasured. All measured waves still require socket reuse.
    const warmup=smoke?duration:ca?55000:45000
    for(let round=0;round<=rounds;round++){
      if(round===1){
        const started=await Promise.all(servers.map(server=>server.startMeasurement()))
        check(started.every(result=>result==='ready'),'origin-probe-start')
        generator.reset()
        if(publicProbe)stopProbe=await startPublicProbe(servers,burst,ca,webRelease)
      }
      // In each steady round, all writes land on slot (-round mod 4).
      // Rotate each writer once, bracketed by a full round before and after.
      const slot=(ports.length-round%ports.length)%ports.length
      const replace=rolling&&round>=2&&round<=5?{slot,server:servers[slot]}:undefined
      const result=await wave(ports,members,round,round===0?warmup:duration,pools,rehearsal,latency,signal,burst&&round>0,replace)
      // Count sockets in distinct client pools, one per account.
      const connections=members.filter(({agent})=>{
        const sockets=Object.values(agent.freeSockets).flat()
        return sockets.length===1&&!sockets[0].destroyed&&(!ca||sockets[0].encrypted&&sockets[0].authorized)
      }).length
      check(connections===total,'simultaneous-connection-count')
      results.push({...result,connections})
      report(round===0?'warm':'traffic',results.at(-1))
    }
    const publicPages=await stopProbe?.()
    const publicPagesOk=!publicProbe||Boolean(publicPages?.served>0&&publicPages.webRelease===webRelease&&publicPages.errors===0&&publicPages.missed===0&&
      publicPages.perOrigin.every(count=>count===publicPages.cycles))
    if(publicProbe)report('public-pages',{...publicPages,ok:publicPagesOk})
    // Keep the measurement boundary even if the later replica check or
    // public-page assertion fails. Verification adds 10,000 further reads.
    measuredPressure=await Promise.all(servers.map(server=>server.pressure()))
    measuredLoop=generator.stats()
    const pressure=measuredPressure,generatorLoop=measuredLoop
    const rotations=results.flatMap(row=>row.rotation?[row.rotation]:[])
    const allOrigins=[...pressure,...rotations.map(row=>row.retired)]
    check(allOrigins.every(server=>server&&[server.reads,server.writes].every(q=>
      q&&q.expired+q.cancelled+q.rejected+q.waiting+q.active===0)),'gateway-pressure')
    const peakPressure=Object.fromEntries(['reads','writes'].map(kind=>[kind,
      Object.fromEntries(['peakActive','peakWaiting','peakBytes','maxWaitMs'].map(metric=>[metric,
        Math.max(...allOrigins.map(server=>server[kind][metric]))]))]))
    report('gateway-peak',peakPressure)
    for(const member of members)member.agent.destroy()
    const verified=await wave(ports,members,-1,smoke?1500:30000,pools,true,latency,signal)
    report('verified-opposite-replica',verified)
    const measured=results.slice(1)
    const served=measured.reduce((n,r)=>n+r.reads+r.writes,0)
    if(rolling)check(validRotations(results,pressure,publicPages),'rotation-traffic')
    const scheduledMs=Object.fromEntries(Object.entries(latency).map(([name,bins])=>[name,bins.result()]))
    check(scheduledMs.all.count===served&&scheduledMs.read.count+scheduledMs.write.count===served,'incomplete-sample')
    const summary={attempt,completed:new Date().toISOString(),members:accounts,replicas:ports.length,transport,rehearsal,burst,registeredMs,rounds,served,scheduledMs,
      ...(rolling?{replaced:rotations.length,peakDrainMs:Math.max(...rotations.map(item=>item.drainMs))}:{}),
      ...(publicProbe?{publicPages,publicPagesOk}:{}),generatorLoop,peakPressure,...(burst?{minUnansweredPeak:Math.min(...measured.map(row=>row.unansweredPeak)),
        worstDispatchMs:Math.max(...measured.map(row=>row.dispatchMs)),checks:measured.find(row=>row.heartbeat).reads}:{}),
      writes:measured.reduce((n,r)=>n+r.writes,0),errors:0,verified:verified.reads,
      minConnections:Math.min(...measured.map(r=>r.connections)),
      rps:Math.round(1000*served/measured.reduce((n,r)=>n+r.ms,0)),
      worstWaveP95:Math.max(...measured.map(r=>r.p95)),worstWaveP99:Math.max(...measured.map(r=>r.p99)),
      durationMs:elapsed(started)}
    check(publicPagesOk,'public-pages')
    await persist('',{summary,waves:results,pressure,verified})
    report('complete',summary)
  }catch(error){
    const failure={at:new Date().toISOString(),transport,members:Math.min(accounts,members.length),
      completedRounds:Math.max(0,results.length-1),reason:error instanceof Failure?error.message:'fixture-error',
      generatorLoop:measuredLoop??generator.stats()}
    report('stopped',failure)
    // Never overwrite a successful result with a partial run. No account
    // identifiers, bodies, error stacks or request paths go into the report.
    const publicPages=await stopProbe?.()
    const pressure=measuredPressure??await Promise.all(servers.map(server=>server.pressure().catch(()=>null)))
    await persist('-failed',{failure,publicPages,pressure,waves:results}).catch(()=>report('failure-report-unavailable'))
    throw new Error('격리 회원 연결 시험 중단')
  }finally{
    generator.close()
    await stopProbe?.()
    for(const member of members)member.agent?.destroy()
    shared.destroy()
  }
}
