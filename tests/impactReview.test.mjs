import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultImpactReview, impactReviewLimit, impactReviewTargets, parseImpactReviewKey,
  earliestImpactReviewDate, orderImpactReviewTargets, validImpactReviewRecord, validImpactReviews } from '../src/impactReview.ts'
import { initialDesk } from '../src/deskBackup.ts'

const day='2026-12-27'
const services=[
  {id:'SVC-001',name:'합성 생성 서비스',team:'product',tags:['generative']},
  {id:'SVC-002',name:'합성 개인정보 서비스',team:'security',tags:['personal']},
  {id:'SVC-003',name:'합성 검색 서비스',team:'engineering',tags:['generative']},
]
const criterion={id:'SYN-01',tag:'ai_use',article:'제1조',priority:'high',question:'검토할 항목',action:'합성 근거 확인'}
const edition=(serial,effective,pack=true,patch={})=>({
  origin:'reference',
  record:{kind:'법령',serial,law_id:'1',title:'합성 판본 시험',agency:'가상 기관',number:'시험 번호 '+serial,
    url:'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq='+serial,
    published:'2026-12-20',effective,checked_at:'2026-12-26T00:00:00Z',...patch},
  pack:pack?{topic:'ai',summary:'합성 검토 기준',criteria:[criterion]}:null,
})
const lawItem=edition=>({id:'law:'+edition.record.kind+':'+edition.record.serial,title:edition.record.title,
  agency:edition.record.agency,kind:'law',href:'/laws/law-'+edition.record.serial,edition})
const policy=version=>({id:'synthetic-policy',kind:'policy',title:'합성 정책 검토',agency:'가상 기관',
  published:'2026-12-20',summary:'합성 정책 요약',source:{bizinfo:'PBLN_000000099999999',checked:'2026-12-26'},
  guide:{target:'합성 기업',method:'시험 안내',purposes:['funds'],keywords:['시험'],details:[['절차','합성 확인']]},
  benefit:'시험 안내',rules:{size:'small'},checklist:['첫 확인','둘째 확인'],version,
})
const policyItem=n=>({id:n.id,title:n.title,agency:n.agency,kind:'policy',href:'/policy/'+n.id,n})
function desk(){
  const value=initialDesk()
  value.profiles.early.services=['SVC-001','SVC-003']
  return value
}

test('review keys and record shape accept only owned canonical identifiers, bounded entries and dates',()=>{
  const law='early:law:법령:00021:SYN-01:SVC-001'
  const notice='early:policy:synthetic-policy:9999:29'
  const planned=defaultImpactReview()
  const scheduled={stage:'recorded',due:'2026-12-29',followup:'scope',next:'2027-01-03'}
  assert.deepEqual(parseImpactReviewKey(law),{company:'early',kind:'law',recordKind:'법령',serial:'00021',criterionId:'SYN-01',serviceId:'SVC-001'})
  assert.deepEqual(parseImpactReviewKey(notice),{company:'early',kind:'policy',noticeId:'synthetic-policy',version:9999,index:29})
  assert.ok(validImpactReviews({[law]:planned,[notice]:scheduled},'early'))
  assert.ok(!validImpactReviews({[law]:planned},'growth'))
  for(const key of [
    'other:policy:synthetic-policy:1:0','early:policy:Synthetic:1:0','early:policy:synthetic-policy:0:0',
    'early:policy:synthetic-policy:01:0','early:policy:synthetic-policy:10000:0','early:policy:synthetic-policy:1:30',
    'early:policy:synthetic-policy:1:00','early:law:법령:000:SYN-01:SVC-001','early:law:규정:1:SYN-01:SVC-001',
    'early:law:법령:1:syn-01:SVC-001','early:law:법령:1:SYN-01:SVC-006','early:law:법령:1:SYN-1:SVC-001',
    'early:law:법령:123456789012345678901234567890123:SYN-01:SVC-001',
  ])assert.equal(parseImpactReviewKey(key),undefined)
  for(const record of [
    {...planned,stage:'compliant'},{...planned,followup:'custom'},
    {...planned,next:'2026-12-29'},{...planned,due:'2026-02-30'},
    {...planned,followup:'source',next:'2026-2-10'},{...planned,note:'합성 입력'},
    {...planned,verified:true},{stage:'planned',due:'',followup:'none'},
  ])assert.ok(!validImpactReviewRecord(record))
  const full=Object.fromEntries(Array.from({length:impactReviewLimit},(_,index)=>['early:policy:sample:'+(index+1)+':0',planned]))
  assert.ok(validImpactReviews(full,'early'))
  assert.ok(!validImpactReviews({...full,'early:policy:sample:501:0':planned},'early'))
})

