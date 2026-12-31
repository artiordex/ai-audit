import test from 'node:test'
import assert from 'node:assert/strict'
import { recommend } from '../src/recommendations.ts'
import { individualGuide, screen } from '../src/company.ts'
import { individualTargetEvidence } from '../src/recommendationTarget.ts'
import { createMentorAdvisor } from '../src/mentor.ts'
import { initialDesk } from '../src/deskBackup.ts'

const today='2027-01-02'
let serial=0

function item(id,patch={}) {
  const n={
    id,kind:'support',version:1,title:'시험 지원사업 '+id,agency:'가상 시험기관',
    source:{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:'2026-12-31'},
    published:'2026-12-31',start:'2027-01-01',end:'2027-01-10',
    summary:'합성 시험 자료',benefit:'시험 지원',checklist:['시험 준비'],
    rules:{verify:['세부 자격']},
    guide:{target:'대상 확인',method:'시험 지원',purposes:['startup'],keywords:[],details:[]},
    ...patch,
  }
  return {id,title:n.title,agency:n.agency,kind:n.kind,href:'/support/'+id+'/',n}
}

const profile={
  region:'서울',sector:'digital',size:'small',founded:'2025-01-01',services:[],
  preferences:{audience:'sme',interests:['funds','tech']},
}
const run=(items,p=profile)=>recommend(items,p,[],today)

test('recommendation ranks interest matches before other evidence and explains individual conditions',()=>{
  const relevant=item('funds',{
    rules:{region:'서울',size:'small',verify:['지원 한도 확인']},
    guide:{target:'기업',method:'자금 지원',purposes:['funds','tech'],keywords:[],details:[]},
  })
  const oneInterest=item('tech',{
    rules:{region:'서울',sector:'digital',size:'small'},
    guide:{target:'중소기업',method:'기술 개발',purposes:['tech'],keywords:[],details:[]},
  })
  const audienceOnly=item('sme',{
    guide:{target:'중소기업',method:'교육',purposes:['mentoring'],keywords:[],details:[]},
  })
  const unrelated=item('unrelated')
  const results=run([audienceOnly,oneInterest,unrelated,relevant])
  assert.deepEqual(results.map(r=>r.item.id),['funds','tech','sme'])
  assert.deepEqual(results[0].interests,['funds','tech'])
  assert.deepEqual(results[0].matched.map(r=>r.label),['소재지','기업 유형'])
  assert.deepEqual(results[0].unverified,[{label:'추가 확인',detail:'지원 한도 확인',verdict:'unknown'}])
  assert.equal(results[1].audienceReference,true)
  assert.equal(results[2].audienceReference,true)
  assert.equal(results[2].matched.length,0)
})

test('only publicly sourced support in its recruitment period and currently offered benefits are included',()=>{
  const guide={target:'중소기업',method:'시험',purposes:['tech'],keywords:[],details:[]}
  const rows=[
    item('open',{start:today,end:today,guide}),
    item('benefit',{kind:'benefit',start:undefined,end:undefined,guide}),
    item('future',{start:'2027-01-03',guide}),
    item('past',{end:'2027-01-01',guide}),
    item('expired-benefit',{kind:'benefit',end:'2027-01-01',guide}),
    item('future-benefit',{kind:'benefit',start:'2027-01-03',guide}),
    item('closed',{status:'cancelled',guide}),
    item('policy',{kind:'policy',guide}),
    item('sample',{source:undefined,guide}),
    item('untrusted-source',{source:{url:'https://example.invalid',label:'시험',checked:today},guide}),
    item('invalid-date',{end:'2027-02-30',guide}),
    item('undated',{end:undefined,guide}),
    item('future-publication',{published:'2027-01-03',guide}),
    item('future-check',{source:{bizinfo:'PBLN_000000000000001',checked:'2027-01-03'},guide}),
    item('mismatched',{rules:{region:'부산'},guide}),
  ]
  assert.deepEqual(run(rows).map(r=>r.item.id),['open','benefit'])
})

