import assert from 'node:assert/strict'
import test from 'node:test'
import { articleMatches, createMentorAdvisor } from '../src/mentor.ts'
import { sensitiveMentorQuestion } from '../src/mentorQuery.ts'
import { forMentor, library } from '../src/library.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { applicationKey } from '../src/company.ts'
import editions from '../data/official.json' with {type:'json'}

const today='2026-12-27'
const publicRecords=library({revision:1,editions},false).filter(forMentor).filter(item=>!item.id.startsWith('kp-'))
const advisor=createMentorAdvisor(publicRecords)

// Fixed synthetic Korean evaluation questions. The expected values reference
// public catalog IDs, never the question text or a real person's information.
const evaluation={
  regional:[
    ['부산에 있는 소상공인 에너지 비용 지원','busan-energy-voucher'],['서울 AI 기업 투자유치 지원','seoul-ir'],
    ['부산 AI 기업 투자유치 지원',null],['서울 소상공인 에너지 비용 지원',null],['강원특구 배치 프로그램','gangwon-ir'],
    ['부산과 서울 AI 투자 지원 비교',null],['서울 청년 월세 지원',null],['서울 아닌 부산 AI 투자 지원',null],['제주 AI 투자 지원',null],
    ['부산 소상공인이 오늘 접수 가능한 지원사업','busan-energy-voucher'],['서울 AI 기업이 현재 모집 중인 지원사업','seoul-ir'],['부산 청년월세 지원',null],
  ],
  audience:[
    ['예비창업자 창업 교육','startup-education'],['사업자등록 전 창업 교육','startup-education'],
    ['예비창업자가 4YFN 투자 유치 신청 가능해?',null],['대학생 개인에게 서울 4YFN 투자 유치 지원',null],
    ['일반 개인이 중소기업 기술개발 지원 신청할 수 있어?',null],['청년 주거비 지원제도',null],['청년 대학생 월세 지원',null],
    ['소상공인 고용보험 혜택','self-employed-insurance'],['개인사업자 고용보험료 지원','self-employed-insurance'],
    ['예비창업자 부산 에너지 비용 지원',null],['취업 준비생 생활비 지원',null],['사업자등록번호 없이 창업 상담','startup-onestop'],
  ],
  followup:[
    ['그럼 언제 마감인가요?','seoul-ir','seoul-ir'],['그 사업 신청 절차는요?','seoul-ir','seoul-ir'],
    ['내가 신청할 수 있을까?','seoul-ir','seoul-ir'],['그럼 혜택은 어떻게 돼요?','seoul-ir','seoul-ir'],
    ['얼마까지 받을 수 있나요?','seoul-ir','seoul-ir'],['부산 지원사업은?','busan-energy-voucher','seoul-ir'],
    ['청년 월세는?',null,'seoul-ir'],['아무거나 추천해줘',null,'seoul-ir'],['선정 후 정산은 어떻게 해?','seoul-ir','seoul-ir'],
    ['선정 확률이 얼마나 돼?',null,'seoul-ir'],['법령이 궁금해',null,'seoul-ir'],['서울 4YFN 마감?','seoul-ir','busan-energy-voucher'],
  ],
  laws:[
    ['개인정보보호법 30조','law:법령:283839'],['AI 기본법 시행령 23조','law:법령:288781'],['개인정보보호법 시행령 제999조',null],
    ['부산 청년 창업지원과 AI 기본법 조항',null],['청년월세와 개인정보보호법 제30조',null],['근로기준법 연차',null],['상법 제12조',null],
    ['개인정보보호법 시행령 처리방침','law:법령:291731'],['AI 기본법 제31조 적용되나요','law:법령:282791'],
    ['개인정보 수집 처리 법 조항','law:법령:283839'],['청년 수당 신청 기간과 법적 의무',null],
  ],
  missing:[
    ['주택 월세 지원금',null],['반려동물 의료 지원',null],['폐업 지원 재취업 장려금',null],['건강보험 피부양자 지원',null],
    ['2027 부산 청년월세',null],['사업장 친환경 전기차 구매 보조금',null],['청년 결혼 축하 지원',null],['해외 비자 지원제도',null],
    ['정부 정책 추천','any'],['사업 지원','support'],['지원 제도','benefit'],['정책 소식','policy'],
  ],
  privacy:[
    ['전화번호 010 0000 0000 지원 대상','blocked'],['메일 sample@example.invalid','blocked'],['주민등록번호 000000 1000000','blocked'],
    ['사업자등록번호 0000000000','blocked'],['비밀번호는 합성예시입니다','blocked'],['계좌번호 0000000000 알려줘','blocked'],
    ['제 이름은 예시이름입니다. 신청 대상이야?','blocked'],['개인정보보호법 제30조','law:법령:283839'],
    ['사업자등록번호 필요해?',null],['인증 토큰: SYNTHETIC_TEST','blocked'],
  ],
}

