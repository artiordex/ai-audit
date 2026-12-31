import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assessRun as inspect} from '../scripts/check-capacity.mjs'

const web='a'.repeat(43)
const at='2026-12-27T00:01:00.000Z'
const attempt='2026-12-27T00:00:30.000Z'
const assessRun=(mode,release,row,failed)=>inspect(mode,release,row,failed,{attempt})
function guest(){
  return {attempt,webRelease:web,measuredAt:at,transport:'HTTP/1.1 over private Unix socket',
    intervalSeconds:30,sessions:10000,openBefore:10000,openAfter:10000,reused:10000,
    measuredRequests:10000,success:10000,failures:0,reconnected:0,scheduledP95Ms:10,rps:333,
    burst:{submitted:10000,received:10000,success:10000,failures:0,reconnected:0,
      openAfter:10000,releaseToP95Ms:1550}}
}
function members(burst,rolling=false){
  const rounds=burst?4:rolling?6:120,served=rounds*10000,writes=burst?1000:500*rounds
  const cycles=burst?64:rounds*60
  const waves=Array.from({length:rounds+1},(_,round)=>{
    const count=round===0||burst&&round<=2?0:500
    return {round,connections:10000,reads:10000-count,writes:count,reused:10000,
      dispatched:10000,answered:10000,heartbeat:burst&&round===2,peak:burst?10000:10,ms:burst?1600:30000,lateMs:2,
      p95:123,p99:133,max:180,unansweredPeak:10000,dispatchMs:52}
  })
  return {summary:{attempt,completed:at,transport:'https',burst,rehearsal:false,members:10000,replicas:4,
    minConnections:10000,rounds,served,writes,errors:0,verified:10000,publicPagesOk:true,
    publicPages:{webRelease:web,errors:0,missed:0,routes:9,intervalMs:burst?100:500,p95:20,
      cycles,served:cycles*4,perOrigin:[cycles,cycles,cycles,cycles]},
    minUnansweredPeak:10000,worstDispatchMs:52,worstWaveP95:123,checks:10000,
    scheduledMs:{all:{count:served,p95:123,max:180},read:{count:served-writes},write:{count:writes}}},
    waves,verified:{reads:10000,writes:0}}
}

test('local capacity reports must postdate every known interruption and match the measured public build',()=>{
  const run=guest()
  assert.equal(assessRun('public',web,run).ok,true)
  assert.equal(inspect('public',web,run).ok,false)
  assert.equal(inspect('public',web,run,undefined,{attempt:'2026-12-27T00:02:00.000Z'}).ok,false)
  assert.equal(assessRun('public',web,run,{failure:{at:'2026-12-27T00:00:00.000Z'}}).ok,true)
  for(const failure of [{},{failure:{at}},{failure:{at:'2026-12-27T00:02:00.000Z'}},null]){
    assert.equal(assessRun('public',web,run,failure).ok,false)
  }
  assert.equal(assessRun('public',web).ok,false)
  assert.equal(assessRun('public','other',run).ok,false)
  assert.equal(assessRun('public',web,{...run,reused:9999}).ok,false)
  assert.equal(assessRun('public',web,{...run,scheduledP95Ms:101}).ok,false)
  run.burst.releaseToP95Ms=2001
  assert.equal(assessRun('public',web,run).ok,false)
})

test('public probes cover the measured time even when every reported count agrees',()=>{
  for(const mode of ['burst','soak']){
    const run=members(mode==='burst')
    const pages=run.summary.publicPages
    assert.ok(assessRun(mode,web,run).ok)
    pages.cycles=9
    pages.perOrigin.fill(9)
    pages.served=36
    assert.equal(assessRun(mode,web,run).ok,false)
  }
})

