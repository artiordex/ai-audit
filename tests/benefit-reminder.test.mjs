import assert from 'node:assert/strict'
import test from 'node:test'
import {agendaLabel,agendaWorkHref,buildAgenda,editBenefitDate,noticeActivity} from '../src/agenda.ts'
import {applicationKey} from '../src/company.ts'
import {initialDesk} from '../src/deskBackup.ts'
import {individualBenefits} from '../src/individualBenefits.ts'
import {savedProgress} from '../src/progress.ts'
import {myActivity} from '../src/myActivity.ts'
import {buildNextWork} from '../src/nextWork.ts'
import {memberAlerts,validReceipts} from '../src/alerts.ts'
import {extractRecord,memberDesk,validRecord} from '../src/memberRecord.ts'

const today='2026-12-27',tomorrow='2026-12-28'
function benefit(patch={}){
  const n={...individualBenefits.find(n=>n.id==='housing-benefit'),...patch}
  return {id:n.id,kind:n.kind,n,title:n.title,agency:n.agency,href:'/benefits/'+n.id+'/'}
}
const entry=benefit()
const key=applicationKey('early',entry.n)
function scheduled(value=tomorrow){
  const desk=initialDesk()
  desk.applications=editBenefitDate(entry.n,desk,value)
  return desk
}

test('my page lists unfinished guide checks and existing business work with separate destinations',()=>{
  const desk=scheduled()
  const program=benefit({id:'sample-program',kind:'support',version:2,start:today,end:'2026-12-31'})
  program.href='/support/sample-program/'
  desk.applications[applicationKey(desk.company,program.n)]={stage:'preparing',next:'2026-12-30'}
  const guideLabel=(checked)=>'제도 확인 '+checked+'/'+entry.n.checklist.length
  const activity=()=>myActivity(savedProgress([program,entry],desk,today).records,today)
  const links=()=>activity().map(row=>[row.label,row.href])
  const support=['신청 준비 중',program.href+'?work=1&version=2&focus=stage']
  assert.deepEqual(links(),[[guideLabel(0),entry.href+'?work=1&version=1&focus=check-0'],support])
  desk.steps=[key+':1',key+':2']
  assert.deepEqual(links()[0],[guideLabel(2),entry.href+'?work=1&version=1&focus=check-0'])
  desk.steps=[key+':0']
  assert.deepEqual(links()[0],[guideLabel(1),entry.href+'?work=1&version=1&focus=check-1'])
  desk.steps=entry.n.checklist.map((_,i)=>key+':'+i)
  assert.deepEqual(links(),[support])
  assert.equal(buildAgenda([entry],desk,today)[0].date,tomorrow)
  desk.company='growth'
  assert.deepEqual(links(),[])
})

test('my page distinguishes bookmarked, corrected, ended, stale and withdrawn guides',()=>{
  const desk=initialDesk()
  const current=(n,day=today)=>myActivity(savedProgress([n],desk,day).records,day)
  desk.saved=['early:'+entry.id]
  assert.deepEqual(current(entry),[])
  desk.steps=[key+':0']
  assert.deepEqual(current(benefit({version:2,previous:entry.n,status:'active'})),[])
  assert.deepEqual(current(benefit({status:'cancelled'})),[])
  const ended=current(benefit({end:'2026-12-26'}))[0]
  assert.equal(ended.label,'이용 기간 종료')
  assert.match(ended.href,/focus=conditions$/)
  const stale=current(entry,'2027-01-27')[0]
  assert.equal(stale.label,'원문 재확인')
  assert.equal(stale.href,ended.href)
})

test('a reminder works without a bookmark and remains separate from the official period and the application workflow',()=>{
  const desk=scheduled()
  const dated=benefit({start:'2026-12-01',end:'2026-12-30',period:undefined})
  const events=buildAgenda([dated],desk,today)
  assert.deepEqual(events.map(event=>[agendaLabel(event),event.date]),[
    ['제도 확인일',tomorrow],['이용 기간 종료','2026-12-30'],
  ])
  assert.match(agendaWorkHref(events[0]),/version=1&focus=next$/)
  assert.match(agendaWorkHref(events[1]),/version=1&focus=record$/)
  const {records}=savedProgress([dated],desk,today)
  assert.equal(records.get(dated).stage,'watch')
  assert.equal(records.get(dated).event.date,tomorrow)
  const actions=buildNextWork([dated],desk,[],today).active[0]
  assert.equal(actions.primary.label,'제도 확인일')
  assert.equal(actions.primary.date,tomorrow)
  assert.ok(actions.secondary.some(action=>action.dateLabel==='안내상 이용 기간 종료'))
  assert.ok(!JSON.stringify(actions).includes('접수 마감'))
  const alerts=memberAlerts([dated],desk,[],today).filter(a=>a.group==='due')
  assert.equal(alerts.length,2)
  assert.ok(validReceipts(alerts.map(row=>row.id),'early'))
  assert.ok(alerts.some(alert=>alert.label==='제도 확인일 · 내일'&&alert.href===agendaWorkHref(events[0])))
})

