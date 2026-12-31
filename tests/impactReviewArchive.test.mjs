import assert from 'node:assert/strict'
import test from 'node:test'
import { initialDesk } from '../src/deskBackup.ts'
import { defaultImpactReview, impactReviewLimit, validImpactReviews } from '../src/impactReview.ts'
import { deleteArchivedImpactReview, impactReviewArchiveContext } from '../src/impactReviewArchive.ts'

const day='2026-12-27'
const criterion={id:'SYN-01',tag:'ai_use',article:'제1조',priority:'high',question:'확인 질문',action:'검토할 사항'}
const services=[{id:'SVC-001',name:'합성 AI 서비스',team:'product',tags:['generative']}]
const edition=(serial,effective)=>({origin:'reference',
  record:{kind:'법령',serial,law_id:'1',title:'합성 법령',number:'시험 번호 '+serial,agency:'가상 기관',
    url:'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq='+serial,published:'2026-12-20',effective,checked_at:'2026-12-26T00:00:00Z'},
  pack:{topic:'ai',summary:'합성 기준',criteria:[criterion]}})
const lawItem=edition=>({kind:'law',id:'law:법령:'+edition.record.serial,title:edition.record.title,
  agency:edition.record.agency,href:'/laws/law-'+edition.record.serial,edition})
const prior=edition('9001','2026-12-20')
const current=edition('9002','2026-12-24')
const targetKey='early:law:법령:9001:SYN-01:SVC-001'

test('archive explains the prior law edition, changed service scope and personal context without losing its label',()=>{
  const desk=initialDesk()
  const items=[lawItem(prior),lawItem(current)]
  const archived=impactReviewArchiveContext(targetKey,items,[prior,current],desk,services,day)
  assert.equal(archived.reason,'이전 등록 판본')
  assert.match(archived.task,/시험 번호 9001.*제1조.*합성 AI 서비스/)
  assert.equal(archived.href,'/laws/law-9001')
  const currentKey='early:law:법령:9002:SYN-01:SVC-001'
  desk.profiles.early.services=[]
  assert.equal(impactReviewArchiveContext(currentKey,items,[prior,current],desk,services,day).reason,'선택 서비스 범위 밖')
  desk.profiles.early.preferences={audience:'individual',interests:[]}
  assert.equal(impactReviewArchiveContext(targetKey,items,[prior,current],desk,services,day).reason,'개인 유형의 기업 기록')
  desk.profiles.early.preferences={audience:'startup',interests:[]}
  const missing=impactReviewArchiveContext(targetKey,[lawItem(current)],[current],desk,services,day)
  assert.equal(missing.reason,'공개 판본 확인 필요')
  assert.equal(missing.href,undefined)
})

test('archive uses only a registered policy edition and its exact checklist, including deeper stored history',()=>{
  const desk=initialDesk()
  const notice={id:'synthetic-policy',kind:'policy',title:'합성 정책 원판',agency:'가상 기관',published:'2026-12-20',
    source:{url:'https://bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_000000099999999',
      label:'기업마당',checked:'2026-12-26'},summary:'합성 안내',benefit:'시험 지원',
    rules:{},checklist:['원판 확인 항목'],version:1}
  const middle={...notice,title:'중간 판본',checklist:['중간 확인'],version:2,previous:notice}
  const latest={...notice,title:'최신 판본',checklist:['새 확인'],version:3,previous:middle,
    source:{bizinfo:'PBLN_000000099999999',checked:'2026-12-27'}}
  const item={id:latest.id,kind:'policy',title:latest.title,agency:latest.agency,href:'/policy/synthetic-policy',n:latest}
  const key='early:policy:synthetic-policy:1:0'
  const found=impactReviewArchiveContext(key,[item],[],desk,services,day)
  assert.equal(found.title,notice.title)
  assert.equal(found.task,'등록판 v1 · 원판 확인 항목')
  assert.equal(found.reason,'이전 등록판')
  assert.equal(found.href,undefined)
  const absent={...item,n:{...latest,previous:undefined}}
  const unknown=impactReviewArchiveContext(key,[absent],[],desk,services,day)
  assert.match(unknown.title,/현재 자료명/)
  assert.equal(unknown.task,'등록판 v1 · 확인 항목 1')
})

test('deleting an explicitly chosen archived key releases exactly one record slot and refuses active keys',()=>{
  const full=Object.fromEntries(Array.from({length:impactReviewLimit},(_,index)=>[
    'early:policy:sample:'+(index+1)+':0',defaultImpactReview(),
  ]))
  const activeKey='early:policy:sample:1:0'
  const archivedKey='early:policy:sample:2:0'
  const active=new Set([activeKey])
  assert.equal(deleteArchivedImpactReview(full,activeKey,'early',active),undefined)
  assert.equal(deleteArchivedImpactReview(full,archivedKey,'growth',active),undefined)
  const next=deleteArchivedImpactReview(full,archivedKey,'early',active)
  assert.equal(Object.keys(full).length,500)
  assert.equal(Object.keys(next).length,499)
  assert.deepEqual(next[activeKey],full[activeKey])
  assert.ok(!Object.hasOwn(next,archivedKey))
  assert.ok(validImpactReviews({...next,[targetKey]:defaultImpactReview()},'early'))
})
