// Each test origin and the load generator have separate Node event loops.
// Neither the address nor the database can be supplied on a command line.
import { once } from 'node:events'
import { performance } from 'node:perf_hooks'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { launchMembers } from '../scripts/web-members.mjs'
import { checkMembers } from '../scripts/check-members.mjs'
import { proxyTo, switchOnDeskWrite, testHttpsOrigin } from './member-https.mjs'
import { observeLoop, observeResponses } from './member-pressure.mjs'

function localPort(server){
  const address=server?.address()
  if(!server?.listening||!address||address.address!=='127.0.0.1'||
    !Number.isInteger(address.port)||address.port<1||address.port>65535)
    throw Error('Loopback origin required')
  return address.port
}

async function releaseAt(port){
  const response=await fetch('http://127.0.0.1:'+port+'/',{
    method:'HEAD',redirect:'error',credentials:'omit',cache:'no-store',
    signal:AbortSignal.timeout(3000),
  })
  const release=response.headers.get('x-kguard-release')
  await response.body?.cancel()
  return response.status===200&&/^[A-Za-z0-9_-]{43}$/.test(release??'')?release:undefined
}

async function readyAt(port){
  const rows=await checkMembers(port,fetch,testHttpsOrigin)
  if(rows.some(row=>!row.ok))throw Error('Readiness failed')
  return releaseAt(port)
}

async function closeServer(server){
  if(!server)return
  await new Promise((resolve,reject)=>{
    try{
      server.close(error=>error?.code==='ERR_SERVER_NOT_RUNNING'?resolve():error?reject(error):resolve())
      server.closeAllConnections?.()
    }catch(error){
      if(error?.code==='ERR_SERVER_NOT_RUNNING')resolve()
      else reject(error)
    }
  })
}

// The fixed TLS front owns no account database or credentials. It receives
// only the already bound origin's loopback port and a disposable certificate.
async function listenFront({originPort,tls}){
  const proxy=proxyTo(originPort,{key:Buffer.from(tls.key),cert:Buffer.from(tls.cert)})
  const loop=observeLoop(),front=observeResponses(proxy)
  try{
    const started=once(proxy,'listening')
    proxy.listen(0,'127.0.0.1')
    await started
    await new Promise(resolve=>{
      parentPort.on('message',action=>{
        if(action==='start'){
          loop.reset()
          front.reset()
          proxy.publicTraffic.reset()
          parentPort.postMessage('ready')
        }else if(action==='pressure'){
          parentPort.postMessage({frontLoop:loop.stats(),front:front.stats(),publicTraffic:proxy.publicTraffic.stats()})
        }else if(action==='stop')resolve()
      })
      parentPort.postMessage({originPort,port:localPort(proxy)})
    })
  }finally{
    front.close()
    loop.close()
    await closeServer(proxy)
  }
}