test('completed checks do not clear personal reminders and clearing a reminder leaves other records alone',()=>{
  const desk=scheduled()
  desk.steps=entry.n.checklist.map((_,index)=>key+':'+index)
  desk.applications['early:seoul-ir:1']={stage:'preparing',next:'2027-01-02'}
  const before=structuredClone(desk)
  assert.equal(buildNextWork([entry],desk,[],today).active[0].primary.target,'next')
  const next=editBenefitDate(entry.n,desk,'')
  assert.deepEqual(desk,before)
  const updated={...desk,applications:next}
  assert.deepEqual(Object.keys(next),['early:seoul-ir:1'])
  assert.equal(buildNextWork([entry],updated,[],today).finished.length,1)
  assert.deepEqual(buildAgenda([entry],updated,today),[])
  assert.deepEqual(updated.steps,before.steps)
  assert.equal(savedProgress([entry],{...updated,steps:[]},today).records.size,0)
})

test('date-only records round trip by owner, and later dates generate different notification receipts',()=>{
  const desk=scheduled()
  const record=extractRecord(desk,'early')
  assert.deepEqual(record.applications[key],{stage:'watch',next:tomorrow})
  assert.ok(validRecord(record,'early'))
  assert.ok(!validRecord(record,'growth'))
  const restored=memberDesk(record,'early')
  assert.deepEqual(buildAgenda([entry],restored,today),buildAgenda([entry],desk,today))
  assert.equal(buildAgenda([entry],{...restored,company:'growth'},today).length,0)
  const id=()=>memberAlerts([entry],restored,[],today).find(row=>row.group==='due')?.id
  const first=id()
  assert.equal(first,'followup:housing-benefit:1:2026-12-28:tomorrow')
  restored.applications=editBenefitDate(entry.n,restored,'2026-12-31')
  assert.equal(id(),'followup:housing-benefit:1:2026-12-31:week')
})

test('ended benefits keep the personal reminder and corrected or withdrawn editions never adopt a prior date',()=>{
  const desk=scheduled()
  const past=benefit({start:'2026-12-01',end:'2026-12-25',period:undefined})
  const work=buildNextWork([past],desk,[],today).review[0]
  assert.equal(work.primary.target,'next')
  assert.equal(work.secondary[0].label,'이용 기간 종료')
  const old=benefit({source:{bizinfo:'PBLN_000000000000001',checked:today},published:'2026-12-20',status:'active'})
  const current=benefit({...old.n,version:2,previous:old.n,status:'cancelled',published:'2026-12-25'})
  assert.equal(editBenefitDate(current.n,desk,tomorrow),undefined)
  assert.equal(noticeActivity(current.n,desk).app,undefined)
  const events=buildAgenda([current],desk,today)
  assert.equal(events.length,1)
  assert.ok(events[0].archived)
  assert.equal(events[0].version,1)
  assert.equal(agendaWorkHref(events[0]),entry.href+'?work=1&version=1')
})

test('benefits never interpret support stages, document flags or award obligations as personal deadlines',()=>{
  const desk=initialDesk()
  for(const next of ['0000-01-01','2027-02-29','2027-1-3','9999-12-31',null,undefined]){
    assert.equal(editBenefitDate(entry.n,desk,next),undefined)
  }
  for(const kind of ['policy','support'])assert.equal(editBenefitDate({...entry.n,kind},desk,tomorrow),undefined)
  for(const fields of [{stage:'awarded'},{stage:'preparing'},{due:{spending:today}},{documents:{plan:'missing'}}]){
    desk.applications[key]={stage:'watch',next:tomorrow,...fields}
    assert.equal(noticeActivity(entry.n,desk).app,undefined)
    assert.deepEqual(buildAgenda([entry],desk,today),[])
  }
  assert.ok(editBenefitDate(entry.n,desk,'2028-02-29'))
})
