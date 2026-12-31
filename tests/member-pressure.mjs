import { monitorEventLoopDelay, performance } from 'node:perf_hooks'

// Collect counts and elapsed times only. The generator and each web worker
// run the same monitor, so a stall can be compared across event loops.
export function observeLoop(){
  const delay=monitorEventLoopDelay({resolution:20})
  let baseline=performance.eventLoopUtilization()
  delay.enable()
  return {
    reset(){
      baseline=performance.eventLoopUtilization()
      delay.reset()
    },
    stats(){
      const {utilization}=performance.eventLoopUtilization(baseline)
      return {samples:delay.count,peakMs:Math.round(delay.max/1e6),
        p99Ms:delay.count?Math.round(delay.percentile(99)/1e6):null,busyPercent:Math.round(utilization*100)}
    },
    close(){delay.disable()},
  }
}

export function observeResponses(server){
  const empty=()=>({count:0,peakMs:0,atLeast1s:0,failures:0,aborted:0})
  let totals=empty()
  function observe(_req,res){
    const current=totals
    const start=performance.now()
    res.once('close',()=>{
      const ms=performance.now()-start
      current.count++
      current.peakMs=Math.max(current.peakMs,Math.round(ms))
      if(ms>=1000)current.atLeast1s++
      if(!res.writableFinished)current.aborted++
      else if(res.statusCode>=400)current.failures++
    })
  }
  server.prependListener('request',observe)
  return {
    reset(){totals=empty()},
    stats(){return {...totals}},
    close(){server.off('request',observe)},
  }
}

// Measure only the public HTTP hop behind the test TLS listener. Requests,
// paths and headers must not enter the reports. Times share a start point,
// but the slowest sample at each point can be a different request.
export function publicHop(){
  const empty=()=>({requests:0,assigned:0,headers:0,completed:0,aborted:0,
    socketMaxMs:0,headersMaxMs:0,finishMaxMs:0})
  let totals=empty()
  return {
    track(upstream,response){
      const current=totals
      const start=performance.now()
      const record=(key)=>{
        current[key]=Math.max(current[key],Math.round(performance.now()-start))
      }
      current.requests++
      upstream.once('socket',()=>{current.assigned++;record('socketMaxMs')})
      upstream.once('response',()=>{current.headers++;record('headersMaxMs')})
      response.once('close',()=>{
        if(response.writableFinished)current.completed++
        else current.aborted++
        record('finishMaxMs')
      })
    },
    reset(){totals=empty()},
    stats(){return {...totals}},
  }
}