for(const [group,rows] of Object.entries(evaluation))test(`mentor evaluation ${group} (${rows.length} cases)`,()=>{
  for(const [index,[query,expected,context]] of rows.entries()) {
    const advice=advisor(query,context,today),first=advice.suggestions[0]
    const label=group+' case '+(index+1)
    if(expected==='blocked'){
      assert.equal(advice.blocked,true,label)
      assert.equal(advice.suggestions.length,0,label)
    }else{
      assert.equal(advice.blocked,false,label)
      if(expected===null)assert.equal(first,undefined,label)
      else if(expected==='any')assert.ok(first,label)
      else if(['support','benefit','policy'].includes(expected))assert.ok(first&&advice.suggestions.every(item=>item.kind===expected),label)
      else assert.equal(first?.id,expected,label)
    }
  }
})

test('privacy patterns block explicit labeled data while allowing information-only questions',()=>{
  for(const text of ['성명: 예시이름','주민번호 000000-1******','생년월일 00000000','집 주소: 합성로 10번지',
    'sample\u200b@example.invalid','인증 키: SYNTHETIC','계좌번호는 000-000-0000','인증번호 000000','password: SYNTHETIC','010(0000)0000'])assert.ok(sensitiveMentorQuestion(text))
  for(const text of ['개인정보보호법 제30조','비밀번호는 어떻게 관리하나요?','사업자등록번호 필요해?',
    '계좌번호를 제출해야 하나요?','전화번호 수집 법령','서울 예비창업 지원'])assert.equal(sensitiveMentorQuestion(text),false)
})

let serial=0
function synthetic(id,patch={}) {
  const title='합성 양자센서 개발 지원 '+id
  const n={id,title,kind:'support',version:1,status:'active',agency:'합성 시험 기관',
    published:'2026-12-20',start:'2026-12-21',end:'2027-01-08',source:{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:today},
    summary:'양자센서 연구개발 합성 안내',benefit:'합성 연구 검증',rules:{region:'서울',size:'small'},
    checklist:['첫 확인 항목','두 번째 확인 항목'],guide:{target:'서울 중소기업',method:'양자센서 연구개발',purposes:['tech'],keywords:['양자센서'],details:[]},...patch}
  const path=n.kind==='benefit'?'benefits':n.kind==='policy'?'policy':'support'
  return {id,title:n.title,kind:n.kind,agency:n.agency,href:'/'+path+'/'+id+'/',n}
}
const guide=target=>({target,method:'양자센서 연구개발',purposes:['tech'],keywords:['양자센서'],details:[]})

