import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertFileSnapshot, ingestPrograms, mergeProgramIntake, readJSONSnapshot, readOpenJSONSnapshot } from '../scripts/kpick-programs.mjs'

const options = {today:'2026-12-26',curated:[]}
const batch = (...records) => ({schemaVersion:2,reviewed:true,records})
function entry(kind,number,patch={}) {
  return {
    kind,title:'합성 공개 안내',agency:'가상 안내기관',summary:'공개 전 인계 검증에 사용할 합성 요약입니다.',
    published:'2026-12-20',source:{bizinfo:`PBLN_${String(number).padStart(15,'0')}`,checked:'2026-12-21'},
    guide:{target:'시험 대상',method:'이용 안내',purposes:['compliance'],keywords:['합성'],details:[['이용 조건','시험 항목']]},
    ...(kind==='support'?{start:'2026-12-21',end:'2027-01-10'}:kind==='benefit'?{period:'이용기관에 확인'}:{}),
    benefit:'합성 제도 안내',rules:{},checklist:['이용 조건 확인'],version:1,status:'active',...patch,
  }
}
const revised = (record,version,patch={}) => ({...record,version,published:'2026-12-24',
  source:{...record.source,checked:'2026-12-26'},...patch})
const refresh = record => ({...record,source:{...record.source,checked:'2026-12-26'}})

test('preview classifies each current notice and historical editions, matching public freshness rules',()=>{
  const amendment = entry('support',101)
  const withdrawal = entry('support',102)
  const expired = entry('support',103,{start:'2026-12-21',end:'2026-12-25'})
  const restoration = entry('policy',104,{status:'cancelled'})
  const confirmation = entry('policy',105)
  const duplicate = entry('policy',106)
  const metadataChange = entry('policy',107)
  const stale = entry('policy',108,{published:'2026-11-24',source:{...entry('policy',108).source,checked:'2026-11-25'}})
  const boundary = entry('policy',109,{published:'2026-11-24',source:{...entry('policy',109).source,checked:'2026-11-26'}})
  const backfill = entry('policy',110)
  const historyRefresh = entry('policy',111)
  const originalBenefit = {...entry('benefit',112),id:'synthetic-existing-benefit',version:2}
  const newBenefit = entry('benefit',113)
  const cancelledBenefit = entry('benefit',114,{status:'cancelled'})
  const curated = [originalBenefit]
  const custom = {...options,curated}
  const before = mergeProgramIntake([],batch(amendment,withdrawal,restoration,confirmation,duplicate,metadataChange,stale,boundary,
    revised(backfill,3),historyRefresh,revised(historyRefresh,3)),custom).records
  const benefitCorrection = revised(entry('benefit',112),3)
  delete benefitCorrection.period
  benefitCorrection.start='2026-12-25'
  benefitCorrection.end='2027-01-05'
  const incoming = batch(revised(amendment,2,{end:'2027-01-17'}),revised(withdrawal,2,{status:'cancelled'}),expired,
    revised(restoration,2,{status:'active'}),refresh(confirmation),duplicate,duplicate,revised(metadataChange,2),stale,boundary,
    revised(backfill,2),refresh(historyRefresh),benefitCorrection,newBenefit,revised(newBenefit,2),cancelledBenefit)
  const legacy = mergeProgramIntake(before,incoming,custom)
  const result = mergeProgramIntake(before,incoming,{...custom,preview:true})
  assert.deepEqual(result.summary,legacy.summary)
  assert.deepEqual(result.records,legacy.records)
  assert.equal(Object.hasOwn(legacy,'preview'),false)
  assert.deepEqual(result.preview.byKind,{
    support:{affected:3,new:1,amended:1,withdrawn:1,republished:0,rechecked:0,unchanged:0,
      backfilled:0,historicalRechecked:0,periodChanged:1,currentCancelled:1,expired:1,needsRecheck:0},
    benefit:{affected:3,new:2,amended:1,withdrawn:0,republished:0,rechecked:0,unchanged:0,
      backfilled:1,historicalRechecked:0,periodChanged:1,currentCancelled:1,expired:0,needsRecheck:0},
    policy:{affected:8,new:0,amended:0,withdrawn:0,republished:1,rechecked:1,unchanged:6,
      backfilled:1,historicalRechecked:1,periodChanged:0,currentCancelled:0,expired:0,needsRecheck:1},
  })
  const encoded = JSON.stringify(result.preview)
  assert.doesNotMatch(encoded,/PBLN_|synthetic|합성|가상|kp-/)
  assert.equal(before.find(item=>item.source.bizinfo===confirmation.source.bizinfo).source.checked,'2026-12-21')
})

