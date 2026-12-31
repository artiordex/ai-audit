import assert from 'node:assert/strict'
import test from 'node:test'
import { cp,mkdir,mkdtemp,open,readFile,readdir,rename,rm,stat,writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ingestPrograms } from '../scripts/kpick-programs.mjs'

const options={today:'2026-12-26',curated:[]}
const digestPattern=/^[A-Za-z0-9_-]{43}$/
const run=promisify(execFile)
const root=fileURLToPath(new URL('../',import.meta.url))
const batch=(...records)=>({schemaVersion:2,reviewed:true,records})
function entry(number,patch={}){
  return {
    kind:'support',title:'합성 검토 대상',agency:'가상 기관',summary:'공개 형식의 합성 안내',published:'2026-12-20',
    source:{bizinfo:'PBLN_'+String(number).padStart(15,'0'),checked:'2026-12-22'},
    guide:{target:'합성 대상',method:'시험 지원',purposes:['startup'],keywords:['합성'],details:[['신청 안내','시험 절차']]},
    start:'2026-12-22',end:'2027-01-07',benefit:'합성 지원',rules:{},checklist:['조건 확인'],version:1,status:'active',...patch,
  }
}
async function fixture(operation){
  const folder=await mkdtemp(join(tmpdir(),'kguard-reviewed-intake-'))
  try{
    const input=join(folder,'incoming.json'),archive=join(folder,'archive.json')
    await writeFile(input,JSON.stringify(batch(entry(900001))))
    await writeFile(archive,'[]\n')
    await operation({folder,input,archive})
  }finally{await rm(folder,{recursive:true,force:true})}
}
const review=(input,archive,context=options)=>ingestPrograms(input,archive,{...context,review:true})
const applyReviewed=(input,archive,reviewDigest,context=options)=>ingestPrograms(input,archive,{...context,applyReviewed:reviewDigest})

test('the reviewed path binds the existing preview and applies only the exact inspected result',()=>fixture(async({folder,input,archive})=>{
  const preview=await ingestPrograms(input,archive,{...options,preview:true})
  const reviewed=await review(input,archive)
  const {reviewDigest,...summary}=reviewed
  assert.match(reviewDigest,digestPattern)
  assert.deepEqual(summary,preview)
  assert.deepEqual(await review(input,archive),reviewed)
  assert.equal(await readFile(archive,'utf8'),'[]\n')
  assert.deepEqual((await readdir(folder)).sort(),['archive.json','incoming.json'])
  const applied=await applyReviewed(input,archive,reviewDigest)
  assert.deepEqual(applied,{received:1,added:1,refreshed:0,duplicates:0,total:1,programs:1,cancelled:0,applied:true})
  const stored=await readFile(archive,'utf8')
  assert.equal(JSON.parse(stored).length,1)
  await assert.rejects(applyReviewed(input,archive,reviewDigest),/다시 검토/)
  const duplicate=await review(input,archive)
  assert.notEqual(duplicate.reviewDigest,reviewDigest)
  assert.equal(duplicate.duplicates,1)
  const before=await stat(archive,{bigint:true})
  assert.equal((await applyReviewed(input,archive,duplicate.reviewDigest)).applied,false)
  assert.equal((await applyReviewed(input,archive,duplicate.reviewDigest)).applied,false)
  const after=await stat(archive,{bigint:true})
  assert.equal(after.ino,before.ino)
  assert.equal(after.mtimeNs,before.mtimeNs)
  assert.equal(await readFile(archive,'utf8'),stored)
}))

test('a replacement input with equal preview counts but changed content or formatting invalidates the reviewed value',()=>fixture(async({folder,input,archive})=>{
  const original=await readFile(input,'utf8')
  const before=await review(input,archive)
  const replacement=join(folder,'replacement.json')
  const changed=JSON.stringify(batch(entry(900001,{summary:'다른 합성 안내'})))
  await writeFile(replacement,changed)
  await rename(replacement,input)
  const second=await review(input,archive)
  assert.deepEqual(second.preview,before.preview)
  assert.notEqual(second.reviewDigest,before.reviewDigest)
  await assert.rejects(applyReviewed(input,archive,before.reviewDigest),/다시 검토/)
  await writeFile(input,original+'\n')
  await assert.rejects(applyReviewed(input,archive,before.reviewDigest),/다시 검토/)
  assert.equal(await readFile(archive,'utf8'),'[]\n')
  // The comparison is content-based between commands, not an inode receipt.
  await writeFile(replacement,original)
  await rename(replacement,input)
  assert.equal((await applyReviewed(input,archive,before.reviewDigest)).applied,true)
}))

