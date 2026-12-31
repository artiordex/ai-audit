import assert from 'node:assert/strict'
import test from 'node:test'
import official from '../data/official.json' with {type:'json'}
import { initialDesk } from '../src/deskBackup.ts'
import { forMentor, library } from '../src/library.ts'
import { createMentorAdvisor } from '../src/mentor.ts'
import { defaultImpactReview } from '../src/impactReview.ts'
import { memberReviewAdvice, reviewMentorRequest } from '../src/mentorReview.ts'

const today='2026-12-27'
const items=library({revision:1,editions:official},false).filter(forMentor)
const services=[
  {id:'SVC-001',name:'합성 생성·개인정보 서비스',team:'product',tags:['generative','personal']},
  {id:'SVC-003',name:'합성 검색 서비스',team:'engineering',tags:['generative']},
]
const lawKey='early:law:법령:282791:AIA-3101:SVC-001'
const privacyKey='early:law:법령:283839:PPL-1501:SVC-001'
const completeKey='early:law:법령:283839:PPL-2101:SVC-001'
const policyKey='early:policy:finance-plan:1:0'
const noDateKey='early:policy:finance-plan:1:1'
const reviewing={stage:'reviewing',due:'2026-12-27',followup:'source',next:'2026-12-28'}
function context(){
  const desk=initialDesk()
  desk.profiles.early.preferences={audience:'startup',interests:['funds']}
  desk.profiles.early.services=['SVC-001','SVC-003']
  desk.impactReviews={
    [lawKey]:reviewing,
    [privacyKey]:{...defaultImpactReview(),due:'2026-12-30'},
    [completeKey]:{...reviewing,stage:'recorded'},
    [policyKey]:{...defaultImpactReview(),due:'2026-12-28'},
    [noDateKey]:defaultImpactReview(),
    'growth:law:법령:282791:AIA-3101:SVC-001':reviewing,
    'early:law:법령:999999:SYN-01:SVC-001':reviewing,
    'early:policy:finance-plan:2:0':reviewing,
  }
  return {desk,services,editions:official}
}

test('review intents are explicit, separate from personal recommendations and named public questions',()=>{
  assert.equal(reviewMentorRequest('내가해야할정책검토'),'next')
  assert.equal(reviewMentorRequest('내검토기한을알려줘'),'deadline')
  assert.equal(reviewMentorRequest('검토기한'),'deadline')
  assert.equal(reviewMentorRequest('근거다시확인'),'basis')
  assert.equal(reviewMentorRequest('무슨법이적용되나요'),'law')
  assert.equal(reviewMentorRequest('우리기업에무슨법이적용되나요','seoul-ir'),'law')
  assert.equal(reviewMentorRequest('검토기한','seoul-ir'),undefined)
  assert.equal(reviewMentorRequest('개인정보보호법제30조'),undefined)
  assert.equal(reviewMentorRequest('내신청준비기록에서다음할일을알려줘'),undefined)
  const data=context()
  const advisor=createMentorAdvisor(items)
  const denied=advisor('내가 해야 할 정책 검토',undefined,today,data)
  assert.deepEqual(denied.review,{mode:'next',access:'required',rows:[]})
  assert.deepEqual(denied.suggestions,[])
  assert.equal(denied.personal,undefined)
  const generic=advisor('개인정보 보호법 제30조',undefined,today,data,data)
  assert.equal(generic.review,undefined)
  assert.equal(generic.suggestions[0].edition.record.serial,'283839')
  const recommendation=advisor('내 조건으로 추천해줘',undefined,today,data,data)
  assert.equal(recommendation.review,undefined)
  assert.ok(recommendation.personal)
})

