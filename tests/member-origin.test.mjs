import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptsMemberOrigin, memberCookies, memberProxy } from '../scripts/member-origin.mjs'
import { checkMembers } from '../scripts/check-members.mjs'

const httpsOrigin='https://portal.kguard.example'
const proxy=memberProxy(httpsOrigin)
const local={host:'127.0.0.1:4180'}
const edge={...local,'x-forwarded-host':'portal.kguard.example','x-forwarded-proto':'https'}

test('only an explicitly configured canonical HTTPS domain enables the proxy mode',async()=>{
  assert.equal(memberProxy(),null)
  assert.ok(Object.isFrozen(proxy))
  assert.equal(proxy.origin,httpsOrigin)
  assert.throws(()=>memberProxy(httpsOrigin,{mode:'demo'}))
  for(const value of [null,0,{},'',httpsOrigin+'/',httpsOrigin+':443',httpsOrigin+':8080',
    'https://localhost','http://portal.kguard.example','https://127.0.0.1','https://[::1]',
    'https://user@portal.kguard.example','https://example.org?','https://example.org#',
    'https://.example.org','https://portal..example','https://portal-.example',
    'https://EXAMPLE.org','https://*.example','https://example.org\n',
    'https://'+'a'.repeat(64)+'.test','https://'+'a.b.'.repeat(64)+'test']) {
    assert.throws(()=>memberProxy(value))
  }
  let called=false
  await assert.rejects(checkMembers(4180,()=>{called=true},'http://portal.kguard.example'))
  assert.equal(called,false)
})

test('the loopback host and single TLS hop must match the configured mode',()=>{
  assert.ok(acceptsMemberOrigin(local,4180,null))
  assert.ok(!acceptsMemberOrigin(edge,4180,null))
  assert.ok(!acceptsMemberOrigin(local,4180,proxy))
  assert.ok(acceptsMemberOrigin(edge,4180,proxy))
  assert.ok(!acceptsMemberOrigin(edge,4100,proxy))
  for(const changes of [{host:proxy.host},{forwarded:'proto=https'},{'x-forwarded-host':'other.example'},
    {'x-forwarded-host':proxy.host+', '+proxy.host},{'x-forwarded-proto':'http'},
    {'x-forwarded-proto':'https, https'},{'x-forwarded-proto':undefined},{'x-forwarded-host':undefined}]){
    assert.ok(!acceptsMemberOrigin({...edge,...changes},4180,proxy))
  }
})

test('proxy cookie attributes apply to login, callback and clearing without mutating local cookies',()=>{
  const input=['session=; HttpOnly; Path=/member; Max-Age=0','marker=; Path=/','flow=; SameSite=Lax']
  const result=memberCookies(input,proxy)
  assert.ok(result.every(value=>value.endsWith('; Secure')))
  assert.ok(memberCookies(input,null).every(value=>!value.includes('Secure')))
})

test('proxy readiness checks never contact the configured public domain',async()=>{
  let member=0
  const paths=[]
  await checkMembers(4180,async(url,{headers,credentials})=>{
    const {origin,pathname}=new URL(url)
    paths.push([origin,credentials])
    if(pathname.startsWith('/member/')&&headers.Origin===httpsOrigin&&
      headers['X-Forwarded-Proto']==='https'&&headers['X-Forwarded-Host']===proxy.host)member++
    throw Error('Fixture stops before transport')
  },httpsOrigin)
  assert.equal(member,1)
  assert.equal(paths.length,5)
  assert.ok(paths.every(([origin,credentials])=>origin==='http://127.0.0.1:4180'&&credentials==='omit'))
})
