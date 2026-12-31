import test from 'node:test'
import assert from 'node:assert/strict'
import { individualBenefits } from '../src/individualBenefits.ts'
import { regionalPrograms } from '../src/regionalPrograms.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { presets } from '../src/company.ts'
import { createMentorAdvisor } from '../src/mentor.ts'
import { recommend } from '../src/recommendations.ts'
import { mentorRegionEvidence } from '../src/mentorQuery.ts'

const today='2026-12-27'
const item=n=>({id:n.id,kind:n.kind,title:n.title,agency:n.agency,href:'/benefits/'+n.id+'/',n})
const individual=individualBenefits.map(item)
const individualProfile=(interests=['employment'])=>({...presets.early,preferences:{audience:'individual',interests}})
const ids=advice=>advice.suggestions.map(row=>row.id)
const recIds=rows=>rows.map(row=>row.item.id)
const employment=['job-placement','job-support','training-account']

test('official personal services match selected purposes without reusing fictional corporate qualifications',()=>{
  const profile=individualProfile()
  const results=recommend(individual,profile,[],today)
  assert.deepEqual(recIds(results),employment)
  assert.ok(results.every(row=>row.item.kind==='benefit'&&row.matched.length===0&&row.interests.includes('employment')))
  assert.ok(results.every(row=>row.unverified.some(reason=>reason.label==='개인 신청 조건'&&reason.verdict==='unknown')))
  assert.ok(results.every(row=>row.unverified.some(reason=>reason.label==='추가 확인')))
  const schoolAndHousing=recommend(individual,individualProfile(['living']),[],today)
  assert.deepEqual(new Set(recIds(schoolAndHousing)),new Set(['housing-benefit','school-expense']))
  assert.ok(schoolAndHousing.every(row=>row.unverified.some(reason=>reason.label==='개인 신청 조건')))
  for(const audience of ['sme','startup','micro','founder']){
    const corporate={...presets.early,preferences:{audience,interests:['employment','living']}}
    assert.deepEqual(recommend(individual,corporate,[],today),[])
  }
  const desk=initialDesk()
  desk.profiles.early=profile
  const personal=createMentorAdvisor(individual)('내 조건에 맞는 지원사업과 지원제도를 추천해줘',undefined,today,{desk,services:[]})
  assert.deepEqual(ids(personal),employment)
  assert.ok(personal.personal.rows.every(row=>row.recommendation.unverified.some(reason=>reason.label==='개인 신청 조건')))
})

test('mentor distinguishes employment, vocational training, housing, scholarship and school expense requests',()=>{
  const advisor=createMentorAdvisor(individual)
  const cases=[
    ['일반 개인 취업 지원제도 추천해줘',employment],
    ['개인 구직자 취업 지원제도 추천해줘',employment],
    ['취업 희망 일반 개인에게 맞는 지원제도 추천해줘',employment],
    ['취업 지원제도 추천해줘',employment],
    ['재직자 직업훈련 지원제도',['training-account']],
    ['자영업자 직업훈련 지원제도',['training-account']],
    ['개인사업자 내일배움카드 발급',['training-account']],
    ['특수형태근로종사자 직업훈련',['training-account']],
    ['국민내일배움카드 준비 항목',['training-account']],
    ['국민내일배움카드 신청 방법',['training-account']],
    ['국민내일배움카드 필요한 서류',['training-account']],
    ['국민내일배움카드 결과 일정',['training-account']],
    ['국민내일배움카드 결과는 언제 나와?',['training-account']],
    ['국민내일배움카드 결과는 언제 나와?',['training-account']],
    ['주거급여 신청',['housing-benefit']],
    ['주거 지원이 필요한 개인·가구',['housing-benefit']],
    ['초중고 교육비 지원 신청',['school-expense']],
    ['대학생 국가근로장학금 신청',['student-work-scholarship']],
    ['일반 개인 교육비 지원제도',['school-expense']],
    ['구직자 교육비 지원제도',[]],
    ['중소기업 직업훈련 지원제도 추천해줘',[]],
  ]
  for(const [query,expected] of cases){
    const result=advisor(query,undefined,today)
    assert.deepEqual(ids(result),expected)
    assert.ok(result.suggestions.every(row=>row.kind==='benefit'))
  }
  const specific=advisor('국민내일배움카드 신청 방법',undefined,today)
  assert.equal(specific.intent,'application')
  assert.equal(specific.recruitment,undefined)
  for(const [query,intent] of [
    ['국민내일배움카드 준비 항목','prepare'],
    ['국민내일배움카드 필요한 서류','documents'],
    ['국민내일배움카드 결과 일정','outcome'],
    ['국민내일배움카드 결과는 언제 나와?','outcome'],
  ]) {
    const answer=advisor(query,undefined,today)
    assert.equal(answer.intent,intent,query)
    assert.deepEqual(ids(answer),['training-account'],query)
  }
  assert.equal(advisor('준비 항목',undefined,today).clarification,'topic')
  assert.equal(advisor('준비 항목','training-account',today).intent,'prepare')
  assert.equal(advisor('부산 구직자 취업 지원제도',undefined,today).clarification,'constraints')
})