test('explicit region and audience constraints reject conflicting structured or target evidence',()=>{
  const seoul=synthetic('seoul')
  const busan=synthetic('busan',{rules:{region:'부산',size:'small'},guide:guide('부산 중소기업')})
  const founder=synthetic('founder',{rules:{region:'부산',size:'planned'},guide:guide('부산 예비창업자')})
  const personal=synthetic('personal',{kind:'benefit',start:undefined,end:undefined,rules:{region:'부산'},guide:guide('부산 청년·대학생')})
  const company=synthetic('company',{rules:{region:'부산',size:'small'},guide:guide('부산 청년 창업기업')})
  const excluded=synthetic('excluded',{kind:'benefit',start:undefined,end:undefined,rules:{},guide:guide('청년·대학생 제외, 일반 국민')})
  const all=[seoul,busan,founder,personal,company,excluded]
  const search=createMentorAdvisor(all)
  assert.equal(search('부산 양자센서 개발 지원사업',undefined,today).suggestions.some(item=>item.id==='seoul'),false)
  assert.equal(search('제주 양자센서 개발 지원사업',undefined,today).suggestions.length,0)
  assert.deepEqual(search('부산 예비창업자 양자센서 지원사업',undefined,today).suggestions.map(item=>item.id),['founder'])
  assert.deepEqual(search('대학생 개인 양자센서 지원',undefined,today).suggestions.map(item=>item.id),['personal'])
  assert.deepEqual(search('대학생개인양자센서지원',undefined,today).suggestions.map(item=>item.id),['personal'])
  assert.deepEqual(search('청년 창업기업 양자센서 지원',undefined,today).suggestions.map(item=>item.id),['company'])
  assert.equal(search('서울 부산 양자센서 지원',undefined,today).clarification,'region')
})

test('explicit SME recommendations reject known pre-startup rules while preserving unknown and lookup cases',()=>{
  const planned=synthetic('planned-size',{title:'중소기업 양자센서 개발 지원사업',rules:{size:'planned'},guide:guide('기업')})
  const small=synthetic('small-size',{title:'중소기업 양자센서 개발 지원사업',rules:{size:'small'},guide:guide('중소기업')})
  const operating=synthetic('operating-size',{title:'중소기업 양자센서 개발 지원사업',rules:{size:'operating'},guide:guide('기업')})
  const unknown=synthetic('unknown-size',{title:'중소기업 양자센서 개발 지원사업',rules:{},guide:guide('기업')})
  const ask=(row,question)=>createMentorAdvisor([row])(question,undefined,today)
  const request='중소기업 양자센서 개발 지원사업 추천해줘'
  assert.deepEqual(ask(planned,request).suggestions,[])
  assert.deepEqual(ask(small,request).suggestions.map(item=>item.id),[small.id])
  assert.deepEqual(ask(operating,request).suggestions.map(item=>item.id),[operating.id])
  assert.deepEqual(ask(unknown,request).suggestions.map(item=>item.id),[unknown.id])
  assert.deepEqual(ask(planned,'중소기업 양자센서 개발 지원사업 신청 자격 알려줘').suggestions,[])
  assert.deepEqual(ask(operating,'중소기업 외 양자센서 개발 지원사업 추천해줘').suggestions.map(item=>item.id),[operating.id])
  assert.deepEqual(ask(small,'중소기업 외 양자센서 개발 지원사업 추천해줘').suggestions,[])
  assert.deepEqual(ask(planned,'기업 양자센서 개발 지원사업 추천해줘').suggestions.map(item=>item.id),[planned.id])
  assert.deepEqual(ask(planned,'중소기업 양자센서 개발 지원사업 알려줘').suggestions.map(item=>item.id),[planned.id])
  const foreign=synthetic('international',{title:'중소기업 외국인 고용 지원사업',rules:{size:'small'},guide:guide('중소기업')})
  assert.deepEqual(ask(foreign,'중소기업 외국인 고용 지원사업 추천해줘').suggestions.map(item=>item.id),[foreign.id])
})

