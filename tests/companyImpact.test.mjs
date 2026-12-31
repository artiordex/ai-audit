import assert from 'node:assert/strict'
import test from 'node:test'
import { companyImpact } from '../src/companyImpact.ts'
import { lawEditionStatus } from '../src/lawImpact.ts'
import { initialDesk } from '../src/deskBackup.ts'

const today='2026-12-27'
const services=[
  {id:'SVC-001',name:'합성 생성 서비스',team:'product',tags:['generative']},
  {id:'SVC-002',name:'합성 개인정보 서비스',team:'security',tags:['personal']},
  {id:'SVC-003',name:'합성 검색 서비스',team:'engineering',tags:['generative']},
]
const criterion=(id,tag,priority='high')=>({id,tag,priority,article:'제1조',question:'검토 질문',action:'합성 근거 점검'})
const edition=(serial,effective,criteria,patch={})=>({
  origin:'reference',
  record:{kind:'법령',serial,law_id:'1',title:'합성 기준',agency:'가상 기관',number:'시험 번호 '+serial,
    url:'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq='+serial,published:'2026-12-20',effective,
    checked_at:'2026-12-26T00:00:00Z',...patch},
  pack:criteria?{topic:'ai',summary:'합성 검토 설명',criteria}:null,
})
const lawItem=edition=>({id:'law:'+edition.record.kind+':'+edition.record.serial,title:edition.record.title,
  agency:edition.record.agency,kind:'law',href:'/laws/law-'+edition.record.serial,edition})
const guide=purposes=>({target:'합성 대상',method:'합성 안내',purposes,keywords:['시험'],details:[['절차','합성 자료']]})
const notice=(id,origin,rules,purposes,patch={})=>({
  id,kind:'policy',title:'합성 정책 '+id,agency:'가상 기관',published:'2026-12-20',summary:'합성 정책 안내',
  source:{bizinfo:'PBLN_'+origin.padStart(15,'0'),checked:'2026-12-26'},version:1,
  guide:guide(purposes),benefit:'합성 지원 내용',rules,checklist:['확인할 일'],...patch,
})
const noticeItem=n=>({id:n.id,kind:n.kind,title:n.title,agency:n.agency,href:'/'+(n.kind==='support'?'support':'policy')+'/'+n.id,n})
const desk=()=>{
  const value=initialDesk()
  value.profiles.early.services=['SVC-001','SVC-003']
  return value
}

test('registered effective, upcoming and explicitly saved historical editions use their own criteria',()=>{
  const older=edition('9001','2026-12-20',[criterion('OLD-01','personal')])
  const latest=edition('9002','2026-12-21',[criterion('GEN-01','generative','medium'),criterion('AI-01','ai_use')])
  const future=edition('9003','2027-01-02',[criterion('GEN-02','generative')])
  const currentDesk=desk()
  currentDesk.saved.push('early:law:법령:9001')
  const all=[older,latest,future]
  const {laws,selectedServiceCount}=companyImpact(all.map(lawItem),all,currentDesk,services,today)
  assert.equal(selectedServiceCount,2)
  assert.deepEqual(new Set(laws.map(review=>review.status)),new Set(['historical','registered','upcoming']))
  const current=laws.find(review=>review.item.edition===latest)
  assert.equal(current.impact.previous,older)
  assert.equal(current.impact.basis,latest)
  assert.deepEqual(current.criteria.map(entry=>entry.criterion.id),['AI-01','GEN-01'])
  assert.ok(current.criteria.every(entry=>entry.services.length===2))
  const saved=laws.find(review=>review.item.edition===older)
  assert.equal(saved.bookmarked,true)
  assert.equal(saved.criteria.length,0)
  currentDesk.saved=[]
  assert.equal(companyImpact(all.map(lawItem),all,currentDesk,services,today).laws.length,2)
})

test('ambiguous relations, invalid provenance and missing criteria never produce verified application',()=>{
  const c=criterion('AI-01','ai_use')
  const current=edition('9001','2026-12-22',[c])
  const tied=edition('9002','2026-12-22',[c])
  const unrelated=edition('9003','2026-12-23',[c],{law_id:'2'})
  assert.equal(lawEditionStatus([current,tied,unrelated],current,today),'ambiguous')
  const suspect=edition('9004','2026-12-24',[c],{url:'https://example.invalid/notice'})
  const missing=edition('9005','2026-12-24',[c],{number:''})
  const metadata=edition('9006','2026-12-25',null)
  const laterLookahead=edition('9007','2027-01-01',[c],{checked_at:'2027-01-01T00:00:00Z'})
  const all=[current,suspect,missing,metadata,laterLookahead]
  const {laws,unreviewedLawCount}=companyImpact(all.map(lawItem),all,desk(),services,today)
  assert.equal(laws.length,0,'newer registered metadata prevents using an earlier unsaved pack as latest')
  assert.equal(unreviewedLawCount,1)
  const bookmarked=desk()
  bookmarked.saved.push('early:law:법령:9001','early:law:법령:9004')
  const reviews=companyImpact(all.map(lawItem),all,bookmarked,services,today).laws
  assert.deepEqual(reviews.map(x=>x.item.edition.record.serial),['9001'])
  assert.equal(reviews[0].status,'historical')
})

