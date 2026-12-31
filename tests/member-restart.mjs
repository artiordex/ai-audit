import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {accountService,supervise} from '../scripts/web-members.mjs'
import {createWebOrigin} from '../scripts/web-origin.mjs'
import {extractRecord} from '../src/memberRecord.ts'
import {initialDesk} from '../src/deskBackup.ts'

// Called with the database owned by the SQLite or PostgreSQL test fixture.
// Only stop the Rust children started here. Never discover processes by port.
export async function verifyMemberRestart(database){
  assert.ok(database.startsWith('sqlite://')||new URL(database).pathname==='/kguard_accounts_test')
  let child,web,pause,release,attempts=0
  const service=await supervise(async()=>{
    attempts++
    if(pause)await pause
    if(attempts===2)throw new Error('synthetic restart delay')
    child=await accountService(database)
    return child
  },25)
  try{
    web=await createWebOrigin({memberHandler:service.handler})
    web.listen(0,'127.0.0.1')
    await once(web,'listening')
    const origin='http://127.0.0.1:'+web.address().port
    let cookie=''
    async function request(path,expected,body){
      const member=path.startsWith('/member/')
      const reply=await fetch(origin+path,{
        method:!body?'GET':path==='/member/desk'?'PUT':'POST',
        headers:member?{Origin:origin,'X-Kguard-Request':'1',...(cookie?{Cookie:cookie}:{}),
          ...(body?{'Content-Type':'application/json'}:{})}:{},
        body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(6000),
      }).catch(()=>{throw new Error('loopback restart request failed')})
      assert.equal(reply.status,expected)
      if(!member){await reply.body?.cancel();return}
      assert.ok(reply.headers.get('cache-control')?.includes('no-store'))
      const issued=reply.headers.getSetCookie().find(line=>line.startsWith('kg_session='))?.split(';')[0]
      if(path==='/member/register'){
        assert.ok(issued)
        cookie=issued
      }else assert.ok(!issued)
      const data=await reply.json()
      if(expected===503){
        assert.equal(reply.headers.get('retry-after'),'3')
        assert.equal(Object.keys(data).length,0)
      }
      return data
    }
    const username='recover_'+randomBytes(6).toString('hex')
    const {workspaceId}=await request('/member/register',200,{
      username,password:randomBytes(20).toString('hex'),company:'early',
    })
    assert.ok(workspaceId)
    const read=async revision=>{
      const data=await request('/member/session',200)
      assert.ok(data.username===username&&data.workspaceId===workspaceId)
      assert.equal(data.revision,revision)
      assert.equal(data.record.steps.length,revision)
    }
    const next=revision=>{
      const record=extractRecord(initialDesk(),'early')
      record.steps=Array.from({length:revision+1},(_,index)=>'early:seoul-ir:1:'+index)
      return {workspaceId,revision,record}
    }
    await request('/member/desk',200,next(0))
    for(let revision=1;revision<=3;revision++){
      await read(revision)
      await request('/readyz',200)
      pause=new Promise(resolve=>release=resolve)
      await child.stop()
      await request('/healthz',200)
      await request('/readyz',503)
      await request('/support/seoul-ir/',200)
      await request('/member/session',503)
      await request('/member/desk',503,next(revision))
      release()
      pause=undefined
      const start=Date.now()
      while(!await service.handler.ready()){
        assert.ok(Date.now()-start<20_000,'restart deadline exceeded')
        await wait(40)
      }
      await request('/readyz',200)
      await read(revision) // offline changes were never queued
      await request('/member/desk',200,next(revision))
      await read(revision+1)
    }
    assert.equal(attempts,5)
    console.log('회원 서버 재시작 3회 · 공개 페이지 유지, 저장 차단·재시도, 세션 복구 확인')
  }finally{
    release?.()
    if(web)await new Promise(resolve=>web.close(resolve))
    await service.stop()
  }
}