test('general mentor requests clarify ambiguous audiences and reject weak applicant evidence',()=>{
  const founder=synthetic('founder',{rules:{},guide:guide('예비창업자')})
  const student=synthetic('student',{rules:{},guide:guide('대학생 개인')})
  const provider=synthetic('provider',{rules:{},guide:guide('청년 전용 서비스 운영 기업')})
  const privacyCompany=synthetic('privacy-company',{rules:{},guide:guide('개인정보 처리 기업')})
  const wrongRegion=synthetic('wrong-region',{rules:{},agency:'서울 가상 행사기관',guide:guide('부산 소재 기업 전용')})
  const venue=synthetic('venue',{rules:{},agency:'서울 가상 행사기관',guide:guide('대상 확인')})
  const nationwide=synthetic('nationwide',{rules:{},guide:guide('전국 중소기업')})
  const nationalVenue=synthetic('national-venue',{rules:{},guide:guide('전국 행사 참여 부산 소재 기업')})
  function ask(rows,question,context){return createMentorAdvisor(rows)(question,context,today)}
  const multiple=ask([founder,student],'예비창업자와 대학생 양자센서 지원사업 추천해줘')
  assert.equal(multiple.clarification,'audience')
  assert.equal(multiple.suggestions.length,0)
  for(const [row,question] of [
    [privacyCompany,'일반 개인 양자센서 지원사업 추천해줘'],
    [provider,'청년 양자센서 지원사업 추천해줘'],
    [wrongRegion,'서울 양자센서 지원사업 추천해줘'],
    [venue,'서울 양자센서 지원사업 추천해줘'],
    [nationalVenue,'서울 양자센서 지원사업 추천해줘'],
  ]){
    const advice=ask([row],question)
    assert.equal(advice.clarification,'constraints')
    assert.equal(advice.suggestions.length,0)
  }
  const relevant=ask([wrongRegion,venue,nationalVenue,nationwide],'서울 양자센서 지원사업 추천해줘')
  assert.deepEqual(relevant.suggestions.map(row=>row.id),['nationwide'])
  assert.equal(ask([venue],venue.title+' 마감일').suggestions[0]?.id,venue.id)
})

test('an explicit education-support question is not substituted with a statute discussion',()=>{
  const education=synthetic('privacy-education',{kind:'benefit',title:'합성 개인정보 교육 지원제도',start:undefined,end:undefined,
    rules:{},guide:{target:'중소기업',method:'개인정보보호 교육',purposes:['mentoring','compliance'],keywords:['개인정보','교육'],details:[]}})
  const question='개인정보 교육 지원제도 추천해줘'
  assert.ok(advisor(question,undefined,today).suggestions.every(item=>item.kind==='benefit'))
  const result=createMentorAdvisor([...publicRecords,education])(question,undefined,today)
  assert.equal(result.intent,'recommend')
  assert.equal(result.suggestions[0]?.id,'privacy-education')
  assert.ok(result.suggestions.every(item=>item.kind==='benefit'))
})

test('Kpick benefit and policy records retain category, historical withdrawal and current-period boundaries',()=>{
  const current=synthetic('current',{rules:{region:'부산'},guide:guide('부산 기업')})
  const stale=synthetic('stale',{published:'2026-11-20',source:{bizinfo:'PBLN_999999999990001',checked:'2026-11-25'},rules:{region:'부산'},guide:guide('부산 기업')})
  const benefit=synthetic('benefit',{kind:'benefit',title:'합성 양자센서 장비 이용 제도',start:undefined,end:undefined,rules:{},guide:guide('중소기업')})
  const policy=synthetic('policy',{kind:'policy',title:'합성 양자센서 산업 육성 정책 발표',start:undefined,end:undefined,rules:{},guide:guide('중소기업')})
  const withdrawnBenefit=synthetic('withdrawn-benefit',{kind:'benefit',title:'합성 철회 광학센서 이용 안내',start:undefined,end:undefined,status:'cancelled',version:2})
  const withdrawnPolicy=synthetic('withdrawn-policy',{kind:'policy',title:'합성 철회 광학센서 정책 안내',start:undefined,end:undefined,status:'cancelled',version:2})
  const items=[current,stale,benefit,policy,withdrawnBenefit,withdrawnPolicy]
  const search=createMentorAdvisor(items)
  const currentResults=search('부산 양자센서 현재 모집 중인 지원사업',undefined,today)
  assert.equal(currentResults.intent,'current')
  assert.deepEqual(currentResults.suggestions.map(item=>item.id),['current'])
  assert.equal(search('양자센서 지원제도 추천해줘',undefined,today).suggestions[0]?.id,'benefit')
  assert.equal(search('2026 합성 양자센서 정책 발표',undefined,today).suggestions[0]?.id,'policy')
  for(const item of [withdrawnBenefit,withdrawnPolicy]) {
    assert.equal(search(item.title+' 알려줘',undefined,today).suggestions[0],item)
    assert.equal(search('언제까지야?',item.id,today).suggestions[0],item)
  }
  assert.ok(search('정부 정책 추천',undefined,today).suggestions.every(item=>item.n.status!=='cancelled'))
  assert.equal(search('언제까지야?',stale.id,today).suggestions[0],stale)
})

