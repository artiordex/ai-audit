// Optional same-origin gateway. The static visitor build runs without the account process.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { createWebOrigin, startWebOrigin } from './web-origin.mjs'
import { clearFlow, socialFlow, socialSettings } from './social.mjs'
import { memberAdmission } from './member-admission.mjs'
import { acceptsMemberOrigin, memberCookies, memberProxy } from './member-origin.mjs'
import memberWrite from '../src/member-write-limit.json' with { type:'json' }

const routes=new Map([
  ['/member/register','POST'],['/member/login','POST'],['/member/session','GET'],
  ['/member/check','GET'],['/member/sessions','GET'],['/member/sessions/close-others','POST'],
  ['/member/desk','PUT'],['/member/logout','POST'],['/member/password','POST'],
])
const json={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}
// A non-authorizing UI marker rotates on every login to separate tab history.
const hint=()=> 'kg_member='+randomBytes(12).toString('hex')+'; Path=/; SameSite=Strict; Max-Age=28800'
const clearHint='kg_member=; Path=/; SameSite=Strict; Max-Age=0'

async function readBody(request,limit) {
  const chunks=[]
  let size=0
  if(Number(request.headers['content-length'])>limit)return null
  for await(const chunk of request.iterator({destroyOnReturn:false})){
    size+=chunk.length
    if(size>limit)return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export function gateway(port,gate,social=null,admission=memberAdmission(),proxy=null) {
  const flow=social?socialFlow(social):null
  async function finishSocial(request,response,origin) {
    const cookies=[clearFlow]
    let path='/',outcome='failed'
    try{
      const result=await flow.finish(origin,request.headers.cookie,request.url)
      path=result.path
      if(result.identity){
        const reply=await fetch('http://127.0.0.1:'+port+'/internal/social',{
          method:'POST',headers:{'x-kguard-gate':gate,'content-type':'application/json'},
          body:JSON.stringify(result.identity),redirect:'error',signal:AbortSignal.timeout(6000),
        })
        await reply.body?.cancel()
        const session=reply.headers.getSetCookie().find(item=>item.startsWith('kg_session='))
        if(reply.ok&&session){
          cookies.push(session,hint())
          outcome=reply.status===201?'joined':'signed'
        }else if(reply.status===404)outcome='register'
      }else outcome=result.error
    }catch{/* No provider errors or URL parameters enter the browser page. */}
    response.writeHead(303,{...json,'Referrer-Policy':'no-referrer','Set-Cookie':memberCookies(cookies,proxy),
      Location:path+'#kg-social-'+outcome})
    response.end()
  }
  // Bound aggregate authentication work at this single loopback gateway. The service
  // also limits expensive password hashing, independently of client-supplied headers.
  let windowStart=Date.now()
  let attempts=0
  return async function handle(request,response) {
    const path=request.url
    const reject=status=>{
      request.resume()
      if(response.destroyed)return
      response.writeHead(status,status===503?{...json,'Retry-After':'3'}:json)
      response.end('{}')
    }
    const headers=request.headers
    if(!acceptsMemberOrigin(headers,request.socket.localPort,proxy))return reject(403)
    const origin=proxy?.origin??'http://127.0.0.1:'+request.socket.localPort
    if(flow&&path.startsWith('/member/social/callback/')){
      if(request.method!=='GET'||headers['transfer-encoding']||Number(headers['content-length'])>0)return reject(403)
      return finishSocial(request,response,origin)
    }
    const start=flow&&path==='/member/social/start'
    if(!start&&!routes.has(path))return reject(404)
    if(request.method!==(start?'POST':routes.get(path)))return reject(405)
    if(headers['x-kguard-request']!=='1')return reject(403)
    if(headers['sec-fetch-site'] && headers['sec-fetch-site']!=='same-origin')return reject(403)
    if(headers.origin!==undefined&&headers.origin!==origin)return reject(403)
    const write=request.method!=='GET'
    if(write && (headers.origin!==origin || !/^application\/json(?:;|$)/i.test(headers['content-type']??'')))return reject(403)
    if(!write && (headers['transfer-encoding'] || Number(headers['content-length'])>0))return reject(400)
    const auth=path==='/member/login'||path==='/member/register'
    if(auth||start||path==='/member/password'){
      const now=Date.now()
      if(now-windowStart>=60_000){windowStart=now;attempts=0}
      if(++attempts>120)return reject(429)
    }
    const limit=path==='/member/desk'?memberWrite.maxBodyBytes:2048
    const cost=write?Number(headers['content-length']??(headers['transfer-encoding']?limit:0)):0
    if(cost>limit)return reject(413)
    const release=await admission.enter(response,write,cost)
    if(!release)return reject(503)
    try {
      if(response.destroyed)return
      return await forward(request,response,origin,{path,headers,write,limit,start,auth,reject})
    } finally {
      if(response.destroyed||!response.writableEnded||response.writableFinished)release()
      else {
        // Slow readers still occupy capacity until the response is drained.
        const done=()=>{response.off('close',done);response.off('finish',done);release()}
        response.once('finish',done)
        response.once('close',done)
      }
    }
  }
  async function forward(request,response,origin,{path,headers,write,limit,start,auth,reject}){
    const body=write?await readBody(request,limit):undefined
    if(body===null)return reject(413)
    if(response.destroyed)return
    if(start){
      if(headers.cookie?.split(';').some(v=>v.trim().startsWith('kg_member=')))return reject(409)
      let input
      try{input=JSON.parse(body.toString('utf8'))}catch{return reject(400)}
      const result=flow.begin(origin,headers.cookie,input)
      if(result.status!==200)return reject(result.status)
      response.writeHead(200,{...json,'Set-Cookie':memberCookies(result.cookies,proxy)})
      return response.end(JSON.stringify({url:result.url}))
    }
    const upstream={'x-kguard-gate':gate}
    if(write)upstream['content-type']='application/json'
    const sessions=headers.cookie?.split(';').map(v=>v.trim()).filter(v=>v.startsWith('kg_session='))??[]
    if(sessions.length>1)return reject(403)
    if(sessions.length)upstream.cookie=sessions[0]
    let result
    try {
      result=await fetch('http://127.0.0.1:'+port+path,{
        method:request.method,body,headers:upstream,redirect:'error',signal:AbortSignal.timeout(9_000),
      })
      const bytes=Buffer.from(await result.arrayBuffer())
      const output={...json}
      const session=result.headers.getSetCookie().find(v=>v.startsWith('kg_session='))
      if(result.ok&&auth){
        if(!session)throw new Error('Missing session')
        output['Set-Cookie']=memberCookies([session,hint(),clearFlow],proxy)
      }else if(result.ok&&(path==='/member/logout'||path==='/member/password')){
        output['Set-Cookie']=memberCookies([session??'kg_session=; HttpOnly; Path=/member; SameSite=Strict; Max-Age=0',clearHint,clearFlow],proxy)
      }
      // A late 401 must not clear the hint issued to a newer login in another
      // tab. The browser retires it only while the original marker matches.
      response.writeHead(result.status,output)
      // Do not forward diagnostics, upstream headers or credential material.
      response.end(result.ok?bytes:'{}')
    }catch{reject(503)}
  }
}

export async function accountService(database,release=false,social=null,proxy=null){
  const gate=randomBytes(32).toString('hex')
  const executable=resolve('accounts/target',release?'release':'debug','kguard-accounts')
  const child=spawn(executable,[],{
    env:{KGUARD_ACCOUNT_DATABASE_URL:database,KGUARD_ACCOUNT_GATE:gate},
    stdio:['ignore','pipe','ignore'],
  })
  const exited=new Promise(resolve=>{
    child.once('exit',resolve)
    child.once('error',()=>resolve(1))
  })
  let stopping
  const stop=()=>stopping??=(async()=>{
    if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM')
    await exited
  })()
  let timer
  try{
    const port=await Promise.race([
      new Promise((resolve,reject)=>{
        const lines=createInterface({input:child.stdout})
        lines.once('line',line=>{
          const m=/^READY ([1-9]\d{0,4})$/.exec(line)
          lines.close()
          if(!m||Number(m[1])>65535)reject(new Error('Invalid readiness'))
          else resolve(Number(m[1]))
        })
      }),
      exited.then(()=>{throw new Error('Account service unavailable')}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Account startup timeout')),30_000)}),
    ])
    async function ready(){
      const reply=await fetch('http://127.0.0.1:'+port+'/internal/ready',{
        headers:{'x-kguard-gate':gate},signal:AbortSignal.timeout(1500),redirect:'error',
      })
      await reply.body?.cancel()
      return reply.status===204
    }
    const admission=memberAdmission()
    exited.then(admission.close)
    return {memberHandler:gateway(port,gate,social,admission,proxy),pressure:admission.stats,ready,exited,stop}
  }catch{
    await stop()
    throw new Error('계정 서버 시작 실패. 로컬 데이터베이스와 빌드를 확인하세요.')
  }finally{clearTimeout(timer)}
}

// The public catalog remains readable during an account service interruption.
// A failed save must be retried by the owner, never replayed on another session.
export async function supervise(start,delay=500) {
  let current=await start(),closed=false,timer,failures=0,pending,checkedUntil=0
  let restarting,stopping
  const handler=async(req,res)=>{
    if(!current){
      req.resume()
      res.writeHead(503,{...json,'Retry-After':'3'})
      return res.end('{}')
    }
    return current.memberHandler(req,res)
  }
  handler.ready=()=>{
    if(!current)return false
    if(!pending||Date.now()>=checkedUntil){
      checkedUntil=Date.now()+2000
      const child=current
      pending=Promise.resolve().then(child.ready).then(ok=>child===current&&ok,()=>false)
    }
    return pending
  }
  function schedule(){
    if(closed)return
    const wait=Math.min(30_000,delay*2**Math.min(failures++,6))
    timer=setTimeout(()=>{restarting=restart()},wait)
  }
  async function restart(){
    try{
      const next=await start()
      if(closed){await next.stop();return}
      current=next
      watch(next)
    }catch{schedule()}
  }
  function watch(child){
    const started=Date.now()
    child.exited.then(()=>{
      if(closed||current!==child)return
      current=undefined
      pending=undefined
      if(Date.now()-started>=60_000)failures=0
      schedule()
    })
  }
  watch(current)
  async function shutdown(){
    closed=true
    clearTimeout(timer)
    const old=current
    current=undefined
    // A restart may have already passed the timeout but not reached READY.
    // Wait for that child to close before callers remove the temporary DB.
    await Promise.all([old?.stop(),restarting])
  }
  return {handler,pressure:()=>current?.pressure?.(),stop:()=>stopping??=shutdown()}
}

export async function launchMembers({database,release=false,listen=false,social=null,httpsOrigin}){
  const proxy=memberProxy(httpsOrigin,social)
  const accounts=await supervise(()=>accountService(database,release,social,proxy))
  try{
    if(social)accounts.handler.social=[social.mode,...social.names].join(' ')
    const options={memberHandler:accounts.handler}
    const web=await (listen?startWebOrigin(options):createWebOrigin(options))
    // Local diagnostics for the fixture. No public route or request data.
    web.memberPressure=accounts.pressure
    web.once('close',()=>void accounts.stop())
    return web
  }catch(error){
    await accounts.stop()
    throw error
  }
}

async function main(){
  process.umask(0o077)
  const directory=resolve('.local/accounts')
  await mkdir(directory,{recursive:true,mode:0o700})
  const configured=process.env.KGUARD_ACCOUNT_DATABASE_URL
  if(configured){
    const url=new URL(configured)
    if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='127.0.0.1'||
       !/^\/kguard_accounts(?:_test)?$/.test(url.pathname)||url.search||url.hash)throw new Error('Dedicated local DB required')
  }
  const database=configured??'sqlite://'+directory+'/members.sqlite?mode=rwc'
  const demo=process.argv.includes('--social-demo')
  const live=process.argv.includes('--social')
  if(demo&&live)throw Error('Select one social mode')
  const social=socialSettings(demo?'demo':live?'live':'off',process.env)
  const httpsOrigin=process.env.KGUARD_HTTPS_ORIGIN
  await launchMembers({database,listen:true,release:process.argv.includes('--release'),social,httpsOrigin})
  if(httpsOrigin)console.log('회원 웹 HTTPS 프록시 모드 · 로컬 수신 전용')
  if(demo)console.log('소셜 로그인 모의 체험 · 외부 연결 없음')
  console.log('계정 공간 사용 가능 · '+(configured?'PostgreSQL':'로컬 SQLite'))
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(()=>{console.error('계정 웹 시작 실패. 전용 로컬 DB, HTTPS·소셜 설정과 계정 서버 빌드를 확인하세요.');process.exitCode=1})
}
