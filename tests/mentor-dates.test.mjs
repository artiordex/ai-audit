import test from 'node:test'
import assert from 'node:assert/strict'
import { createMentorAdvisor } from '../src/mentor.ts'
import { requestedRecruitment } from '../src/mentorDates.ts'
import { dateToday } from '../src/logic.ts'

const yearEnd='2026-12-31'
let serial=0
function entry(id,start,end,patch={}) {
  const n={id,kind:'support',title:'합성 양자센서 연구개발 '+id,agency:'가상 기관',summary:'합성 연구개발 안내',
    published:'2026-12-20',source:{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:'2026-12-30'},
    start,end,benefit:'합성 지원',rules:{region:'서울',size:'small'},checklist:['합성 확인'],status:'active',version:1,
    guide:{target:'서울 중소기업',method:'양자센서 연구개발',purposes:['tech'],keywords:['양자센서'],details:[]},...patch}
  return {id,kind:n.kind,title:n.title,agency:n.agency,href:'/support/'+id+'/',n}
}
const ask=(rows,query,today=yearEnd,context)=>createMentorAdvisor(rows)(query,context,today)
const ids=advice=>advice.suggestions.map(item=>item.id)

test('relative recruitment windows follow Monday–Sunday Korean weeks and calendar month/year ends',()=>{
  const rows=[
    ['마감이오늘인공고',yearEnd,'deadline',yearEnd,yearEnd,false],
    ['오늘마감공고',yearEnd,'deadline',yearEnd,yearEnd,false],
    ['이번주마감지원사업',yearEnd,'deadline',yearEnd,'2027-01-03',false],
    ['다음주마감지원사업',yearEnd,'deadline','2027-01-04','2027-01-10',false],
    ['다음주까지마감공고',yearEnd,'deadline',yearEnd,'2027-01-10',false],
    ['내일까지신청가능한공고',yearEnd,'application',yearEnd,'2027-01-01',false],
    ['이번주마감공고','2027-01-03','deadline','2027-01-03','2027-01-03',false],
    ['다음주마감공고','2027-01-03','deadline','2027-01-04','2027-01-10',false],
    ['이번주말마감공고',yearEnd,'deadline','2027-01-02','2027-01-03',false],
    ['다음주말마감공고',yearEnd,'deadline','2027-01-09','2027-01-10',false],
    ['올해신청가능한지원사업',yearEnd,'application',yearEnd,yearEnd,true],
    ['내년신청가능한지원사업',yearEnd,'application','2027-01-01','2027-12-31',false],
    ['다음달신청가능한사업',yearEnd,'application','2027-01-01','2027-01-31',false],
    ['다음달모집예정인공고',yearEnd,'opening','2027-01-01','2027-01-31',false],
    ['다음달마감지원사업','2027-01-31','deadline','2027-02-01','2027-02-28',false],
    ['다음달마감지원사업','2028-01-31','deadline','2028-02-01','2028-02-29',false],
    ['이번달신청','2028-02-28','application','2028-02-28','2028-02-29',false],
    ['7일이내마감하는지원사업',yearEnd,'deadline',yearEnd,'2027-01-07',false],
    ['현재모집중인사업다음주마감',yearEnd,'deadline','2027-01-04','2027-01-10',true],
  ]
  for(const [query,today,mode,from,until,current] of rows)assert.deepEqual(requestedRecruitment(query,today),{mode,from,until,current})
})

test('deadline queries use the closing date and application queries use interval overlap',()=>{
  const today=entry('today','2026-12-25',yearEnd)
  const sunday=entry('sunday','2027-01-01','2027-01-03')
  const cross=entry('cross','2026-12-25','2027-01-06')
  const nextWeek=entry('next-week','2027-01-04','2027-01-10')
  const lateMonth=entry('late-month','2027-01-20','2027-02-05')
  const finished=entry('finished','2026-12-20','2026-12-30')
  const rows=[today,sunday,cross,nextWeek,lateMonth,finished]
  const questions=[
    ['마감이 오늘인 공고',['today']],
    ['오늘 마감 공고',['today']],
    ['오늘 신청 가능한 사업',['today','cross']],
    ['신청 가능한 지원사업',['today','cross']],
    ['올해 신청 가능한 지원사업',['today','cross']],
    ['이번 주 마감 공고',['today','sunday']],
    ['다음 주 마감 지원사업',['cross','next-week']],
    ['다음 달 신청 가능한 지원사업',['sunday','cross','next-week']],
    ['다음 달에 모집 예정인 공고',['sunday','next-week','late-month']],
    ['다음 주 접수 시작 공고',['next-week']],
    ['현재 모집 중인 다음 주 마감 지원사업',['cross']],
  ]
  for(const [question,expected] of questions){
    const answer=ask(rows,question)
    assert.equal(answer.intent,'current')
    assert.deepEqual(ids(answer),expected)
  }
  assert.deepEqual(ids(ask([lateMonth],'다음 달 신청 가능한 지원사업')),['late-month'])
  assert.deepEqual(ids(ask([lateMonth],'다음 달 마감 지원사업')),[])
  const longOpen=entry('long-open','2027-01-02','2027-03-01')
  assert.deepEqual(ids(ask([nextWeek,longOpen],'다음 달 모집 예정인 공고')),['long-open','next-week'])
  assert.deepEqual(ids(ask([cross,nextWeek],'서울 다음 주 마감 양자센서 지원사업')),['cross','next-week'])
  assert.deepEqual(ids(ask([cross,nextWeek],'제주 다음 주 마감 양자센서 지원사업')),[])
  assert.deepEqual(ids(ask([cross,nextWeek],'다음 주 반려동물 지원사업 마감')),[])
  assert.deepEqual(ids(ask([cross,nextWeek],'다음 주 사업화 지원사업 마감')),[])
})

