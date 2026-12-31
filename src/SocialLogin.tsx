import {useEffect, useRef, useState} from 'react'
import type {Company} from './company'
import type {AccountControls} from './useAccount'
import {socialReturnPath} from './socialReturn'

const labels={kakao:'카카오',naver:'네이버',google:'Google'}
const hosts={kakao:'https://kauth.kakao.com',naver:'https://nid.naver.com',google:'https://accounts.google.com'}
type Provider=keyof typeof labels
const [mode,...list]=(import.meta.env.MODE==='web'?document.querySelector('meta[name="kguard-social"]')?.getAttribute('content')??'':'').split(' ')
const enabled=list.filter((name):name is Provider=>Object.hasOwn(labels,name))
const demo=mode==='demo'

export function SocialLogin({register,company,locked,busy}:{
  register:boolean;company:Company;locked:boolean;busy:(value:boolean)=>void
}){
  const [error,fail]=useState('')
  const [selected,choose]=useState<Provider>()
  const sending=useRef(false)
  const next=useRef<HTMLButtonElement>(null)
  useEffect(()=>{if(selected)next.current?.focus()},[selected])
  if(!enabled.length)return null
  async function begin(provider:Provider){
    if(locked||sending.current)return
    sending.current=true
    busy(true)
    fail('')
    try{
      const response=await fetch('/member/social/start',{
        method:'POST',headers:{'X-Kguard-Request':'1','Content-Type':'application/json'},
        credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'origin',signal:AbortSignal.timeout(8000),
        body:JSON.stringify({provider,intent:register?'register':'login',company:register?company:undefined,
          path:socialReturnPath(location.pathname,location.search)}),
      })
      if(!response.ok){
        fail(response.status===404?'이 브라우저에서 먼저 모의 회원가입을 진행해 주세요.':
          response.status===429?'요청이 많습니다. 잠시 후 다시 시도해 주세요.':'로그인을 시작하지 못했습니다. 새로고침 후 다시 시도해 주세요.')
        return
      }
      const {url}=await response.json()
      const redirect=new URL(url)
      if(redirect.origin!==(demo?location.origin:hosts[provider])||
        demo&&redirect.pathname!=='/member/social/callback/'+provider)throw Error()
      location.assign(redirect.href)
    }catch{fail('연결을 확인하고 다시 시도해 주세요.')}
    finally{sending.current=false;busy(false)}
  }
  const action=register?'가입':'로그인'
  return <section className="social-login" aria-label="소셜 계정">
    <h3>{demo?'소셜 '+action+' 체험':'소셜 계정으로 '+action}</h3>
    {demo&&<p>외부 연결 없이 이 브라우저에서만 가상 계정으로 체험합니다.</p>}
    <div className="social-choices">{enabled.map(provider=>
      <button type="button" disabled={locked} key={provider} data-provider={provider}
        aria-label={labels[provider]+(demo?' 모의 ':' ')+action}
        onClick={()=>{fail('');choose(provider)}}>{labels[provider]}</button>
    )}</div>
    {selected&&<div className="social-confirm">
      <p>{labels[selected]} {demo?'모의 ':''}계정으로 {action}합니다. {register?'이미 가입했다면 기존 기록이 열립니다.':''}</p>
      <button className="btn primary" ref={next} type="button" disabled={locked} onClick={()=>void begin(selected)}>{action} 계속</button>
      <button className="btn" type="button" disabled={locked} onClick={()=>{fail('');choose(undefined)}}>돌아가기</button>
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
  </section>
}

export function useSocialReturn(account:AccountControls|undefined,onJoined:()=>void){
  const [result,clear]=useState(()=>enabled.length&&location.hash.startsWith('#kg-social-')?location.hash.slice(11):'')
  const [message,describe]=useState('')
  useEffect(()=>{
    if(!account||!result)return
    if(location.hash.startsWith('#kg-social-'))history.replaceState(history.state,'',location.pathname+location.search)
    if(result==='joined'||result==='signed'){
      if(account.status==='loading')return
      if(account.member){
        if(result==='joined'&&account.member.revision===0)onJoined()
      }else describe('로그인 상태를 확인하지 못했습니다. 다시 시도해 주세요.')
    }else describe(result==='cancelled'?'소셜 로그인을 취소했습니다.':result==='register'?
      '아직 가입하지 않은 소셜 계정입니다. 상단 회원가입에서 같은 서비스를 선택해 주세요.':
      '소셜 로그인을 완료하지 못했습니다. 로그인 창에서 다시 시도해 주세요.')
    clear('')
  },[result,account,onJoined])
  return account?.member?'':message
}
