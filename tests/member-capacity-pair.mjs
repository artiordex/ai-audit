// Only synthetic account provisioning runs in parallel. Each process owns a
// separate PostgreSQL fixture; serialise even the unmeasured TLS warm-up and
// the final cross-replica reads. No member data crosses the IPC channel.
import {fork} from 'node:child_process'

const args=process.argv.slice(2)
if(args.some(value=>!['--smoke','--with-soak'].includes(value))||new Set(args).size!==args.length)
  throw Error('허용 옵션은 --smoke와 --with-soak입니다.')
const smoke=args.includes('--smoke')
const worker=new URL('./members-postgres.mjs',import.meta.url)
const scenarios=['burst','rolling']
// Keep the long run last. Ready fixtures never wait behind a one-hour
// measurement. The short rehearsal has its own reports, never the soak label.
if(args.includes('--with-soak'))scenarios.push(smoke?'steady-smoke':'soak')
const tasks=[]
let stopping=false

function progress(){
  if(stopping||tasks.length!==scenarios.length||tasks.some(task=>task.phase==='preparing'||task.phase==='running'))return
  const task=tasks.find(entry=>entry.phase==='ready')
  if(!task)return
  task.phase='running'
  console.log(JSON.stringify({at:new Date().toISOString(),stage:'exclusive-warmup',mode:task.mode}))
  task.child.send('measure',error=>{if(error)stop()})
}
function stop(){
  if(stopping)return
  stopping=true
  process.exitCode=1
  for(const task of tasks)if(task.phase!=='closed')task.child.kill('SIGTERM')
}
process.once('SIGINT',stop)
process.once('SIGTERM',stop)

function prepare(mode){
  const flags=mode==='steady-smoke'?[]:['--'+mode]
  const child=fork(worker,[smoke?'--session-smoke':'--sessions','--tls','--public-probe',...flags,'--paired'],{
    stdio:['ignore','inherit','inherit','ipc'],env:{PATH:process.env.PATH,TZ:'Asia/Seoul'},
  })
  const task={mode,child,phase:'preparing'}
  tasks.push(task)
  child.on('message',message=>{
    if(message!=='ready'||task.phase!=='preparing'){stop();return}
    task.phase='ready'
    console.log(JSON.stringify({at:new Date().toISOString(),stage:'fixture-ready',mode}))
    progress()
  })
  child.once('error',stop)
  task.done=new Promise(resolve=>child.once('close',code=>{
    const ok=code===0&&task.phase==='running'
    task.phase='closed'
    if(!ok)process.exitCode=1
    console.log(JSON.stringify({at:new Date().toISOString(),stage:'fixture-closed',mode,ok}))
    resolve()
    progress()
  }))
}
try{
  for(const mode of scenarios)prepare(mode)
}catch{
  stop()
}
await Promise.all(tasks.map(task=>task.done))