test('preview is read-only and a rejection does not create or update the archive',async()=>{
  const folder = await mkdtemp(join(tmpdir(),'kguard-preview-'))
  try {
    const input = join(folder,'reviewed.json')
    const archive = join(folder,'archive.json')
    await writeFile(archive,'[]\n')
    await writeFile(input,JSON.stringify(batch(entry('policy',207))))
    const preview = await ingestPrograms(input,archive,{...options,preview:true})
    assert.equal(preview.applied,false)
    assert.equal(preview.preview.byKind.policy.new,1)
    assert.doesNotMatch(JSON.stringify(preview),/PBLN_|reviewed\.json|archive\.json|합성|가상|kp-/)
    assert.equal(await readFile(archive,'utf8'),'[]\n')
    await assert.rejects(ingestPrograms(input,archive,{...options,preview:true,apply:true}),/함께/)
    assert.deepEqual((await readdir(folder)).sort(),['archive.json','reviewed.json'])
  } finally {await rm(folder,{recursive:true,force:true})}
})

test('duplicate JSON keys including escaped and nested keys fail before a reviewed batch can overwrite them',async()=>{
  const folder = await mkdtemp(join(tmpdir(),'kguard-duplicate-json-'))
  try {
    const input = join(folder,'reviewed.json')
    const archive = join(folder,'archive.json')
    await writeFile(archive,'[]\n')
    const valid = JSON.stringify(batch(entry('policy',230)))
    const invalid = [
      valid.replace('"reviewed":true','"reviewed":false,"reviewed":true'),
      valid.replace('"reviewed":true','"reviewed":false,"rev\\u0069ewed":true'),
      valid.replace('"version":1','"version":9999,"version":1'),
      valid.replace('"guide":{','"guide":{"target":"중복 항목",'),
      valid.replace('"checked":"2026-12-21"','"checked":"2026-12-27","checked":"2026-12-21"'),
      valid.replace('"rules":{}','"rules":{"size":"planned","si\\u007ae":"small"}'),
    ]
    for (const text of invalid) {
      await writeFile(input,text)
      await assert.rejects(ingestPrograms(input,archive,{...options,apply:true}),/중복 필드/)
      assert.equal(await readFile(archive,'utf8'),'[]\n')
    }
    for (const text of ['{"schemaVersion":2','{"a":'+ '['.repeat(33)+'0'+']'.repeat(33)+'}']) {
      await writeFile(input,text)
      await assert.rejects(ingestPrograms(input,archive,{...options,apply:true}),/JSON/)
      assert.equal(await readFile(archive,'utf8'),'[]\n')
    }
    await writeFile(input,valid)
    await ingestPrograms(input,archive,{...options,apply:true})
    const stored = await readFile(archive,'utf8')
    const duplicateArchive = stored.replace('"version": 1','"version": 9,"version": 1')
    await writeFile(archive,duplicateArchive)
    await assert.rejects(ingestPrograms(input,archive,{...options,apply:true}),/중복 필드/)
    assert.equal(await readFile(archive,'utf8'),duplicateArchive)
    assert.deepEqual((await readdir(folder)).sort(),['archive.json','reviewed.json'])
  } finally {await rm(folder,{recursive:true,force:true})}
})

