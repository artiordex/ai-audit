import assert from 'node:assert/strict'
import test from 'node:test'
import {readApplications,missingDocuments} from '../src/company.ts'
import {initialDesk,validDesk} from '../src/deskBackup.ts'
import {extractRecord,memberDesk,validRecord} from '../src/memberRecord.ts'
import {savedProgress} from '../src/progress.ts'
import {mentorWork} from '../src/mentorPersonalization.ts'
import {library} from '../src/library.ts'

const today='2026-12-27'
const key='early:seoul-ir:1'
const item=library({revision:1,editions:[]},false).find(row=>row.id==='seoul-ir')
const sample={stage:'watch',next:'',documents:{business:'missing',form:'ready',plan:'missing'}}

test('only selected document categories and statuses enter a member record or backup',()=>{
  const desk=initialDesk()
  desk.applications[key]=structuredClone(sample)
  const record=extractRecord(desk,'early')
  assert.deepEqual(memberDesk(record,'early').applications[key],sample)
  assert.deepEqual(readApplications(desk.applications)[key],sample)
  assert.ok(validDesk(desk,'web'))
  for(const documents of [{other:'arbitrary text'},{extra:'ready'},{plan:true},null,[],{plan:undefined}]){
    const next={...sample,documents}
    assert.equal(validRecord({...record,applications:{[key]:next}},'early'),false)
    assert.equal(readApplications({[key]:next})[key].documents,undefined)
  }
})

test('document-only work surfaces in the saved list and mentor for its exact owner and edition',()=>{
  const desk=initialDesk()
  desk.applications[key]=structuredClone(sample)
  const reminder=()=>savedProgress([item],desk,today).records.get(item)
  const next=()=>mentorWork(item,desk,today)
  assert.deepEqual(missingDocuments(sample),['사업계획서','사업자등록증'])
  assert.equal(reminder().task,'미준비 서류 · 사업계획서, 사업자등록증')
  assert.ok(next().started)
  assert.deepEqual(next().missing,missingDocuments(sample))
  desk.applications[key].documents.plan='ready'
  assert.equal(reminder().task,'미준비 서류 · 사업자등록증')
  assert.deepEqual(next().missing,['사업자등록증'])
  const newer={...item,n:{...item.n,version:2}}
  assert.equal(mentorWork(newer,desk,today).missing,undefined)
  desk.applications[key].stage='awarded'
  assert.equal(next().missing,undefined)
  assert.doesNotMatch(reminder().task,/미준비 서류/)
  desk.company='growth'
  assert.equal(reminder(),undefined)
  assert.equal(next().started,false)
})
