// A TLS terminator and both HTTP origins are disposable loopback listeners.
// Only this test's client trusts its certificate. No hostname is resolved.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {on,once} from 'node:events'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {Agent as HttpAgent,request as httpRequest,Server as HttpServer} from 'node:http'
import {Agent,createServer} from 'node:https'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {socialSettings} from '../scripts/social.mjs'
import {verifyMemberApi} from './member-api.mjs'
import {verifyMemberLifetime} from './member-lifetime-checks.mjs'
import {loopback,domain,testHttpsOrigin,loopbackRequest} from './member-test-transport.mjs'
import {publicHop} from './member-pressure.mjs'

export {testHttpsOrigin}
// Keep the combined limit at 256. The public path must never queue behind
// private writes waiting on database acknowledgements.
export const proxyConnections=Object.freeze({member:240,public:16})
const providers=['kakao','naver','google']

// Only the authorization URL and the user-cancelled return path are tested.
// No authorization URL is followed. No successful code or identity is used.
export function fixtureSocial(){
  const env={KGUARD_SOCIAL_KEY:randomBytes(32).toString('hex')}
  for(const name of providers){
    env['KGUARD_'+name.toUpperCase()+'_CLIENT_ID']='fixture'
    env['KGUARD_'+name.toUpperCase()+'_CLIENT_SECRET']=randomBytes(20).toString('hex')
  }
  return socialSettings('live',env)
}

export async function localCertificate(){
  const dir=await mkdtemp(join(tmpdir(),'kguard-test-tls-'))
  try{
    const result=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-keyout','key.pem','-out','cert.pem','-config','-'],{
      cwd:dir,env:{PATH:process.env.PATH},timeout:12_000,
      input:['[req]','prompt=no','distinguished_name=name','x509_extensions=ext',
        '[name]','CN='+domain,'[ext]','subjectAltName=DNS:'+domain,''].join('\n'),
    })
    if(result.status!==0)throw Error('임시 TLS 시험에 OpenSSL이 필요합니다.')
    return {key:await readFile(join(dir,'key.pem')),cert:await readFile(join(dir,'cert.pem'))}
  }finally{await rm(dir,{recursive:true,force:true})}
}

export function proxyTo(initialPort,credentials,{rolling=false}={}){
  const validPort=port=>Number.isInteger(port)&&port>=1&&port<=65535
  if(!validPort(initialPort))throw Error('시험 원본 포트를 확인하세요.')
  let destination=initialPort,active=0,drained,closed=false
  const members=new HttpAgent({keepAlive:true,maxSockets:proxyConnections.member,maxFreeSockets:16})
  const pages=new HttpAgent({keepAlive:true,maxSockets:proxyConnections.public,maxFreeSockets:4})
  const publicTraffic=publicHop()
  const proxy=createServer({...credentials,keepAliveTimeout:65000},(req,res)=>{
    if(req.headers.host!==domain){res.writeHead(400);res.end();return}
    const port=destination
    const agent=req.url.startsWith('/member/')?members:pages
    const headers={host:loopback+':'+port,'x-forwarded-host':domain,'x-forwarded-proto':'https'}
    for(const key of ['accept-encoding','content-length','content-type','cookie','origin','sec-fetch-site','x-kguard-request']){
      if(req.headers[key]!==undefined)headers[key]=req.headers[key]
    }
    const upstream=httpRequest({host:loopback,port,method:req.method,path:req.url,headers,agent},result=>{
      res.writeHead(result.statusCode,result.headers)
      result.on('error',()=>res.destroy())
      result.pipe(res)
    })
    if(agent===pages)publicTraffic.track(upstream,res)
    upstream.on('error',()=>res.destroy())
    req.on('error',()=>upstream.destroy())
    res.on('close',()=>{if(!res.writableFinished)upstream.destroy()})
    if(rolling===true&&port===initialPort){
      active++
      const done=()=>{
        res.off('finish',done)
        res.off('close',done)
        if(--active===0)drained?.()
      }
      res.once('finish',done)
      res.once('close',done)
    }
    req.pipe(upstream)
  })
  proxy.publicTraffic=publicTraffic
  if(rolling===true)proxy.switchOrigin=async server=>{
    if(closed||!proxy.listening||destination!==initialPort)throw Error('실행 중인 시험 프록시는 한 번만 전환할 수 있습니다.')
    const target=server instanceof HttpServer&&server.listening?server.address():null
    if(target?.address!==loopback||!validPort(target.port)||target.port===initialPort||target.port===proxy.address().port)
      throw Error('다른 로컬 HTTP 시험 서버를 확인하세요.')
    // Switch before the first await. This includes subsequent requests on
    // existing TLS connections without extending the previous origin's drain.
    const pending=active,started=performance.now()
    destination=target.port
    if(pending)await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>drained?.(Error('이전 시험 서버 응답 대기 시간 초과')),8000)
      drained=error=>{
        clearTimeout(timer)
        drained=undefined
        if(error)reject(error)
        else resolve()
      }
    })
    return {pending,drainMs:Math.round(performance.now()-started)}
  }
  proxy.once('close',()=>{
    closed=true
    drained?.(Error('이전 응답 대기 중 시험 프록시 종료'))
    members.destroy()
    pages.destroy()
  })
  return proxy
}

// The proxy's request handler has already assigned the write to the old
// origin. Shift new requests before that write's response can finish.
export async function switchOnDeskWrite(proxy,next,signal){
  const timeout=AbortSignal.timeout(8000)
  for await(const [request] of on(proxy,'request',{signal:signal?AbortSignal.any([timeout,signal]):timeout})){
    if(request.method==='PUT'&&request.url==='/member/desk')return proxy.switchOrigin(next)
  }
  throw Error('교체 시점의 저장 요청을 확인할 수 없습니다.')
}