test('archive drift, curated baseline changes and a new Korean day each require a fresh review',()=>fixture(async({folder,input,archive})=>{
  const initial=await review(input,archive)
  await writeFile(archive,'[] \n')
  await assert.rejects(applyReviewed(input,archive,initial.reviewDigest),/다시 검토/)
  await writeFile(archive,'[]\n')
  const curated=[{...entry(900002),id:'synthetic-baseline'}]
  await assert.rejects(applyReviewed(input,archive,initial.reviewDigest,{...options,curated}),/다시 검토/)
  await assert.rejects(applyReviewed(input,archive,initial.reviewDigest,{...options,today:'2026-12-27'}),/다시 검토/)
  const another=join(folder,'second.json')
  await writeFile(another,JSON.stringify(batch(entry(900003))))
  await ingestPrograms(another,archive,{...options,apply:true})
  const stored=await readFile(archive,'utf8')
  await assert.rejects(applyReviewed(input,archive,initial.reviewDigest),/다시 검토/)
  assert.equal(await readFile(archive,'utf8'),stored)
  const fresh=await review(input,archive)
  assert.equal((await applyReviewed(input,archive,fresh.reviewDigest)).applied,true)
  assert.equal(JSON.parse(await readFile(archive,'utf8')).length,2)
}))

test('reviewed applies under the shared lock cannot commit two stale plans',()=>fixture(async({folder,input,archive})=>{
  const other=join(folder,'second.json')
  await writeFile(other,JSON.stringify(batch(entry(900004))))
  const inputs=[input,other]
  const plans=await Promise.all(inputs.map(path=>review(path,archive)))
  const result=await Promise.allSettled(inputs.map((path,index)=>applyReviewed(path,archive,plans[index].reviewDigest)))
  const successful=result.filter(item=>item.status==='fulfilled')
  assert.equal(successful.length,1)
  assert.equal(successful[0].value.applied,true)
  const rejected=result.findIndex(item=>item.status==='rejected')
  assert.match(result[rejected].reason.message,/진행 중|다시 검토/)
  await assert.rejects(applyReviewed(inputs[rejected],archive,plans[rejected].reviewDigest),/다시 검토/)
  const fresh=await review(inputs[rejected],archive)
  assert.equal((await applyReviewed(inputs[rejected],archive,fresh.reviewDigest)).applied,true)
  assert.equal(JSON.parse(await readFile(archive,'utf8')).length,2)
  assert.deepEqual((await readdir(folder)).sort(),['archive.json','incoming.json','second.json'])
}))

test('a Korean date rollover before final replacement cancels even a previously matching reviewed apply',async t=>{
  await fixture(async({folder,input,archive})=>{
    const before=Date.parse('2026-12-26T14:59:59Z'),after=Date.parse('2026-12-26T15:00:01Z')
    t.mock.method(Date,'now',()=>before)
    const context={curated:[]}
    const inspected=await review(input,archive,context)
    t.mock.restoreAll()
    let calls=0
    t.mock.method(Date,'now',()=>++calls<=2?before:after)
    try{await assert.rejects(applyReviewed(input,archive,inspected.reviewDigest,context),/기준일/)}
    finally{t.mock.restoreAll()}
    assert.ok(calls>=3)
    assert.equal(await readFile(archive,'utf8'),'[]\n')
    assert.deepEqual((await readdir(folder)).sort(),['archive.json','incoming.json'])
  })
})

test('a changed input after reviewed verification and temporary file sync still blocks replacement',async t=>{
  await fixture(async({folder,input,archive})=>{
    const inspected=await review(input,archive)
    const replacement=join(folder,'replacement.json')
    await writeFile(replacement,JSON.stringify(batch(entry(900008))))
    const probe=await open(input,'r')
    const prototype=Object.getPrototypeOf(probe),sync=prototype.sync
    await probe.close()
    t.mock.method(prototype,'sync',async function(){
      await sync.call(this)
      await rename(replacement,input)
    })
    try{await assert.rejects(applyReviewed(input,archive,inspected.reviewDigest),/파일이 변경/)}
    finally{t.mock.restoreAll()}
    assert.equal(await readFile(archive,'utf8'),'[]\n')
    assert.deepEqual((await readdir(folder)).sort(),['archive.json','incoming.json'])
  })
})

