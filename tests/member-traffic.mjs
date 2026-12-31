import { randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { writeFile, mkdir } from 'node:fs/promises'
import { initialDesk } from '../src/deskBackup.ts'
import { extractRecord } from '../src/memberRecord.ts'

// Called only by the isolated two-replica PostgreSQL fixture. Sessions are issued through sign-up.
export async function measureMemberTraffic(base,replica) {
  const gateways=[base,replica]
  assert.ok(gateways.every(url=>/^http:\/\/127\.0\.0\.1:\d+$/.test(url))&&base!==replica)
  const members=[]
  async function call(target,action,body,cookie){
    const response=await fetch(target+'/member/'+action,{
      method:action==='session'?'GET':action==='desk'?'PUT':'POST',
      headers:{Origin:target,'X-Kguard-Request':'1',...(cookie?{Cookie:cookie}:{}),
        ...(body?{'content-type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(5000),
    })
    if(response.status!==200||!response.headers.get('cache-control')?.includes('no-store'))throw new Error('Unexpected member response')
    const data=await response.json()
    const issued=response.headers.getSetCookie().find(v=>v.startsWith('kg_session='))?.split(';')[0]
    return {data,issued}
  }
  for(let i=0;i<20;i++){
    const username='perf_'+randomBytes(8).toString('hex')
    const company=['early','growth','team'][i%3]
    const {data,issued}=await call(gateways[i%2],'register',{
      username,company,password:randomBytes(16).toString('hex'),
    })
    assert.ok(issued && data.username===username && data.revision===0)
    const record=extractRecord(initialDesk(),company)
    record.saved=[company+':seoul-ir',company+':gangwon-ir']
    record.applications[company+':seoul-ir:1']={stage:'awarded',next:'2027-02-14',due:{agreement:'2027-01-21',spending:'2027-02-01'}}
    const {data:initial}=await call(gateways[(i+1)%2],'desk',{workspaceId:data.workspaceId,revision:0,record},issued)
    assert.ok(initial.revision===1)
    members.push({username,company,workspaceId:data.workspaceId,cookie:issued,revision:1,record})
  }
  const total=10_000
  const seconds=30
  const times={read:[],write:[]}
  let errors=0
  let peak=0
  let active=0
  const pending=new Set()
  const start=performance.now()
  async function operation(i,planned){
    const cycle=Math.floor(i/members.length)
    const m=members[i%members.length]
    const write=i%members.length===cycle%members.length
    const target=gateways[(cycle+(i%members.length)+Math.floor(cycle/20))%2]
    const before=m.revision
    const key=m.company+':seoul-ir:1:100'
    const record={...m.record,steps:before%2?[key]:[],
      readAlerts:before%2?['agreement:seoul-ir:1:2027-01-21:week']:[]}
    const result=await call(target,write?'desk':'session',write?{workspaceId:m.workspaceId,revision:before,record}:undefined,m.cookie)
    const row=result.data
    if(row.username!==m.username||row.company!==m.company||row.workspaceId!==m.workspaceId||
       row.revision!==(write?before+1:before)||row.record.steps.length!==(write?record:m.record).steps.length||
       (row.record.readAlerts??[]).join(',')!==((write?record:m.record).readAlerts??[]).join(','))
      throw new Error('Unexpected member revision or workspace')
    if(write){m.revision++;m.record=record}
    times[write?'write':'read'].push(performance.now()-planned)
  }
  for(let i=0;i<total;i+=5){
    const planned=start+i*seconds*1000/total
    const delay=planned-performance.now()
    if(delay>0)await sleep(delay)
    if(active>95||errors>5)throw new Error('회원 시험 처리 지연 또는 오류 한도 초과')
    for(let j=i;j<i+5;j++){
      active++
      peak=Math.max(peak,active)
      const m=members[j%members.length]
      const task=(m.last??Promise.resolve()).then(()=>operation(j,planned))
        .catch(()=>{errors++}).finally(()=>{active--;pending.delete(task)})
      m.last=task
      pending.add(task)
    }
  }
  await Promise.all(pending)
  const duration=(performance.now()-start)/1000
  const p95=values=>Number(values.sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1].toFixed(2))
  const result={
    measuredAt:new Date().toISOString(),sessions:members.length,replicas:gateways.length,requests:total,
    durationSeconds:Number(duration.toFixed(2)),rps:Number((total/duration).toFixed(2)),peakInFlight:peak,
    reads:times.read.length,writes:times.write.length,errors,
    scheduledReadP95Ms:p95(times.read),scheduledWriteP95Ms:p95(times.write),
  }
  console.log('PostgreSQL 16 · 로그인 후 합성 조회와 저장',result)
  assert.equal(errors,0)
  assert.equal(result.reads,9500)
  assert.equal(result.writes,500)
  for(const member of members){
    for(const gateway of gateways){
      const {data}=await call(gateway,'session',undefined,member.cookie)
      assert.ok(data.revision===26&&data.workspaceId===member.workspaceId)
      assert.deepEqual(data.record.readAlerts,member.record.readAlerts)
    }
  }
  await mkdir('.local/web-proof',{recursive:true})
  await writeFile('.local/web-proof/member-traffic.json',JSON.stringify(result,null,2)+'\n')
}