test('personal audiences do not inherit fictional company eligibility',()=>{
  const guide=(target)=>({target,method:'시험 지원',purposes:['funds'],keywords:[],details:[]})
  const corporate=item('corporate',{rules:{size:'small',region:'서울'},guide:guide('중소기업')})
  const youthCompanies=item('youth-company',{guide:guide('청년창업기업')})
  const youth=item('youth',{guide:guide('19~39세 청년 및 청년창업기업'),rules:{region:'서울',verify:['연령 확인']}})
  const individual=item('individual',{guide:guide('개인 및 단체')})
  const everyone=item('everyone',{kind:'benefit',guide:guide('누구나 이용 가능')})
  const requiresCompany=item('requires-company',{guide:guide('청년 및 기업'),rules:{size:'small'}})
  const rows=[corporate,youthCompanies,youth,individual,everyone,requiresCompany]
  const youngResults=run(rows,{...profile,preferences:{audience:'youth',interests:['funds']}})
  assert.deepEqual(new Set(youngResults.map(r=>r.item.id)),new Set(['youth','everyone']))
  const young=youngResults.find(r=>r.item.id==='youth')
  assert.equal(young.matched.length,0)
  assert.deepEqual(young.unverified.map(r=>r.label),['소재지','추가 확인'])
  assert.deepEqual(new Set(run(rows,{...profile,preferences:{audience:'individual',interests:['funds']}}).map(r=>r.item.id)),
    new Set(['individual','everyone']))
})

test('founder preference excludes existing company programs and uses explicit interest or target evidence',()=>{
  const founder=item('founder',{rules:{size:'planned'},guide:{target:'예비창업자',method:'창업 준비',purposes:['startup'],keywords:[],details:[]}})
  const enterprise=item('enterprise',{rules:{size:'operating'},guide:{target:'중소기업',method:'자금 지원',purposes:['funds'],keywords:[],details:[]}})
  const unknown=item('unknown',{guide:{target:'기업 및 연구기관',method:'자금 지원',purposes:['funds'],keywords:[],details:[]}})
  const results=run([founder,enterprise,unknown],{...profile,preferences:{audience:'founder',interests:['funds']}})
  assert.deepEqual(results.map(r=>r.item.id),['founder'])
  assert.equal(results[0].matched[0].label,'기업 유형')
})

test('empty interests still require audience or objective condition evidence',()=>{
  const matched=item('matched',{rules:{region:'서울'}})
  const unrelated=item('unrelated')
  assert.deepEqual(run([unrelated,matched],{...profile,preferences:{audience:'sme',interests:[]}}).map(r=>r.item.id),['matched'])
  assert.deepEqual(run([unrelated],{...profile,preferences:{audience:'sme',interests:[]}}),[])
  const {preferences,...unconfigured}=profile
  assert.deepEqual(run([matched],unconfigured),[])
})

test('with related purposes, confirmed conditions rank before target wording and interest-only evidence',()=>{
  const guide=(target,purposes)=>({target,method:'시험 지원',purposes,keywords:[],details:[]})
  const conditions=item('conditions',{
    rules:{region:'서울',since:'2024-01-01',asOf:'2026-01-01',verify:['세부 조건 A','세부 조건 B','세부 조건 C']},
    guide:guide('기업',['funds']),
  })
  const target=item('target',{rules:{},guide:guide('중소기업',['funds','tech'])})
  const interest=item('interest',{rules:{region:'서울',verify:['세부 조건 A']},guide:guide('대상 확인',['funds','tech'])})
  const interestOnly=item('interest-only',{rules:{},guide:guide('대상 확인',['funds','tech'])})
  const unrelated=item('unrelated-conditions',{rules:{region:'서울',size:'small'},guide:guide('중소기업',['space'])})
  const results=run([interestOnly,unrelated,target,interest,conditions])
  assert.deepEqual(results.map(result=>result.item.id),['interest','conditions','target','interest-only','unrelated-conditions'])
  assert.deepEqual(results.map(result=>result.basis),['conditions','conditions','target','interest','conditions'])
  assert.deepEqual(results[1].matched.map(reason=>reason.label),['소재지','창업일'])
  assert.equal(results[1].structuredUnknown,0)
  assert.equal(results[1].unverified.length,3)
})

