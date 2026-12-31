// Summarize local synthetic runs only. Never contact an origin or print file
// contents. A matching public build does not identify a backend deployment.
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readWebManifest } from './web-origin.mjs'

const profiles=[
  ['capacity','공개 HTML','public'],
  ['member-capacity-tls-burst','회원 HTTPS 집중','burst'],
  ['member-capacity-tls-soak','회원 HTTPS 1시간','soak'],
  ['member-capacity-tls-rolling','회원 HTTPS 저장 중 서버 교체','rolling'],
]
const count=10_000
const validMs=n=>Number.isFinite(n)&&n>=0
const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&
  new Date(value).toISOString()===value

function publicSummary(row){
  const b=row.burst
  if(row.transport!=='HTTP/1.1 over private Unix socket'||row.intervalSeconds!==30||
    ![row.sessions,row.openBefore,row.openAfter,row.reused,row.measuredRequests,row.success,
      b?.submitted,b?.received,b?.success,b?.openAfter].every(n=>n===count)||
    ![row.reconnected,row.failures,b.reconnected,b.failures].every(n=>n===0)||
    !validMs(row.scheduledP95Ms)||!validMs(b.releaseToP95Ms)||!Number.isFinite(row.rps)||
    row.rps<330||row.scheduledP95Ms>100||b.releaseToP95Ms>2000)return
  return {p95:row.scheduledP95Ms,burstP95:b.releaseToP95Ms}
}

// A rolling run must include writes on both sides of every switch, plus at
// least one write that remains assigned to the retiring origin at cutover.
export function validRotations(waves,pressure,pages){
  if(!Array.isArray(waves)||waves.length!==7||!Array.isArray(pressure)||pressure.length!==4||
    !Array.isArray(pages?.perOrigin)||pages.perOrigin.length!==4)return false
  const perReplica=waves.slice(1).reduce((n,w)=>n+w.reads+w.writes,0)/4
  return waves.every(({round,rotation:r,writes},index)=>{
    if(index!==round)return false
    if(round<2||round>5)return r===undefined
    if(!r||r.slot!==(4-round%4)%4||r.ok!==true||r.trigger!=='desk-write'||
      ![r.before,r.pending,r.after].every(n=>Number.isSafeInteger(n)&&n>0)||
      r.before+r.after>=writes||!validMs(r.readyMs)||!validMs(r.drainMs))return false
    const {origin,front}=pressure[r.slot]??{}
    const previous=r.retired?.origin
    return [previous,origin,front].every(item=>item?.count>0&&item.aborted===0&&item.failures===0)&&
      previous.count+origin.count===front.count&&front.count===perReplica+pages.perOrigin[r.slot]
  })
}

function memberSummary({summary:s,waves,verified,pressure},mode){
  const burst=mode==='burst',rolling=mode==='rolling'
  const rounds=burst?4:rolling?6:120
  const writes=burst?1000:rounds*500
  const p=s?.publicPages
  if(!s||s.transport!=='https'||s.burst!==burst||s.rehearsal!==false||
     s.replicas!==4||s.members!==count||s.minConnections!==count||s.rounds!==rounds||
     s.served!==rounds*count||s.writes!==writes||s.errors!==0||s.verified!==count||
     verified?.reads!==count||verified.writes!==0||s.scheduledMs?.all?.count!==s.served||
     s.scheduledMs?.read?.count!==s.served-writes||s.scheduledMs?.write?.count!==writes||
     !validMs(s.scheduledMs.all.p95)||!Array.isArray(waves)||waves.length!==rounds+1||
     !waves.every((w,i)=>{
       const saves=i===0||burst&&i<=2?0:500
       return w?.round===i&&w.connections===count&&w.writes===saves&&w.reads===count-saves&&
         (i===0||w.reused===count&&(burst?
           w.dispatched===count&&w.answered===count&&w.heartbeat===(i===2):
           validMs(w.ms)&&w.ms>=29_900&&validMs(w.lateMs)&&w.lateMs<=2000&&w.peak>0&&w.peak<=100))
     }))return
  const measured=waves.slice(1)
  const p95=measured.map(w=>w.p95)
  const all=s.scheduledMs.all
  if(!measured.every(w=>validMs(w.p95)&&validMs(w.p99)&&validMs(w.max)&&w.p95<=w.p99&&w.p99<=w.max)||
    all.p95<Math.min(...p95)||all.p95>Math.max(...p95)||s.worstWaveP95!==Math.max(...p95)||
    all.max!==Math.max(...measured.map(w=>w.max)))return
  if(burst&&(!measured.every(w=>w.peak===count&&w.unansweredPeak===count&&
      validMs(w.dispatchMs)&&validMs(w.ms)&&w.dispatchMs<=w.ms&&w.max<=w.ms)||
    s.minUnansweredPeak!==count||s.checks!==count||
    s.worstDispatchMs!==Math.max(...measured.map(w=>w.dispatchMs))))return
  if(s.publicPagesOk!==true||!p||p.errors!==0||p.missed!==0||p.routes!==9||
     !Number.isSafeInteger(p.cycles)||p.cycles<1||p.served!==4*p.cycles||
     p.intervalMs!==(burst?100:500)||!validMs(p.p95)||!Array.isArray(p.perOrigin)||
     p.perOrigin.length!==4||!p.perOrigin.every(n=>n===p.cycles))return
  // Each complete interval inside the measured waves needs a full sweep
  // across all four replicas. Allow for rounding of the stored wave times.
  const measuredMs=measured.reduce((ms,w)=>ms+w.ms,0)
  if(p.cycles<Math.floor((measuredMs-rounds*0.5)/p.intervalMs))return
  // Detailed reports account for each anonymous response both at the probe
  // and at the TLS front. A partial set of counters is never an older report.
  if('failures' in p||'skippedBy' in p||'stages' in p||Array.isArray(pressure)&&pressure.some(row=>row?.publicTraffic)){
    if(![p.failures?.timeout,p.failures?.response,p.failures?.transport,
      p.skippedBy?.timer,p.skippedBy?.capacity].every(n=>n===0)||
      ![p.stages?.dispatchMaxMs,p.stages?.socketMaxMs,p.stages?.connectedMaxMs,p.stages?.headersMaxMs].every(validMs)||
      !Number.isSafeInteger(p.stages.reused)||p.stages.reused<0||p.stages.reused>p.served||
      !Array.isArray(pressure)||pressure.length!==4||!pressure.every((row,i)=>{
        const stats=row?.publicTraffic
        const total=s.served/4+p.perOrigin[i]
        return stats?.aborted===0&&[stats.requests,stats.assigned,stats.headers,stats.completed].every(n=>n===p.perOrigin[i])&&
          [stats.socketMaxMs,stats.headersMaxMs,stats.finishMaxMs].every(validMs)&&
          row.front?.count===total&&row.front.aborted===0&&row.front.failures===0&&
          (rolling||row.origin?.count===total&&row.origin.aborted===0&&row.origin.failures===0)
      }))return
  }
  if(rolling&&(s.replaced!==4||!validRotations(waves,pressure,p)||
    s.peakDrainMs!==Math.max(...waves.slice(2,6).map(w=>w.rotation.drainMs))))return
  return {p95:all.p95,requests:s.served,writes,publicP95:p.p95,
    ...(rolling?{replaced:s.replaced,drain:s.peakDrainMs}:{}),
    ...(burst?{peak:s.minUnansweredPeak,dispatchMs:s.worstDispatchMs}:{})}
}

