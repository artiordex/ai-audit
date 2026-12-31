import test from 'node:test'
import assert from 'node:assert/strict'
import { advise, articleMatches } from '../src/mentor.ts'
import { forMentor, library } from '../src/library.ts'
import editions from '../data/official.json' with {type:'json'}

const date = '2026-12-26'
const all = library({revision:1,editions},false)
const core = all.filter(i=>i.kind==='law'||[
  'seoul-ir','gangwon-ir','startup-policy','export-policy',
  'demo-ai','demo-make','demo-team','demo-advice','demo-facility',
].includes(i.id))
const ask = (q,items=core,context) => advise(q,items,context,date)
const published = all.filter(forMentor)

test('only known public records with valid source links are recommended', () => {
  assert.equal(published.filter(i=>!i.id.startsWith('kp-')).length,33)
  assert.ok(published.every(i=>i.kind==='law'||i.n.status!=='cancelled'))
  assert.ok(published.every(i=>!i.id.startsWith('demo-')))
  const law=published.find(i=>i.kind==='law')
  assert.equal(forMentor({...law,edition:{...law.edition,origin:'kpick'}}),false)
  assert.equal(forMentor({...law,edition:{...law.edition,record:{...law.edition.record,url:'https://example.invalid/'}}}),false)
})

test('articles stay in their law or decree and unmatched references get no substitute', () => {
  for (const [query,serial,article] of [
    ['개인정보 처리방침은 무엇을 점검해?','283839','제30조'],
    ['개인정보 보호법 파기','283839','제21조'],
    ['개인정보 유출 신고','283839','제34조'],
    ['개인정보 보호법 제30조','283839','제30조'],
    ['개인정보 보호법 시행령 제30조','291731','제30조'],
    ['AI 기본법 고지 의무','282791','제31조'],
  ]) {
    const [first]=ask(query,published).suggestions
    assert.equal(first.edition.record.serial,serial)
    const criteria=articleMatches(query,first)
    assert.ok(criteria.length && criteria.every(c=>c.article.startsWith(article)))
  }
  assert.deepEqual(ask('개인정보 보호법 제999조',published).suggestions,[])
  const [law]=ask('개인정보 보호법',published).suggestions
  assert.deepEqual(articleMatches('제999조',law),[])
})

test('application period and new policy plans for the same program stay separate', () => {
  assert.equal(ask('모두의창업 2차 접수 기간',published).suggestions[0].id,'modoo-round-two')
  assert.equal(ask('모두의 창업 2차 신청 방법',published).suggestions[0].id,'modoo-round-two')
  assert.equal(ask('2027 모두의 창업 접수 기간',published).suggestions[0].id,'modoo-year')
  assert.equal(ask('언제까지야?',published,'modoo-round-two').suggestions[0].n.end,'2026-09-17')
})

test('Korean intent classification and subject ranking retrieve relevant programs', () => {
  const eligible = ask('예비창업자가 이용할 수 있는 지원을 알려줘')
  assert.equal(eligible.intent,'eligibility')
  assert.ok(eligible.suggestions.some(i=>['startup-policy','gangwon-ir'].includes(i.id)))
  assert.ok(eligible.suggestions[0].n.source)
  const investment = ask('서울 AI 기업 투자 유치 지원')
  assert.equal(investment.intent,'recommend')
  assert.equal(investment.suggestions[0].id,'seoul-ir')
  const space = ask('창업 공간을 찾고 있어')
  assert.equal(space.intent,'recommend')
  assert.ok(space.suggestions.some(i=>i.id==='startup-policy'))
  for (const answer of [eligible,investment,space]) {
    assert.equal(answer.blocked,false)
    assert.ok(answer.suggestions.length<=3)
    assert.ok(answer.suggestions.every(i=>core.includes(i)))
  }
})

test('intent prototypes and retrieval distinguish application preparation from a deadline', () => {
  const prepare = ask('서울 4YFN 어떻게 신청해?')
  assert.equal(prepare.intent,'application')
  assert.equal(prepare.suggestions[0].id,'seoul-ir')
  const deadline = ask('서울 AI 투자 유치 언제까지야?')
  assert.equal(deadline.intent,'deadline')
  assert.equal(deadline.suggestions[0].id,'seoul-ir')
})

