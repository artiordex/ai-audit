import { performance } from 'node:perf_hooks'

// A short FIFO covers a synchronized refresh without opening one upstream
// socket per browser. Release queued requests before reading their bodies
// if the client leaves, the deadline elapses or a replica is retired.
export function memberQueue({limit,waiting,bytes=0,waitMs=4500}){
  const queue=new Set()
  let active=0,queuedBytes=0,closed=false
  const totals={admitted:0,peakActive:0,peakWaiting:0,peakBytes:0,maxWaitMs:0,rejected:0,expired:0,cancelled:0}
  function admit(){
    active++
    totals.admitted++
    totals.peakActive=Math.max(totals.peakActive,active)
    let freed=false
    return ()=>{
      if(freed)return
      freed=true
      active--
      while(!closed&&queue.size&&active<limit)queue.values().next().value('available')
    }
  }
  function enter(response,cost=0){
    if(response.destroyed){totals.cancelled++;return}
    if(closed||!Number.isSafeInteger(cost)||cost<0){totals.rejected++;return}
    if(active<limit)return admit()
    if(queue.size>=waiting||queuedBytes+cost>bytes){totals.rejected++;return}
    return new Promise(resolve=>{
      const start=performance.now()
      const disconnect=()=>settle('cancelled')
      const timer=setTimeout(()=>settle('expired'),waitMs)
      function settle(outcome){
        if(!queue.delete(settle))return
        clearTimeout(timer)
        response.off('close',disconnect)
        queuedBytes-=cost
        const elapsed=performance.now()-start
        totals.maxWaitMs=Math.max(totals.maxWaitMs,Math.ceil(elapsed))
        if(response.destroyed)outcome='cancelled'
        if(outcome==='available'&&elapsed>=waitMs)outcome='expired'
        if(outcome==='available')resolve(admit())
        else {totals[outcome]++;resolve()}
      }
      queue.add(settle)
      queuedBytes+=cost
      totals.peakBytes=Math.max(totals.peakBytes,queuedBytes)
      totals.peakWaiting=Math.max(totals.peakWaiting,queue.size)
      response.once('close',disconnect)
    })
  }
  return {
    enter,
    close(){
      closed=true
      for(const settle of queue)settle('rejected')
    },
    stats:()=>({...totals,active,waiting:queue.size,queuedBytes}),
  }
}

export function memberAdmission(){
  const reads=memberQueue({limit:48,waiting:3072})
  const writes=memberQueue({limit:16,waiting:512,bytes:8*1024*1024})
  return {
    enter:(response,write,cost)=>write?writes.enter(response,cost):reads.enter(response),
    close:()=>{reads.close();writes.close()},
    stats:()=>({reads:reads.stats(),writes:writes.stats()}),
  }
}
