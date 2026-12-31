import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { initialDesk, parseStoredDesk, serializeBackup, validDesk } from '../src/deskBackup.ts'
import { extractRecord, memberDesk, memberWriteFits, prepareMemberEdit, validRecord } from '../src/memberRecord.ts'
import { compareMemberChanges } from '../src/memberChanges.ts'
import { nearLimitRecord, writeBytes } from './member-write-fixture.mjs'
import { gateway } from '../scripts/web-members.mjs'
import memberWrite from '../src/member-write-limit.json' with {type:'json'}

test('only the owning member record can hydrate review progress and its alert receipts',()=>{
  const desk=initialDesk()
  const key='early:law:행정규칙:00098:AIA-3101:SVC-005'
  const entry={stage:'reviewing',due:'2028-02-29',followup:'scope',next:'2028-03-01'}
  desk.impactReviews={[key]:entry}
  const receipt='review-scope:'+key+':2028-03-01:week'
  const record=extractRecord(desk,'early',[receipt])
  const loaded=memberDesk(record,'early')
  assert.deepEqual(loaded.impactReviews,desk.impactReviews)
  loaded.impactReviews[key].stage='recorded'
  assert.equal(record.impactReviews[key].stage,'reviewing')
  record.impactReviews[key].next=''
  assert.equal(entry.next,'2028-03-01')
  assert.ok(validRecord(record,'early'))
  assert.equal(validRecord({...record,readAlerts:[receipt.replace('early','team')]},'early'),false)
  assert.throws(()=>extractRecord(desk,'team'))
  assert.throws(()=>memberDesk(record,'team'))
  for(const scope of ['web','local']){
    assert.ok(!validDesk(desk,scope))
    assert.throws(()=>serializeBackup(desk,scope))
    assert.equal(parseStoredDesk(JSON.stringify(desk),scope).impactReviews,undefined)
  }
  for(const impactReviews of [null,undefined,[],{'team:policy:finance-plan:1:0':entry},
    {[key]:{...entry,note:'extra'}},{[key]:{...entry,stage:'compliant'}}]){
    assert.equal(validRecord({...record,impactReviews},'early'),false)
  }
})

function example() {
  const desk=initialDesk()
  desk.company='growth'
  desk.saved=['early:seoul-ir','growth:seoul-ir','growth:law:법령:273195','team:gangwon-ir']
  desk.steps=['early:seoul-ir:1:0','growth:seoul-ir:1:100','team:gangwon-ir:1:0']
  desk.applications={
    'early:seoul-ir:1':{stage:'preparing',next:''},
    'growth:seoul-ir:1':{stage:'awarded',next:'2028-01-03',due:{agreement:'2028-02-29'}},
    'team:gangwon-ir:1':{stage:'applied',next:''},
  }
  return desk
}

test('extracts only the owned profile and records without changing guest data',()=>{
  const desk=example()
  const before=structuredClone(desk)
  const record=extractRecord(desk,'growth')
  assert.deepEqual(Object.keys(record),['profile','saved','steps','applications'])
  assert.equal(validRecord(record,'growth'),true)
  assert.equal(validRecord(record,'early'),false)
  assert.deepEqual(record.profile,desk.profiles.growth)
  assert.deepEqual(record.saved,['growth:seoul-ir','growth:law:법령:273195'])
  assert.deepEqual(record.steps,['growth:seoul-ir:1:100'])
  assert.deepEqual(record.applications,{'growth:seoul-ir:1':desk.applications['growth:seoul-ir:1']})
  record.profile.services.push('SVC-003')
  record.saved.pop()
  record.applications['growth:seoul-ir:1'].due.agreement='2028-02-28'
  assert.deepEqual(desk,before)
})

test('member desk retains the owned record and clears every other company slot',()=>{
  const record=extractRecord(example(),'growth')
  const desk=memberDesk(record,'growth')
  assert.equal(desk.company,'growth')
  assert.deepEqual(extractRecord(desk,'growth'),record)
  for(const company of ['early','team']){
    assert.deepEqual(desk.profiles[company],{region:'unknown',sector:'unknown',size:'unknown',founded:'',services:[]})
    assert.deepEqual(extractRecord(desk,company).saved,[])
    assert.deepEqual(extractRecord(desk,company).steps,[])
    assert.deepEqual(extractRecord(desk,company).applications,{})
  }
  const fresh=memberDesk(null,'team')
  assert.equal(fresh.company,'team')
  assert.deepEqual(extractRecord(fresh,'team').profile,initialDesk().profiles.team)
  assert.deepEqual(fresh.saved,[])
  assert.throws(()=>memberDesk(record,'early'))
  assert.throws(()=>memberDesk(null,'unknown'))
  assert.throws(()=>memberDesk(undefined,'team'))
  desk.profiles.growth.services.pop()
  assert.notDeepEqual(desk.profiles.growth,record.profile)
})