test('ordinary public notice preparation, documents, route and result questions remain separate',()=>{
  const notice=item({id:'general-procedure',kind:'support',title:'합성 공정 지원사업',agency:'합성 시험 기관',
    summary:'합성 공정 개선에 필요한 지원 안내',benefit:'합성 공정 개선 비용 지원',published:today,
    source:{bizinfo:'PBLN_000000000999901',checked:today},start:today,end:'2027-01-30',version:1,status:'active',
    rules:{},checklist:['합성 공정과 예산 확인'],guide:{target:'합성 중소기업',method:'합성 공정 개선 지원',
      purposes:['tech'],keywords:['합성 공정'],details:[
        ['준비할 사항','공정 개선 범위와 도입 일정을 정리하세요.'],
        ['신청 서류','지정 신청서와 공정 개선 계획서를 확인하세요.'],
        ['신청 방법','합성 사업관리 시스템에서 온라인 접수합니다.'],
        ['결과 일정','선정 결과 발표 일정을 담당기관에 확인하세요.'],
      ]}})
  notice.href='/support/general-procedure/'
  const ask=createMentorAdvisor([notice])
  for(const [suffix,intent] of [
    ['준비 항목','prepare'],['필요 서류','documents'],['신청 방법','application'],['결과 일정','outcome'],
  ]) {
    const answer=ask(notice.title+' '+suffix,undefined,today)
    assert.equal(answer.intent,intent,suffix)
    assert.deepEqual(ids(answer),['general-procedure'],suffix)
  }
  assert.equal(ask('제출 서류와 결과 일정',notice.id,today).clarification,'detail')
})

function synthetic(id,target,purpose,patch={}) {
  const reference=individualBenefits.find(n=>n.id===(purpose==='living'?'housing-benefit':'training-account'))
  const title=purpose==='living'?'합성 주거 지원제도 '+id:'합성 직업훈련 지원제도 '+id
  return item({...reference,id,title,summary:'합성 개인·기업 대상 대조 시험 안내',rules:{verify:['신청 조건 확인']},
    guide:{target,method:purpose==='living'?'주거 지원':'직업훈련 지원',purposes:[purpose],keywords:[],details:[]},...patch})
}

test('training trainees and employers offering the training use distinct applicant evidence',()=>{
  const trainees=synthetic('trainees','직업훈련을 희망하는 개인 중 실업자·재직자·자영업자 등','employment')
  const employer=synthetic('employer','개인 구직자를 채용하는 기업','employment')
  const provider=synthetic('provider','구직자 대상 직업훈련을 운영하는 기관','employment')
  const workers=synthetic('workers','재직자 전용','employment')
  const rows=[trainees,employer,provider,workers]
  assert.deepEqual(new Set(recIds(recommend(rows,individualProfile(),[],today))),new Set(['trainees','workers']))
  const company={...presets.early,preferences:{audience:'sme',interests:['employment']}}
  assert.ok(recIds(recommend(rows,company,[],today)).every(id=>id!=='trainees'&&id!=='workers'))
  const advice=createMentorAdvisor(rows)
  assert.deepEqual(ids(advice('개인 구직자 직업훈련 지원제도 추천해줘',undefined,today)),['trainees'])
  assert.deepEqual(ids(advice('자영업자 직업훈련 지원제도 추천해줘',undefined,today)),['trainees'])
  assert.deepEqual(new Set(ids(advice('재직자 직업훈련 지원제도 추천해줘',undefined,today))),new Set(['trainees','workers']))
})