async function listen({database,tls,rolling=false,behindTls=false}) {
  const url=new URL(database)
  if(url.protocol!=='postgres:'||url.hostname!=='127.0.0.1'||url.pathname!=='/kguard_accounts_test'||!url.port||url.search||url.hash){
    throw Error('A private PostgreSQL fixture is required')
  }
  if(rolling&&!tls)throw Error('Rolling replacement requires the test TLS proxy')
  let server,proxy,origin,front,loop,currentRelease
  const managed=new Set()
  const cancel=new AbortController()
  let stopping=false,rotationStarted=false,rotationPromise
  let resolveStopped
  const stopped=new Promise(resolve=>{resolveStopped=resolve})

  function interrupt(){
    cancel.abort()
    try{proxy?.closeAllConnections?.()}catch{}
    for(const item of managed){try{item.closeAllConnections?.()}catch{}}
  }
  function stop(){
    if(stopping)return
    stopping=true
    interrupt()
    if(!rotationPromise)resolveStopped()
  }

  async function rotate(){
    let next
    const preparing=performance.now()
    try{
      if(!rolling||stopping||!proxy||rotationStarted===false)throw Error('Rotation unavailable')
      next=await launchMembers({database,release:true,httpsOrigin:testHttpsOrigin})
      managed.add(next)
      if(stopping)throw Error('Stopped')
      const listening=once(next,'listening')
      next.listen(0,'127.0.0.1')
      await listening
      const newRelease=await readyAt(localPort(next))
      if(!newRelease||!currentRelease||newRelease!==currentRelease||stopping)throw Error('Release mismatch')
      const readyMs=Math.round(performance.now()-preparing)
      const nextObserver=observeResponses(next)
      const {pending,drainMs}=await switchOnDeskWrite(proxy,next,cancel.signal)
      if(stopping||!Number.isInteger(pending)||pending<1||!Number.isFinite(drainMs)||drainMs<0)
        throw Error('Origin drain failed')
      const old=server,oldObserver=origin
      const queues=old.memberPressure()
      if(!queues?.reads||!queues?.writes)throw Error('Retired pressure unavailable')
      const retired={reads:queues.reads,writes:queues.writes,origin:oldObserver.stats()}
      oldObserver.close()
      await closeServer(old)
      managed.delete(old)
      server=next
      origin=nextObserver
      currentRelease=newRelease
      return {ok:true,trigger:'desk-write',pending,drainMs,readyMs,retired}
    }catch{
      stopping=true
      interrupt()
      return {ok:false}
    }
  }

  try{
    server=await launchMembers({database,release:true,httpsOrigin:tls||behindTls?testHttpsOrigin:undefined})
    managed.add(server)
    const ready=once(server,'listening')
    server.listen(0,'127.0.0.1')
    await ready
    if(tls){
      proxy=proxyTo(localPort(server),{key:Buffer.from(tls.key),cert:Buffer.from(tls.cert)},{rolling})
      const started=once(proxy,'listening')
      proxy.listen(0,'127.0.0.1')
      await started
    }
    if(rolling){
      currentRelease=await readyAt(localPort(server))
      if(!currentRelease)throw Error('Initial release unavailable')
    }
    loop=observeLoop()
    origin=observeResponses(server)
    front=proxy&&observeResponses(proxy)
    parentPort.on('message',action=>{
      if(action==='start'){
        if(stopping)return
        loop.reset()
        origin.reset()
        front?.reset()
        proxy?.publicTraffic.reset()
        parentPort.postMessage('ready')
      }else if(action==='pressure'){
        const queues=server.memberPressure()
        parentPort.postMessage(queues?{...queues,loop:loop.stats(),origin:origin.stats(),front:front?.stats(),
          publicTraffic:proxy?.publicTraffic.stats()}:null)
      }else if(action==='rotate'){
        if(!rolling||rotationStarted||stopping){parentPort.postMessage({ok:false});return}
        rotationStarted=true
        rotationPromise=rotate().then(result=>parentPort.postMessage(result),()=>parentPort.postMessage({ok:false}))
          .finally(()=>{
            rotationPromise=undefined
            if(stopping)resolveStopped()
          })
      }else if(action==='stop')stop()
    })
    parentPort.postMessage({port:(proxy??server).address().port,originPort:localPort(server)})
    await stopped
  }finally{
    interrupt()
    try{if(proxy)await closeServer(proxy)}catch{}
    for(const item of managed){try{await closeServer(item)}catch{}}
    origin?.close()
    front?.close()
    loop?.close()
  }
}

if(!isMainThread){
  try{
    if(workerData.frontOnly)await listenFront(workerData)
    else await listen(workerData)
  }
  catch{
    // No exception from a database or URL parser is passed to the parent.
    try{parentPort.postMessage('failed')}catch{}
    process.exitCode=1
  }finally{parentPort.close()}
}

