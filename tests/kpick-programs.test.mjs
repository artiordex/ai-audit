import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mergeProgramIntake,validateProgramArchive,ingestPrograms } from '../scripts/kpick-programs.mjs'
import { programEditions, programPublications } from '../src/notices.ts'

const options = {today:'2026-12-26'}
const base = {
  kind:'support',title:'합성기업 사업화 지원 시험',agency:'가상 지원기관',summary:'합성 공고이며 오프라인 검증에 사용합니다.',
  published:'2026-12-21',source:{bizinfo:'PBLN_000000099999999',checked:'2026-12-22'},
  guide:{target:'시험 중소기업',method:'시제품 지원',purposes:['startup','tech'],keywords:['사업화'],details:[['지원 방식','시험 상담']]},
  start:'2026-12-23',end:'2027-01-10',benefit:'시험 장비 지원',
  rules:{region:'서울',sector:'digital',size:'small',verify:['세부 요건 검토']},
  checklist:['신청 조건 확인','준비 항목 검토'],version:1,status:'active',
}
const envelope = (...records) => ({schemaVersion:1,reviewed:true,records})
const changed = (version,patch={}) => ({
  ...structuredClone(base),version,published:'2026-12-23',
  source:{...base.source,checked:'2026-12-26'},...patch,
})

test('new, amended, extended and cancelled editions keep identity and history',()=>{
  const amended = changed(2,{benefit:'시험 상담 지원'})
  const extended = changed(3,{benefit:amended.benefit,end:'2027-01-17'})
  const cancelled = changed(4,{...extended,version:4,status:'cancelled'})
  const initial = mergeProgramIntake([],envelope(base),options)
  const {records,summary} = mergeProgramIntake(initial.records,envelope(cancelled,amended,extended),options)
  assert.deepEqual(records.map(record=>record.version),[1,2,3,4])
  assert.equal(new Set(records.map(record=>record.id)).size,1)
  assert.match(records[0].id,/^kp-[a-j]{15}$/)
  assert.equal(records[0].end,base.end)
  assert.equal(records[1].benefit,amended.benefit)
  assert.equal(records[2].end,extended.end)
  assert.equal(records[3].status,'cancelled')
  assert.deepEqual(summary,{received:3,added:3,refreshed:0,duplicates:0,total:4,programs:1,cancelled:1})
  assert.deepEqual(validateProgramArchive(records,options),records)
})

test('duplicates are idempotent and confirmation only refreshes provenance',()=>{
  const initial = mergeProgramIntake([],envelope(base),options)
  const reordered = Object.fromEntries(Object.entries(base).reverse())
  const duplicate = mergeProgramIntake(initial.records,envelope(reordered),options)
  assert.deepEqual(duplicate.records,initial.records)
  assert.equal(duplicate.summary.duplicates,1)
  const refreshed = mergeProgramIntake(duplicate.records,envelope({...base,source:{...base.source,checked:'2026-12-25'}}),options)
  assert.equal(refreshed.records.length,1)
  assert.equal(refreshed.records[0].version,1)
  assert.equal(refreshed.records[0].source.checked,'2026-12-25')
  assert.equal(refreshed.summary.refreshed,1)
  assert.deepEqual(mergeProgramIntake(refreshed.records,envelope(base),options).records,refreshed.records)
  assert.throws(()=>mergeProgramIntake(refreshed.records,envelope({...base,benefit:'변경된 지원'}),options),/충돌/)
})

test('validation rejects unsupported fields, unchecked content and malformed conditions',()=>{
  const bad = [
    {...base,raw:'합성 원문 자리표시자'},
    {...base,id:'kp-arbitrary'},
    {...base,source:{...base.source,url:'https://example.invalid/test'}},
    {...base,summary:'합성 URL https://example.invalid/test'},
    {...base,summary:'시험 test@example.invalid'},
    {...base,summary:'합성 전화 010-0000-0000'},
    {...base,summary:'합성 access_token: synthetic-placeholder'},
    {...base,source:{...base.source,checked:'2026-12-27'}},
    {...base,source:{...base.source,checked:'2026-12-20'}},
    {...base,source:{...base.source,bizinfo:'PBLN_000000000128539'}},
    {...base,published:'2026-02-30'},
    {...base,end:'2026-12-22'},
    {...base,status:'open'},
    {...base,version:10000},
    {...base,rules:{region:'unknown'}},
    {...base,rules:{size:'other'}},
    {...base,rules:{since:'2025-12-31',asOf:'2025-01-01'}},
    {...base,rules:{verify:['확인','확인']}},
    {...base,guide:{...base.guide,purposes:['startup','unknown']}},
    {...base,guide:{...base.guide,purposes:['startup','startup']}},
    {...base,guide:{...base.guide,details:[['중복','설명'],['중복','수정']]}},
    {...base,guide:{...base.guide,details:[]}},
    {...base,guide:{...base.guide,keywords:[]}},
    {...base,checklist:[]},
  ]
  for (const record of bad) assert.throws(()=>mergeProgramIntake([],envelope(record),options))
  assert.throws(()=>mergeProgramIntake([],{...envelope(base),reviewed:false},options))
  assert.throws(()=>mergeProgramIntake([],{...envelope(base),warnings:['수집 내용']},options))
  assert.throws(()=>mergeProgramIntake([],envelope(...Array(201).fill(base)),options))
})

