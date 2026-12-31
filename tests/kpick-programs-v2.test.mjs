import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mergeProgramIntake, validateProgramArchive, ingestPrograms } from '../scripts/kpick-programs.mjs'
import { programEditions, programPublications } from '../src/notices.ts'

const options = {today:'2026-12-26',curated:[]}
const common = (kind,number) => ({
  kind,title:'합성 공개 자료 시험',agency:'가상 안내기관',summary:'오프라인 인계 검증을 위한 합성 안내입니다.',
  published:'2026-12-21',source:{bizinfo:`PBLN_${String(number).padStart(15,'0')}`,checked:'2026-12-22'},
  guide:{target:'시험 대상',method:'공개 절차 확인',purposes:['compliance'],keywords:['가상 안내'],details:[['검토 항목','시험 절차']]},
  benefit:'시험 안내 내용',rules:{verify:['세부 조건 확인']},checklist:['이용 조건 확인'],version:1,status:'active',
})
const support = {...common('support',987),start:'2026-12-23',end:'2027-01-03'}
const policy = common('policy',988)
const benefit = {...common('benefit',989),period:'이용기관에 확인'}
const datedBenefit = {...common('benefit',990),start:'2026-12-23',end:'2027-01-03'}
const batch = (...records) => ({schemaVersion:2,reviewed:true,records})
const revise = (record,version,patch={}) => ({...record,version,published:'2026-12-24',
  source:{...record.source,checked:'2026-12-26'},...patch})

test('mixed v2 accepts the three kinds and canonical schedules while v1 remains support-only',()=>{
  const legacy = mergeProgramIntake([],{...batch(support),schemaVersion:1},options).records
  const result = mergeProgramIntake(legacy,batch(support,policy,benefit,datedBenefit),options)
  assert.deepEqual(result.summary,{received:4,added:3,refreshed:0,duplicates:1,total:4,programs:4,cancelled:0})
  assert.equal(new Set(result.records.map(item=>item.id)).size,4)
  assert.ok(result.records.every(item=>/^kp-[a-j]{15}$/.test(item.id)))
  assert.deepEqual(result.records[0],legacy[0])
  const byNumber = number => result.records.find(item=>Number(item.source.bizinfo.slice(5))===number)
  assert.equal(byNumber(988).period,'개별 공고에서 확인')
  assert.equal(byNumber(989).period,'이용기관에 확인')
  for(const item of [byNumber(988),byNumber(989)]) {
    assert.equal(Object.hasOwn(item,'start'),false)
    assert.equal(Object.hasOwn(item,'end'),false)
  }
  assert.equal(byNumber(990).start,datedBenefit.start)
  assert.equal(byNumber(990).end,datedBenefit.end)
  assert.equal(byNumber(990).period,undefined)
  assert.deepEqual(validateProgramArchive(result.records,options),result.records)
  assert.deepEqual(mergeProgramIntake(result.records,batch({...policy,period:'개별 공고에서 확인'}),options).records,result.records)
  for(const record of [policy,benefit,datedBenefit]) {
    assert.throws(()=>mergeProgramIntake([],{...batch(record),schemaVersion:1},options))
  }
})

test('policy and benefit withdrawals and reactivation preserve the original public IDs and every edition',()=>{
  const first = mergeProgramIntake([],batch(policy,benefit),options)
  const cancelledPolicy = revise(policy,2,{status:'cancelled'})
  const cancelledBenefit = revise(benefit,2,{status:'cancelled'})
  const withdrawn = mergeProgramIntake(first.records,batch(cancelledPolicy,cancelledBenefit),options)
  assert.equal(withdrawn.summary.cancelled,2)
  const reopened = mergeProgramIntake(withdrawn.records,batch(revise(policy,3,{summary:'시행 안내 내용 재정정'}),
    {...revise(datedBenefit,3),source:cancelledBenefit.source}),options)
  assert.equal(reopened.summary.cancelled,0)
  for(const [id,editions] of programEditions(reopened.records,[])) {
    assert.ok(first.records.some(item=>item.id===id))
    assert.deepEqual(editions.map(item=>[item.version,item.status]),[[3,'active'],[2,'cancelled'],[1,'active']])
  }
  const latest = programPublications(programEditions(reopened.records,[]),[])
  assert.equal(latest.length,2)
  assert.ok(latest.every(item=>item.previous?.status==='cancelled'))
  const latestBenefit = latest.find(item=>item.kind==='benefit')
  assert.equal(latestBenefit.period,undefined)
  assert.equal(latestBenefit.start,datedBenefit.start)
  assert.equal(latestBenefit.previous.period,benefit.period)
  assert.throws(()=>mergeProgramIntake(reopened.records,batch(revise(policy,2)),options),/충돌/)
})

