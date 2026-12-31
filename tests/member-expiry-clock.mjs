import { setTimeout as wait } from 'node:timers/promises'

// Session expiry is a wall-clock timestamp. Re-read it between waits so a
// delayed timer or a sleeping machine does not shift the entire next hour.
// No clock is changed. The caller still checks each deadline and response.
export async function waitForSessionTime(target,signal){
  if(!Number.isSafeInteger(target))throw Error('로그인 만료 시험 일정 오류')
  while(true){
    signal?.throwIfAborted()
    const remaining=target-Date.now()
    if(remaining<=0)return
    await wait(Math.min(remaining,30_000),undefined,{signal})
  }
}
