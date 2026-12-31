import test from 'node:test'
import assert from 'node:assert/strict'
import { createMentorAdvisor } from '../src/mentor.ts'
import { mentorDetailChapter } from '../src/mentorQuery.ts'

const today='2026-12-27'
let serial=0
function synthetic(id,title,patch={}) {
  const n={id,title,kind:'support',version:1,status:'active',agency:'합성 시험 기관',
    published:'2026-12-26',start:'2026-12-27',end:'2027-01-30',
    source:{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:today},
    summary:'합성 공개 안내',benefit:'합성 지원',rules:{},checklist:['지원 대상과 분야 확인','공고의 첨부 안내 확인'],
    guide:{target:'합성 중소기업',method:'합성 기술 지원',purposes:['tech'],keywords:['합성 기술'],details:[]},...patch}
  return {id,title:n.title,kind:n.kind,agency:n.agency,href:'/support/'+id+'/',n}
}

test('document, application route, result schedule and recruitment deadline follow-ups stay distinct on the selected record',()=>{
  const selected=synthetic('selected','합성 광학센서 사업',{
    guide:{target:'합성 중소기업',method:'합성 광학센서 연구개발',purposes:['tech'],keywords:['광학센서'],details:[]},
  })
  const other=synthetic('other','합성 차세대소재 사업',{
    guide:{target:'합성 중소기업',method:'합성 소재 연구개발',purposes:['tech'],keywords:['차세대소재'],details:[]},
  })
  const ask=createMentorAdvisor([selected,other])
  for(const [question,intent] of [
    ['필요한 서류가 뭐야?','documents'],
    ['어디서 접수해?','application'],
    ['신청 후 결과 발표 일정은?','outcome'],
    ['언제까지야?','deadline'],
  ]) {
    const answer=ask(question,selected.id,today)
    assert.equal(answer.intent,intent,question)
    assert.deepEqual(answer.suggestions.map(item=>item.id),[selected.id],question)
  }
  const explicitlyNamed=ask(other.title+' 결과 일정은?',selected.id,today)
  assert.equal(explicitlyNamed.intent,'outcome')
  assert.deepEqual(explicitlyNamed.suggestions.map(item=>item.id),[other.id])
})

test('only matching public detail headings supply exact methods, document lists and processing dates',()=>{
  const details=[
    ['신청 대상','합성 기업 안내'],
    ['신청 서류','공고 지정 신청서와 합성 증빙자료'],
    ['신청 방법 및 접수 경로','지정 온라인 접수 창구'],
    ['선정 결과 발표 일정','기관 심사 후 결과를 공지'],
    ['준비할 사항','기술 목표와 수행 계획'],
  ]
  assert.equal(mentorDetailChapter(details,'documents'),details[1])
  assert.equal(mentorDetailChapter(details,'application'),details[2])
  assert.equal(mentorDetailChapter(details,'outcome'),details[3])
  assert.equal(mentorDetailChapter(details,'prepare'),details[4])
  assert.equal(mentorDetailChapter([details[0]],'documents'),undefined)
  assert.equal(mentorDetailChapter([details[0]],'application'),undefined)
  assert.equal(mentorDetailChapter([details[0]],'outcome'),undefined)
})

test('an unsupported detail request asks for the named notice and protects ambiguity and sensitive inputs',()=>{
  const selected=synthetic('without-details','합성 양자측정 사업')
  const ask=createMentorAdvisor([selected])
  for(const question of ['필수 서류는?','접수 경로는?','결과 일정은?']) {
    const answer=ask(question,undefined,today)
    assert.equal(answer.clarification,'topic',question)
    assert.equal(answer.suggestions.length,0,question)
  }
  const ambiguous=ask('AI 기본법과 개인정보보호법 제30조',selected.id,today)
  assert.equal(ambiguous.clarification,'multiple-laws')
  assert.equal(ambiguous.suggestions.length,0)
  const mixedDetails=ask('제출 서류와 결과 발표 일정은?',selected.id,today)
  assert.equal(mixedDetails.clarification,'detail')
  assert.equal(mixedDetails.suggestions.length,0)
  const sensitive=ask('인증 토큰: SYNTHETIC_TEST',selected.id,today)
  assert.equal(sensitive.blocked,true)
  assert.equal(sensitive.suggestions.length,0)
  const date=ask('다음 주 결과 발표 일정은?',undefined,today)
  assert.equal(date.intent,'outcome')
  assert.equal(date.clarification,'topic')
  assert.equal(date.suggestions.length,0)
})

test('closed and withdrawn context records stay historical during detail follow-ups',()=>{
  const closed=synthetic('closed','합성 종료된 광학센서 사업',{end:'2026-12-26'})
  const withdrawn=synthetic('withdrawn','합성 철회된 광학센서 사업',{status:'cancelled',end:'2027-01-30',version:2})
  const ask=createMentorAdvisor([closed,withdrawn])
  assert.equal(ask('필요 서류는?',closed.id,today).suggestions[0],closed)
  const result=ask('결과 일정은?',withdrawn.id,today)
  assert.equal(result.intent,'outcome')
  assert.equal(result.suggestions[0],withdrawn)
})

test('a youth employee benefit offered by an employer does not become a personal program recommendation',()=>{
  const employer=synthetic('employer-housing','합성 청년 근로자 주거비 지원 제도',{
    kind:'benefit',start:undefined,end:undefined,
    guide:{target:'청년 근로자에게 주거비를 지원하는 사업주',method:'사업주가 청년 근로자에게 주거비 지원',purposes:['living'],keywords:['주거비'],details:[]},
  })
  const individual=synthetic('individual-housing','합성 청년 개인 주거비 지원 제도',{
    kind:'benefit',start:undefined,end:undefined,
    guide:{target:'청년 개인',method:'청년 개인 주거비 지원',purposes:['living'],keywords:['주거비'],details:[]},
  })
  const answer=createMentorAdvisor([employer,individual])('청년 주거비 지원제도 추천해줘',undefined,today)
  assert.deepEqual(answer.suggestions.map(item=>item.id),[individual.id])
})

test('overlap questions never infer eligibility and connect only explicitly named or contextual public records',()=>{
  const first=synthetic('overlap-first','합성 광학센서 사업')
  const second=synthetic('overlap-second','합성 차세대소재 사업')
  const unrelated=synthetic('overlap-unrelated','합성 해양로봇 사업')
  const ask=createMentorAdvisor([first,second,unrelated])
  const pair=ask(first.title+'와 '+second.title+' 중복 지원 가능한가요?',undefined,today)
  assert.equal(pair.intent,'overlap')
  assert.equal(pair.clarification,'overlap')
  assert.deepEqual(pair.suggestions.map(item=>item.id),[first.id,second.id])
  const lastNamed=ask('필요 서류는?',pair.suggestions.at(-1)?.id,today)
  assert.equal(lastNamed.suggestions[0]?.id,second.id)
  const oneNamed=ask(second.title+' 동시 이용 가능해?',first.id,today)
  assert.equal(oneNamed.intent,'overlap')
  assert.deepEqual(oneNamed.suggestions.map(item=>item.id),[first.id,second.id])
  const unspecified=ask('중복 수혜가 가능한가요?',undefined,today)
  assert.equal(unspecified.intent,'overlap')
  assert.equal(unspecified.suggestions.length,0)
})