test('active review advice returns at most three explicitly recorded targets and public provenance',()=>{
  const data=context()
  const advisor=createMentorAdvisor(items)
  const next=advisor('내가 해야 할 정책 검토',undefined,today,data,data)
  assert.equal(next.personal,undefined)
  assert.deepEqual(next.review.rows.map(row=>row.key),[lawKey,policyKey,privacyKey])
  assert.equal(next.review.rows[0].source.criterion,'AIA-3101')
  assert.match(next.review.rows[0].source.article,/제31조/)
  assert.equal(next.review.rows[0].source.dateLabel,'시행일')
  assert.equal(next.review.rows[0].source.url,official[0].record.url)
  assert.equal(next.review.rows[0].record.followup,'source')
  assert.ok(next.review.rows.every(row=>row.record.stage!=='recorded'&&['planned','reviewing'].includes(row.record.stage)))
  assert.ok(next.review.rows.every(row=>/^\/(laws|policy)\//.test(row.href)&&!row.href.includes('?')))
  const deadline=advisor('검토 기한',undefined,today,undefined,data)
  assert.equal(deadline.review.mode,'deadline')
  assert.deepEqual(deadline.review.rows.map(row=>row.key),[lawKey,completeKey,policyKey])
  assert.equal(deadline.review.rows[1].followupOnly,true)
  const law=advisor('무슨 법이 적용되나요?',undefined,today,undefined,data)
  assert.deepEqual(law.review.rows.map(row=>row.key),[lawKey,privacyKey])
  const basis=advisor('근거 다시 확인',undefined,today,undefined,data)
  assert.equal(basis.review.rows[0].key,lawKey)
  assert.equal(data.desk.impactReviews[completeKey].stage,'recorded')
})

test('explicit record opt-in does not consult absent, cancelled, superseded, or personal records',()=>{
  const data=context()
  const advisor=createMentorAdvisor(items)
  data.desk.impactReviews={
    [completeKey]:{...reviewing,stage:'recorded'},
    [noDateKey]:defaultImpactReview(),
    'early:law:법령:999999:SYN-01:SVC-001':reviewing,
  }
  assert.deepEqual(advisor('검토 기한',undefined,today,undefined,data).review.rows.map(row=>row.key),[completeKey])
  assert.equal(advisor('검토 기한',undefined,today,undefined,data).review.rows[0].followupOnly,true)
  assert.deepEqual(advisor('무슨 법이 적용되나요',undefined,today,undefined,data).review.rows,[])
  assert.ok(!advisor('내가 해야 할 정책 검토',undefined,today,undefined,data).review.rows.some(row=>row.key===completeKey))

  const canceled=items.map(item=>item.id==='finance-plan'?{...item,n:{...item.n,status:'cancelled'}}:item)
  data.desk.impactReviews={[policyKey]:reviewing}
  assert.deepEqual(createMentorAdvisor(canceled)('내 검토 기록 다음 할 일',undefined,today,undefined,data).review.rows,[])

  const changed={...official[0],record:{...official[0].record,serial:'999991',
    url:'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=999991',published:'2026-12-21',
    effective:'2026-12-25',checked_at:'2026-12-26T00:00:00Z'}}
  data.editions=[...official,changed]
  data.desk.impactReviews={[lawKey]:reviewing}
  const changedItems=library({revision:1,editions:data.editions},false).filter(forMentor)
  assert.deepEqual(createMentorAdvisor(changedItems)('무슨 법이 적용되나요',undefined,today,undefined,data).review.rows,[])

  data.desk.profiles.early.preferences={audience:'individual',interests:['compliance']}
  Object.defineProperty(data.desk,'impactReviews',{get(){throw new Error('personal review records must remain inaccessible')}})
  assert.deepEqual(memberReviewAdvice('next',items,data,today),{mode:'next',access:'required',rows:[]})
})

test('sensitive questions and disabled review context never read member review records',()=>{
  const data=context()
  Object.defineProperty(data.desk,'impactReviews',{get(){throw new Error('review records must remain inaccessible')}})
  const advisor=createMentorAdvisor(items)
  assert.deepEqual(advisor('sample@example.invalid 검토 기한',undefined,today,data,data),
    {intent:'unknown',suggestions:[],blocked:true})
  assert.deepEqual(advisor('검토 기한',undefined,today,data).review,{mode:'deadline',access:'required',rows:[]})
  assert.ok(advisor('개인정보 보호법 제30조',undefined,today,data,data).suggestions.length)
})
