import test from 'node:test'
import assert from 'node:assert/strict'
import { buildNextWork, workDateLabel } from '../src/nextWork.ts'
import { agendaWorkHref, buildAgenda } from '../src/agenda.ts'
import { applicationKey, postAward } from '../src/company.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { readWorkTarget, readWorkVersion, workHref } from '../src/workLinks.ts'

const today='2026-12-27'
let serial=0

function item(id,patch={}) {
  const n={
    id,kind:'support',version:1,title:'합성 공고 '+id,agency:'시험 기관',
    summary:'합성 시험 요약',benefit:'합성 지원',published:'2026-12-21',
    source:{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:today},status:'active',
    start:'2026-12-21',end:'2027-01-04',
    rules:{region:'서울',verify:['세부 자격 확인']},checklist:['지원 조건 확인','계획서 검토','접수 절차 확인'],
    ...patch,
  }
  return {id,kind:n.kind,n,title:n.title,agency:n.agency,href:'/support/'+id+'/'}
}
const key=(desk,entry)=>applicationKey(desk.company,entry.n)

test('a single current work row prioritizes missing selected documents and gives precise remaining links',()=>{
  const desk=initialDesk()
  const preparing=item('preparing')
  const untracked=item('untracked')
  const interest=item('interest')
  const appKey=key(desk,preparing)
  desk.applications[appKey]={stage:'preparing',next:'2027-01-10',documents:{plan:'missing',tax:'ready',budget:'missing'}}
  desk.steps=[appKey+':0','growth:preparing:1:1','early:preparing:2:1']
  desk.saved=['early:interest']
  const summary=buildNextWork([preparing,untracked,interest],desk,[],today)
  assert.equal(summary.active.length,2)
  const row=summary.active.find(record=>record.itemId==='preparing')
  assert.equal(row.primary.kind,'documents')
  assert.equal(row.verdict,'unknown')
  assert.match(row.primary.task,/사업계획서, 견적서·산출 근거/)
  assert.ok(!row.primary.task.includes('납세증명서'))
  assert.equal(row.primary.href,preparing.href+'?work=1&version=1&focus=document-plan')
  assert.equal(row.secondary.find(action=>action.kind==='checklist').href,preparing.href+'?work=1&version=1&focus=check-1')
  assert.equal(row.secondary.find(action=>action.kind==='followup').href,preparing.href+'?work=1&version=1&focus=next')
  assert.equal(row.secondary.find(action=>action.kind==='conditions').href,preparing.href+'?work=1&version=1&focus=conditions')
  assert.equal(workDateLabel(row.primary,today),'공고상 접수 마감 · 2027.01.04')
  assert.deepEqual(summary.review,[])
  assert.deepEqual(summary.finished,[])
  desk.company='growth'
  assert.equal(buildNextWork([interest],desk,[],today).active.length,0)
})

test('confirmed mismatch and overdue reminders are distinguished from preparation deadlines',()=>{
  const desk=initialDesk()
  const mismatch=item('mismatch',{rules:{region:'부산'}})
  const earlier=item('earlier')
  desk.saved=['early:mismatch']
  desk.applications[key(desk,earlier)]={stage:'preparing',next:'2026-12-26',documents:{plan:'missing'}}
  const summary=buildNextWork([mismatch,earlier],desk,[],today)
  assert.equal(summary.active[0].primary.kind,'followup')
  assert.equal(summary.active[0].primary.date,'2026-12-26')
  assert.match(workDateLabel(summary.active[0].primary,today),/1일 경과/)
  assert.equal(summary.review[0].verdict,'miss')
  assert.equal(summary.review[0].primary.kind,'conditions')
})

