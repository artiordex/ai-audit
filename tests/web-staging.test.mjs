import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { stageWeb } from '../scripts/stage-web.mjs'
import { createWebOrigin, readWebManifest, webManifest } from '../scripts/web-origin.mjs'
import { webHeaders } from '../scripts/web-policy.mjs'
import { assertFileSnapshot, readJSONSnapshot } from '../scripts/kpick-programs.mjs'

async function workspace(t) {
  const project=await mkdtemp(join(tmpdir(),'kguard-web-stage-'))
  t.after(()=>rm(project,{recursive:true,force:true}))
  const output=join(project,'dist-web')
  const scratch=join(project,'.local')
  return {project,output,scratch,page:()=>readFile(join(output,'index.html'),'utf8')}
}

const document=label=>`<!doctype html><head><meta content="connect-src 'none'"></head><body>${label}</body>`
const render=label=>async directory=>{
  await mkdir(join(directory,'assets'))
  await writeFile(join(directory,'assets','index-12345678.js'),'export default true')
  for(const name of ['robots.txt','licenses.txt','logo.svg','404.html','_headers'])await writeFile(join(directory,name),label)
  await writeFile(join(directory,'index.html'),document(label))
  await writeFile(join(directory,'.web-manifest.json'),JSON.stringify({
    version:1,headers:webHeaders,pages:['/'],assets:['/assets/index-12345678.js'],
  }))
}

const edition=(version,hash='A',day='2026-12-26')=>['sample',version,hash.repeat(43),day]
const publish=(label,ledger,key='v',laws)=>async directory=>{
  await render(label)(directory)
  const release=await webManifest(directory,['/'],['/assets/index-12345678.js'],key.repeat(43),ledger,laws)
  await writeFile(join(directory,'.web-manifest.json'),JSON.stringify(release))
}

test('reviewed legal editions permit new criteria and keep prior records intact',async t=>{
  const {project,page}=await workspace(t)
  const row=(id,day='2026-12-26',hash='C',number='0007')=>['법령',number,id,hash.repeat(43),day]
  const build=(label,laws)=>publish(label,[],'l',laws)
  for(const invalid of [[row('')],[row('LAW-01')],[row(''),row('LAW-01'),row('LAW-01')],
    [row(''),row('LAW-01','2026-12-27')],[row(''),row('LAW-01',undefined,'C','7')]]){
    await assert.rejects(stageWeb(build('bad',invalid),{project}),/Invalid public edition history/)
  }
  await stageWeb(build('first',[row(''),row('LAW-01')]),{project})
  const rows=['','LAW-03','LAW-01'].map(id=>row(id,'2026-12-27'))
  await stageWeb(build('new',rows),{project})
  for(const [laws,pattern] of [
    [rows.slice(0,-1),/누락 1건/],[[row('','2026-12-27','D'),...rows.slice(1)],/동일 판본 변경 1건/],
    [[...rows.slice(0,-1),row('LAW-01','2026-12-27','B')],/동일 판본 변경 1건/],
    [rows.map(item=>row(item[2])),/확인일 후퇴 3건/],[[],/누락 3건/],
  ]){
    await assert.rejects(stageWeb(build('bad',laws),{project}),pattern)
    assert.equal(await page(),document('new'))
  }
})

test('publishing binds the first edition ledger to the old catalog and protects all subsequent versions',async t=>{
  const {project,output,page}=await workspace(t)
  await stageWeb(publish('old'),{project})
  await assert.rejects(stageWeb(publish('different',[edition(1)],'z'),{project}),/같은 원본/)
  assert.equal(await page(),document('old'))
  await stageWeb(publish('first',[edition(1)]),{project})
  assert.equal((await readWebManifest(output)).manifest.version,3)
  const versions=[edition(1,'A','2026-12-27'),edition(2,'B')]
  await stageWeb(publish('updated',versions,'u'),{project})
  for(const [candidate,reason] of [
    [[versions[1]],/누락 1건/],[[versions[0]],/누락 1건/],
    [[edition(1),versions[1]],/확인일 후퇴 1건/],
    [[edition(1,'C'),versions[1]],/동일 판본 변경 1건/],[undefined,/이력이 누락/],
  ]){
    await assert.rejects(stageWeb(publish('invalid',candidate),{project}),reason)
    assert.equal(await page(),document('updated'))
    assert.deepEqual((await readWebManifest(output)).manifest.ledger,versions)
  }
})