function readResponse(agent,port,path,{headers={},body,method='GET',signal}={}){
  assert.ok(path.startsWith('/')&&!path.startsWith('//'))
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('로컬 TLS 시험 응답을 확인할 수 없습니다.'))
    const req=loopbackRequest({port,agent,path,method,headers:{
      ...headers,...(body?{'Content-Length':Buffer.byteLength(body)}:{})},
      signal:signal??AbortSignal.timeout(12000)},res=>{
      if(!res.socket.authorized){res.destroy();fail();return}
      const parts=[],fields=new Headers()
      for(let i=0;i<res.rawHeaders.length;i+=2)fields.append(res.rawHeaders[i],res.rawHeaders[i+1])
      let size=0
      res.on('data',chunk=>{
        if((size+=chunk.length)>1024*1024)res.destroy()
        else parts.push(chunk)
      })
      res.once('error',fail)
      res.once('end',()=>{
        if(!res.complete)return fail()
        resolve(new Response(size?Buffer.concat(parts):null,{status:res.statusCode,headers:fields}))
      })
    })
    req.once('error',fail)
    req.end(body)
  })
}

async function verifyCancellation(send,provider){
  const path='/benefits/housing-benefit/?work=1&version=1&focus=next'
  const started=await send('/member/social/start',{method:'POST',
    headers:{Origin:testHttpsOrigin,'X-Kguard-Request':'1','Content-Type':'application/json'},
    body:JSON.stringify({provider,path,intent:'login'})})
  assert.equal(started.status,200)
  const authorization=new URL((await started.json()).url)
  const callback='/member/social/callback/'+provider
  assert.ok(authorization.searchParams.get('redirect_uri')===testHttpsOrigin+callback)
  const flow=started.headers.getSetCookie().find(row=>row.startsWith('kg_flow='))
  assert.ok(flow?.includes('HttpOnly')&&flow.includes('SameSite=Lax'))
  const state=authorization.searchParams.get('state')
  assert.ok(state)
  const back=await send(callback+'?'+new URLSearchParams({state,error:'access_denied'}),{
    headers:{Cookie:flow.split(';')[0],'Sec-Fetch-Site':'cross-site'}})
  assert.equal(back.status,303)
  assert.ok(back.headers.get('location')===path+'#kg-social-cancelled')
  const cookies=back.headers.getSetCookie()
  assert.ok(cookies.length===1&&cookies[0].startsWith('kg_flow=;')&&cookies[0].includes('Max-Age=0'))
}

export async function verifyMemberHttps(servers,{lifetime,signal,shorten}){
  assert.ok(servers.length===2&&servers.every(s=>s.listening&&s.address().address===loopback))
  const addresses=servers.map(s=>'http://'+loopback+':'+s.address().port)
  const credentials=await localCertificate()
  const agent=new Agent({ca:credentials.cert,rejectUnauthorized:true,keepAlive:true})
  const proxies=[]
  const requests=[0,0]
  let secureCookies=0,issuedSessions=0
  try{
    for(const origin of servers){
      const proxy=proxyTo(origin.address().port,credentials)
      proxies.push(proxy)
      proxy.listen(0,loopback)
      await once(proxy,'listening')
    }
    const send=async(index,path,init)=>{
      const response=await readResponse(agent,proxies[index].address().port,path,init)
      requests[index]++
      for(const cookie of response.headers.getSetCookie()){
        assert.ok(/; Secure(?:;|$)/i.test(cookie)&&!cookie.includes('Domain='))
        if(cookie.startsWith('kg_session='))issuedSessions++
        secureCookies++
      }
      return response
    }
    for(const [index,address] of addresses.entries()){
      const direct=await fetch(address+'/member/session',{redirect:'error',headers:{'X-Kguard-Request':'1'},
        signal:AbortSignal.timeout(4000)})
      await direct.body?.cancel()
      assert.equal(direct.status,403)
      const page=await send(index,'/support/')
      assert.ok(page.status===200&&!page.headers.has('set-cookie')&&page.headers.has('x-kguard-release'))
      await page.body?.cancel()
    }
    if(shorten){
      let next=0
      await verifyMemberLifetime({origin:testHttpsOrigin,signal,shorten,send:(path,init)=>send(next++%2,path,init)})
      assert.ok(requests.every(n=>n>1)&&issuedSessions===4)
      console.log('TLS 시험 서버 두 대에서 단축 만료 경계·재로그인 확인')
      return
    }
    await verifyMemberApi(...addresses,(target,init)=>{
      const url=new URL(target),index=addresses.indexOf(url.origin)
      assert.ok(index>=0&&url.pathname.startsWith('/member/'))
      const headers={...init.headers}
      if(headers.Origin===url.origin)headers.Origin=testHttpsOrigin
      return send(index,url.pathname+url.search,{...init,headers})
    })
    for(const provider of providers)await verifyCancellation((path,init)=>send(0,path,init),provider)
    assert.ok(requests.every(n=>n>1)&&secureCookies>6)
    console.log('TLS 프록시·계정 격리·저장 충돌·소셜 취소 경로 검증 통과',
      {requests,secureCookies,providers:providers.length})
    if(lifetime){
      let next=0
      await verifyMemberLifetime({origin:testHttpsOrigin,signal,send:(path,init)=>send(next++%2,path,init)})
    }
  }finally{
    agent.destroy()
    await Promise.all(proxies.map(proxy=>new Promise(resolve=>{
      proxy.close(resolve)
      proxy.closeAllConnections()
    })))
  }
}