test('a documented one-sided founding date can exclude a known mismatch, but remaining bounds stay unverified',()=>{
  const guide={target:'중소기업',method:'시험 지원',purposes:['funds'],keywords:[],details:[]}
  const old=item('old',{rules:{since:'2026-01-01'},guide})
  const newTooLate=item('too-new',{rules:{asOf:'2024-12-31'},guide})
  const partial=item('partial',{rules:{since:'2025-01-01'},guide})
  const complete=item('complete',{rules:{since:'2025-01-01',asOf:'2025-01-01'},guide})
  const unknown=item('unknown',{rules:{asOf:'2025-01-01'},guide})
  const result=run([old,newTooLate,partial,complete,unknown])
  assert.deepEqual(result.map(r=>r.item.id),['complete','partial','unknown'])
  assert.equal(result[0].matched[0].label,'창업일')
  assert.equal(result[1].matched.length,0)
  assert.equal(result[1].structuredUnknown,1)
  assert.match(result[1].unverified[0].detail,/2025\.01\.01 이후\(포함\).*전체 범위 확인 필요/)
  assert.match(result[2].unverified[0].detail,/2025\.01\.01 이전\(포함\)/)
  for(const row of result.slice(1))assert.deepEqual(row.unverified,screen(row.item.n,profile,[],today).reasons)
  for(const row of [old,newTooLate])assert.equal(screen(row.n,profile,[],today).verdict,'miss')
  const unknownProfile=run([old],{...profile,founded:''})
  assert.equal(unknownProfile.length,1)
  assert.equal(unknownProfile[0].structuredUnknown,1)
})

test('employment and living benefits use applicant wording for the reader, recommendations and mentor evidence',()=>{
  const service=(id,target,purpose='living')=>item(id,{kind:'benefit',
    guide:{target,method:'시험 안내',purposes:[purpose],keywords:[],details:[]}})
  const employers=[
    service('hiring','개인 구직자를 신규 채용하는 기업','employment'),
    service('owner','구직자를 고용한 개인사업자','employment'),
    service('workplace','근로자를 고용한 사업장','employment'),
    service('training','재직자 대상 직업훈련을 운영하는 기관','employment'),
    service('company','근로자를 위한 복지시설 설치 기업'),
    service('housing','청년 근로자에게 주거비를 지원하는 사업주'),
    service('household','취약 가구에 생활용품을 지급하는 사업자'),
    service('welfare','재직자 복지시설을 운영하는 고용주'),
    service('proprietor','개인 사업주 전용'),
    service('business','일반 개인사업자 전용'),
    service('young-owner','청년 개인 사업주'),
  ]
  const recipients=[
    service('employee','중소기업 소속 근로자','employment'),
    service('staff','중소기업에 근무하는 재직자 전용','employment'),
    service('seeker','개인 구직자 전용','employment'),
    service('tenant','주거지원이 필요한 개인·가구'),
  ]
  const mixed=service('mixed','근로자 및 사업주')
  const unknown=service('unclear','기관별 세부 요건 확인')
  for(const {id,n} of [...employers,mixed,unknown])assert.equal(individualGuide(n),false,id)
  for(const {id,n} of recipients)assert.equal(individualGuide(n),true,id)
  for(const {id,n} of employers){
    for(const role of ['personal','worker','jobseeker','household','selfEmployedPerson']){
      assert.equal(individualTargetEvidence(n.guide.target,n,role),false,id+' '+role)
    }
  }
  const rows=[...employers,...recipients,mixed]
  const ids=audience=>new Set(run(rows,{...profile,preferences:{audience,interests:['employment','living']}}).map(row=>row.item.id))
  assert.deepEqual(ids('sme'),new Set([...employers,mixed].map(row=>row.id)))
  assert.deepEqual(ids('individual'),new Set([...recipients,mixed].map(row=>row.id)))
  assert.deepEqual(ids('youth'),ids('individual'))
  assert.equal(individualGuide({...recipients[0].n,kind:'support'}),false)
  assert.equal(individualGuide({...recipients[0].n,rules:{size:'operating'}}),false)
})