test('out-of-order backfill preserves chronology and archive identity',()=>{
  const later = mergeProgramIntake([],envelope(changed(3)),options).records
  const backfill = mergeProgramIntake(later,envelope(base),options).records
  assert.deepEqual(backfill.map(record=>record.version),[1,3])
  assert.throws(()=>mergeProgramIntake(backfill,envelope(changed(2,{published:'2026-12-25'})),options),/순서/)
  assert.throws(()=>validateProgramArchive([backfill[0],backfill[0]],options),/중복/)
  assert.throws(()=>validateProgramArchive([{...backfill[0],id:'kp-arbitrary'}],options),/식별자/)
})

test('curated support corrections preserve public IDs, list order and baseline editions',()=>{
  const reference={...base,id:'example-support',version:2,source:{...base.source,checked:'2026-12-24'}}
  const policy={...base,id:'example-policy',kind:'policy',source:{...base.source,bizinfo:'PBLN_000000099999998'}}
  const curated=[policy,reference]
  const custom={...options,curated}
  const corrected=changed(3)
  const cancelled=changed(4,{status:'cancelled'})
  const newProgram={...base,source:{...base.source,bizinfo:'PBLN_000000099999997'}}
  const {records} = mergeProgramIntake([],envelope(corrected,cancelled,newProgram),custom)
  const editions = programEditions(records,curated)
  const current = programPublications(editions,curated)
  assert.deepEqual(editions.get(reference.id).map(item=>item.version),[4,3,2])
  assert.deepEqual(current.map(item=>item.id),[policy.id,reference.id,records.find(item=>item.id.startsWith('kp-')).id])
  assert.equal(current[1].previous.version,3)
  assert.equal(current[1].status,'cancelled')
  assert.equal(editions.get(reference.id).at(-1),reference)
  assert.throws(()=>mergeProgramIntake([],envelope(changed(2)),custom),/판본/)
  assert.throws(()=>mergeProgramIntake([],envelope(changed(1)),custom),/판본/)
  assert.throws(()=>mergeProgramIntake([],envelope(changed(3,{published:'2026-12-20'})),custom),/순서/)
  // A baseline may have been rechecked after a newer edition was registered.
  const independentlyChecked=mergeProgramIntake([],envelope(changed(3,{source:{...base.source,checked:'2026-12-23'}})),custom)
  assert.equal(independentlyChecked.records[0].source.checked,'2026-12-23')
  assert.throws(()=>mergeProgramIntake([],envelope(changed(3,{source:policy.source,published:'2026-12-21'})),custom),/충돌/)
  assert.throws(()=>validateProgramArchive(records.map(record=>record.id===reference.id?{...record,id:'kp-arbitrary'}:record),custom),/식별자/)
})

test('support and policy baselines require an actual publication date',()=>{
  const policyBaseline={...base,id:'undated-policy-baseline',kind:'policy',published:'',
    start:undefined,end:undefined,period:'개별 공고에서 확인'}
  const policyEdition={...base,kind:'policy',version:2,published:'2026-12-23',
    source:{...base.source,checked:'2026-12-24'},start:undefined,end:undefined,period:'개별 공고에서 확인'}
  assert.throws(()=>mergeProgramIntake([],{...envelope(policyEdition),schemaVersion:2},
    {...options,curated:[policyBaseline]}),/게시일·확인일/)
})

test('dry run, atomic apply, retries and rejection use an isolated archive',async()=>{
  const folder = await mkdtemp(join(tmpdir(),'kguard-kpick-programs-'))
  try {
    const input = join(folder,'reviewed.json')
    const destination = join(folder,'programs.json')
    await writeFile(destination,'[]\n')
    await writeFile(input,JSON.stringify(envelope(base)))
    const dry = await ingestPrograms(input,destination,options)
    assert.equal(dry.added,1)
    assert.equal(dry.applied,false)
    assert.equal(await readFile(destination,'utf8'),'[]\n')
    const applied = await ingestPrograms(input,destination,{...options,apply:true})
    assert.equal(applied.applied,true)
    const stored = await readFile(destination,'utf8')
    assert.equal(JSON.parse(stored).length,1)
    assert.equal((await ingestPrograms(input,destination,{...options,apply:true})).applied,false)
    await writeFile(input,JSON.stringify(envelope(changed(2),{...changed(3),checklist:[]})))
    await assert.rejects(ingestPrograms(input,destination,{...options,apply:true}))
    assert.equal(await readFile(destination,'utf8'),stored)
    assert.deepEqual((await readdir(folder)).sort(),['programs.json','reviewed.json'])
    await writeFile(input,JSON.stringify(envelope(changed(2))))
    await writeFile(destination+'.lock','')
    await assert.rejects(ingestPrograms(input,destination,{...options,apply:true}),/진행 중/)
    assert.equal(await readFile(destination,'utf8'),stored)
  } finally {await rm(folder,{force:true,recursive:true})}
})