test('public probes agree with each TLS front and exclude subsequent verification reads',()=>{
  const run=members(true)
  const pages=run.summary.publicPages
  pages.failures={timeout:0,transport:0,response:0}
  pages.skippedBy={timer:0,capacity:0}
  pages.stages={dispatchMaxMs:1,socketMaxMs:1,connectedMaxMs:2,headersMaxMs:10,reused:200}
  const totals=()=>({count:10000+pages.cycles,failures:0,aborted:0})
  run.pressure=pages.perOrigin.map(n=>({origin:totals(),front:totals(),
    publicTraffic:{requests:n,assigned:n,headers:n,completed:n,aborted:0,socketMaxMs:1,headersMaxMs:2,finishMaxMs:3}}))
  assert.equal(assessRun('burst',web,run).ok,true)
  for(const change of [
    r=>r.summary.publicPages.failures.timeout++,r=>r.summary.publicPages.skippedBy.capacity++,
    r=>delete r.summary.publicPages.stages,r=>r.pressure[0].publicTraffic.headers--,
    r=>r.pressure[2].origin.count+=2500,r=>r.pressure[1].front.aborted++,
    r=>delete r.pressure[0].publicTraffic,r=>r.pressure[3].publicTraffic.aborted++,
  ]){
    const row=structuredClone(run)
    change(row)
    assert.equal(assessRun('burst',web,row).ok,false)
  }
})

test('planned replacements must overlap a write at each writer and account for all responses',()=>{
  const run=members(false,true)
  const counts=count=>({count,failures:0,aborted:0})
  run.summary.replaced=4
  run.summary.peakDrainMs=5
  run.pressure=[]
  for(const [i,slot] of [2,1,0,3].entries()){
    const front=run.summary.served/4+run.summary.publicPages.cycles
    run.waves[i+2].rotation={ok:true,trigger:'desk-write',slot,pending:1,before:250,after:247,
      readyMs:70,drainMs:i+2,retired:{origin:counts(4500)}}
    run.pressure[slot]={front:counts(front),origin:counts(front-4500)}
  }
  assert.equal(assessRun('rolling',web,run).ok,true)
  for(const change of [
    r=>r.summary.replaced--,r=>r.waves[2].rotation.pending=0,r=>r.waves[2].rotation.before=0,
    r=>r.waves[3].rotation.after=250,r=>r.waves[3].rotation.trigger=undefined,
    r=>r.waves[4].rotation.slot=2,r=>r.waves[4].rotation.retired.origin.aborted++,
    r=>r.pressure[3].origin.count--,r=>r.pressure[1].front.failures++,r=>r.summary.peakDrainMs--,
  ]){
    const copy=structuredClone(run)
    change(copy)
    assert.equal(assessRun('rolling',web,copy).ok,false)
  }
})

test('TLS capacity checks distinguish real session counts, independent public probes, complete rounds and replica reads',()=>{
  for(const mode of ['burst','soak']){
    const burst=mode==='burst'
    const sample=members(burst)
    assert.equal(assessRun(mode,web,sample).ok,true)
    assert.equal(inspect(mode,web,sample,undefined,{attempt:at}).ok,false)
    assert.equal(assessRun(mode,web,members(!burst)).ok,false)
    assert.equal(assessRun(mode,'other',sample).ok,false)
    for(const change of [
      r=>r.summary.rehearsal=true,r=>r.summary.transport='http',r=>r.summary.members=100,
      r=>r.summary.publicPages.missed++,r=>r.summary.publicPages.perOrigin.pop(),r=>r.summary.publicPages.routes=6,
      r=>r.summary.publicPages=undefined,r=>r.summary.errors++,r=>r.verified.reads--,
      r=>r.waves.pop(),r=>r.waves[2].connections--,r=>r.waves[3].writes--,
      r=>r.waves[2].reused--,r=>r.waves[1][burst?'answered':'ms']=8,
      r=>r.summary.scheduledMs.read.count--,
      r=>r.summary.scheduledMs.all.p95=999999,
      ...(burst?[r=>r.waves[2].unansweredPeak=0,r=>r.summary.minUnansweredPeak=0,
        r=>r.waves[3].dispatchMs=999999,r=>r.summary.worstDispatchMs=4]:[]),
    ]){
      const row=structuredClone(sample)
      change(row)
      assert.equal(assessRun(mode,web,row).ok,false)
    }
  }
})