export function assessRun(mode,release,row,failed,latest){
  if(!profiles.some(profile=>profile[2]===mode))return {ok:false,reason:'측정 유형 확인 필요'}
  if(!row)return {ok:false,reason:failed?'중단 기록 확인 필요':latest?'최신 측정 미완료':'측정 필요'}
  const isPublic=mode==='public'
  const at=isPublic?row.measuredAt:row.summary?.completed
  if(!timestamp(at))return {ok:false,reason:'완료 시각 확인 필요'}
  if(failed!==undefined&&(!timestamp(failed?.failure?.at)||failed.failure.at>=at))
    return {ok:false,reason:'최근 중단 기록 확인 필요'}
  const web=isPublic?row.webRelease:row.summary?.publicPages?.webRelease
  if(!release||web!==release)return {ok:false,reason:'현재 웹 빌드로 재측정 필요'}
  const attempt=isPublic?row.attempt:row.summary?.attempt
  if(!timestamp(attempt)||attempt!==latest?.attempt||attempt>=at)
    return {ok:false,reason:'최신 측정 완료 여부 확인 필요'}
  const summary=isPublic?publicSummary(row):memberSummary(row,mode)
  return summary?{ok:true,at,...summary}:{ok:false,reason:'측정 조건 또는 결과 확인 필요'}
}

async function readReport(name){
  let file
  try{
    file=await open('.local/web-proof/'+name+'.json',constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    const info=await file.stat()
    if(!info.isFile()||info.size>1024*1024)throw Error('Invalid size')
    const result=JSON.parse(await file.readFile('utf8'))
    if(!result||typeof result!=='object'||Array.isArray(result))throw Error('Invalid report')
    return result
  }catch(error){
    if(error.code==='ENOENT')return
    throw error
  }finally{await file?.close()}
}

async function main(){
  if(process.argv.slice(2).some(value=>value!=='--rolling')){
    console.error('서버 교체 기록까지 확인하려면 --rolling을 사용하세요.')
    process.exitCode=1
    return
  }
  const {manifest:{release}}=await readWebManifest('dist-web')
  for(const [name,label,mode] of profiles){
    if(mode==='rolling'&&!process.argv.includes('--rolling'))continue
    try{
      const status=assessRun(mode,release,await readReport(name),await readReport(name+'-failed'),await readReport(name+'-attempt'))
      if(!status.ok){
        process.exitCode=1
        console.log(label,'·',status.reason)
        continue
      }
      console.log(label,'·',new Date(status.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),'KST',
        '· 예정 시각부터 완료까지 p95',status.p95+'ms',mode==='public'?'· 집중 p95 '+status.burstP95+'ms':
          '· '+status.requests+'건 중 저장 '+status.writes+'건 · 공개 페이지 p95 '+status.publicP95+'ms'+
          (mode==='burst'?' · 응답 헤더 대기 최대 '+status.peak+'건 · 요청 발행 최장 '+status.dispatchMs+'ms':'')+
          (mode==='rolling'?' · '+status.replaced+'대 교체 · 이전 응답 대기 최장 '+status.drain+'ms':''))
    }catch{
      process.exitCode=1
      console.log(label,'· 측정 기록 확인 필요')
    }
  }
  console.log('디스크의 공개 웹 빌드와 로컬 시험 기록만 대조합니다. 서버 코드와 운영 환경은 별도 확인이 필요합니다.')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main().catch(()=>{
  console.error('공개 웹 빌드를 확인할 수 없습니다.')
  process.exitCode=1
})