test('malformed comparison values and mutually exclusive modes reject without altering the archive',()=>fixture(async({input,archive})=>{
  for(const mode of [{applyReviewed:'private-placeholder'},{applyReviewed:''},{applyReviewed:null},
    {review:true,preview:true},{review:true,apply:true},{review:true,applyReviewed:'A'.repeat(43)},
    {apply:true,applyReviewed:'A'.repeat(43)},{preview:true,applyReviewed:'A'.repeat(43)}]){
    await assert.rejects(ingestPrograms(input,archive,{...options,...mode}),error=>{
      assert.ok(!/private-placeholder|PBLN_|합성/.test(error.message))
      return true
    })
  }
  await assert.rejects(applyReviewed(input,archive,'A'.repeat(43)),/다시 검토/)
  await writeFile(input,JSON.stringify(batch(entry(900005,{summary:'합성 연락처 person@example.invalid'}))))
  await assert.rejects(review(input,archive),error=>{
    assert.ok(!/person@example\.invalid|PBLN_|합성/.test(error.message))
    return true
  })
  assert.equal(await readFile(archive,'utf8'),'[]\n')
}))

test('the CLI review and exact apply validate argument counts without exposing input or touching the project archive',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'kguard-reviewed-cli-'))
  try{
    for(const part of ['scripts','data'])await mkdir(join(folder,part))
    for(const name of ['kpick-programs.mjs','kpick-preview.mjs'])await cp(join(root,'scripts',name),join(folder,'scripts',name))
    await cp(join(root,'src'),join(folder,'src'),{recursive:true})
    await writeFile(join(folder,'package.json'),'{"type":"module"}\n')
    const archive=join(folder,'data','kpick-programs.json')
    const input='reviewed-input.json'
    await writeFile(archive,'[]\n')
    await writeFile(join(folder,input),JSON.stringify(batch(entry(900006))))
    async function command(...args){
      try {
        const {stdout,stderr}=await run(process.execPath,['--experimental-strip-types','scripts/kpick-programs.mjs',...args],{cwd:folder})
        return {code:0,stdout,stderr}
      }catch(error){return {code:error.code,stdout:error.stdout,stderr:error.stderr}}
    }
    for(const args of [[],['--review',input],[input,'--review','extra'],[input,'--apply-reviewed'],
      [input,'--apply-reviewed','private-placeholder'],[input,'--apply-reviewed','A'.repeat(43),'extra'],[input,'--apply','--review']]){
      const bad=await command(...args)
      assert.equal(bad.code,1)
      assert.ok(/사용법/.test(bad.stderr))
      assert.ok(!/private-placeholder|reviewed-input\.json|PBLN_/.test(bad.stderr))
      assert.equal(bad.stdout,'')
    }
    assert.equal(await readFile(archive,'utf8'),'[]\n')
    const preview=await command(input,'--review')
    assert.equal(preview.code,0)
    assert.equal(preview.stderr,'')
    const {reviewDigest,...counts}=JSON.parse(preview.stdout)
    assert.match(reviewDigest,digestPattern)
    assert.ok(!/PBLN_|합성|가상|reviewed-input/.test(JSON.stringify(counts)))
    const mismatch=await command(input,'--apply-reviewed','A'.repeat(43))
    assert.equal(mismatch.code,1)
    assert.ok(/다시 검토/.test(mismatch.stderr))
    assert.ok(!/A{43}|PBLN_|합성|reviewed-input/.test(mismatch.stderr))
    assert.equal(await readFile(archive,'utf8'),'[]\n')
    const curatedFile=join(folder,'src','curated-notices.ts')
    const curatedBefore=await readFile(curatedFile,'utf8')
    await writeFile(curatedFile,curatedBefore+'\ncuratedPublications.push('+JSON.stringify({...entry(900007),id:'synthetic-cli-baseline'})+')\n')
    const changedBaseline=await command(input,'--apply-reviewed',reviewDigest)
    assert.equal(changedBaseline.code,1)
    assert.ok(/다시 검토/.test(changedBaseline.stderr))
    assert.equal(await readFile(archive,'utf8'),'[]\n')
    await writeFile(curatedFile,curatedBefore)
    const applied=await command(input,'--apply-reviewed',reviewDigest)
    assert.equal(applied.code,0)
    assert.equal(JSON.parse(applied.stdout).applied,true)
    const stale=await command(input,'--apply-reviewed',reviewDigest)
    assert.equal(stale.code,1)
    assert.ok(/다시 검토/.test(stale.stderr))
    assert.equal(JSON.parse(await readFile(archive,'utf8')).length,1)
    assert.deepEqual(await readdir(join(folder,'data')),['kpick-programs.json'])
  }finally{await rm(folder,{recursive:true,force:true})}
})
