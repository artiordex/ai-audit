// Server-only OAuth code flow. Never log a redirect, a credential or a provider response.
import {createHash,createHmac,randomBytes} from 'node:crypto'

const providers={
  kakao:['https://kauth.kakao.com/oauth/authorize','https://kauth.kakao.com/oauth/token','https://kapi.kakao.com/v1/user/access_token_info'],
  naver:['https://nid.naver.com/oauth2.0/authorize','https://nid.naver.com/oauth2.0/token','https://openapi.naver.com/v1/nid/me'],
  google:['https://accounts.google.com/o/oauth2/v2/auth','https://oauth2.googleapis.com/token','https://openidconnect.googleapis.com/v1/userinfo'],
}
const random=()=>randomBytes(32).toString('hex')
const valid=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)
const callback='/member/social/callback/'
const ttl=300
const cookie=(key,value,seconds,site)=>key+'='+value+'; HttpOnly; Path=/member/social/; SameSite='+site+'; Max-Age='+seconds
export const clearFlow=cookie('kg_flow','',0,'Lax')
const one=(params,key)=>params.getAll(key).length===1?params.get(key):undefined
function fromCookie(header,name){
  const matches=header?.split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='))??[]
  return matches.length===1?matches[0].slice(name.length+1):undefined
}

export function socialSettings(mode,env={}){
  if(mode==='demo')return {mode,names:Object.keys(providers)}
  if(mode!=='live')return null
  const apps=Object.create(null)
  for(const name of Object.keys(providers)){
    const prefix='KGUARD_'+name.toUpperCase()
    const id=env[prefix+'_CLIENT_ID'],secret=env[prefix+'_CLIENT_SECRET']
    if(!id&&!secret)continue
    if(!id||!secret||!/^[-._a-zA-Z0-9]{1,256}$/.test(id))throw Error('Invalid provider configuration')
    apps[name]={id,secret}
  }
  const key=env.KGUARD_SOCIAL_KEY
  if(!valid(key)||!Object.keys(apps).length)throw Error('Missing social configuration')
  return {mode,names:Object.keys(apps),apps,key}
}