export async function capacityOrigin(database,tls,{rolling=false}={}){
  if(rolling&&!tls)throw Error('Rolling replacement requires the test TLS proxy')
  // Rolling tests must pass two live HTTP Server objects to the cutover
  // callback in the same turn. Keep that stronger check in a shared worker.
  if(!tls||rolling)return startWorker({database,tls,rolling})
  const origin=await startWorker({database,behindTls:true})
  let front
  try{
    front=await startWorker({frontOnly:true,tls,originPort:origin.originPort})
    if(front.originPort!==origin.originPort||!origin.listening)throw Error('격리 서버 연결 확인 필요')
  }catch(error){
    await Promise.all([front?.close(),origin.close()])
    throw error
  }
  let closing
  return {
    originPort:origin.originPort,
    address:front.address,
    get listening(){return origin.listening&&front.listening},
    async startMeasurement(){
      const ready=await Promise.all([origin.startMeasurement(),front.startMeasurement()])
      return ready.every(value=>value==='ready')?'ready':'failed'
    },
    async pressure(){
      const [backend,proxy]=await Promise.all([origin.pressure(),front.pressure()])
      if(!backend||!proxy?.front)throw Error('시험 서버 집계 확인 필요')
      return {...backend,...proxy}
    },
    close(done){
      closing??=front.close().finally(()=>origin.close())
      if(typeof done==='function')void closing.then(done)
      return closing
    },
  }
}

async function startWorker(options){
  const {tls,rolling}=options
  const worker=new Worker(new URL(import.meta.url),{workerData:options,env:{},stdout:true,stderr:true})
  worker.stdout.resume()
  worker.stderr.resume()
  let running=true
  const exited=new Promise(resolve=>worker.once('exit',code=>{running=false;resolve(code)}))
  const initial=await Promise.race([
    new Promise(resolve=>{
      worker.once('message',resolve)
      worker.once('error',()=>resolve(null))
    }),
    exited.then(()=>null),
  ])
  const {port,originPort}=initial&&typeof initial==='object'?initial:{}
  if(![port,originPort].every(n=>Number.isInteger(n)&&n>=1&&n<=65535)||!!tls!==(port!==originPort)){
    if(running)try{worker.postMessage('stop')}catch{}
    await exited
    throw Error('격리 회원 시험 서버 준비 실패')
  }
  let commandQueue=Promise.resolve(),rotationIssued=false,closing
  function command(action,timeout=5000){
    const operation=commandQueue.then(()=>new Promise((resolve,reject)=>{
      if(!running)return reject(Error('시험 서버 중단'))
      let settled=false
      const finish=(callback,value)=>{
        if(settled)return
        settled=true
        clearTimeout(timer)
        worker.off('message',onMessage)
        worker.off('exit',onExit)
        worker.off('error',onError)
        callback(value)
      }
      const onMessage=value=>finish(resolve,value)
      const onExit=()=>finish(reject,Error('시험 서버 중단'))
      const onError=()=>finish(reject,Error('시험 서버 중단'))
      const timer=setTimeout(()=>finish(reject,Error('시험 서버 응답 시간 초과')),timeout)
      worker.once('message',onMessage)
      worker.once('exit',onExit)
      worker.once('error',onError)
      try{worker.postMessage(action)}catch{finish(reject,Error('시험 서버 중단'))}
    }))
    commandQueue=operation.then(()=>undefined,()=>undefined)
    return operation
  }
  function close(done){
    if(!closing){
      if(running)try{worker.postMessage('stop')}catch{}
      closing=exited.then(()=>undefined)
    }
    if(typeof done==='function')void closing.then(done)
    return closing
  }
  return {
    originPort,
    get listening(){return running},
    address:()=>({address:'127.0.0.1',port}),
    startMeasurement:()=>command('start'),
    pressure:()=>command('pressure'),
    rotate(){
      if(!rolling||rotationIssued)return Promise.resolve({ok:false})
      rotationIssued=true
      return command('rotate',30_000).then(result=>result?.ok?result:{ok:false},async()=>{
        await close()
        return {ok:false}
      })
    },
    close,
  }
}