test('optional preferences are retained for the member and isolated from other profiles',()=>{
  const desk=example()
  desk.profiles.growth.preferences={audience:'sme',interests:['funds','tech']}
  desk.profiles.early.preferences={audience:'startup',interests:['mentoring']}
  const record=extractRecord(desk,'growth')
  assert.deepEqual(record.profile.preferences,desk.profiles.growth.preferences)
  const restored=memberDesk(record,'growth')
  assert.deepEqual(restored.profiles.growth.preferences,desk.profiles.growth.preferences)
  assert.equal(Object.hasOwn(restored.profiles.early,'preferences'),false)
  assert.equal(Object.hasOwn(restored.profiles.team,'preferences'),false)
  assert.deepEqual(extractRecord(restored,'growth'),record)
  record.profile.preferences.interests.push('space')
  assert.equal(validRecord(record,'growth'),true)
  assert.deepEqual(desk.profiles.growth.preferences.interests,['funds','tech'])
  assert.deepEqual(restored.profiles.growth.preferences.interests,['funds','tech'])
})

test('rejects foreign prefixes, unknown fields, non-public service IDs, duplicates and invalid dates',()=>{
  const record=extractRecord(example(),'growth')
  const app=record.applications['growth:seoul-ir:1']
  const invalid=[
    {...record,company:'growth'},
    {...record,profile:{...record.profile,description:'synthetic sample'}},
    {...record,profile:{...record.profile,preferences:null}},
    {...record,profile:{...record.profile,preferences:{audience:'sme',interests:['funds','funds']}}},
    {...record,profile:{...record.profile,preferences:{audience:'sme',interests:['funds'],note:'synthetic sample'}}},
    {...record,profile:{...record.profile,services:['SVC-006']}},
    {...record,profile:{...record.profile,services:['SVC-001','SVC-001']}},
    {...record,profile:{...record.profile,founded:'2024-02-30'}},
    {...record,profile:{...record.profile,founded:'9999-01-01'}},
    {...record,profile:{...record.profile,size:'planned'}},
    {...record,saved:['growth:seoul-ir','early:seoul-ir']},
    {...record,saved:['growth:law:법령:12:3']},
    {...record,saved:['growth:seoul-ir','growth:seoul-ir']},
    {...record,steps:['team:seoul-ir:1:100']},
    {...record,steps:['growth:seoul-ir:12345:100']},
    {...record,applications:{'early:seoul-ir:1':app}},
    {...record,applications:{'growth:seoul-ir:1':{...app,next:'2027-02-29'}}},
    {...record,applications:{'growth:seoul-ir:1':{...app,due:{agreement:''}}}},
    {...record,applications:{'growth:seoul-ir:1':{...app,due:{unknown:'2027-01-01'}}}},
    {...record,applications:{'growth:seoul-ir:1':{...app,notes:'synthetic sample'}}},
  ]
  for (const item of invalid){
    assert.equal(validRecord(item,'growth'),false)
    assert.throws(()=>memberDesk(item,'growth'))
  }
  assert.equal(validRecord(record,'__proto__'),false)
})

test('validates record bounds independently from company prefix',()=>{
  const record=extractRecord(example(),'growth')
  assert.equal(validRecord({...record,saved:Array.from({length:2001},(_,i)=>'growth:law:법령:'+i)},'growth'),false)
  const tooMany=Object.fromEntries(Array.from({length:501},(_,i)=>['growth:example:'+i,{stage:'watch',next:''}]))
  assert.equal(validRecord({...record,applications:tooMany},'growth'),false)
  const desk=example()
  desk.profiles.growth.services.push('SVC-006')
  assert.throws(()=>extractRecord(desk,'growth'))
})

