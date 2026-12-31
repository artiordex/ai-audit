// A separate event loop checks that public pages remain available while
// the member client is busy dispatching requests. Never accept a URL or
// follow redirects. Only fixture-owned, already listening loopback ports.
import { loopbackAgent, loopbackRequest } from './member-test-transport.mjs'
import { performance } from 'node:perf_hooks'
import { isMainThread, parentPort, workerData, Worker } from 'node:worker_threads'
import { pageCache } from '../scripts/web-policy.mjs'

const routes=['/','/support/','/benefits/','/support/seoul-ir/','/laws/','/mentor/','/sources/','/search/?source=bizinfo','/company/']

function run({ports,interval,ca,webRelease}){
  const agent=loopbackAgent({keepAlive:true,maxSockets:12,maxFreeSockets:2},ca)
  const pending=new Set(),latencies=[],tags=new Map()
  const perOrigin=ports.map(()=>0)
  const failures={timeout:0,transport:0,response:0}
  const skippedBy={timer:0,capacity:0}
  const stages={dispatchMaxMs:0,socketMaxMs:0,connectedMaxMs:0,headersMaxMs:0,reused:0}
  let timer,previousRelease,errors=0,missed=0,peak=0,cycles=0
  function visit(port,index,path,scheduled){
    function sample(key){
      stages[key]=Math.max(stages[key],Math.round(performance.now()-scheduled))
    }
    sample('dispatchMaxMs')
    const signal=AbortSignal.timeout(4000)
    const result=new Promise(resolve=>{
      const interrupted=()=>resolve(signal.aborted?'timeout':'transport')
      const req=loopbackRequest({port,path,agent,headers:{'Accept-Encoding':'br'},
        signal},response=>{
        sample('headersMaxMs')
        let bytes=0
        const headers=response.headers
        const release=headers['x-kguard-release']
        const tag=headers.etag
        response.on('data',chunk=>{
          bytes+=chunk.length
          if(bytes>512*1024)response.destroy()
        })
        response.once('error',interrupted)
        response.once('close',()=>{if(!response.complete)interrupted()})
        response.once('end',()=>{
          if(response.statusCode!==200||!response.complete||bytes===0||bytes!==Number(headers['content-length'])||
             !headers['content-type']?.startsWith('text/html')||headers['cache-control']!==pageCache||
             headers['set-cookie']||!release||webRelease&&release!==webRelease||previousRelease&&release!==previousRelease||
             !tag||tags.has(path)&&tag!==tags.get(path))return resolve('response')
          previousRelease=release
          tags.set(path,tag)
          resolve('ok')
        })
      })
      req.once('socket',socket=>{
        sample('socketMaxMs')
        if(req.reusedSocket)stages.reused++
        else if(socket.connecting)socket.once(ca?'secureConnect':'connect',()=>sample('connectedMaxMs'))
      })
      req.once('error',interrupted)
      req.end()
    })
    const task=result.then(outcome=>{
      if(outcome==='ok'){
        perOrigin[index]++
        latencies.push(Math.max(0,Math.round(performance.now()-scheduled)))
      }else {errors++;failures[outcome]++}
    },()=>{errors++;failures.transport++}).finally(()=>pending.delete(task))
    pending.add(task)
    peak=Math.max(peak,pending.size)
  }
  let scheduled=performance.now()
  function poll(){
    const skipped=Math.max(0,Math.floor((performance.now()-scheduled)/interval))
    missed+=skipped*ports.length
    skippedBy.timer+=skipped*ports.length
    scheduled+=skipped*interval
    if(pending.size>=12*ports.length){missed+=ports.length;skippedBy.capacity+=ports.length}
    else ports.forEach((port,index)=>visit(port,index,routes[(cycles+index)%routes.length],scheduled))
    cycles++
    scheduled+=interval
    timer=setTimeout(poll,Math.max(0,scheduled-performance.now()))
  }
  parentPort.once('message',async()=>{
    clearTimeout(timer)
    await Promise.all(pending)
    agent.destroy()
    latencies.sort((a,b)=>a-b)
    const pct=p=>latencies[Math.ceil(p*latencies.length)-1]??null
    parentPort.postMessage({intervalMs:interval,cycles,served:latencies.length,perOrigin,errors,missed,peak,
      failures,skippedBy,stages,
      ...(webRelease&&webRelease===previousRelease&&!errors&&!missed?{webRelease}:{}),
      routes:tags.size,p95:pct(.95),p99:pct(.99),max:latencies.at(-1)??null})
    parentPort.close()
  })
  poll()
  parentPort.postMessage('ready')
}

if(!isMainThread)run(workerData)

export async function startPublicProbe(servers,burst=false,ca,webRelease){
  if(webRelease!==undefined&&(typeof webRelease!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(webRelease)))throw Error('웹 빌드 버전 확인이 필요합니다.')
  const ports=servers.map(server=>{
    const address=server.address()
    if(!server.listening||address?.address!=='127.0.0.1'||!Number.isInteger(address.port)||
       address.port<1||address.port>65535)throw Error('격리된 웹 시험 서버가 필요합니다.')
    return address.port
  })
  if(!ports.length||ports.length>4||new Set(ports).size!==ports.length)throw Error('시험 서버 수를 확인하세요.')
  const worker=new Worker(new URL(import.meta.url),{workerData:{ports,interval:burst?100:500,ca,webRelease},env:{}})
  const ready=Promise.withResolvers()
  let summary
  const done=new Promise(resolve=>{
    worker.on('message',data=>{
      if(data==='ready')ready.resolve(true)
      else summary=data
    })
    worker.once('error',()=>{summary=undefined})
    worker.once('exit',code=>{ready.resolve(false);resolve(code===0?summary:undefined)})
  })
  if(!await ready.promise)throw Error('공개 페이지 동시 점검을 시작하지 못했습니다.')
  let stopped=false
  return ()=>{
    if(!stopped)worker.postMessage('stop')
    stopped=true
    return done
  }
}