test('snapshot guards detect same-size writes during reading and path replacements before committing',async()=>{
  const folder = await mkdtemp(join(tmpdir(),'kguard-snapshot-'))
  try {
    const input = join(folder,'reviewed.json')
    const replacement = join(folder,'replacement.json')
    const before = JSON.stringify(batch(entry('policy',231)))
    const after = before.replace('가상 안내기관','합성 안내기관')
    assert.equal(Buffer.byteLength(before),Buffer.byteLength(after))
    await writeFile(input,before)
    const file = await open(input,'r')
    try {
      const realRead = file.read.bind(file)
      file.read = async (...args) => {
        const result = await realRead(...args)
        await writeFile(input,after)
        return result
      }
      await assert.rejects(readOpenJSONSnapshot(file,input,2*1024*1024),/파일이 변경/)
    } finally {await file.close()}
    const snapshot = (await readJSONSnapshot(input,2*1024*1024)).snapshot
    await writeFile(replacement,after)
    await rename(replacement,input)
    await assert.rejects(assertFileSnapshot(input,snapshot),/파일이 변경/)
    const updated = await readJSONSnapshot(input,2*1024*1024)
    assert.equal(updated.value.records.length,1)
    await assertFileSnapshot(input,updated.snapshot)
  } finally {await rm(folder,{recursive:true,force:true})}
})

test('competing applies preserve valid complete editions and can be retried safely',async()=>{
  const folder = await mkdtemp(join(tmpdir(),'kguard-competing-intake-'))
  try {
    const archive = join(folder,'archive.json')
    const inputs = [join(folder,'first.json'),join(folder,'second.json')]
    await writeFile(archive,'[]\n')
    await writeFile(inputs[0],JSON.stringify(batch(entry('policy',240))))
    await writeFile(inputs[1],JSON.stringify(batch(entry('support',241))))
    const results = await Promise.allSettled(inputs.map(input=>ingestPrograms(input,archive,{...options,apply:true})))
    const successes = results.filter(result=>result.status==='fulfilled')
    assert.ok(successes.length>=1)
    for (const result of results.filter(result=>result.status==='rejected'))assert.match(result.reason.message,/진행 중/)
    const stored = JSON.parse(await readFile(archive,'utf8'))
    assert.equal(stored.length,successes.length)
    for (const input of inputs)await ingestPrograms(input,archive,{...options,apply:true})
    assert.equal(JSON.parse(await readFile(archive,'utf8')).length,2)
    assert.deepEqual((await readdir(folder)).sort(),['archive.json','first.json','second.json'])
  } finally {await rm(folder,{recursive:true,force:true})}
})

test('changes to input or archive after temporary file sync block final replacement',async t=>{
  const folder = await mkdtemp(join(tmpdir(),'kguard-commit-snapshot-'))
  try {
    const input = join(folder,'reviewed.json')
    const archive = join(folder,'archive.json')
    const replacement = join(folder,'replacement.json')
    const incoming = JSON.stringify(batch(entry('policy',250)))
    await writeFile(input,incoming)
    await writeFile(archive,'[]\n')
    const probe = await open(input,'r')
    const prototype = Object.getPrototypeOf(probe)
    const sync = prototype.sync
    await probe.close()
    for (const target of [input,archive]) {
      await writeFile(input,incoming)
      await writeFile(archive,'[]\n')
      const next = target===input?JSON.stringify(batch(entry('policy',251))):'[] \n'
      await writeFile(replacement,next)
      t.mock.method(prototype,'sync',async function() {
        await sync.call(this)
        await rename(replacement,target)
      })
      try {
        await assert.rejects(ingestPrograms(input,archive,{...options,apply:true}),/파일이 변경/)
        assert.equal(await readFile(archive,'utf8'),target===archive?next:'[]\n')
        assert.deepEqual((await readdir(folder)).sort(),['archive.json','reviewed.json'])
      } finally {t.mock.restoreAll()}
    }
  } finally {await rm(folder,{recursive:true,force:true})}
})
