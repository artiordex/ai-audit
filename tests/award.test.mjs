import test from 'node:test'
import assert from 'node:assert/strict'
import { applicationKey, awardKeys, postAward, readApplications } from '../src/company.ts'
import {
  backupSummary, deserializeBackup, initialDesk, parseStoredDesk, serializeBackup, validDesk,
} from '../src/deskBackup.ts'

const awardRecord = {stage:'awarded',next:'2027-01-05',due:{
  agreement:'2026-12-01',spending:'2027-01-10',settlement:'2028-02-29',
}}
const appId = 'early:demo-ai:1'
const deskWith = app => ({...initialDesk(),applications:{[appId]:app}})
const decode = app => deserializeBackup(JSON.stringify({format:'kguard-desk',version:1,scope:'web',desk:deskWith(app)}),'web')

test('each award obligation is stored against its own company, notice edition and checklist index',()=>{
  assert.equal(awardKeys.length,postAward.length)
  const desk = deskWith(awardRecord)
  desk.steps.push(appId+':100',appId+':102')
  const separateIds = [applicationKey('growth',{id:'demo-ai',version:1}),applicationKey('early',{id:'demo-ai',version:2})]
  for (const id of separateIds) desk.applications[id] = {stage:'awarded',next:'',due:{}}
  const restored = parseStoredDesk(JSON.stringify(desk),'web')
  assert.deepEqual(restored,desk)
  assert.deepEqual(deserializeBackup(serializeBackup(desk,'web'),'web'),{ok:true,desk})
  assert.equal(backupSummary(desk).schedules,4)
  assert.equal(backupSummary(desk).steps,2)
})

test('award dates remain stored through lifecycle changes, including closed records',()=>{
  for (const stage of ['preparing','applied','declined','done']) {
    const app = {...awardRecord,stage}
    const desk = deskWith(app)
    assert.equal(validDesk(desk,'web'),true)
    assert.deepEqual(decode(app),{ok:true,desk})
    assert.deepEqual(parseStoredDesk(JSON.stringify(desk),'web').applications[appId],app)
    assert.equal(backupSummary(desk).schedules,4)
  }
})

test('version-one backup still accepts legacy records without due and allows cleared obligations',()=>{
  for (const app of [{stage:'awarded',next:''},{stage:'awarded',next:'',due:{}},
    {stage:'awarded',next:'',due:{settlement:'2027-03-31'}}]) {
    assert.deepEqual(decode(app),{ok:true,desk:deskWith(app)})
    assert.deepEqual(readApplications({[appId]:app}),{[appId]:app})
  }
})

test('malformed dates and unrecognized due keys cannot enter an explicitly restored snapshot',()=>{
  for (const due of [null,[], '2027-01-01', {spending:''},{agreement:'2027-02-29'},
    {settlement:'2027-01-01T00:00:00Z'},{spending:42},{report:'2027-01-01'},
    JSON.parse('{"__proto__":"2027-01-01"}')]) {
    const app = {...awardRecord,due}
    assert.equal(validDesk(deskWith(app),'web'),false)
    assert.deepEqual(decode(app),{ok:false,reason:'format'})
    assert.throws(()=>serializeBackup(deskWith(app),'web'))
  }
})

test('tolerant storage reading retains only recognized obligation dates',()=>{
  const input = {...awardRecord,due:{
    agreement:'2026-11-30',spending:'2027-02-30',settlement:'',other:'synthetic example',
  },extra:'synthetic example'}
  const expected = {...awardRecord,due:{agreement:'2026-11-30'}}
  assert.deepEqual(readApplications({[appId]:input}),{[appId]:expected})
  const restored = parseStoredDesk(JSON.stringify(deskWith(input)),'web')
  assert.deepEqual(restored.applications,{[appId]:expected})
  assert.equal(validDesk(restored,'web'),true)
})
