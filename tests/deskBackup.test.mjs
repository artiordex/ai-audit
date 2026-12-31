import test from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import {
  BACKUP_MAX_BYTES, backupSummary, deskEditLimit, deskStorageKey, deserializeBackup, initialDesk,
  parseStoredDesk, serializeBackup, validDesk, writeDesk,
} from '../src/deskBackup.ts'

const example = () => ({
  ...initialDesk(),
  company:'growth',
  saved:['growth:law:법령:273195','early:seoul-ir'],
  steps:['growth:seoul-ir:1:0','early:demo-ai:2:100'],
  applications:{
    'growth:seoul-ir:1':{stage:'preparing',next:'2027-01-03'},
    'early:demo-ai:2':{stage:'applied',next:''},
  },
  simulation:true,
})
const backup = (overrides = {}) => ({
  format:'kguard-desk',version:1,scope:'local',desk:example(),...overrides,
})
const decode = (value,scope='local') => deserializeBackup(JSON.stringify(value),scope)

test('versioned roundtrip preserves each company, interest, step, application status and follow-up date', () => {
  const original = example()
  const file = serializeBackup(original,'local')
  assert.deepEqual(JSON.parse(file),backup())
  assert.deepEqual(deserializeBackup(file,'local'),{ok:true,desk:original})
  assert.deepEqual(backupSummary(original),{companies:3,saved:2,applications:2,schedules:1,steps:2})
  assert.notStrictEqual(deserializeBackup(file,'local').desk,original)
})

test('preferences survive a web backup and browser reload without migrating older profiles', () => {
  const desk = initialDesk()
  desk.profiles.early.preferences = {audience:'startup',interests:['startup','funds']}
  assert.deepEqual(deserializeBackup(serializeBackup(desk,'web'),'web'),{ok:true,desk})
  assert.deepEqual(parseStoredDesk(JSON.stringify(desk),'web'),desk)
  assert.equal(Object.hasOwn(desk.profiles.team,'preferences'),false)
  desk.profiles.early.preferences.interests.push('startup')
  assert.equal(validDesk(desk,'web'),false)
  assert.deepEqual(parseStoredDesk(JSON.stringify(desk),'web').profiles.early,initialDesk().profiles.early)
})

test('web and local snapshots are isolated by storage key and export scope', () => {
  assert.equal(deskStorageKey('local'),'kguard.policy.v1')
  assert.equal(deskStorageKey('web'),'kguard.web.v1')
  assert.deepEqual(deserializeBackup(serializeBackup(initialDesk(),'web'),'local'),{ok:false,reason:'scope'})
  assert.deepEqual(deserializeBackup(serializeBackup(example(),'local'),'web'),{ok:false,reason:'scope'})
  assert.throws(()=>serializeBackup(example(),'web'))
  assert.equal(parseStoredDesk(JSON.stringify(example()),'web').simulation,false)
})

test('rejects an invalid envelope, unknown fields and unsupported versions', () => {
  const malformed = [
    {format:'kguard-desk',version:1},
    backup({format:'unrelated'}),backup({version:2}),backup({scope:'unknown'}),
    backup({notes:'synthetic memo'}),backup({desk:{...example(),workspace:{}}}),
    backup({desk:{...example(),profiles:{...example().profiles,extra:{}}}}),
  ]
  for (const value of malformed) assert.deepEqual(decode(value),{ok:false,reason:'format'})
  assert.deepEqual(deserializeBackup('{','local'),{ok:false,reason:'format'})
})

test('strict backup validates record keys, duplicates, enum values and calendar dates', () => {
  const original = example()
  const values = [
    {...original,company:'__proto__'},
    {...original,saved:['growth:sample@example.invalid']},
    {...original,saved:['early:seoul-ir','early:seoul-ir']},
    {...original,steps:['early:demo-ai:2']},
    {...original,steps:['early:demo-ai:2:0','early:demo-ai:2:0']},
    {...original,applications:{'other:seoul-ir:1':{stage:'watch',next:''}}},
    {...original,applications:{'early:seoul-ir:1':{stage:'waiting',next:''}}},
    {...original,applications:{'early:seoul-ir:1':{stage:'watch',next:'2027-02-29'}}},
    {...original,applications:{'early:seoul-ir:1':{stage:'watch',next:'2027-02-01T12:00:00Z'}}},
    {...original,applications:{'early:seoul-ir:1':{stage:'watch',next:'',subject:'synthetic example'}}},
    {...original,profiles:{...original.profiles,team:{...original.profiles.team,region:'unknown-region'}}},
    {...original,profiles:{...original.profiles,team:{...original.profiles.team,founded:'2025-01-01'}}},
    {...original,profiles:{...original.profiles,early:{...original.profiles.early,founded:'2024-04-31'}}},
    {...original,profiles:{...original.profiles,early:{...original.profiles.early,services:['wrong-format']}}},
    {...original,profiles:{...original.profiles,early:{...original.profiles.early,name:'synthetic company'}}},
    {...original,simulation:'true'},
  ]
  for (const desk of values) {
    assert.equal(validDesk(desk,'local'),false)
    assert.deepEqual(decode(backup({desk})),{ok:false,reason:'format'})
    assert.throws(()=>serializeBackup(desk,'local'))
  }
})