test('invalid and altered public edition metadata is rejected before replacement',async t=>{
  const {project,output,page}=await workspace(t)
  for(const invalid of [[edition(0)],[edition(1),edition(1)],[edition(1,'A','2026-02-29')],[edition(1,'AB')]]){
    await assert.rejects(stageWeb(publish('invalid',invalid),{project}),/Invalid public edition history/)
  }
  await stageWeb(publish('first',[edition(1)]),{project})
  const {manifest}=await readWebManifest(output)
  await writeFile(join(output,'.web-manifest.json'),JSON.stringify({...manifest,ledger:[edition(1,'B')]}))
  await assert.rejects(createWebOrigin({root:output}),/does not match/)
  await assert.rejects(stageWeb(publish('invalid',[edition(1,'B')]),{project}),/판본 이력 검증 실패/)
  assert.equal(await page(),document('first'))
})

test('only a complete release replaces the current build and the running origin keeps its own snapshot',async t=>{
  const {project,output,scratch,page}=await workspace(t)
  await stageWeb(render('one'),{project})
  const server=await createWebOrigin({root:output})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  await stageWeb(async directory=>{
    await render('two')(directory)
    assert.equal(await page(),document('one'))
    await assert.rejects(stageWeb(render('other'),{project}),/진행 중/)
  },{project})
  assert.equal(await page(),document('two'))
  assert.deepEqual(await readdir(scratch),[])
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/')
  assert.equal(await response.text(),document('one'))
})

test('failed render, missing asset or invalid member shell leaves the verified release in place',async t=>{
  const {project,scratch,page}=await workspace(t)
  await stageWeb(render('previous'),{project})
  for(const fault of [
    ()=>{throw Error('simulated build error')},
    directory=>rm(join(directory,'assets','index-12345678.js')),
    directory=>writeFile(join(directory,'index.html'),'<html></html>'),
  ]){
    await assert.rejects(stageWeb(async directory=>{
      await render('candidate')(directory)
      await fault(directory)
    },{project}))
    assert.equal(await page(),document('previous'))
    assert.deepEqual(await readdir(scratch),[])
  }
})

test('a failed switch restores the old directory, even when assets have changed',async t=>{
  const {project,output,scratch,page}=await workspace(t)
  await stageWeb(render('previous'),{project})
  const move=async(source,target)=>{
    if(target===output&&source.endsWith('next'))throw Error('simulated rename error')
    await rename(source,target)
  }
  await assert.rejects(stageWeb(render('new'),{project,move}),/simulated rename error/)
  assert.equal(await page(),document('previous'))
  assert.deepEqual(await readdir(scratch),[])
})

test('a source replacement between catalog loading and publishing cancels a mixed release',async t=>{
  const {project,scratch,page}=await workspace(t)
  await stageWeb(render('known'),{project})
  const path=join(project,'synthetic.json')
  await writeFile(path,'[]')
  const {snapshot}=await readJSONSnapshot(path,1024)
  await assert.rejects(stageWeb(async directory=>{
    await render('unpublished')(directory)
    await writeFile(path+'.part','[]')
    await rename(path+'.part',path)
  },{project,beforePublish:()=>assertFileSnapshot(path,snapshot)}),/검토 중 파일이 변경/)
  assert.equal(await page(),document('known'))
  assert.deepEqual(await readdir(scratch),[])
})

test('a failed rollback keeps a recoverable copy and a new run will not erase it',async t=>{
  const {project,output,scratch}=await workspace(t)
  await stageWeb(render('previous'),{project})
  const move=async(source,target)=>{
    if(target===output)throw Error('simulated destination failure')
    await rename(source,target)
  }
  await assert.rejects(stageWeb(render('new'),{project,move}),/previous/)
  await assert.rejects(stageWeb(render('retry'),{project}),/진행 중/)
  const saved=join(scratch,'web-build','previous')
  assert.equal(await readFile(join(saved,'index.html'),'utf8'),document('previous'))
  assert.deepEqual(await readdir(join(scratch,'web-build')),['previous'])
})

test('an unrelated file or symlink prevents replacement without touching the file',async t=>{
  const {project,output,page}=await workspace(t)
  await stageWeb(render('known'),{project})
  const local=join(output,'assets','other.txt')
  await writeFile(local,'keep')
  await assert.rejects(stageWeb(render('new'),{project}),/별도 파일/)
  assert.equal(await readFile(local,'utf8'),'keep')
  assert.equal(await page(),document('known'))
  await rm(local)
  await symlink(join(output,'index.html'),local)
  await assert.rejects(stageWeb(render('new'),{project}),/별도 파일/)
  assert.equal(await page(),document('known'))
})