test('freshness, valid dates, withdrawals and closed or missing schedules guard all date windows',()=>{
  const base=entry('known','2027-01-01','2027-01-15',{published:'2026-11-30',source:{bizinfo:'PBLN_000000000000001',checked:'2026-12-01'}})
  const withPatch=(id,patch)=>({...base,id,n:{...base.n,id,...patch}})
  const rows=[base,
    withPatch('stale',{source:{...base.n.source,checked:'2026-11-30'}}),
    withPatch('future-checked',{source:{...base.n.source,checked:'2026-12-31T15:00:00Z'}}),
    withPatch('before-publication',{published:'2026-12-10'}),
    withPatch('future-published',{published:'2027-01-01'}),
    withPatch('unknown-checked',{source:undefined}),
    withPatch('unofficial',{source:{url:'https://example.invalid',label:'합성',checked:yearEnd}}),
    withPatch('invalid-start',{start:'2027-02-29'}),
    withPatch('invalid-order',{start:'2027-01-16'}),
    withPatch('missing-end',{end:undefined}),
    withPatch('withdrawn',{status:'cancelled'}),
    withPatch('closed',{local:{status:'closed'}}),
    withPatch('benefit',{kind:'benefit'}),
    withPatch('policy',{kind:'policy'}),
  ]
  assert.deepEqual(ids(ask(rows,'다음 달 신청 가능한 사업')),['known'])
  assert.deepEqual(ids(ask(rows,'다음 달 마감 공고')),['known'])
  assert.deepEqual(ids(ask(rows,'오늘 신청 가능한 공고')),[])
  const cancelled=entry('cancelled','2026-12-25',yearEnd,{status:'cancelled'})
  assert.equal(ask([cancelled],cancelled.title+' 마감일').suggestions[0],cancelled)
  assert.equal(ask([cancelled],cancelled.title+' 오늘 마감').suggestions.length,0)
  const first=entry('revised','2026-12-25',yearEnd)
  const revised={...first,n:{...first.n,version:2,end:'2027-01-10',published:yearEnd,source:{...first.n.source,checked:yearEnd}}}
  assert.deepEqual(ids(ask([first],'오늘 마감 공고')),['revised'])
  assert.deepEqual(ids(ask([revised],'오늘 마감 공고')),[])
  const answer=ask([revised],'다음 주 마감 공고')
  assert.equal(answer.suggestions[0]?.n.version,2)
  assert.equal(answer.suggestions[0]?.n.end,'2027-01-10')
})

test('unsupported and conflicting date requests require clarification without falling back to previous context',()=>{
  const current=entry('context','2026-12-25','2027-01-10')
  for(const text of ['이번 주','다음 달 지원사업','이번 주와 다음 주 마감 공고','다음 주 금요일 마감 공고',
    '지난달 신청 가능한 공고','올해 신청한 공고','다음 달 지원제도 신청','2월 30일 마감 지원사업','다음 달 지원','다음 주 접수 시작 및 마감 공고',
    '이번 주/다음 주','이번 주 마감된 공고','다음 달부터 신청 가능한 사업']){
    const answer=ask([current],text,yearEnd,current.id)
    assert.equal(answer.clarification,'date')
    assert.equal(answer.suggestions.length,0)
  }
  assert.equal(ask([], '다음 주 마감 공고').intent,'current')
  assert.equal(ask([current],'언제까지야?',yearEnd,current.id).suggestions[0],current)
  const unrelated=entry('unrelated','2026-12-25',yearEnd)
  for(const question of ['오늘 마감이야?','마감일이 오늘인가요?','다음 달 신청 가능해?']){
    const answer=ask([current,unrelated],question,yearEnd,current.id)
    assert.equal(answer.intent,'deadline')
    assert.deepEqual(ids(answer),['context'])
  }
})

test('Korean midnight and leap day change the requested calendar range without relying on browser zone',context=>{
  const clock=context.mock.method(Date,'now',()=>Date.parse('2027-12-31T14:59:59Z'))
  assert.equal(dateToday(),'2027-12-31')
  assert.equal(requestedRecruitment('다음달마감공고',dateToday()).until,'2028-01-31')
  clock.mock.mockImplementation(()=>Date.parse('2027-12-31T15:00:00Z'))
  assert.equal(dateToday(),'2028-01-01')
  assert.equal(requestedRecruitment('다음달마감공고',dateToday()).until,'2028-02-29')
  const leap=entry('leap','2028-02-29','2028-02-29',{published:'2028-01-31',source:{bizinfo:'PBLN_000000000000002',checked:'2028-01-31'}})
  assert.deepEqual(ids(ask([leap],'다음 달 신청 가능한 공고','2028-01-31')),['leap'])
})
