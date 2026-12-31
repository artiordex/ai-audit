// Local, read-only readiness check. No credentials, member data or URLs are printed.
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {memberProxy} from './member-origin.mjs'

export async function checkMembers(port,request=fetch,httpsOrigin) {
  if(!/^[1-9]\d{0,4}$/.test(String(port))||Number(port)>65535)throw Error('invalid port')
  const proxy=memberProxy(httpsOrigin)
  const memberHeaders={'X-Kguard-Request':'1'}
  if(proxy){
    memberHeaders['X-Forwarded-Host']=proxy.host
    memberHeaders['X-Forwarded-Proto']='https'
    memberHeaders.Origin=proxy.origin
  }
  const origin='http://127.0.0.1:'+port
  const checks=[
    ['웹 서버','/healthz',200],
    ['회원 서버와 DB','/readyz',200],
    ['웹 화면과 보안 헤더','/',200],
    ['회원 기록 접근 제한','/member/session',401],
    ['내부 주소 접근 제한','/internal/ready',404],
  ]
  return Promise.all(checks.map(async([name,path,status])=>{
    try{
      const reply=await request(origin+path,{
        redirect:'error',signal:AbortSignal.timeout(3000),credentials:'omit',
        headers:path.startsWith('/member/')?memberHeaders:{},
      })
      let ok=reply.status===status
      if(path==='/'){
        const html=await reply.text()
        const csp=reply.headers.get('content-security-policy')??''
        ok=ok&&html.includes('name="kguard-members" content="enabled"')&&
          csp.includes("frame-ancestors 'none'")&&csp.includes("connect-src 'self'")&&
          reply.headers.get('referrer-policy')==='no-referrer'
      }else{
        await reply.body?.cancel()
        ok=ok&&!!reply.headers.get('cache-control')?.includes('no-store')
      }
      return {name,ok}
    }catch{return {name,ok:false}}
  }))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try {
    const result=await checkMembers(process.env.KGUARD_WEB_PORT??4180,fetch,process.env.KGUARD_HTTPS_ORIGIN)
    for(const {name,ok} of result)console.log(ok?'정상':'확인 필요',name)
    if(result.some(row=>!row.ok))process.exitCode=1
  }catch{
    console.error('회원 웹 로컬 포트와 HTTPS 원본 설정을 확인하세요.')
    process.exitCode=1
  }
}