test('rejects oversized imports, including multibyte JSON under the character limit', () => {
  assert.deepEqual(deserializeBackup(' '.repeat(BACKUP_MAX_BYTES+1),'local'),{ok:false,reason:'size'})
  assert.deepEqual(deserializeBackup(JSON.stringify('가'.repeat(200000)),'local'),{ok:false,reason:'size'})
  const tooMany = {...example(),saved:Array.from({length:2001},(_,i)=>'early:law:법령:'+i)}
  assert.deepEqual(decode(backup({desk:tooMany})),{ok:false,reason:'format'})
})

test('legacy local records load safely with defaults and deduplicated IDs', () => {
  const legacy = {
    company:'growth',simulation:true,
    profiles:{growth:{region:'부산',size:'small',sector:'industry',founded:'2019-05-06',services:[]}},
    saved:['growth:seoul-ir','growth:seoul-ir','BAD'],
    steps:['growth:seoul-ir:1:0'],
    applications:{'growth:seoul-ir:1':{stage:'preparing',next:'2027-02-30'}},
  }
  const loaded = parseStoredDesk(JSON.stringify(legacy),'local')
  assert.equal(loaded.company,'growth')
  assert.deepEqual(loaded.saved,['growth:seoul-ir'])
  assert.deepEqual(loaded.applications,{'growth:seoul-ir:1':{stage:'preparing',next:''}})
  assert.equal(loaded.profiles.early.region,'서울')
  assert.equal(loaded.profiles.growth.founded,'2019-05-06')
  assert.equal(validDesk(loaded,'local'),true)
  assert.deepEqual(parseStoredDesk(null,'local'),initialDesk())
  assert.throws(()=>parseStoredDesk('{','local'))
})

function memoryStorage() {
  const values = new Map()
  return {
    getItem:key=>values.get(key)??null,
    setItem:(key,value)=>values.set(key,value),
  }
}

test('guest limits preserve every company and allow an existing date to be edited immediately',()=>{
  const desk=initialDesk()
  desk.applications=Object.fromEntries(Array.from({length:499},(_,i)=>
    ['team:prior:'+(i+1),{stage:'done',next:''}]))
  desk.applications['early:guide:2']={stage:'watch',next:'2026-12-27'}
  desk.saved=Array.from({length:2000},(_,i)=>'growth:law:법령:'+(i+1))
  desk.steps=Array.from({length:2000},(_,i)=>'team:prior:'+(i+1)+':0')
  assert.equal(deskEditLimit(desk),undefined)
  for(const scope of ['web','local']){
    const storage=memoryStorage()
    const stored=writeDesk(storage,scope,null,desk)
    assert.equal(stored.status,'saved')
    for(const [patch,hint] of [
      [{applications:{...desk.applications,'early:sample:1':{stage:'preparing',next:''}}},/제도 확인일.*500건/],
      [{saved:[...desk.saved,'early:sample']},/관심 자료.*해제/],
      [{steps:[...desk.steps,'early:sample:1:0']},/확인 항목.*해제/],
    ]){
      const next={...desk,...patch}
      assert.match(deskEditLimit(next),hint)
      assert.equal(writeDesk(storage,scope,stored.raw,next).status,'invalid')
      assert.ok(storage.getItem(deskStorageKey(scope))===stored.raw)
    }
    const corrected=parseStoredDesk(stored.raw,scope)
    corrected.applications['early:guide:2'].next='2026-12-28'
    assert.equal(deskEditLimit(corrected),undefined)
    const saved=writeDesk(storage,scope,stored.raw,corrected)
    assert.equal(saved.status,'saved')
    assert.ok(isDeepStrictEqual(parseStoredDesk(saved.raw,scope),corrected))
  }
})

test('a valid restore writes only its own namespace and stale snapshots fail before replacing records', () => {
  const storage = memoryStorage()
  const localRaw = JSON.stringify(example())
  storage.setItem(deskStorageKey('local'),localRaw)
  const next = {...initialDesk(),saved:['early:seoul-ir']}
  const saved = writeDesk(storage,'web',null,next)
  assert.deepEqual(saved,{status:'saved',raw:JSON.stringify(next)})
  assert.equal(storage.getItem(deskStorageKey('local')),localRaw)
  const stale = writeDesk(storage,'web',null,initialDesk())
  assert.deepEqual(stale,{status:'conflict',raw:saved.raw})
  assert.equal(storage.getItem(deskStorageKey('web')),saved.raw)
  const restore = writeDesk(storage,'web',saved.raw,initialDesk())
  assert.equal(restore.status,'saved')
  assert.deepEqual(JSON.parse(storage.getItem(deskStorageKey('web'))),initialDesk())
})

test('validation and browser storage failures preserve the existing raw data', () => {
  const storage = memoryStorage()
  const key = deskStorageKey('local')
  const existing = JSON.stringify(example())
  storage.setItem(key,existing)
  assert.deepEqual(writeDesk(storage,'local',existing,{...example(),saved:['invalid']}),{status:'invalid'})
  const blocked = {getItem:storage.getItem,setItem(){throw new Error('quota')}}
  assert.deepEqual(writeDesk(blocked,'local',existing,initialDesk()),{status:'unavailable'})
  assert.equal(storage.getItem(key),existing)
  assert.deepEqual(writeDesk({getItem(){throw new Error('unavailable')},setItem:storage.setItem},
    'local',existing,initialDesk()),{status:'unavailable'})
  assert.equal(storage.getItem(key),existing)
})
