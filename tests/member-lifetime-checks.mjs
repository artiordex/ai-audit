// Shared eight-hour check for isolated local SQLite and TLS/PostgreSQL fixtures.
import {strict as assert} from 'node:assert'
import {randomBytes} from 'node:crypto'
import {waitForSessionTime} from './member-expiry-clock.mjs'
import {extractRecord} from '../src/memberRecord.ts'
import {initialDesk} from '../src/deskBackup.ts'

const ttl=8*60*60

export async function verifyMemberLifetime({origin,send,signal,shorten}){
  const mode=shorten?'server-expiry-boundary':'server-8h'
  let count=0,expiration,phase='setup'
  const log=(stage,checks)=>console.log(JSON.stringify({at:new Date().toISOString(),mode,stage,checks,
    ...(expiration?{untilExpiryMs:expiration-Date.now()}:{}),...(stage==='failed'?{phase}:{})}))
  async function call(action,session,body,expected=200){
    const reply=await send('/member/'+action,{
      method:action==='session'||action==='sessions'?'GET':action==='desk'?'PUT':'POST',
      headers:{Origin:origin,'X-Kguard-Request':'1',...(session?{Cookie:session}:{}),...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(6000),
    })
    assert.equal(reply.status,expected)
    assert.ok(reply.headers.get('cache-control')?.includes('no-store'))
    const issued=reply.headers.getSetCookie().find(line=>line.startsWith('kg_session='))
    const data=await reply.json()
    count++
    if(action==='register'||action==='login'){
      assert.ok(issued?.includes('HttpOnly')&&issued.includes('Max-Age='+ttl))
      return {session:issued.split(';')[0],data}
    }
    assert.ok(!issued,'a read or save renewed the session')
    if(expected===401)assert.equal(Object.keys(data).length,0)
    return data
  }
  async function register(){
    const credentials={username:'long_'+randomBytes(7).toString('hex'),password:randomBytes(18).toString('hex')}
    const {session,data}=await call('register',null,{...credentials,company:'early'})
    return {credentials,session,workspaceId:data.workspaceId,revision:0}
  }
  async function check(client){
    const {session,workspaceId,revision}=client
    const row=await call('session',session)
    assert.ok(row.workspaceId===workspaceId&&row.revision===revision)
    assert.ok(revision===0?row.record===null:row.record?.saved?.length===1&&row.record.saved[0]==='early:seoul-ir')
  }
  async function save(client,expected=200){
    const {session,workspaceId,revision}=client
    const record=extractRecord(initialDesk(),'early')
    record.saved=['early:seoul-ir']
    const row=await call('desk',session,{workspaceId,revision,record},expected)
    if(expected===200){
      assert.ok(row.workspaceId===workspaceId&&row.revision===revision+1)
      client.revision++
    }
  }
  try{
    const idle=await register()
    const earliest=Date.now()
    const active=await register()
    const started=Date.now()
    const info=await call('sessions',active.session)
    expiration=info.expiresAt*1000
    assert.ok(Number.isSafeInteger(expiration)&&expiration>=earliest+ttl*1000-1000&&expiration<=started+ttl*1000)
    if(shorten){
      // First prove the unmodified server issued an eight-hour expiry. The
      // shortened run only exercises the boundary, not eight hours of use.
      const adjusted=await shorten()
      assert.ok(adjusted<expiration&&adjusted>Date.now()+60_000)
      expiration=adjusted
      for(const client of [active,idle])assert.ok((await call('sessions',client.session)).expiresAt*1000===expiration)
    }
    const until=seconds=>waitForSessionTime(expiration+(seconds-ttl)*1000,signal)
    await save(active)
    await check(active)
    log('session-issued',count)
    for(let minutes=15;!shorten&&minutes<480;minutes+=15){
      phase='active-'+minutes+'min'
      await until(minutes*60)
      await check(active)
      if(minutes%60===0)await save(active)
      log(phase,count)
    }
    phase='before-expiry'
    await until(ttl-60)
    assert.ok(Date.now()>=expiration-60_000&&Date.now()<expiration)
    await check(active)
    await save(active)
    assert.ok((await call('sessions',active.session)).expiresAt*1000===expiration&&Date.now()<expiration)
    log('before-expiry',count)
    phase='after-expiry'
    await until(ttl+4)
    assert.ok(Date.now()>expiration)
    for(const client of [active,idle]){
      await call('session',client.session,undefined,401)
      await call('sessions',client.session,undefined,401)
      await save(client,401)
    }
    // Login also purges old sessions. Check both rejections before it can
    // invalidate the second fixture independently of its expiry.
    for(const client of [active,idle]){
      const fresh=await call('login',null,client.credentials)
      assert.ok(client.session!==fresh.session&&fresh.data.workspaceId===client.workspaceId&&fresh.data.revision===client.revision)
      await check({...client,session:fresh.session})
    }
    log('expired-and-recovered',count)
  }catch{
    log(signal.aborted?'interrupted':'failed',count)
    throw Error('회원 세션 유지 시험 중단')
  }
}