test('follow-up questions refer to the selected item without hijacking a new subject', () => {
  for (const [q,intent] of [
    ['언제까지야?','deadline'],['어떻게 신청해?','application'],
    ['신청 대상은?','eligibility'],['혜택은?','benefit'],['얼마나 지원받아?','benefit'],
  ]) {
    const result=ask(q,core,'seoul-ir')
    assert.equal(result.intent,intent)
    assert.deepEqual(result.suggestions.map(i=>i.id),['seoul-ir'])
    assert.deepEqual(ask(q).suggestions,[])
  }
  const newTopic = ask('개인정보 처리방침은 무엇을 점검해?',core,'seoul-ir')
  assert.equal(newTopic.intent,'law')
  assert.ok(newTopic.suggestions.length)
  assert.ok(newTopic.suggestions.every(i=>i.kind==='law'&&i.edition.pack?.topic==='privacy'))
})

test('law questions use existing reference packs and prefer the exact law title for dates', () => {
  const privacy = core.find(i=>i.kind==='law'&&i.title==='개인정보 보호법')
  const missing = {...privacy,id:'synthetic-new-edition',edition:{
    ...privacy.edition,pack:null,origin:'kpick',
    record:{...privacy.edition.record,serial:'999999',effective:'2027-04-01'},
  }}
  const result = ask('개인정보 처리방침은 무엇을 점검해?',[missing,...core])
  assert.equal(result.intent,'law')
  assert.equal(result.suggestions[0].id,privacy.id)
  assert.ok(result.suggestions.every(i=>i.edition.pack))
  const effective = ask('개인정보 보호법 시행일이 언제야?')
  assert.equal(effective.intent,'deadline')
  assert.equal(effective.suggestions[0].id,privacy.id)
})

test('active official notices rank above otherwise equal synthetic and ended notices', () => {
  const official=core.find(i=>i.id==='seoul-ir')
  const fake={...official,id:'sample',n:{...official.n,source:undefined}}
  const closed={...official,id:'closed',n:{...official.n,end:'2026-11-30'}}
  const items=[fake,closed,official]
  const result=ask('서울 4YFN 투자 유치',items)
  assert.equal(result.suggestions[0].id,official.id)
  const general=ask('지원사업 추천',items)
  assert.deepEqual(general.suggestions.map(i=>i.id),[official.id])
})

test('category aliases stay in category and no unrelated topic is fabricated', () => {
  const policySupport=ask('정책 지원').suggestions
  const programSupport=ask('사업 지원').suggestions
  assert.ok(policySupport.length && policySupport.every(i=>['support','benefit'].includes(i.kind)))
  assert.ok(programSupport.length && programSupport.every(i=>i.kind==='support'))
  for(const q of ['','언제까지야?','오늘 날씨 어때?','축구장 이용료 감면','점심 메뉴 추천해줘']) {
    assert.deepEqual(ask(q),{intent:'unknown',suggestions:[],blocked:false})
  }
  assert.deepEqual(ask('오늘 날씨 어때?',core,'seoul-ir').suggestions,[])
  assert.deepEqual(ask('언제까지야?',core,'missing-context').suggestions,[])
})

test('specific named program retrieval uses current guidance and can include past notices', () => {
  const items=all.filter(i=>['modoo-year','modoo-tools','modoo-round-two'].includes(i.id))
  const result=ask('모두의 창업에 어떻게 신청해?',items)
  assert.equal(result.intent,'application')
  assert.equal(result.suggestions[0].id,'modoo-year')
  assert.ok(result.suggestions.some(i=>i.id==='modoo-round-two'))
})

test('likely personal identifiers and credentials are blocked before suggestions', () => {
  for(const q of [
    'sample@example.invalid 지원 대상인가요?', '010-0000-0000으로 연락해줘',
    '주민등록번호 000000-1000000', '사업자 번호 000-00-00000',
    'Bearer sample-token', 'api_key=example', 'sk-example-test', 'api key SAMPLE123',
  ]) {
    assert.deepEqual(ask(q,core,'seoul-ir'),{intent:'unknown',suggestions:[],blocked:true})
  }
})