test('personal preference never applies residual company service settings automatically',()=>{
  const ai=edition('9001','2026-12-22',[criterion('AI-01','ai_use')])
  const profileDesk=desk()
  profileDesk.profiles.early.preferences={audience:'individual',interests:[]}
  assert.deepEqual(companyImpact([lawItem(ai)],[ai],profileDesk,services,today).laws,[])
  profileDesk.saved.push('growth:law:법령:9001')
  assert.deepEqual(companyImpact([lawItem(ai)],[ai],profileDesk,services,today).laws,[])
  profileDesk.profiles.early.preferences.interests=['compliance']
  const reference=companyImpact([lawItem(ai)],[ai],profileDesk,services,today)
  assert.equal(reference.selectedServiceCount,0)
  assert.equal(reference.laws[0].complianceInterest,true)
  assert.equal(reference.laws[0].criteria.length,0)
})

test('policy review separates structured, saved, interest and tracked-purpose reasons by company',()=>{
  const direct=notice('direct','999991',{size:'small',verify:['세부 대상 확인']},['funds'])
  const interest=notice('interest','999992',{verify:['참가 회차 확인']},['startup'])
  const mismatch=notice('mismatch','999993',{size:'planned'},['funds'])
  const other=notice('other','999994',{verify:['별도 확인']},['space'])
  const linked=notice('linked','999995',{verify:['사업 연결 확인']},['tech'])
  const tracked=notice('support','999996',{},['tech'],{kind:'support',start:'2026-12-20',end:'2027-01-01'})
  const invalid=notice('invalid','999997',{size:'small'},['startup'],{source:{url:'https://example.invalid',checked:'2026-12-26',label:'시험'}})
  const all=[direct,interest,mismatch,other,linked,tracked,invalid].map(noticeItem)
  const current=desk()
  current.saved=['early:mismatch','growth:other','early:invalid']
  current.applications['early:support:1']={stage:'preparing',next:''}
  current.profiles.early.preferences={audience:'startup',interests:['startup']}
  const {policies}=companyImpact(all,[],current,services,today)
  assert.deepEqual(new Set(policies.map(review=>review.item.id)),new Set(['direct','interest','mismatch','linked']))
  const find=id=>policies.find(review=>review.item.id===id)
  assert.ok(find('direct').reasons.some(reason=>reason.verdict==='match'))
  assert.ok(find('direct').reasons.some(reason=>reason.verdict==='unknown'))
  assert.deepEqual(find('interest').interests,['startup'])
  assert.deepEqual(find('linked').relatedPurposes,['tech'])
  assert.ok(find('mismatch').bookmarked&&find('mismatch').reasons.some(reason=>reason.verdict==='miss'))
})

test('policy edition comparison requires the same official source and increasing version',()=>{
  const prior=notice('policy','999999',{size:'small'},['funds'])
  const latest={...prior,version:2,summary:'변경 요약',checklist:['새 확인 항목'],previous:prior}
  const {policies}=companyImpact([noticeItem(latest)],[],desk(),services,today)
  assert.equal(policies[0].previous,prior)
  assert.ok(policies[0].changes.some(change=>change.label==='등록 요약'))
  const unrelated={...prior,source:{...prior.source,bizinfo:'PBLN_000000099999998'}}
  assert.equal(companyImpact([noticeItem({...latest,previous:unrelated})],[],desk(),services,today).policies[0].previous,undefined)
  const sourceId=prior.source.bizinfo
  const nonWww={...prior,source:{url:'https://bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+sourceId,
    label:'기업마당',checked:'2026-12-27'}}
  const bridged={...latest,previous:nonWww}
  assert.equal(companyImpact([noticeItem(bridged)],[],desk(),services,today).policies[0].previous,nonWww)
  const reversed={...nonWww,published:'2026-12-21'}
  assert.equal(companyImpact([noticeItem({...latest,previous:reversed})],[],desk(),services,today).policies[0].previous,undefined)
})
