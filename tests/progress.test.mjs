import test from 'node:test'
import assert from 'node:assert/strict'
import { applicationKey, postAward } from '../src/company.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { compareProgress, savedProgress } from '../src/progress.ts'

const today='2026-12-26'
function notice(id,changes={}) {
  const n={id,title:id,kind:'support',version:1,checklist:['항목 A','항목 B'],...changes}
  return {id,kind:n.kind,n,href:'/support/'+id+'/',title:id}
}
const item=notice('sample',{end:'2027-01-10'})
const key=applicationKey('early',item.n)
function current(desk) {
  return savedProgress([item],desk,today).records.get(item)
}

test('a bookmark follows the current edition but older activity and other companies stay separate',()=>{
  const desk=initialDesk()
  const next=notice(item.id,{version:2})
  desk.applications[key]={stage:'preparing',next:today}
  desk.steps=[key+':0']
  assert.equal(current(desk).task,'항목 B')
  assert.equal(current(desk).checked,1)
  assert.equal(savedProgress([next],desk,today).records.size,0)
  desk.saved=['early:sample']
  const {records}=savedProgress([next],desk,today)
  assert.equal(records.get(next).stage,'interest')
  assert.equal(records.get(next).checked,0)
  desk.company='growth'
  assert.equal(current(desk),undefined)
})

test('an earlier collected edition stays visible with its own record and dates after cancellation',()=>{
  const desk=initialDesk()
  const source={bizinfo:'PBLN_000000000000001',checked:today}
  const previous=notice('collected',{status:'active',source,published:'2026-12-20',end:'2027-01-05'})
  const revised=notice('collected',{status:'cancelled',source,version:2,published:'2026-12-25',previous:previous.n,end:'2027-01-15'})
  const oldKey=applicationKey('early',previous.n)
  const currentKey=applicationKey('early',revised.n)
  desk.applications[oldKey]={stage:'preparing',next:'2027-01-02'}
  desk.steps=[oldKey+':0']
  const first=savedProgress([revised],desk,today)
  assert.equal(first.records.get(revised).stage,'interest')
  assert.equal(first.records.get(revised).checked,0)
  assert.equal(first.records.get(revised).archiveCount,1)
  assert.equal(first.records.get(revised).task,undefined)
  assert.equal(first.records.get(revised).event,undefined)
  assert.deepEqual(first.events.map(event=>[event.version,event.kind]),[[1,'followup']])
  desk.applications[currentKey]={stage:'preparing',next:''}
  const second=savedProgress([revised],desk,today)
  assert.match(second.records.get(revised).task,/취소/)
  assert.equal(second.records.get(revised).checked,0)
  assert.equal(second.records.get(revised).archiveCount,1)
  desk.company='growth'
  assert.equal(savedProgress([revised],desk,today).records.size,0)
})

test('benefit and policy checklists can be resumed without setting an application stage',()=>{
  const desk=initialDesk()
  const items=['benefit','policy'].map(kind=>notice(kind,{kind}))
  const law={id:'law:법령:123',kind:'law'}
  desk.saved=['early:'+law.id]
  desk.steps=items.map(i=>applicationKey(desk.company,i.n)+':0')
  const {records,events}=savedProgress([...items,law],desk,today)
  assert.equal(records.get(law).stage,'interest')
  for(const n of items){
    assert.equal(records.get(n).stage,'watch')
    assert.equal(records.get(n).task,'항목 B')
  }
  assert.deepEqual(events,[])
})

test('unbookmarked benefit checks and retained award dates keep the current deadline on both views',()=>{
  const desk=initialDesk()
  const benefit=notice('benefit',{kind:'benefit',end:today})
  desk.steps=['early:benefit:1:0']
  desk.applications[key]={stage:'watch',next:'',due:{agreement:'2027-02-11'}}
  const {records,events}=savedProgress([item,benefit],desk,today)
  assert.deepEqual(events.map(e=>[e.kind,e.date]),[['deadline',today],['deadline',item.n.end]])
  for(const n of [benefit,item]){
    assert.equal(records.get(n).stage,'watch')
    assert.equal(records.get(n).event.date,n.n.end)
  }
})

test('awarded notices present the nearest outstanding task and keep preparation checks separate',()=>{
  const desk=initialDesk()
  desk.applications[key]={stage:'awarded',next:'2027-02-14',due:{agreement:'2027-01-04',settlement:today}}
  desk.steps=[key+':0']
  assert.equal(current(desk).task,postAward[2])
  assert.equal(current(desk).checked,0)
  desk.steps.push(key+':102')
  assert.equal(current(desk).task,postAward[0])
  assert.equal(current(desk).event.date,'2027-01-04')
  desk.steps.push(key+':100',key+':101')
  assert.equal(current(desk).task,undefined)
  assert.equal(current(desk).event.kind,'award')
  assert.equal(current(desk).checked,3)
  desk.steps.pop()
  assert.equal(current(desk).task,postAward[1])
})

test('closed records retain their status without a task or reminder',()=>{
  const desk=initialDesk()
  for(const stage of ['declined','done']) {
    desk.applications[key]={stage,next:today,due:{agreement:today}}
    assert.equal(current(desk).stage,stage)
    assert.equal(current(desk).event,undefined)
    assert.equal(current(desk).task,undefined)
  }
})

test('expired recruitment does not override a private reminder or encourage a late application',()=>{
  const desk=initialDesk()
  desk.applications[key]={stage:'preparing',next:'2026-12-27'}
  const past=notice(item.id,{end:'2026-12-20'})
  const {records}=savedProgress([past],desk,today)
  assert.equal(records.get(past).event.kind,'followup')
  assert.match(records.get(past).task,/접수가 끝/)
  desk.applications[key].stage='applied'
  assert.match(current(desk).task,/선정 결과/)
})

test('earliest pending date sorts first, then active undated records, bookmarks and closed records',()=>{
  const desk=initialDesk()
  const stages=['done','watch','preparing','awarded','applied']
  const items=stages.map(stage=>notice(stage))
  desk.saved=['early:watch']
  items.forEach(({n})=>{
    desk.applications[applicationKey(desk.company,n)]={stage:n.id,next:n.id==='applied'?today:'',
      ...(n.id==='awarded'?{due:{spending:'2026-12-24'}}:{})}
  })
  const {records}=savedProgress(items,desk,today)
  assert.deepEqual([...records.values()].sort(compareProgress).map(r=>r.stage),
    ['awarded','applied','preparing','interest','done'])
})