test('rejecting a 501st application keeps an in-flight checklist edit mergeable across tabs',()=>{
  const desk=memberDesk(null,'early')
  desk.applications=Object.fromEntries(Array.from({length:500},(_,i)=>
    ['early:prior:'+(i+1),{stage:'done',next:''}]))
  const base=extractRecord(desk,'early')
  const remote={...base,readAlerts:['deadline:sample:1:2026-12-27:today']}
  const first=prepareMemberEdit(desk,{steps:['early:sample:1:0']},'early')
  assert.ok(first.ok)
  const added={stage:'preparing',next:'2026-12-27',documents:{form:'missing'}}
  const rejected=prepareMemberEdit(first.desk,{applications:{...desk.applications,'early:sample:1':added}},'early')
  assert.equal(rejected.ok,false)
  assert.match(rejected.message,/신청 기록.*제도 확인일.*500건.*수정/)
  const pending=extractRecord(first.desk,'early')
  assert.ok(isDeepStrictEqual(pending.applications,base.applications))
  assert.deepEqual(desk.steps,[])
  const {summary,merged}=compareMemberChanges('early',base,pending,remote)
  assert.equal(summary.outcome,'merge')
  assert.deepEqual(merged.steps,['early:sample:1:0'])
  assert.deepEqual(merged.readAlerts,remote.readAlerts)
  assert.ok(isDeepStrictEqual(merged.applications,base.applications))
  const next=prepareMemberEdit(memberDesk(merged,'early'),
    {applications:{...merged.applications,'early:prior:500':added}},'early',merged.readAlerts)
  assert.ok(next.ok)
  assert.deepEqual(next.desk.applications['early:prior:500'],added)
  assert.equal(base.applications['early:prior:500'].stage,'done')
})

test('member limits reject only the extra item and keep valid edits available',()=>{
  const desk=memberDesk(null,'growth')
  desk.saved=Array.from({length:2000},(_,i)=>'growth:law:법령:'+(i+1))
  desk.steps=Array.from({length:2000},(_,i)=>'growth:sample:'+(i+1)+':0')
  const before=extractRecord(desk,'growth')
  for(const [field,extra,label] of [['saved','growth:sample',/관심.*2000.*해제/],['steps','growth:sample:1:1',/확인 항목.*2000.*해제/]]){
    const rejected=prepareMemberEdit(desk,{[field]:[...desk[field],extra]},'growth')
    assert.equal(rejected.ok,false)
    assert.match(rejected.message,label)
    const corrected=prepareMemberEdit(desk,{[field]:[...desk[field].slice(1),extra]},'growth')
    assert.ok(corrected.ok)
    assert.equal(corrected.desk[field].at(-1),extra)
  }
  assert.equal(prepareMemberEdit(desk,{company:'early'},'growth').ok,false)
  assert.equal(prepareMemberEdit(desk,{steps:['early:sample:1:0']},'growth').ok,false)
  assert.equal(prepareMemberEdit(desk,{applications:{'growth:sample:1':{stage:'applied',next:'2027-02-29'}}},'growth').ok,false)
  assert.ok(isDeepStrictEqual(extractRecord(desk,'growth'),before))
})

test('member edits and the gateway use the full UTF-8 request size including revision growth',async()=>{
  const record=nearLimitRecord(0,9)
  const desk=memberDesk(record,'early')
  assert.ok(validRecord(record,'early'))
  assert.equal(writeBytes(record,9),memberWrite.maxBodyBytes)
  assert.equal(writeBytes(record,10),memberWrite.maxBodyBytes+1)
  assert.ok(JSON.stringify(record).length<memberWrite.maxBodyBytes)
  // No server or fetch. A closed admission queue halts every in-budget
  // request before forwarding. Oversized requests never reach that queue.
  const handle=gateway(0,'',null,{enter(){return undefined}})
  for(const revision of [9,10]){
    let status
    const request={url:'/member/desk',method:'PUT',socket:{localPort:1234},resume(){},headers:{
      host:'127.0.0.1:1234',origin:'http://127.0.0.1:1234','x-kguard-request':'1',
      'content-type':'application/json','content-length':String(writeBytes(record,revision)),
    }}
    await handle(request,{writeHead(code){status=code},end(){}})
    assert.equal(status,revision===9?503:413)
    assert.equal(memberWriteFits(record,revision),revision===9)
    const next=prepareMemberEdit(desk,{},'early',record.readAlerts,revision)
    assert.equal(next.ok,revision===9)
    if(!next.ok)assert.match(next.message,/저장 용량.*해제/)
  }
  const trimmed=prepareMemberEdit(desk,{steps:desk.steps.slice(1)},'early',record.readAlerts,10)
  assert.ok(trimmed.ok)
  assert.equal(desk.steps.length,2000)
  assert.equal(trimmed.desk.steps.length,1999)
})