test('awarded records use only pending obligation dates after recruitment, while ended and cancelled records are distinct',()=>{
  const desk=initialDesk()
  const award=item('award',{end:'2026-12-24'})
  const closed=item('closed',{end:'2026-12-24'})
  const cancelled=item('cancelled',{status:'cancelled'})
  const applied=item('applied',{end:'2026-12-24'})
  const done=item('done')
  const allDone=item('all-done',{end:'2026-12-24'})
  desk.applications[key(desk,award)]={stage:'awarded',next:'2027-01-20',due:{
    agreement:'2026-12-22',spending:'2026-12-28',settlement:'2027-01-02',
  }}
  desk.steps=[key(desk,award)+':100',key(desk,award)+':0',...postAward.map((_,i)=>key(desk,allDone)+':'+(100+i))]
  desk.applications[key(desk,closed)]={stage:'preparing',next:'2027-01-03',documents:{form:'missing'}}
  desk.applications[key(desk,cancelled)]={stage:'awarded',next:'2026-12-25',due:{agreement:'2026-12-26'}}
  desk.applications[key(desk,applied)]={stage:'applied',next:'2027-01-08'}
  desk.applications[key(desk,done)]={stage:'done',next:'2027-01-02'}
  desk.applications[key(desk,allDone)]={stage:'awarded',next:''}
  const summary=buildNextWork([done,award,closed,cancelled,applied,allDone],desk,[],today)
  assert.deepEqual(summary.active.map(row=>row.itemId),['award','applied'])
  const next=summary.active[0]
  assert.equal(next.primary.href,award.href+'?work=1&version=1&focus=award-check-1')
  assert.equal(next.primary.date,'2026-12-28')
  assert.equal(next.primary.dateLabel,'비용 집행 기한')
  assert.ok(next.secondary.every(action=>action.date!=='2026-12-22'))
  assert.equal(summary.active[1].primary.task,'선정 결과와 후속 안내 확인')
  assert.deepEqual(new Set(summary.review.map(row=>row.primary.kind)),new Set(['closed','cancelled']))
  assert.ok(summary.review.every(row=>row.primary.href.endsWith('&focus=record')))
  assert.deepEqual(new Set(summary.finished.map(row=>row.itemId)),new Set(['done','all-done']))
})

test('older edition records stay separately addressable even when the current version was not started',()=>{
  const desk=initialDesk()
  const first=item('collected')
  const latest=item('collected',{version:2,previous:first.n,source:first.n.source})
  const oldKey=key(desk,first)
  desk.applications[oldKey]={stage:'preparing',next:'2027-01-02',documents:{plan:'missing'}}
  desk.steps=[oldKey+':0']
  const before=buildNextWork([latest],desk,[],today)
  assert.equal(before.active.length,0)
  assert.equal(before.review.length,1)
  assert.equal(before.review[0].version,1)
  assert.equal(before.review[0].primary.href,latest.href+'?work=1&version=1')
  desk.saved=['early:collected']
  const after=buildNextWork([latest],desk,[],today)
  assert.equal(after.review[0].archived,true)
  assert.equal(after.active[0].version,2)
  assert.equal(after.active[0].primary.kind,'conditions')
})

test('calendar links and explicit focus tokens preserve exact editions and never accept arbitrary selectors',()=>{
  const desk=initialDesk()
  const entry=item('entry')
  const currentKey=key(desk,entry)
  desk.applications[currentKey]={stage:'awarded',next:'2027-01-08',due:{settlement:'2027-01-02'}}
  const events=buildAgenda([entry],desk,today)
  assert.deepEqual(events.map(event=>agendaWorkHref(event)),[
    entry.href+'?work=1&version=1&focus=due-settlement',
    entry.href+'?work=1&version=1&focus=next',
  ])
  const archived={...events[0],archived:true}
  assert.equal(agendaWorkHref(archived),entry.href+'?work=1&version=1')
  assert.equal(agendaWorkHref({...events[0],cancelled:true}),entry.href+'?work=1&version=1&focus=record')
  assert.equal(readWorkTarget('document-plan'),'document-plan')
  assert.equal(readWorkTarget('due-spending'),'due-spending')
  for(const value of ['#selector','document-secret','due-undefined','award-check-5','check--1','check-1000']) {
    assert.equal(readWorkTarget(value),undefined)
  }
  assert.equal(readWorkVersion('2'),2)
  for(const value of [null,'0','-1','1.1','99999','1e2'])assert.equal(readWorkVersion(value),undefined)
  assert.equal(workHref(entry.href,2,'check-0'),entry.href+'?work=1&version=2&focus=check-0')
})
