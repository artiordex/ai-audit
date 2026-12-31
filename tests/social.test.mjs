import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {socialFlow,socialSettings} from '../scripts/social.mjs'
const origin='http://127.0.0.1:4180'
const cookieHeader=result=>result.cookies.map(line=>line.split(';')[0]).join('; ')
const path=url=>new URL(url).pathname+new URL(url).search
const input={intent:'register',provider:'kakao',company:'early',path:'/support/seoul-ir/'}
const secret=()=>randomBytes(32).toString('hex')

test('external providers are off unless explicitly configured, and mock requests cannot pick identities',async()=>{
  assert.equal(socialSettings('off'),null)
  assert.throws(()=>socialSettings('live',{}))
  let now=100
  const flow=socialFlow(socialSettings('demo'),{clock:()=>now,request:()=>{throw Error('unexpected')}})
  for(const extra of [{subject:'fake'},{provider:'other'},{company:'other'},{intent:'invalid'}]){
    assert.equal(flow.begin(origin,'',{...input,...extra}).status,400)
  }
  const first=flow.begin(origin,'',{...input,path:'//unsafe.invalid/'})
  const target=path(first.url)
  assert.ok(first.cookies.every(line=>line.includes('HttpOnly;')))
  const header=cookieHeader(first)
  assert.ok((await flow.finish(origin,'',target)).error)
  assert.ok((await flow.finish(origin,header,target+'&state=extra')).error)
  assert.ok((await flow.finish(origin,header,target.replace('kakao','google'))).error)
  const accepted=await flow.finish(origin,header,target)
  assert.equal(accepted.identity.provider,'demo-kakao')
  assert.equal(accepted.path,'/')
  assert.ok((await flow.finish(origin,header,target)).error)
  const next=flow.begin(origin,header,input)
  now+=301000
  assert.ok((await flow.finish(origin,cookieHeader(next),path(next.url))).error)
})

for(const [provider,authHost,tokenHost,profileHost,subject] of [
  ['kakao','kauth.kakao.com','kauth.kakao.com','kapi.kakao.com',{id:1234}],
  ['naver','nid.naver.com','nid.naver.com','openapi.naver.com',{resultcode:'00',response:{id:'synthetic'}}],
  ['google','accounts.google.com','oauth2.googleapis.com','openidconnect.googleapis.com',{sub:'synthetic'}],
]){
  test(provider+' uses an isolated callback, fixed token and subject endpoints, consuming the state once',async()=>{
    const key='KGUARD_'+provider.toUpperCase()
    const config=socialSettings('live',{KGUARD_SOCIAL_KEY:secret(),[key+'_CLIENT_ID']:'synthetic',[key+'_CLIENT_SECRET']:secret()})
    const access=secret()
    let calls=0
    const request=async(url,options)=>{
      calls++
      assert.equal(options.redirect,'error')
      assert.equal(new URL(url).protocol,'https:')
      assert.equal(new URL(url).search,'')
      if(calls===1){
        assert.equal(options.method,'POST')
        assert.equal(new URL(url).hostname,tokenHost)
        assert.equal(options.body.has('code_verifier'),provider==='google')
        assert.equal(options.body.has('state'),provider==='naver')
        return Response.json({access_token:access,token_type:'bearer'})
      }
      assert.equal(new URL(url).hostname,profileHost)
      assert.ok(options.headers.Authorization==='Bearer '+access)
      return Response.json(subject)
    }
    const flow=socialFlow(config,{request})
    const start=flow.begin(origin,'',{...input,provider})
    const auth=new URL(start.url)
    assert.equal(auth.hostname,authHost)
    assert.ok(!auth.searchParams.has('client_secret'))
    assert.equal(auth.searchParams.has('code_challenge'),provider==='google')
    const target='/member/social/callback/'+provider+'?state='+auth.searchParams.get('state')+'&code='+secret()
    const [done,replay]=await Promise.all([flow.finish(origin,cookieHeader(start),target),flow.finish(origin,cookieHeader(start),target)])
    assert.equal(calls,2)
    assert.equal(done.identity.provider,provider)
    assert.ok(/^[0-9a-f]{64}$/.test(done.identity.subjectKey))
    assert.ok(!JSON.stringify(done).includes(access))
    assert.equal(replay.error,'failed')
    const denied=flow.begin(origin,'',{...input,provider})
    const cancelled=await flow.finish(origin,cookieHeader(denied),'/member/social/callback/'+provider+'?error=access_denied&state='+new URL(denied.url).searchParams.get('state'))
    assert.equal(cancelled.error,'cancelled')
    assert.equal(calls,2)
  })
}

test('missing subject or untrusted profile response never authenticates',async()=>{
  const settings=socialSettings('live',{KGUARD_SOCIAL_KEY:secret(),KGUARD_GOOGLE_CLIENT_ID:'synthetic',KGUARD_GOOGLE_CLIENT_SECRET:secret()})
  const flow=socialFlow(settings,{request:async(_,opts)=>Response.json(opts.body?{token_type:'Bearer',access_token:secret()}:{name:'synthetic'})})
  const start=flow.begin(origin,'',{...input,provider:'google'})
  const denied=await flow.finish(origin,cookieHeader(start),'/member/social/callback/google?code=synthetic&state='+new URL(start.url).searchParams.get('state'))
  assert.ok(!denied.identity&&denied.error==='failed')
})