test('law review targets are exact to selected service and registered edition, with no automatic inheritance',()=>{
  const previous=edition('901','2026-12-20')
  const current=edition('902','2026-12-24')
  const future=edition('903','2027-01-02')
  const editions=[previous,current,future]
  const value=desk()
  value.impactReviews={'early:law:법령:901:SYN-01:SVC-001':{...defaultImpactReview(),stage:'recorded'}}
  const targets=impactReviewTargets(editions.map(lawItem),editions,value,services,day)
  assert.deepEqual(new Set(targets.map(target=>target.key)),new Set([
    'early:law:법령:902:SYN-01:SVC-001','early:law:법령:902:SYN-01:SVC-003',
    'early:law:법령:903:SYN-01:SVC-001','early:law:법령:903:SYN-01:SVC-003',
  ]))
  assert.ok(targets.every(target=>!Object.hasOwn(value.impactReviews,target.key)))
  assert.ok(targets.every(target=>/^\/laws\/law-\d+$/.test(target.href)))
  assert.equal(Object.keys(value.impactReviews).length,1)

  const after=impactReviewTargets(editions.map(lawItem),editions,value,services,'2027-01-03')
  assert.ok(after.every(target=>target.key.includes(':903:')))
  value.profiles.early.services=['SVC-003']
  assert.ok(impactReviewTargets(editions.map(lawItem),editions,value,services,day)
    .every(target=>target.key.endsWith(':SVC-003')))
  value.profiles.early.preferences={audience:'individual',interests:['compliance']}
  assert.deepEqual(impactReviewTargets(editions.map(lawItem),editions,value,services,day),[])
  assert.equal(Object.keys(value.impactReviews).length,1)
})

test('missing packs, ambiguous edition order and unregistered sources create no active reviews',()=>{
  const current=edition('901','2026-12-24')
  const metadata=edition('902','2026-12-25',false)
  const tied=edition('903','2026-12-24')
  assert.deepEqual(impactReviewTargets([current,metadata].map(lawItem),[current,metadata],desk(),services,day),[])
  assert.deepEqual(impactReviewTargets([current,tied].map(lawItem),[current,tied],desk(),services,day),[])
  const unapproved=edition('904','2026-12-26',true,{url:'https://example.invalid/reference'})
  assert.deepEqual(impactReviewTargets([lawItem(unapproved)],[unapproved],desk(),services,day),[])
  assert.deepEqual(impactReviewTargets([lawItem(current)],[],desk(),services,day),[])
})

test('policy records remain separated by version and each checklist position',()=>{
  const previous=policy(1)
  const current={...policy(2),checklist:['변경된 확인 항목','둘째 확인'],previous}
  const value=desk()
  value.impactReviews={'early:policy:synthetic-policy:1:0':{...defaultImpactReview(),stage:'reviewing'}}
  const targets=impactReviewTargets([previous,current].map(policyItem),[],value,services,day)
  assert.deepEqual(targets.map(target=>target.key),['early:policy:synthetic-policy:2:0','early:policy:synthetic-policy:2:1'])
  assert.ok(targets.every(target=>!Object.hasOwn(value.impactReviews,target.key)))
  assert.equal(targets[0].task,'변경된 확인 항목')
  assert.equal(targets[0].href,'/policy/synthetic-policy')
  assert.deepEqual(impactReviewTargets([policyItem({...current,status:'cancelled'})],[],value,services,day),[])
  value.profiles.early.preferences={audience:'youth',interests:['funds']}
  assert.deepEqual(impactReviewTargets([policyItem(current)],[],value,services,day),[])
  assert.equal(value.impactReviews['early:policy:synthetic-policy:1:0'].stage,'reviewing')
})

test('a deliberately recorded current policy check survives interest removal without creating additional tasks',()=>{
  const n={...policy(1),rules:{verify:['세부 조건 확인']}}
  const value=desk()
  value.profiles.early.preferences={audience:'startup',interests:['funds']}
  const key='early:policy:synthetic-policy:1:0'
  value.impactReviews={[key]:{...defaultImpactReview(),due:day}}
  assert.equal(impactReviewTargets([policyItem(n)],[],value,services,day).length,2)
  value.profiles.early.preferences.interests=[]
  const retained=impactReviewTargets([policyItem(n)],[],value,services,day)
  assert.deepEqual(retained.map(target=>target.key),[key])
  assert.equal(retained[0].retained,true)
  assert.deepEqual(impactReviewTargets([policyItem({...n,version:2})],[],value,services,day),[])
  assert.deepEqual(impactReviewTargets([policyItem({...n,status:'cancelled'})],[],value,services,day),[])
  assert.deepEqual(impactReviewTargets([policyItem({...n,rules:{size:'planned'}})],[],value,services,day),[])
  value.profiles.early.preferences={audience:'individual',interests:[]}
  assert.deepEqual(impactReviewTargets([policyItem(n)],[],value,services,day),[])
})

test('priority shows live deadlines and follow-ups before undated or closed work, including beyond the first page',()=>{
  const targets=Array.from({length:12},(_,index)=>({key:'early:policy:sample:1:'+index,kind:'policy',title:'합성 정책',task:'검토 항목',href:'/policy/sample'}))
  const records=Object.fromEntries(targets.slice(0,9).map(target=>[target.key,{...defaultImpactReview(),due:'2027-02-01'}]))
  records[targets[9].key]={...defaultImpactReview(),stage:'recorded',due:'2026-01-01'}
  records[targets[10].key]={...defaultImpactReview(),stage:'recorded',due:'2026-01-01',followup:'source',next:'2026-12-28'}
  records[targets[11].key]={...defaultImpactReview(),due:day}
  const ordered=orderImpactReviewTargets(targets,records)
  assert.deepEqual(ordered.slice(0,2).map(item=>item.key),[targets[11].key,targets[10].key])
  assert.equal(ordered.at(-1).key,targets[9].key)
  assert.equal(earliestImpactReviewDate(records[targets[9].key]),'')
  assert.equal(earliestImpactReviewDate(records[targets[10].key]),'2026-12-28')
  assert.deepEqual(orderImpactReviewTargets(targets,records,'document'),targets)
})
