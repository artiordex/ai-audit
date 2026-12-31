import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { splitProgramArchive, webHistory } from '../scripts/web-history.mjs'
import { combineProgramHistory, programEditions, programPublications } from '../src/notices.ts'

const item=(id,version)=>({id,kind:'support',version,title:'합성 지원 '+version,checklist:['준비 '+version],
  source:{bizinfo:'PBLN_999999999999999',checked:'2026-12-27'},published:'2026-12-0'+version})

test('the public history asset is content-addressed and requested only for older editions',async()=>{
  const entry=fileURLToPath(new URL('../src/programArchive.ts',import.meta.url))
  const render=list=>{
    const files=[]
    const code=webHistory(list).load.call({emitFile:file=>files.push(file)},entry)
    return {code,files}
  }
  const a=item('a',1),b=item('a',2),c=item('a',3)
  assert.equal(render([c,b]).files.length,0)
  const {files,code}=render([a,c,b])
  assert.equal(files.length,1)
  const [file]=files
  assert.equal(file.type,'asset')
  assert.match(file.fileName,/^assets\/program-history-[a-zA-Z0-9_-]{43}\.js$/)
  assert.equal(file.fileName,render([b,a,c]).files[0].fileName)
  assert.notEqual(file.fileName,render([{...a,title:'합성 정정'},b,c]).files[0].fileName)
  assert(!code.includes(a.title))
  assert.ok(code.includes(file.fileName))
  assert.ok(code.includes('?retry='))
  const module=await import('data:text/javascript;base64,'+Buffer.from(file.source).toString('base64'))
  assert.deepEqual(module.default,[a])
})

test('the lean index preserves the public order and the exact comparison version',()=>{
  const list=[item('a',1),item('b',1),item('c',4),item('a',8),item('a',3),item('c',7),item('c',2)]
  const before=structuredClone(list)
  const {current,history}=splitProgramArchive(list)
  const full=programEditions(list,[])
  const index=programEditions(current,[])
  assert.deepEqual(programPublications(index,[]),programPublications(full,[]))
  assert.deepEqual(history,[item('a',1),item('c',2)])
  const changes=combineProgramHistory(index,history,2)
  assert.equal(index.get('a').length,2)
  assert.deepEqual(new Map([...index,...changes]),full)
  assert.deepEqual(list,before)
  assert.throws(()=>splitProgramArchive([...list,item('a',1)]))
})

test('the original curated baseline remains attached even with an older archive shard',()=>{
  const source={bizinfo:'PBLN_999999999999999',checked:'2026-12-27'}
  const make=version=>({...item('test',version),source})
  const baseline=make(1)
  const {current,history}=splitProgramArchive([make(2),make(3),make(4)])
  const index=programEditions(current,[baseline])
  const patch=combineProgramHistory(index,history,1)
  assert.deepEqual(patch.get('test').map(record=>record.version),[4,3,2,1])
})

test('a missing or unrelated historical batch cannot partially overwrite the live index',()=>{
  const initial=[item('aa',4),item('aa',3),item('bb',3),item('bb',2)]
  const index=programEditions(initial,[])
  const original=structuredClone(index)
  const first=item('aa',1)
  for(const records of [
    [first],[first,first],[first,item('bb',3)],[first,item('cc',1)],[first,item('bb',0)],
    [first,item('bb',4)],[first,{...item('bb',1),kind:'policy'}],
    [first,{...item('bb',1),source:{bizinfo:'PBLN_999999999999998',checked:'2026-12-27'}}],
    [first,{...item('bb',1),published:'2026-12-04'}],[first,{...item('bb',1),published:'2026-02-30'}],
  ]){
    assert.throws(()=>combineProgramHistory(index,records,2))
    assert.deepEqual(index,original)
  }
})