test('same-kind curated policy and benefit corrections reuse original routes and earliest baselines',()=>{
  const originalPolicy = {...policy,id:'synthetic-policy',version:2}
  const originalBenefit = {...benefit,id:'synthetic-benefit',source:{url:'https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+benefit.source.bizinfo,
    label:'기업마당',checked:benefit.source.checked}}
  const curated = [originalBenefit,{...support,id:'synthetic-support'},originalPolicy]
  const custom = {...options,curated}
  const corrected = mergeProgramIntake([],batch(revise(policy,3),revise(benefit,2),datedBenefit),custom).records
  const editions = programEditions(corrected,curated)
  assert.deepEqual(editions.get(originalPolicy.id).map(item=>item.version),[3,2])
  assert.deepEqual(editions.get(originalBenefit.id).map(item=>item.version),[2,1])
  assert.equal(editions.get(originalBenefit.id).at(-1),originalBenefit)
  const current = programPublications(editions,curated)
  assert.deepEqual(current.slice(0,3).map(item=>item.id),curated.map(item=>item.id))
  assert.equal(current[1],curated[1])
  assert.equal(current[2].previous,originalPolicy)
  assert.equal(current.length,4)
  assert.throws(()=>mergeProgramIntake([],batch(revise(policy,2)),custom),/판본/)
  assert.throws(()=>mergeProgramIntake([],batch({...revise(benefit,2),published:'2026-12-20'}),custom),/순서/)
  assert.throws(()=>mergeProgramIntake([],batch({...revise(support,3),source:revise(policy,3).source}),custom),/충돌/)
  assert.throws(()=>mergeProgramIntake([],batch(revise(policy,3)),{...options,curated:[originalPolicy,{...originalPolicy,id:'duplicate-policy'}]}),/충돌/)
})

test('different kinds cannot share a source even in a later edition or a malformed archive',()=>{
  const archive = mergeProgramIntake([],batch(policy),options).records
  const kindChange = {...benefit,source:policy.source}
  assert.throws(()=>mergeProgramIntake(archive,batch(kindChange),options),/충돌/)
  assert.throws(()=>mergeProgramIntake(archive,batch(revise(kindChange,2)),options),/충돌/)
  assert.throws(()=>mergeProgramIntake([],batch(policy,revise(kindChange,2)),options),/충돌/)
  const badEdition = mergeProgramIntake([],batch(revise(kindChange,2)),options).records[0]
  assert.throws(()=>validateProgramArchive([...archive,badEdition],options),/충돌/)
})

test('schedule, envelope and screened text checks reject ambiguous or sensitive entries',()=>{
  const noBenefitPeriod = {...benefit}
  delete noBenefitPeriod.period
  const invalid = [
    {...policy,start:'2026-12-22'}, {...policy,end:'2027-01-01'}, {...policy,period:'신청 중'},
    {...benefit,start:'2026-12-22'}, {...benefit,start:'2026-12-22',end:'2027-01-01'},
    noBenefitPeriod,{...noBenefitPeriod,start:'2026-12-22'}, {...noBenefitPeriod,end:'2026-12-22'},
    {...benefit,period:'개별 공고에서 확인'}, {...datedBenefit,end:'2026-12-22'},
    {...datedBenefit,start:'2026-02-30'}, {...support,period:'이용기관에 확인'},
    {...policy,source:{...policy.source,checked:'2026-12-27'}},
    {...policy,source:{...policy.source,url:'https://example.invalid'}},
    {...policy,original:'합성 원문 자리표시자'}, {...policy,guide:{...policy.guide,contact:'합성 정보'}},
    {...policy,summary:'합성 안내 //example.invalid'}, {...policy,summary:'합성 안내 example.invalid'},
    {...policy,summary:'합성 안내 01000000000'}, {...policy,summary:'합성 안내 (02) 0000-0000'},
    {...policy,summary:'합성 안내 000-00-00000'},
    {...policy,summary:'합성 안내 가상@example.invalid'}, {...policy,summary:'합성 안내 password=placeholder'},
    {...policy,summary:'합성 안내 <test>'}, {...policy,summary:'합성 안내 ｈｔｔｐｓ：／／example.invalid'},
  ]
  for(const record of invalid)assert.throws(()=>mergeProgramIntake([],batch(record),options))
  for(const candidate of [{...batch(policy),schemaVersion:3},{...batch(policy),reviewed:false},{...batch(policy),raw:'합성'}]) {
    assert.throws(()=>mergeProgramIntake([],candidate,options))
  }
})

test('mixed-kind input is committed atomically and stays unchanged on rejection in a temporary archive',async()=>{
  const dir = await mkdtemp(join(tmpdir(),'kguard-mixed-intake-'))
  try {
    const input = join(dir,'reviewed.json')
    const archive = join(dir,'archive.json')
    await writeFile(archive,'[]\n')
    await writeFile(input,JSON.stringify(batch(policy,support,benefit)))
    const dry = await ingestPrograms(input,archive,options)
    assert.equal(dry.applied,false)
    assert.equal(dry.added,3)
    assert.equal(await readFile(archive,'utf8'),'[]\n')
    const applied = await ingestPrograms(input,archive,{...options,apply:true})
    assert.equal(applied.applied,true)
    const stored = await readFile(archive,'utf8')
    assert.deepEqual(JSON.parse(stored).map(item=>item.kind),['support','policy','benefit'])
    await writeFile(input,JSON.stringify(batch(revise(policy,2),{...revise(benefit,2),period:'확인되지 않은 기간'})))
    await assert.rejects(ingestPrograms(input,archive,{...options,apply:true}))
    assert.equal(await readFile(archive,'utf8'),stored)
    assert.deepEqual((await readdir(dir)).sort(),['archive.json','reviewed.json'])
  } finally {await rm(dir,{force:true,recursive:true})}
})
