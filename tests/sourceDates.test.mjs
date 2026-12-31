import test from 'node:test'
import assert from 'node:assert/strict'
import { checkedDate, currentProgramCandidate, noticePeriodState, noticeSourceReview, sourceReview, sourceReviewMessage } from '../src/sourceDates.ts'
import { dateToday } from '../src/logic.ts'
import { applicationKey, screen } from '../src/company.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { matchesRecruitment, recruitmentFilterState, recruitmentState } from '../src/searchFilters.ts'
import { recommend } from '../src/recommendations.ts'
import { buildAgenda } from '../src/agenda.ts'
import { buildNextWork } from '../src/nextWork.ts'
import { noticePeriod } from '../src/notices.ts'
import { applicationReadiness } from '../src/applicationReadiness.ts'

const today='2027-01-02'
function notice(patch={}) {
  return {
    id:'synthetic',kind:'support',title:'합성 공고',agency:'합성 시험기관',
    source:{bizinfo:'PBLN_000000000000001',checked:'2026-12-26'},
    published:'2026-12-20',start:'2026-12-21',end:'2027-01-10',version:1,status:'active',
    summary:'합성 공고 안내',benefit:'합성 지원',rules:{region:'서울'},
    guide:{target:'서울 중소기업',method:'합성 지원',purposes:['funds'],keywords:[],details:[]},
    checklist:['확인 항목'],...patch,
  }
}
const item=n=>({id:n.id,kind:n.kind,title:n.title,agency:n.agency,n,href:'/support/'+n.id+'/'})
const profile={region:'서울',sector:'digital',size:'small',founded:'2025-01-01',services:[],
  preferences:{audience:'sme',interests:['funds']}}

test('source freshness equals the audit threshold and uses Korean dates for timestamped checks',()=>{
  assert.deepEqual(sourceReview('2026-12-26','2027-01-25'),{status:'fresh',checked:'2026-12-26',age:30})
  const old=sourceReview('2026-12-26','2027-01-26')
  assert.deepEqual(old,{status:'stale',checked:'2026-12-26',age:31})
  assert.match(sourceReviewMessage(old),/원문 재확인 필요.*31일/)
  assert.equal(checkedDate('2026-12-31T14:59:59.999Z'),'2026-12-31')
  assert.equal(checkedDate('2026-12-31T15:00:00Z'),'2027-01-01')
  assert.equal(checkedDate('2026-12-26T01:09:10+09:00'),'2026-12-26')
  for(const invalid of ['2027-02-30','2027-01-01T25:00:00Z','2027-02-30T01:00:00Z','2027-01-01T12:00:00']) {
    assert.equal(checkedDate(invalid),undefined)
    assert.equal(sourceReview(invalid,today).reason,'invalid')
  }
})

test('future, invalid, missing and chronological source dates stay explicitly unverified',()=>{
  const futureChecked=sourceReview('2027-01-03',today,'2026-12-26')
  const futurePublished=sourceReview('2026-12-26',today,'2027-01-03')
  assert.equal(futureChecked.reason,'future')
  assert.equal(futurePublished.reason,'future')
  assert.equal(sourceReview('2026-12-26',today,'2026-12-27').reason,'chronology')
  assert.equal(sourceReview('2026-12-26',today,'2026-02-30').reason,'invalid')
  assert.equal(sourceReview(undefined,today).reason,'missing')
  assert.equal(noticeSourceReview(notice({published:''}),today).reason,'missing')
  assert.equal(noticeSourceReview(notice({kind:'benefit',published:''}),today).status,'fresh')
})

test('year-end and midnight date boundaries retain date-only closing and distinguish ongoing benefits',t=>{
  const n=notice({end:'2026-12-31'})
  const insurance=notice({kind:'benefit',end:'2026-12-31'})
  t.mock.method(Date,'now',()=>Date.parse('2026-12-31T14:59:59.999Z'))
  assert.equal(dateToday(),'2026-12-31')
  assert.deepEqual(noticePeriodState(n),{state:'open',days:0})
  assert.equal(currentProgramCandidate(n),true)
  assert.deepEqual(noticePeriodState(insurance),{state:'benefit',days:0})
  t.mock.reset()
  t.mock.method(Date,'now',()=>Date.parse('2026-12-31T15:00:00Z'))
  assert.equal(dateToday(),'2027-01-01')
  assert.deepEqual(noticePeriodState(n),{state:'past',days:-1})
  assert.equal(currentProgramCandidate(n),false)
  assert.deepEqual(noticePeriodState(insurance),{state:'past',days:-1})
  const guide=notice({kind:'benefit',published:'',start:undefined,end:undefined})
  assert.equal(currentProgramCandidate(guide,'2027-01-25'),true)
  assert.equal(currentProgramCandidate(guide,'2027-01-26'),false)
})