test('personal target mentions distinguish individuals from business owners and explicit exclusions',()=>{
  const guide=target=>({target,method:'시험 지원',purposes:['funds'],keywords:[],details:[]})
  const corporateAnyone=item('corporate-anyone',{guide:guide('중소기업 누구나')})
  const individualBusiness=item('individual-business',{guide:guide('개인 사업자')})
  const youthCompany=item('youth-company',{guide:guide('청년 창업 기업')})
  const studentsCompany=item('students-company',{guide:guide('대학생 창업기업')})
  const youthExcluded=item('youth-excluded',{guide:guide('청년은 제외')})
  const individualExcluded=item('individual-excluded',{guide:guide('개인 신청 불가')})
  const individual=item('individual',{guide:guide('개인 및 단체')})
  const youth=item('youth',{guide:guide('대학생 및 청년')})
  const allPeople=item('all',{guide:guide('국민 누구나')})
  const rows=[corporateAnyone,individualBusiness,youthCompany,studentsCompany,youthExcluded,individualExcluded,individual,youth,allPeople]
  assert.deepEqual(new Set(run(rows,{...profile,preferences:{audience:'individual',interests:['funds']}}).map(r=>r.item.id)),new Set(['individual','all']))
  assert.deepEqual(new Set(run(rows,{...profile,preferences:{audience:'youth',interests:['funds']}}).map(r=>r.item.id)),new Set(['youth','all']))
  const excludedEnterprise=item('sme-excluded',{guide:guide('중소기업 제외')})
  assert.equal(run([excludedEnterprise]).length,0)
})

const targetGuide=target=>({target,method:'시험 지원',purposes:['funds'],keywords:[],details:[]})

test('explicit audience-only guidance prevents unrelated enterprise and personal recommendations in both advisors',()=>{
  const student=item('student-only',{kind:'benefit',guide:targetGuide('대학생 개인 전용')})
  const founder=item('founder-only',{kind:'benefit',guide:targetGuide('예비창업자만 이용 가능')})
  const enterprises=item('enterprise-only',{guide:targetGuide('기업 전용')})
  const youthBusiness=item('young-business',{guide:targetGuide('청년 창업기업 전용')})
  const mixed=item('mixed',{guide:targetGuide('중소기업 및 대학생 전용')})
  const service=item('provider',{guide:targetGuide('청년 전용 서비스 운영 기업')})
  const rows=[student,founder,enterprises,youthBusiness,mixed,service]
  const business=run(rows)
  assert.ok(business.every(result=>result.item.id!=='student-only'&&result.item.id!=='founder-only'))
  assert.ok(business.some(result=>result.item.id==='mixed'))
  const young={...profile,preferences:{audience:'youth',interests:['funds']}}
  const personal=run(rows,young)
  assert.deepEqual(new Set(personal.map(result=>result.item.id)),new Set(['student-only','mixed']))
  assert.ok(personal.every(result=>result.unverified.some(reason=>reason.label==='대상 안내')))

  const desk=initialDesk()
  desk.profiles.early=profile
  const mentor=createMentorAdvisor(rows)('내 조건에 맞는 지원사업과 지원제도를 추천해줘',undefined,today,{desk,services:[]})
  assert.deepEqual(mentor.suggestions.map(result=>result.id),business.slice(0,3).map(result=>result.item.id))
})

test('personal words in company descriptions and grouped company sizes preserve the actual audience',()=>{
  const rows=[
    item('privacy-company',{guide:targetGuide('개인정보 처리 기업')}),
    item('personal',{guide:targetGuide('개인 전용')}),
    item('mixed-company',{guide:targetGuide('중소·중견기업 전용')}),
  ]
  const youth={...profile,preferences:{audience:'youth',interests:['funds']}}
  assert.deepEqual(run(rows,youth).map(result=>result.item.id),[])
  const individual={...profile,preferences:{audience:'individual',interests:['funds']}}
  assert.deepEqual(run(rows,individual).map(result=>result.item.id),['personal'])
  assert.ok(run(rows,{...profile,size:'other'}).some(result=>result.item.id==='mixed-company'))
})

