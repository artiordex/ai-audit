import assert from 'node:assert/strict'
import test from 'node:test'
import { buildProgramLedger } from '../scripts/web-catalog.mjs'
import { mergeProgramIntake, validateProgramArchive } from '../scripts/kpick-programs.mjs'

const today='2026-12-27'
const sourceId='PBLN_000000000000001'
const origin={bizinfo:sourceId,checked:'2026-12-22'}
const program={kind:'support',title:'합성 프로그램',agency:'가상 기관',summary:'공개 합성 요약',published:'2026-12-19',source:origin,
  guide:{target:'가상 대상',method:'지원 방식',purposes:['startup'],keywords:['합성 시험'],details:[['가상 안내','지원 안내']]},
  start:'2026-12-22',end:'2027-01-05',benefit:'합성 지원',rules:{region:'서울',verify:['가상 조건']},
  checklist:['첫 확인','두 번째 확인'],version:1,status:'active'}
const sourceUrl='https://WWW.BIZINFO.GO.KR/sii/siia/selectSIIA200Detail.do?pblancId='+sourceId
const baseline={...program,id:'synthetic-ledger',source:{url:sourceUrl,label:'기업마당',checked:'2026-12-27'}}
const later={...program,version:3,published:'2026-12-23',source:{...origin,checked:'2026-12-24'},checklist:['새 확인 사항']}
const batch=(...records)=>({reviewed:true,schemaVersion:2,records})
const options={today,curated:[baseline]}

test('the ledger includes the curated baseline and every collected edition and permits independent later confirmation',()=>{
  const initial=mergeProgramIntake([],batch(later),options).records
  const first=buildProgramLedger(initial,options)
  assert.deepEqual(first.map(([id,version,,checked])=>[id,version,checked]),[
    [baseline.id,1,'2026-12-27'],[baseline.id,3,'2026-12-24'],
  ])
  assert.ok(first.every(row=>row.length===4&&/^[A-Za-z0-9_-]{43}$/.test(row[2])))
  const refreshed=mergeProgramIntake(initial,batch({...later,source:{...later.source,checked:'2026-12-26'}}),options).records
  const second=buildProgramLedger(refreshed,options)
  assert.equal(second[0][2],first[0][2])
  assert.equal(second[1][2],first[1][2])
  assert.equal(second[1][3],'2026-12-26')
  const earlier=buildProgramLedger(initial,{...options,curated:[{...baseline,source:{...origin,checked:'2026-12-25'}}]})
  assert.equal(earlier[0][2],first[0][2])
  assert.equal(earlier[0][3],'2026-12-25')
  assert.deepEqual(earlier[1],first[1])
  assert.equal(buildProgramLedger([],{today,curated:[baseline]}).length,1)
})

test('content fingerprints ignore property ordering and confirmation day but retain source, dates and indexed checklist meanings',()=>{
  const digest=notice=>buildProgramLedger([],{today,curated:[notice]})[0][2]
  const original=digest(baseline)
  const reordered={...baseline,rules:Object.fromEntries(Object.entries(baseline.rules).reverse()),
    guide:Object.fromEntries(Object.entries(baseline.guide).reverse())}
  assert.equal(digest(reordered),original)
  assert.equal(digest({...baseline,source:{...baseline.source,checked:'2026-12-26'}}),original)
  assert.equal(digest({...baseline,source:origin}),original)
  for(const patch of [
    {title:'수정된 제목'}, {agency:'다른 합성 기관'}, {summary:'수정 안내'}, {benefit:'다른 지원'},
    {published:'2026-12-20'}, {end:'2027-01-06'}, {status:'cancelled'},
    {source:{bizinfo:'PBLN_000000000000002',checked:'2026-12-27'}}, {rules:{...baseline.rules,region:'부산'}},
    {checklist:[...baseline.checklist].reverse()}, {checklist:['다른 첫 확인','두 번째 확인']},
    {guide:{...baseline.guide,target:'다른 대상'}}, {guide:{...baseline.guide,method:'다른 방법'}},
    {guide:{...baseline.guide,details:[['가상 안내','다른 지원 설명']]}},
  ])assert.notEqual(digest({...baseline,...patch}),original)
})

test('legacy collected defaults normalize before generating the same ledger as current records',()=>{
  const {start,end,...fields}=program
  const policy={...fields,kind:'policy',period:'개별 공고에서 확인'}
  const options={today,curated:[]}
  const archive=mergeProgramIntake([],batch(policy),options).records
  const {status,period,...legacy}=archive[0]
  assert.deepEqual(validateProgramArchive([legacy],options),archive)
  assert.deepEqual(buildProgramLedger([legacy],options),buildProgramLedger(archive,options))
})

test('the published edition baseline rejects ambiguous routes and provenance while retaining a confirmed undated benefit',()=>{
  for(const curated of [
    [{...baseline,source:{...baseline.source,checked:'2026-12-18'}}],
    [{...baseline,source:{...baseline.source,checked:'2026-12-28'}}],
    [{...baseline,published:''}], [{...baseline,version:0}],
    [{...baseline,id:'undated-policy',kind:'policy',published:''}],
    [baseline,{...baseline,id:'another-ledger'}],
    [baseline,{...baseline,source:{...origin,bizinfo:'PBLN_000000000000002'}}],
  ])assert.throws(()=>buildProgramLedger([],{today,curated}),/검토 필요|확인 필요/)
  const undated={...baseline,id:'undated-synthetic',kind:'benefit',published:'',source:{url:'https://www.gov.kr/example',label:'공공 안내',checked:'2026-12-27'}}
  const row=buildProgramLedger([],{today,curated:[undated]})[0]
  const dated=buildProgramLedger([],{today,curated:[{...undated,published:'2026-12-21'}]})[0]
  assert.notEqual(row[2],dated[2])
  assert.equal(row[3],dated[3])
})

test('the public ledger preserves undated benefit links and checks dated order across them',()=>{
  const family='https://bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+sourceId
  const undated={...baseline,id:'benefit-chain',kind:'benefit',published:'',
    source:{url:family,label:'기업마당',checked:'2026-12-27'},previous:undefined}
  const dated={...undated,version:2,published:'2026-12-20',source:{...undated.source,checked:'2026-12-22'},previous:undated}
  const middle={...dated,version:3,published:'',source:{...dated.source,checked:'2026-12-24'},previous:dated}
  const latest={...middle,version:4,published:'2026-12-25',source:{...middle.source,checked:'2026-12-27'},previous:middle}
  const rows=buildProgramLedger([],{today,curated:[latest]})
  assert.deepEqual(rows.map(([id,version])=>[id,version]),[
    ['benefit-chain',1],['benefit-chain',2],['benefit-chain',3],['benefit-chain',4],
  ])

  const reversed={...dated,published:'2026-12-27',source:{...dated.source,checked:'2026-12-27'}}
  const brokenMiddle={...middle,previous:reversed}
  const broken={...latest,previous:brokenMiddle}
  assert.throws(()=>buildProgramLedger([],{today,curated:[broken]}),/판본 연결|게시일 순서|판본·확인일/)
})