test('period and source review share validated dates without silently advancing uncertain notices',()=>{
  const bad=notice({end:'2027-02-30'})
  assert.equal(noticePeriod(bad),'일정 미확인')
  assert.equal(noticePeriodState(bad,today).state,'undated')
  assert.equal(screen(bad,profile,[],today).timing,'undated')
  assert.equal(screen(bad,profile,[],today).days,undefined)
  assert.equal(recruitmentState(bad,today),'undated')
  const reversed=notice({start:'2027-01-10',end:'2027-01-01'})
  assert.equal(noticePeriodState(reversed,today).state,'undated')
  const local=notice({local:{status:'closed'}})
  assert.equal(noticePeriodState(local,today).state,'past')
  assert.equal(currentProgramCandidate(local,today),false)
  const draft=notice({source:{bizinfo:'PBLN_000000000000001',checked:'2027-01-03'}})
  assert.equal(recruitmentState(draft,today),'open')
  assert.equal(recruitmentFilterState(draft,today),'unverified')
  assert.ok(!matchesRecruitment(draft,'open',today))
  assert.ok(matchesRecruitment(draft,'unverified',today))
  assert.ok(matchesRecruitment(draft,'all',today))
  assert.equal(screen(draft,profile,[],today).sourceReview.reason,'future')
  assert.equal(currentProgramCandidate(draft,today),false)
  assert.equal(recommend([item(draft)],profile,[],today).length,0)
})

test('stale materials remain discoverable for record review but leave current recommendation and open filters',()=>{
  const stale=notice({published:'2026-11-21',source:{bizinfo:'PBLN_000000000000001',checked:'2026-11-30'}})
  assert.equal(recruitmentState(stale,today),'open')
  assert.equal(recruitmentFilterState(stale,today),'review')
  assert.ok(matchesRecruitment(stale,'all',today))
  assert.ok(matchesRecruitment(stale,'review',today))
  assert.ok(!matchesRecruitment(stale,'open',today))
  assert.equal(recommend([item(stale)],profile,[],today).length,0)
  const desk=initialDesk()
  desk.saved=['early:synthetic']
  const next=buildNextWork([item(stale)],desk,[],today)
  assert.equal(next.active.length,0)
  assert.equal(next.review[0].primary.label,'원문 재확인')
  assert.equal(next.review[0].sourceReview.status,'stale')
  const calendar=buildAgenda([item(stale)],desk,today)
  assert.equal(calendar.length,1)
  assert.equal(calendar[0].sourceReview.status,'stale')
})

test('unverified public date schedules are withheld while explicit personal dates and edition records survive',()=>{
  const n=notice({source:{bizinfo:'PBLN_000000000000001',checked:'2027-01-03'}})
  const desk=initialDesk()
  const key=applicationKey(desk.company,n)
  desk.saved=['early:synthetic']
  desk.applications[key]={stage:'preparing',next:'2027-01-05',documents:{plan:'missing'}}
  const agenda=buildAgenda([item(n)],desk,today)
  assert.deepEqual(agenda.map(event=>event.kind),['followup'])
  assert.equal(agenda[0].sourceReview.status,'unverified')
  const summary=buildNextWork([item(n)],desk,[],today)
  assert.equal(summary.active[0].sourceReview.status,'unverified')
  assert.equal(summary.active[0].primary.kind,'followup')
  assert.ok(summary.active[0].secondary.some(action=>action.kind==='documents'))

  // A malformed period never yields a calendar deadline, while a corrected
  // later edition keeps existing records against their original version.
  const older=notice({end:'2027-01-01'})
  const corrected=notice({version:2,previous:older,end:'2027-01-20',source:{...older.source,checked:'2026-12-30'}})
  assert.equal(applicationReadiness(corrected,desk,today).checked,0)
  const correctedEvents=buildAgenda([item(corrected)],desk,today)
  assert.ok(correctedEvents.some(event=>event.version===1&&event.archived&&event.kind==='followup'))
  assert.ok(correctedEvents.some(event=>event.version===2&&event.kind==='deadline'))
  assert.ok(!correctedEvents.some(event=>event.version===1&&event.kind==='deadline'))
  assert.ok(!buildAgenda([item({...n,end:'2027-02-30'})],desk,today).some(event=>event.kind==='deadline'))
  const cancelled={...corrected,status:'cancelled'}
  assert.ok(buildAgenda([item(cancelled)],desk,today).every(event=>event.kind!=='deadline'))
})