async function jsonResponse(request,url,init){
  const result=await request(url,{...init,redirect:'error',signal:AbortSignal.timeout(6000)})
  if(!result.ok||!result.body||!/^application\/json\b/i.test(result.headers.get('content-type')??'')){
    await result.body?.cancel()
    throw Error('Provider unavailable')
  }
  let size=0
  const chunks=[]
  for await(const chunk of result.body){
    size+=chunk.length
    if(size>65536)throw Error('Invalid provider response')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function exchange(settings,tx,code,request){
  const {provider,state,redirect,verifier}=tx
  const [,tokenUrl,identityUrl]=providers[provider]
  const app=settings.apps[provider]
  const body=new URLSearchParams({grant_type:'authorization_code',client_id:app.id,client_secret:app.secret,code,redirect_uri:redirect})
  if(provider==='naver')body.set('state',state)
  if(provider==='google')body.set('code_verifier',verifier)
  const token=await jsonResponse(request,tokenUrl,{method:'POST',body})
  if(typeof token.access_token!=='string'||!/^[\x21-\x7e]{1,4096}$/.test(token.access_token)||
    token.error||token.token_type?.toLowerCase()!=='bearer')throw Error('Invalid provider token')
  // Use only the provider's own API behind the code exchange, never an unverified ID token.
  const result=await jsonResponse(request,identityUrl,{headers:{Authorization:'Bearer '+token.access_token}})
  const subject=provider==='kakao'?(Number.isSafeInteger(result.id)&&result.id>0?String(result.id):null):
    provider==='naver'?(result.resultcode==='00'?result.response?.id:null):result.sub
  if(typeof subject!=='string'||!/^[\x21-\x7e]{1,255}$/.test(subject))throw Error('Invalid provider subject')
  return createHmac('sha256',Buffer.from(settings.key,'hex')).update(JSON.stringify([provider,app.id,subject])).digest('hex')
}

// Only local catalog page paths are returned to. No search text, fragments, user
// identifiers or arbitrary callback URLs are round-tripped to a third party.
function destination(path){
  if(typeof path!=='string'||path.length>180||/[^\x21-\x7e]/.test(path))return '/'
  if(/^\/(?:support|benefits|laws|policy|mypage|notifications|plans|saved|search|mentor|company|sources)\/$/.test(path))return path
  if(/^\/search\/\?source=(?:bizinfo|gov|mss|kstartup|law)$/.test(path))return path
  if(/^\/laws\/(?:law|rule)-\d+\/$/.test(path))return path
  if(/^\/plans\/\?notice=[a-z-]{1,40}&v=[1-9]\d{0,3}$/.test(path))return path
  const notice=/^\/(?:support|benefits|policy)\/[a-z-]{1,40}\/(.*)$/.exec(path)
  if(!notice)return '/'
  if(!notice[1]||notice[1]==='?work=1')return path
  const target=/^\?work=1&version=[1-9]\d{0,3}(?:&focus=([a-z0-9-]+))?$/.exec(notice[1])
  if(!target)return '/'
  return !target[1]||/^(?:record|conditions|stage|next|documents|check-\d{1,3}|award-check-[012]|due-(?:agreement|spending|settlement)|document-(?:form|plan|business|certificate|tax|consent|budget|other))$/.test(target[1])?path:'/'
}

export function socialFlow(settings,{clock=Date.now,request=fetch}={}){
  const active=new Map()
  function begin(origin,header,input){
    const {provider,company,intent}=input??{}
    if(!settings.names.includes(provider)||!['register','login'].includes(intent)||
      (intent==='register'?!['early','growth','team'].includes(company):company!==undefined)||
      Object.keys(input).some(k=>!['provider','intent','company','path'].includes(k)))return {status:400}
    const now=clock()
    for(const [key,tx] of active)if(tx.expiry<=now)active.delete(key)
    const previous=fromCookie(header,'kg_flow')
    if(previous)active.delete(previous)
    if(active.size>=512)return {status:429}
    const nonce=random(),state=random(),redirect=origin+callback+provider
    const tx={provider,company,state,redirect,path:destination(input.path),expiry:now+ttl*1000}
    const cookies=[cookie('kg_flow',nonce,ttl,'Lax')]
    let url
    if(settings.mode==='demo'){
      // A random, browser-scoped mock identity is isolated from all live providers.
      // Only registration creates a new mock account secret.
      let device=fromCookie(header,'kg_demo')
      if(!valid(device)){
        if(intent==='login')return {status:404}
        device=random()
        cookies.push(cookie('kg_demo',device,86400,'Strict'))
      }
      tx.demoKey=createHash('sha256').update(provider+':'+device).digest('hex')
      tx.code=random()
      url=new URL(redirect)
      url.search=new URLSearchParams({state,code:tx.code}).toString()
    }else{
      url=new URL(providers[provider][0])
      url.search=new URLSearchParams({response_type:'code',client_id:settings.apps[provider].id,redirect_uri:redirect,state}).toString()
      if(provider==='google'){
        tx.verifier=random()
        url.searchParams.set('scope','openid')
        url.searchParams.set('code_challenge_method','S256')
        url.searchParams.set('code_challenge',createHash('sha256').update(tx.verifier).digest('base64url'))
      }
    }
    active.set(nonce,tx)
    return {status:200,cookies,url:url.href}
  }
  async function finish(origin,header,target){
    const nonce=fromCookie(header,'kg_flow')
    const tx=active.get(nonce)
    const failure={path:'/',error:'failed'}
    if(!tx||tx.expiry<=clock()||target.length>8192)return failure
    const url=new URL(target,origin)
    if(origin+url.pathname!==tx.redirect||one(url.searchParams,'state')!==tx.state)return failure
    active.delete(nonce)
    const {provider,path,company}=tx
    if(url.searchParams.has('error'))return {path,error:one(url.searchParams,'error')==='access_denied'?'cancelled':'failed'}
    const code=one(url.searchParams,'code')
    if(!code||code.length>4096||/[\s\p{Cc}]/u.test(code))return {path,error:'failed'}
    if(settings.mode==='demo'){
      const device=fromCookie(header,'kg_demo')
      if(code!==tx.code||!valid(device)||createHash('sha256').update(provider+':'+device).digest('hex')!==tx.demoKey)
        return {path,error:'failed'}
      return {path,identity:{provider:'demo-'+provider,subjectKey:tx.demoKey,company}}
    }
    try{
      const subjectKey=await exchange(settings,tx,code,request)
      return {path,identity:{provider,subjectKey,company}}
    }catch{return {path,error:'failed'}}
  }
  return {begin,finish}
}
