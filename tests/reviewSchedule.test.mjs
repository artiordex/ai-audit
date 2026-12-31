import test from 'node:test'
import assert from 'node:assert/strict'
import editions from '../data/official.json' with {type:'json'}
import { initialDesk } from '../src/deskBackup.ts'
import { buildAgenda, exportableAgenda, filterAgenda, summarizeAgenda } from '../src/agenda.ts'
import { library } from '../src/library.ts'
import { memberAlerts } from '../src/alerts.ts'
import { impactReviewTargets } from '../src/impactReview.ts'
import { combineSchedule, reviewDates } from '../src/reviewSchedule.ts'

const today='2026-12-27'
const items=library({revision:1,editions},false)
const services=[{id:'SVC-001',name:'합성 서비스',tags:['generative','personal']}]

function fixture() {
  const desk=initialDesk()
  desk.saved=['early:seoul-ir','early:finance-plan']
  desk.profiles.early.services=['SVC-001']
  const targets=impactReviewTargets(items,editions,desk,services,today)
  const law=targets.find(t=>t.kind==='law')
  const policy=targets.find(t=>t.kind==='policy'&&t.href==='/policy/finance-plan')
  assert.ok(law&&policy)
  desk.impactReviews={
    [law.key]:{stage:'reviewing',due:'2026-12-18',followup:'source',next:'2027-03-01'},
    [policy.key]:{stage:'planned',due:today,followup:'scope',next:today},
  }
  return {desk,law,policy}
}

test('scheduled reviews extend past the notification window and same-day tasks remain distinct',()=>{
  const {desk,policy}=fixture()
  const reviews=reviewDates(items,desk,services,today,editions)
  const applications=buildAgenda(items,desk,today)
  const combined=combineSchedule(applications,reviews)
  assert.equal(reviews.length,4)
  assert.equal(new Set(reviews.map(row=>row.id)).size,reviews.length)
  assert.deepEqual(combined.map(row=>row.date),['2026-12-18',today,today,'2027-01-03','2027-03-01'])
  assert.deepEqual(summarizeAgenda(combined),{overdue:1,today:2,soon:1})
  assert.deepEqual(filterAgenda(combined,'review'),reviews)
  assert.deepEqual(filterAgenda(combined,'watch'),applications)
  assert.deepEqual(filterAgenda(combined,'review','today').map(r=>r.reviewKey),[policy.key,policy.key])
  assert.deepEqual(exportableAgenda(combined),applications)
  assert.ok(reviews.every(row=>row.href==='/mypage#impact-reviews'&&row.public===false))
  const alerts=memberAlerts(items,desk,services,today,editions).filter(row=>row.group==='review')
  assert.deepEqual(alerts.map(a=>a.id),reviews.filter(r=>r.days===0).map(r=>r.id+':today'))
})

test('completed, out-of-scope and archived reviews never recreate a reminder for another edition',()=>{
  const {desk,law,policy}=fixture()
  desk.impactReviews[law.key].stage='recorded'
  desk.impactReviews[policy.key]={stage:'recorded',due:today,followup:'none',next:''}
  const rows=()=>reviewDates(items,desk,services,today)
  assert.deepEqual(rows().map(e=>e.label),['원문·판본 재확인'])
  desk.profiles.early.services=[]
  assert.deepEqual(rows(),[])
  desk.impactReviews[policy.key].stage='reviewing'
  assert.equal(rows().length,1)
  const changed=items.map(item=>item.href===policy.href?
    {...item,n:{...item.n,version:item.n.version+1,previous:item.n}}:item)
  assert.deepEqual(reviewDates(changed,desk,services,today),[])
  desk.profiles.early.preferences={audience:'individual',interests:[]}
  assert.deepEqual(rows(),[])
  assert.equal(Object.keys(desk.impactReviews).length,2)
  assert.deepEqual(reviewDates(items,desk,services,'2026-02-30'),[])
})