test('individual residency restrictions are not inferred from the company address',()=>{
  const busan=synthetic('busan','부산시 거주 개인·가구','living')
  const seoul=synthetic('seoul','서울시민 개인·가구','living')
  const national=synthetic('national','전국 무주택 개인·가구','living')
  const unknown=synthetic('unknown','주거지원이 필요한 개인·가구','living',{agency:'부산 가상 기관'})
  const rows=[busan,seoul,national,unknown]
  const recommendation=recommend(rows,individualProfile(['living']),[],today)
  assert.equal(recommendation.length,4)
  assert.equal(recommendation.find(row=>row.item.id==='busan').matched.length,0)
  assert.ok(recommendation.find(row=>row.item.id==='busan').unverified.some(reason=>reason.label==='지역 안내'))
  assert.ok(mentorRegionEvidence(busan.n,'부산')==='target')
  assert.ok(mentorRegionEvidence(seoul.n,'서울')==='target')
  assert.ok(mentorRegionEvidence(national.n,'부산')==='national')
  assert.ok(mentorRegionEvidence(unknown.n,'부산')==='mention')
  const advisor=createMentorAdvisor(rows)
  assert.deepEqual(new Set(ids(advisor('부산 가구 주거 지원제도 추천해줘',undefined,today))),new Set(['busan','national']))
  assert.deepEqual(new Set(ids(advisor('서울 가구 주거 지원제도 추천해줘',undefined,today))),new Set(['seoul','national']))
})

test('published regional targets distinguish the planned business location from a current address',()=>{
  const regional=regionalPrograms.map(n=>({...item(n),href:'/support/'+n.id+'/'}))
  const advice=createMentorAdvisor(regional)
  for(const [question,expected] of [
    ['서울 노원 청년 카페 창업 지원',['nowon-cafe']],
    ['경북 경주 예비창업자 신골든 신청 자격',['gyeongju-golden']],
    ['강원 폐광지역 주민창업 지원',['gangwon-coal-transition']],
    ['2027 스마트공장 구축지원사업 수정 공고',['smart-manufacturing']],
    ['예비창업자 스마트공장 구축지원사업',[]],
    ['부산 경주 예비창업자 신골든 신청',[]],
  ])assert.deepEqual(ids(advice(question,undefined,today)),expected)
  const youth={...presets.growth,preferences:{audience:'youth',interests:['startup','space']}}
  const guidance=recommend(regional,youth,[],today)
  const nowon=guidance.find(row=>row.item.id==='nowon-cafe')
  assert.ok(nowon&&nowon.unverified.some(reason=>reason.label==='지역 안내')&&nowon.matched.length===0)
  assert.ok(nowon.unverified.some(reason=>reason.label==='추가 확인'&&reason.detail.includes('주소지')))
  const gyeongju=regional.find(row=>row.id==='gyeongju-golden')
  assert.equal(mentorRegionEvidence(gyeongju.n,'경북'),'target')
  assert.equal(mentorRegionEvidence(gyeongju.n,'부산'),'none')
  const agencyOnly={...gyeongju.n,guide:{...gyeongju.n.guide,target:'청년 창업 희망자'}}
  assert.equal(mentorRegionEvidence(agencyOnly,'경북'),'mention')
  const excluded={...gyeongju.n,guide:{...gyeongju.n.guide,target:'강원 폐광지역 주민 제외'}}
  assert.equal(mentorRegionEvidence(excluded,'강원'),'none')
})