test('negative wording and subgroup exclusions do not exclude an entire audience',()=>{
  const rows=[
    item('excluded',{guide:targetGuide('중소기업 제외')}),
    item('group-excluded',{guide:targetGuide('중소기업 및 소상공인만 제외')}),
    item('withdrawn-subgroup',{guide:targetGuide('지원 포기 중소기업 제외')}),
    item('negated',{guide:targetGuide('중소기업 제외하지 않음')}),
    item('not-exclusive',{guide:targetGuide('중소기업 전용이 아님')}),
    item('other-included',{guide:targetGuide('중소기업이 아닌 기업도 신청 가능')}),
    item('unrestricted',{guide:targetGuide('중소기업 및 기업')}),
  ]
  const results=run(rows)
  assert.deepEqual(new Set(results.map(result=>result.item.id)),new Set(['withdrawn-subgroup','negated','not-exclusive','other-included','unrestricted']))
  assert.equal(results[0].item.id,'unrestricted')
  for(const result of results.slice(1))assert.ok(result.unverified.some(reason=>reason.label==='대상 안내'))
  const youth={...profile,preferences:{audience:'youth',interests:['funds']}}
  const exception=item('student-exception',{guide:targetGuide('누구나 (단, 대학생 제외)')})
  const broadExclusion=item('youth-exclusion',{guide:targetGuide('누구나 (단, 청년·대학생 제외)')})
  assert.deepEqual(run([broadExclusion,exception],youth).map(result=>result.item.id),['student-exception'])
  assert.ok(run([exception],youth)[0].unverified.some(reason=>reason.label==='대상 안내'))
})

test('clear location restrictions, mere mentions, nationwide exceptions and relocation cases remain distinct',()=>{
  const rows=[
    item('busan-only',{guide:targetGuide('부산 소재 기업 전용')}),
    item('seoul-target',{guide:targetGuide('서울 소재 기업')}),
    item('mention',{guide:targetGuide('부산 행사 참여 희망 기업')}),
    item('nationwide',{guide:targetGuide('전국 중소기업 (부산 소재 기업 우대)')}),
    item('national-exception',{guide:targetGuide('전국 기업 중 부산 소재 기업 제외')}),
    item('two-regions',{guide:targetGuide('서울 또는 부산 소재 기업')}),
    item('relocation',{guide:targetGuide('부산 소재 또는 이전 예정 기업')}),
    item('no-relocation',{guide:targetGuide('부산 소재 기업 (이전 예정 기업 제외)')}),
    item('other-region-allowed',{guide:targetGuide('부산 소재 기업이 아닌 기업도 신청 가능')}),
    item('nonlocal-allowed',{guide:targetGuide('부산 소재 기업이 아니어도 신청 가능')}),
    item('unknown-exception',{guide:targetGuide('전국 중소기업 (일부 지역 제외)')}),
    item('conflict-region',{rules:{region:'서울'},guide:targetGuide('부산 소재 기업 전용')}),
    item('structured-mismatch',{rules:{region:'부산'},guide:targetGuide('서울 소재 기업')}),
  ]
  const results=run(rows)
  assert.deepEqual(new Set(results.map(result=>result.item.id)),new Set(['seoul-target','mention','nationwide','national-exception','two-regions','relocation','other-region-allowed','nonlocal-allowed','unknown-exception','conflict-region']))
  assert.equal(results.at(-1).item.id,'conflict-region')
  assert.equal(results.at(-1).targetConflict,true)
  assert.ok(results.at(-1).unverified.some(reason=>reason.label==='지역 안내'&&reason.detail.includes('제한이 다릅니다')))
  assert.ok(results.find(result=>result.item.id==='mention').unverified.some(reason=>reason.label==='지역 안내'))
  const busan=run(rows,{...profile,region:'부산'})
  assert.ok(busan.some(result=>result.item.id==='busan-only'))
  assert.ok(!busan.some(result=>result.item.id==='national-exception'))
  const personal=item('personal-region',{guide:targetGuide('부산 거주 청년')})
  const youth=run([personal],{...profile,preferences:{audience:'youth',interests:['funds']}})
  assert.equal(youth[0].item.id,'personal-region')
  assert.ok(youth[0].unverified.some(reason=>reason.label==='지역 안내'))
})

test('a contradictory target cannot override a structured mismatch or become an unqualified match',()=>{
  const conflict=item('conflict',{rules:{size:'small'},guide:targetGuide('대학생 개인 전용')})
  const clear=item('clear',{rules:{size:'small'},guide:targetGuide('중소기업')})
  const results=run([conflict,clear])
  assert.deepEqual(results.map(result=>result.item.id),['clear','conflict'])
  assert.equal(results[1].targetConflict,true)
  assert.ok(results[1].unverified.some(reason=>reason.label==='대상 안내'&&reason.detail.includes('제한이 다릅니다')))
  const youth={...profile,preferences:{audience:'youth',interests:['funds']}}
  assert.equal(run([conflict],youth).length,0)
})
