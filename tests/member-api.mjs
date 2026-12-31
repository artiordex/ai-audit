import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { extractRecord } from '../src/memberRecord.ts'
import { initialDesk } from '../src/deskBackup.ts'

// Use the caller's isolated account gateway. Nothing in this test starts a server
// or uses the database outside the gateway.
export async function verifyMemberApi(base,replica=base,send=fetch) {
  const origin = new URL(base)
  assert.ok(origin.protocol==='http:' && origin.hostname==='127.0.0.1' &&
    origin.port && !origin.username && !origin.password && origin.pathname==='/' &&
    !origin.search && !origin.hash,'member test requires a private loopback gateway')
  const url = origin.origin
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(replica))
  const company = 'early'
  const usernameA = 'a_'+randomBytes(8).toString('hex')
  const usernameB = 'b_'+randomBytes(8).toString('hex')
  const passwordA = 'synthetic-'+randomBytes(16).toString('hex')
  const passwordB = 'synthetic-'+randomBytes(16).toString('hex')
  const jarA = {cookie:''}
  const jarB = {cookie:''}
  const plain = {cookie:''}
  const passwords = [passwordA,passwordB]

  async function request(path,{method='GET',jar=plain,body,expected,headers={},secondary=false}) {
    const target=secondary?replica:url
    const response = await send(target+path,{
      method,
      headers:{
        'X-Kguard-Request':'1',
        Origin:target,
        ...(body===undefined?{}:{'Content-Type':'application/json'}),
        ...(jar.cookie?{Cookie:jar.cookie}:{}),
        ...headers,
      },
      ...(body===undefined?{}:{body:JSON.stringify(body)}),
      redirect:'error',
      signal:AbortSignal.timeout(20_000),
    }).catch(()=>{throw new Error('member HTTP request failed')})
    assert.ok(expected.includes(response.status), 'unexpected member HTTP status '+response.status+' for '+method)
    assert.ok(response.headers.get('cache-control')?.includes('no-store'), 'member response must be non-cacheable')
    assert.equal(response.headers.get('x-content-type-options'),'nosniff')
    assert.ok(response.headers.get('access-control-allow-origin')===null, 'member API must not allow cross-site access')
    const setCookie = response.headers.getSetCookie().find(value=>value.startsWith('kg_session='))
    if(path==='/member/check'||path.startsWith('/member/sessions'))assert.equal(response.headers.getSetCookie().length,0)
    if(response.status===401)assert.ok(!response.headers.getSetCookie().some(value=>value.startsWith('kg_member=')),
      'rejected requests must not clear a newer tab marker')
    if (setCookie) {
      const cookie = setCookie.split(';')[0]
      assert.ok(/(?:^|;\s*)HttpOnly(?:;|$)/i.test(setCookie),'session cookie requires HttpOnly')
      assert.ok(/(?:^|;\s*)SameSite=Strict(?:;|$)/i.test(setCookie),'session cookie requires SameSite=Strict')
      assert.ok(/(?:^|;\s*)Path=\/member(?:;|$)/i.test(setCookie),'session cookie must be scoped to member routes')
      if (cookie==='kg_session=') {
        assert.ok(/(?:^|;\s*)Max-Age=0(?:;|$)/i.test(setCookie),'logout must expire the session cookie')
        jar.cookie=''
      } else {
        assert.ok(/^kg_session=[a-f0-9]{64}$/.test(cookie),'session cookie has invalid format')
        assert.ok(/(?:^|;\s*)Max-Age=28800(?:;|$)/i.test(setCookie),'session cookie has incorrect lifetime')
        jar.cookie=cookie
      }
    }
    let content
    try { content=await response.text() } catch { throw new Error('member HTTP response failed') }
    assert.ok(passwords.every(value=>!content.includes(value)), 'member response leaked a credential')
    if (jar.cookie) assert.ok(!content.includes(jar.cookie.slice('kg_session='.length)), 'member response leaked a session cookie')
    assert.ok(!content.includes('password_hash')&&!content.includes('token_hash')&&!content.includes('x-kguard-gate'), 'member response leaked internal credential fields')
    let data
    if(content) {
      try {data=JSON.parse(content)} catch {throw new Error('invalid member JSON response')}
    }
    if (response.status>=400) assert.ok(data!==null && typeof data==='object' && Object.keys(data).length===0, 'member error leaked internal data')
    return {code:response.status,data}
  }

  const registration=(username,password,jar,expected=[200])=>request('/member/register',{
    method:'POST',jar,body:{username,password,company},expected,
  })
  const login=(username,password,jar,expected=[200])=>request('/member/login',{
    method:'POST',jar,body:{username,password},expected,
  })
  const session=(jar,expected=[200])=>request('/member/session',{jar,expected})
  const write=(jar,workspaceId,revision,record,expected=[200])=>request('/member/desk',{
    method:'PUT',jar,body:{workspaceId,revision,record},expected,
  })
  const logout=(jar,workspaceId,expected=[204])=>request('/member/logout',{
    method:'POST',jar,body:{workspaceId},expected,
  })
  const sessions=(jar,expected=[200],secondary=false)=>request('/member/sessions',{jar,expected,secondary})
  const closeOthers=(jar,workspaceId,expected=[200],secondary=false)=>request('/member/sessions/close-others',{
    method:'POST',jar,body:{workspaceId},expected,secondary,
  })
  const changePassword=(jar,workspaceId,currentPassword,newPassword,expected,secondary=false)=>request('/member/password',{
    method:'POST',jar,body:{workspaceId,currentPassword,newPassword},expected,secondary,
  })
  function same(actual,expected,label) {
    // Never print account identifiers, cookies, credentials or full records.
    assert.ok(actual===expected,label)
  }
  function snapshot(result,username,workspaceId,revision,record) {
    const member=result.data
    assert.ok(member && typeof member==='object' && !Array.isArray(member),'member response shape')
    assert.ok(Object.keys(member).sort().join(',')==='company,record,revision,username,workspaceId','member response fields')
    same(member.username,username,'wrong account')
    assert.ok(typeof member.workspaceId==='string'&&/^[0-9a-f]{32}$/.test(member.workspaceId),'invalid workspace ID')
    if (workspaceId!==undefined) same(member.workspaceId,workspaceId,'wrong workspace')
    same(member.company,company,'wrong company')
    same(member.revision,revision,'wrong record revision')
    assert.ok(JSON.stringify(member.record)===JSON.stringify(record) ||
      (record!==null && member.record!==null && isRecordEqual(member.record,record)), 'wrong member record')
    return member.workspaceId
  }
  function isRecordEqual(actual,expected) {
    if (actual===expected) return true
    if (actual===null || expected===null || typeof actual!=='object'||typeof expected!=='object')return false
    if (Array.isArray(actual)!==Array.isArray(expected))return false
    const keys=Object.keys(expected)
    return Object.keys(actual).length===keys.length&&keys.every(key=>
      Object.hasOwn(actual,key)&&isRecordEqual(actual[key],expected[key]))
  }

  await session(plain,[401])
  await request('/member/internal/social',{method:'POST',jar:plain,body:{},expected:[404]})
  await request('/member/social/start',{method:'POST',jar:plain,body:{provider:'kakao',intent:'register',company,subjectKey:'invalid'},expected:[400]})
  await request('/member/social/start',{method:'POST',jar:plain,headers:{Origin:'http://127.0.0.1:1'},body:{},expected:[403]})
  await request('/member/session',{jar:plain,expected:[403],headers:{'X-Kguard-Request':'0'}})
  await request('/member/session',{jar:plain,expected:[403],headers:{Origin:'http://127.0.0.1:1'}})
  await request('/member/register',{
    method:'POST',jar:plain,body:{username:usernameA,password:passwordA,company},
    headers:{Origin:'http://127.0.0.1:1'},expected:[403],
  })
  const idA=snapshot(await registration(usernameA,passwordA,jarA),usernameA,undefined,0,null)
  const idB=snapshot(await registration(usernameB,passwordB,jarB),usernameB,undefined,0,null)
  same(idA===idB,false,'distinct accounts must receive separate workspace IDs')
  assert.ok(jarA.cookie&&jarB.cookie&&jarA.cookie!==jarB.cookie,'isolated accounts must have distinct session cookies')
  await registration(usernameA,passwordA,{cookie:''},[409])
  await login(usernameA,passwordB,{cookie:''},[401])
  snapshot(await session(jarA),usernameA,idA,0,null)
  snapshot(await session(jarB),usernameB,idB,0,null)

  // The server derives workspace identity from the session. There is no endpoint
  // for customer-selected workspace reads.
  await request('/member/session?workspaceId='+idB,{jar:jarA,expected:[404]})

  const recordA=extractRecord(initialDesk(),company)
  recordA.saved=['early:seoul-ir']
  const lawKey='early:law:법령:282791:AIA-3101:SVC-001'
  const policyKey='early:policy:finance-plan:1:0'
  const review={stage:'reviewing',due:'2028-02-29',followup:'scope',next:'2028-03-01'}
  recordA.impactReviews={[lawKey]:review,[policyKey]:{stage:'recorded',due:'',followup:'none',next:''}}
  recordA.readAlerts=['deadline:seoul-ir:1:2027-01-03:week','review-due:'+lawKey+':2028-02-29:today',
    'review-scope:'+lawKey+':2028-03-01:tomorrow','edition:law:123456:2026-12-27:published']
  recordA.steps=['early:seoul-ir:1:100']
  recordA.applications={'early:seoul-ir:1':{stage:'awarded',next:'2028-02-29',due:{agreement:'2028-03-01'},documents:{form:'ready',consent:'missing'}}}
  const recordB=extractRecord(initialDesk(),company)
  recordB.saved=['early:gangwon-ir']
  recordB.profile.preferences={audience:'individual',interests:['living','employment']}
  recordB.readAlerts=['changed:training-account:2:undated:benefit','cancelled:housing-benefit:3:undated:benefit']

  await write(plain,idA,0,recordA,[401])
  await write(jarA,idB,0,recordA,[403])
  await write(jarB,idA,0,recordB,[403])
  await write(jarA,idA,0,{...recordA,saved:['growth:seoul-ir']},[422])
  await write(jarA,idA,0,{...recordA,readAlerts:['arbitrary-text']},[422])
  await write(jarA,idA,0,{...recordA,readAlerts:['new:training-account:2:undated:benefit']},[422])
  await write(jarA,idA,0,{...recordA,readAlerts:['edition:law:123456:2026-12-27:today']},[422])
  await write(jarA,idA,0,{...recordA,readAlerts:['review-due:team:policy:finance-plan:1:0:2028-02-29:today']},[422])
  for(const impactReviews of [null,[],{'growth:policy:finance-plan:1:0':review},
    {[lawKey]:{...review,stage:'approved'}},{[policyKey]:{...review,next:'2027-02-29'}},
    {[lawKey]:{...review,followup:'none'}},{[policyKey]:{...review,note:'extra'}}]){
    await write(jarA,idA,0,{...recordA,impactReviews},[422])
  }
  await write(jarA,idA,0,{...recordA,applications:{'early:seoul-ir:1':{stage:'watch',next:'',documents:{other:'arbitrary-text'}}}},[422])
  await write(jarA,idA,0,{...recordA,steps:['team:seoul-ir:1:100']},[422])
  await write(jarA,idA,0,{...recordA,applications:{'growth:seoul-ir:1':{stage:'watch',next:''}}},[422])
  await write(jarA,idA,0,{...recordA,profile:{...recordA.profile,services:['SVC-006']}},[422])
  for(const preferences of [
    null, {audience:'other',interests:[]},
    {audience:'startup',interests:['other']},
    {audience:'startup',interests:['funds','funds']},
    {audience:'startup',interests:[],note:'synthetic sample'},
  ]) {
    await write(jarA,idA,0,{...recordA,profile:{...recordA.profile,preferences}},[422])
  }
  // An attempted invalid write must not advance the revision or persist fields.
  snapshot(await session(jarA),usernameA,idA,0,null)
  snapshot(await session(jarB),usernameB,idB,0,null)
  snapshot(await write(jarA,idA,0,recordA),usernameA,idA,1,recordA)
  snapshot(await write(jarB,idB,0,recordB),usernameB,idB,1,recordB)
  snapshot(await session(jarA),usernameA,idA,1,recordA)
  snapshot(await session(jarB),usernameB,idB,1,recordB)

  // Simultaneous writers share the same revision. Exactly one can commit.
  const candidates=[
    {...recordA,saved:['early:seoul-ir','early:gangwon-ir'],
      profile:{...recordA.profile,preferences:{audience:'startup',interests:['funds','startup']}}},
    {...recordA,saved:['early:seoul-ir','early:law:법령:273195'],
      profile:{...recordA.profile,preferences:{audience:'founder',interests:[]}}},
  ]
  const updates=await Promise.all(candidates.map((record,i)=>request('/member/desk',{
    method:'PUT',jar:jarA,body:{workspaceId:idA,revision:1,record},expected:[200,409],secondary:i===1,
  })))
  const winning=updates.findIndex(result=>result.code===200)
  assert.ok(winning>=0 && updates.filter(result=>result.code===200).length===1,'one and only one same-revision writer must win')
  const winner=candidates[winning]
  snapshot(updates[winning],usernameA,idA,2,winner)
  await write(jarA,idA,1,recordA,[409])
  snapshot(await session(jarA),usernameA,idA,2,winner)
  snapshot(await request('/member/session',{jar:jarA,expected:[200],secondary:true}),usernameA,idA,2,winner)
  snapshot(await session(jarB),usernameB,idB,1,recordB)

  // Reject changing another account's session and revoke every tested token.
  await logout(jarA,idB,[403])
  snapshot(await session(jarB),usernameB,idB,1,recordB)
  const capturedA={cookie:jarA.cookie}
  await logout(jarA,idA)
  same(jarA.cookie,'','logout must clear the browser session')
  await session(capturedA,[401])
  await session(jarA,[401])
  snapshot(await login(usernameA,passwordA,jarA),usernameA,idA,2,winner)
  const previous={cookie:jarA.cookie}
  snapshot(await login(usernameA,passwordA,jarA),usernameA,idA,2,winner)
  assert.ok(jarA.cookie!==previous.cookie,'login must issue a fresh token')
  await session(previous,[401])
  const capturedB={cookie:jarB.cookie}
  await logout(jarB,idB)
  await session(capturedB,[401])
  await logout(jarA,idA)
  await session(jarA,[401])

  // A browser can end its own other logins without listing tokens, changing
  // its workspace revision, or signing out any unrelated account.
  await request('/member/check',{expected:[401]})
  await sessions(plain,[401])
  await closeOthers(plain,idA,[401])
  const first={cookie:''},second={cookie:''},third={cookie:''},other={cookie:''}
  await login(usernameA,passwordA,first)
  await login(usernameA,passwordA,second)
  await login(usernameA,passwordA,third)
  await login(usernameB,passwordB,other)
  const {data:overview}=await sessions(first,[200],true)
  assert.deepEqual(Object.keys(overview).sort(),['canChangePassword','expiresAt','otherSessions'])
  assert.equal(overview.canChangePassword,true)
  assert.equal(overview.otherSessions,2)
  const remaining=overview.expiresAt-Math.floor(Date.now()/1000)
  assert.ok(remaining>28000&&remaining<=28800)
  await closeOthers(first,idB,[403])
  await request('/member/sessions/close-others',{jar:first,expected:[405]})
  await request('/member/sessions/close-others',{method:'POST',jar:first,body:{workspaceId:idA,otherSessions:2},expected:[400]})
  assert.equal((await sessions(second)).data.otherSessions,2)
  assert.deepEqual((await closeOthers(first,idA,[200],true)).data,{closedSessions:2})
  assert.deepEqual((await closeOthers(first,idA)).data,{closedSessions:0})
  const refreshed=(await sessions(first)).data
  assert.equal(refreshed.expiresAt,overview.expiresAt)
  assert.equal(refreshed.otherSessions,0)
  await request('/member/check',{jar:first,expected:[204],secondary:true})
  await request('/member/check',{jar:second,expected:[401]})
  await session(second,[401])
  await sessions(third,[401],true)
  await write(third,idA,2,recordA,[401])
  snapshot(await session(first),usernameA,idA,2,winner)
  snapshot(await session(other),usernameB,idB,1,recordB)

  // Two nearly simultaneous requests must never revoke one another.
  const competitor={cookie:''}
  await login(usernameA,passwordA,competitor)
  const results=await Promise.all([closeOthers(first,idA,[200,401]),closeOthers(competitor,idA,[200,401],true)])
  assert.deepEqual(results.map(r=>r.code).sort(),[200,401])
  assert.equal(results.find(r=>r.code===200).data.closedSessions,1)
  const preserved=results[0].code===200?first:competitor
  snapshot(await session(preserved),usernameA,idA,2,winner)

  // Both independent logins reauthenticate. Only one replacement can
  // commit, and both old cookies must be unusable on every replica.
  const choices=[randomBytes(23).toString('hex'),randomBytes(25).toString('hex')]
  passwords.push(...choices)
  const alternate={cookie:''}
  await login(usernameA,passwordA,alternate)
  const before=[preserved,alternate].map(jar=>({...jar}))
  await changePassword(plain,idA,passwordA,choices[0],[401])
  await changePassword(preserved,idB,passwordA,choices[0],[403])
  await changePassword(preserved,idA,passwordA,passwordA,[400])
  await changePassword(preserved,idA,passwordA,'short',[400])
  await changePassword(preserved,idA,choices[0],choices[1],[422],true)
  await request('/member/password',{jar:preserved,expected:[405]})
  await request('/member/password',{method:'POST',jar:preserved,expected:[400],
    body:{workspaceId:idA,currentPassword:passwordA,newPassword:choices[0],extra:true}})
  await request('/member/session',{jar:preserved,expected:[403],headers:{Cookie:preserved.cookie+'; '+alternate.cookie}})
  assert.equal((await sessions(alternate)).data.otherSessions,1)
  const changed=await Promise.all([preserved,alternate].map((jar,i)=>
    changePassword(jar,idA,passwordA,choices[i],[204,401,422],i===1)))
  assert.equal(changed.filter(r=>r.code===204).length,1)
  const winnerIndex=changed.findIndex(r=>r.code===204)
  assert.ok(![preserved,alternate][winnerIndex].cookie,'successful password change must clear the current session')
  for(const old of before){
    await session(old,[401])
    await request('/member/check',{jar:old,expected:[401],secondary:true})
    await write(old,idA,2,recordA,[401])
  }
  const fresh={cookie:''}
  await login(usernameA,passwordA,fresh,[401])
  await login(usernameA,choices[1-winnerIndex],fresh,[401])
  snapshot(await login(usernameA,choices[winnerIndex],fresh),usernameA,idA,2,winner)
  assert.equal((await sessions(fresh,[200],true)).data.otherSessions,0)
  snapshot(await session(other),usernameB,idB,1,recordB)
  await logout(fresh,idA)
  await logout(other,idB)
}