test('member work distinguishes stale source review, current editions and recorded post-application duties',()=>{
  const stale=synthetic('stale',{published:'2026-11-20',source:{bizinfo:'PBLN_999999999990002',checked:'2026-11-25'}})
  const applied=synthetic('applied',{end:'2026-12-24'})
  const awarded=synthetic('awarded',{version:2,end:'2026-12-24',source:{bizinfo:'PBLN_999999999990003',checked:'2027-01-01'}})
  const old=synthetic('old',{version:2})
  const withdrawn=synthetic('withdrawn',{status:'cancelled',version:2})
  const desk=initialDesk()
  desk.profiles.early.preferences={audience:'sme',interests:['tech']}
  const personal={desk,services:[]}
  const key=item=>applicationKey(desk.company,item.n)
  desk.applications[key(stale)]={stage:'preparing',next:'2026-12-28'}
  desk.applications[key(applied)]={stage:'applied',next:'2026-12-30'}
  desk.applications[key(awarded)]={stage:'awarded',next:'',due:{settlement:'2026-12-29'}}
  desk.applications['early:old:1']={stage:'preparing',next:'2026-12-28'}
  desk.applications[key(withdrawn)]={stage:'awarded',next:'2026-12-28'}
  const search=createMentorAdvisor([stale,applied,awarded,old,withdrawn])
  const next=search('내 신청 준비 기록에서 다음 할 일을 알려줘',undefined,today,personal).personal
  assert.deepEqual(next.rows.map(row=>row.work.item.id),['stale','awarded','applied'])
  assert.equal(next.rows[0].work.sourceReview.status,'stale')
  assert.equal(next.rows[0].work.target,'conditions')
  assert.equal(next.rows[1].work.sourceReview.status,'unverified')
  assert.equal(next.rows[1].work.item.n.version,2)
  assert.equal(next.rows[1].work.target,'award-check-2')
  assert.equal(next.rows[2].work.target,'next')
  const recommendation=search('내 조건에 맞는 지원사업 추천해줘',undefined,today,personal).personal
  assert.deepEqual(recommendation.rows.map(row=>row.work.item.id),['old'])
  assert.equal(recommendation.rows[0].work.started,false)
  const direct=search('선정 후 정산은 어떻게 해?',awarded.id,today,personal)
  assert.equal(direct.work.stage,'awarded')
  assert.equal(direct.work.sourceReview.status,'unverified')
  assert.equal(search('준비 서류는?',awarded.id,today,personal).work,undefined)
})

test('explicit legal references preserve the registered level and offer a clarification on unsupported mixed editions',()=>{
  const result=advisor('AI 기본법 시행령 23조 적용되나요',undefined,today)
  assert.equal(result.suggestions[0]?.edition.record.serial,'288781')
  const criteria=articleMatches('23조',result.suggestions[0])
  assert.ok(criteria.length&&criteria.every(row=>row.article.startsWith('제23조')))
  assert.equal(advisor('AI 기본법과 개인정보보호법 제30조',undefined,today).clarification,'multiple-laws')
  assert.equal(advisor('2035 AI 기본법 제31조',undefined,today).clarification,'edition')
  assert.equal(advisor('선정 확률이 얼마나 돼?',undefined,today).clarification,'estimate')
})
