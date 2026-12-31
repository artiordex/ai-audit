import assert from 'node:assert/strict'
import test from 'node:test'
import { execFile } from 'node:child_process'
import { cp, link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { compareDisclosures, preflightDisclosures } from '../scripts/kpick-disclosures.mjs'
import { readJSONSnapshot } from '../scripts/kpick-programs.mjs'

// Synthetic identifiers use the numeric namespace required by the public
// parser. No test reads the project's real disclosure archive.
const row={
  reviewed:true,period:'annual',currency:'KRW',unit:'원',companyId:'99990001',name:'합성기업',
  year:2022,month:12,scope:'CFS',receipt:'20230330999991',filed:'2023-03-30',
  revenue:120,operatingProfit:10,assets:90,liabilities:20,equity:70,
}
const standalone={...row,scope:'OFS',revenue:105}
const amendment={...row,receipt:'20230405999992',filed:'2023-04-05',replaces:row.receipt,revenue:125}
const correction={...amendment,receipt:'20240420999993',filed:'2024-04-20',replaces:amendment.receipt,revenue:130}
const other={...row,companyId:'99990002',name:'두번째 합성기업',year:2023,receipt:'20240325999994',filed:'2024-03-25'}
const batch=(...records)=>({schemaVersion:1,source:'DART',checked:'2024-05-10',records})
const current=batch(row,standalone,amendment)
const incoming=batch(correction,other,amendment,standalone,row)
const expected={added:1,corrections:1,latest:3,companies:2,minYear:2022,maxYear:2023}

test('연결·별도와 정정 전 이력을 구분하며 새 행 종류와 최신 집계만 반환한다',()=>{
  assert.deepEqual(compareDisclosures(current,incoming),expected)
  const separate=compareDisclosures(batch(row),batch(standalone,row))
  assert.deepEqual(separate,{added:1,corrections:0,latest:2,companies:1,minYear:2022,maxYear:2022})
  const series=compareDisclosures(batch(other),batch(other,correction,row,amendment))
  assert.deepEqual(series,{...expected,corrections:2,latest:2})
})

test('행과 필드 순서가 달라도 기존 판본이 같으면 변경 수는 0이다',()=>{
  const shuffled=current.records.toReversed().map(record=>Object.fromEntries(Object.entries(record).reverse()))
  assert.deepEqual(compareDisclosures(current,{...batch(...shuffled),checked:'2024-05-11'}),
    {added:0,corrections:0,latest:2,companies:1,minYear:2022,maxYear:2022})
})

test('확인일 역행, 기존 연결·별도 누락, 최신판을 이전판으로 되돌리는 후보를 거부한다',()=>{
  assert.throws(()=>compareDisclosures(current,{...current,checked:'2024-05-09'}),/확인일/)
  for(const candidate of [batch(standalone),batch(row,amendment),batch(row,standalone),batch(other)]){
    assert.throws(()=>compareDisclosures(current,candidate),/누락/)
  }
})

test('정정 전·후 어느 판본도 수치와 검토 메타데이터를 덮어쓸 수 없다',()=>{
  for(const target of current.records){
    for(const change of [{revenue:0},{operatingProfit:null},{assets:91,liabilities:21}]){
      const records=incoming.records.map(record=>record===target?{...record,...change}:record)
      assert.throws(()=>compareDisclosures(current,batch(...records)),/변경/)
    }
  }
  assert.throws(()=>compareDisclosures(batch(row),batch({...row,name:'다른 합성기업'})),/변경/)
})

test('기준 자료와 후보 모두 검토·출처·시간·판본 체인 검사를 통과해야 한다',()=>{
  for(const invalid of [{...current,source:'other'},{...current,checked:'2024-05-11'},
    batch({...row,reviewed:false}),batch(amendment),batch(row,row),batch({...row,unit:'천원'}),
    batch({...row,companyId:'DEMO-1',receipt:'DEMO-2'})]){
    assert.throws(()=>compareDisclosures(invalid,current,'2024-05-10'))
    assert.throws(()=>compareDisclosures(current,invalid,'2024-05-10'))
  }
})

async function fixture(run){
  const temp=await mkdtemp(join(tmpdir(),'kguard-disclosure-'))
  try{
    const root=join(temp,'project'),data=join(root,'data')
    await mkdir(data,{recursive:true})
    const archive=join(data,'dart-annual.json'),name='synthetic-delivery.json',input=join(root,name)
    await writeFile(archive,JSON.stringify(current))
    await writeFile(input,JSON.stringify(incoming))
    await run({temp,root,data,archive,name,input,check:(...args)=>preflightDisclosures(args,root)})
  }finally{await rm(temp,{recursive:true,force:true})}
}

test('사전검사는 합성 파일을 읽기만 하고 자동 반영 옵션이나 추가 인자를 받지 않는다',()=>fixture(
  async({root,data,archive,name,input,check})=>{
    assert.deepEqual(await check(name),expected)
    assert.deepEqual(await check(input),expected)
    for(const args of [[],['--apply'],[name,'--apply'],[name,name],[archive],['data/dart-annual.json']]){
      await assert.rejects(check(...args))
    }
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(current))
    assert.ok(await readFile(input,'utf8')===JSON.stringify(incoming))
    assert.deepEqual((await readdir(root)).sort(),['data',name])
    assert.deepEqual(await readdir(data),['dart-annual.json'])
  }
))

test('프로젝트 밖의 후보와 파일·디렉터리 링크, 같은 파일을 가리키는 별칭을 거부한다',()=>fixture(
  async({temp,root,input,name,check})=>{
    const outside=join(temp,'outside')
    await mkdir(outside)
    await writeFile(join(outside,name),JSON.stringify(incoming))
    await symlink(input,join(root,'alias'))
    await symlink(outside,join(root,'indirect'))
    for(const path of ['../outside/'+name,join(outside,name),'alias','indirect/'+name,'data']){
      await assert.rejects(check(path))
    }
    await link(input,join(root,'copy'))
    await assert.rejects(check('copy'))
  }
))

test('2MiB까지 허용하고 중복 키와 잘못된 JSON은 경로·이름·식별자 노출 없이 거부한다',()=>fixture(
  async({input,name,check})=>{
    const text=JSON.stringify(incoming)
    const bytes=Buffer.alloc(2*1024*1024,32)
    bytes.write(text)
    await writeFile(input,bytes)
    assert.deepEqual(await check(name),expected)
    for(const malformed of [Buffer.concat([bytes,Buffer.from(' ')]),text.slice(0,-1),Buffer.from([255]),
      text.replace('"reviewed":true','"revi\\u0065wed":false,"reviewed":true')]){
      await writeFile(input,malformed)
      await assert.rejects(check(name),error=>![name,input,row.receipt,row.name,row.companyId].some(part=>error.message.includes(part)))
    }
  }
))

test('기준 파일을 읽는 동안 후보가 바뀌면 이미 계산한 집계도 반환하지 않는다',t=>fixture(
  async({root,input,name,check})=>{
    const replacement=join(root,'next.json')
    await writeFile(replacement,JSON.stringify(current))
    const handle=await open(input,'r')
    const prototype=Object.getPrototypeOf(handle),read=prototype.read
    await handle.close()
    let starts=0
    t.mock.method(prototype,'read',async function(...args){
      const result=await read.apply(this,args)
      if(args[3]===0&&++starts===2)await rename(replacement,input)
      return result
    })
    try{
      await assert.rejects(check(name))
      assert.equal(starts,2)
    }finally{t.mock.restoreAll()}
  }
))

test('검토는 집계와 지문만 발급하고 일치하는 명시 반영만 검토한 바이트를 저장한다',()=>fixture(
  async({data,archive,input,name,check})=>{
    const bytes=Buffer.alloc(2*1024*1024,32)
    bytes.write(JSON.stringify(incoming))
    await writeFile(input,bytes)
    // Existing snapshot callers must never receive the extra buffer by default.
    for(const options of [undefined,{withDigest:true}]){
      const snapshot=await readJSONSnapshot(input,bytes.length,options)
      assert.ok(!Object.hasOwn(snapshot,'bytes'))
    }
    const reviewed=await check(name,'--review')
    const {reviewDigest,...counts}=reviewed
    assert.match(reviewDigest,/^[A-Za-z0-9_-]{43}$/)
    assert.deepEqual(counts,{...expected,checkedAdvanced:false,applied:false})
    assert.deepEqual(await check(name,'--review'),reviewed)
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(current))
    assert.deepEqual(await readdir(data),['dart-annual.json'])
    assert.deepEqual(await check(name,'--apply-reviewed',reviewDigest),{...counts,applied:true})
    assert.ok((await readFile(input)).equals(bytes))
    assert.ok((await readFile(archive)).equals(bytes))
    await assert.rejects(check(name,'--apply-reviewed',reviewDigest),/다시 검토/)
    assert.deepEqual(await readdir(data),['dart-annual.json'])
  }
))

test('확인일만 갱신할 수 있고 순서·서식만 달라지면 보관 파일을 다시 쓰지 않는다',()=>fixture(
  async({archive,input,name,check})=>{
    const refreshed={...current,checked:'2024-05-11'}
    await writeFile(input,JSON.stringify(refreshed))
    const plan=await check(name,'--review')
    assert.equal(plan.checkedAdvanced,true)
    assert.equal(plan.added+plan.corrections,0)
    assert.equal((await check(name,'--apply-reviewed',plan.reviewDigest)).applied,true)
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(refreshed))
    const before=await stat(archive,{bigint:true})
    await writeFile(input,JSON.stringify({...refreshed,records:current.records.toReversed()},null,2))
    const unchanged=await check(name,'--review')
    assert.equal(unchanged.checkedAdvanced,false)
    assert.equal((await check(name,'--apply-reviewed',unchanged.reviewDigest)).applied,false)
    const after=await stat(archive,{bigint:true})
    assert.equal(after.ino,before.ino)
    assert.equal(after.mtimeNs,before.mtimeNs)
  }
))

test('집계가 같아도 후보 수치나 어느 쪽 파일의 공백이 바뀌면 다시 검토한다',()=>fixture(
  async({archive,input,name,check})=>{
    const original=await check(name,'--review')
    const changed=batch({...correction,revenue:131},...incoming.records.slice(1))
    for(const [path,content] of [[input,JSON.stringify(changed)],[input,JSON.stringify(incoming)+'\n'],
      [archive,JSON.stringify(current)+' ']]){
      const before=await readFile(path)
      await writeFile(path,content)
      assert.deepEqual(await check(name),expected)
      assert.notEqual((await check(name,'--review')).reviewDigest,original.reviewDigest)
      await assert.rejects(check(name,'--apply-reviewed',original.reviewDigest),/다시 검토/)
      assert.ok(await readFile(path,'utf8')===content)
      await writeFile(path,before)
    }
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(current))
  }
))

test('검토와 반영 모두 기존 판본 변경·누락, 정정 분기, 확인일 오류, 중복 필드를 차단한다',()=>fixture(
  async({data,archive,input,name,check})=>{
    const {reviewDigest}=await check(name,'--review')
    const invalid=[batch({...row,revenue:0},amendment,standalone),batch(row,amendment),
      batch(...current.records,{...correction,replaces:row.receipt}),{...incoming,checked:'2024-05-09'},
      {...incoming,checked:'9999-12-31'},batch({...row,reviewed:false})]
    for(const body of [...invalid.map(value=>JSON.stringify(value)),JSON.stringify(incoming).replace(
      '"reviewed":true','"revi\\u0065wed":false,"reviewed":true')]){
      await writeFile(input,body)
      await assert.rejects(check(name,'--review'))
      await assert.rejects(check(name,'--apply-reviewed',reviewDigest))
    }
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(current))
    assert.deepEqual(await readdir(data),['dart-annual.json'])
  }
))

test('같은 보관 상태에서 시작한 두 반영은 한 번만 저장하며 다른 잠금은 제거하지 않는다',()=>fixture(
  async({archive,data,name,check})=>{
    const {reviewDigest}=await check(name,'--review')
    const apply=()=>check(name,'--apply-reviewed',reviewDigest)
    const results=await Promise.allSettled([apply(),apply()])
    assert.equal(results.filter(result=>result.value?.applied).length,1)
    assert.match(results.find(result=>result.status==='rejected').reason.message,/진행 중|다시 검토/)
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(incoming))
    assert.deepEqual(await readdir(data),['dart-annual.json'])
    await writeFile(archive+'.lock','occupied')
    await assert.rejects(apply(),/진행 중/)
    assert.equal(await readFile(archive+'.lock','utf8'),'occupied')
    assert.equal((await check(name,'--review')).applied,false)
  }
))

test('반영 시 후보 별칭, 보관 파일의 하드 링크, 외부로 연결된 보관 디렉터리를 거부한다',()=>fixture(
  async({temp,root,data,archive,input,name,check})=>{
    const {reviewDigest}=await check(name,'--review')
    const apply=path=>check(path,'--apply-reviewed',reviewDigest)
    await symlink(input,join(root,'alias'))
    for(const path of ['alias',archive,archive+'.lock','../outside'])await assert.rejects(apply(path))
    const alias=join(root,'archive-link')
    await link(archive,alias)
    await assert.rejects(apply(name))
    await rm(alias)
    const outside=join(temp,'outside')
    await rename(data,outside)
    await symlink(outside,data)
    const before=await stat(outside,{bigint:true})
    await assert.rejects(apply(name),/경로/)
    assert.equal((await stat(outside,{bigint:true})).mtimeNs,before.mtimeNs)
    assert.deepEqual(await readdir(outside),['dart-annual.json'])
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(current))
  }
))

async function afterSync(t,path,action){
  const handle=await open(path,'r')
  const prototype=Object.getPrototypeOf(handle),sync=prototype.sync
  await handle.close()
  t.mock.method(prototype,'sync',async function(){
    await sync.call(this)
    await action()
  })
}

test('한국 자정이 검토 뒤 또는 임시 파일 동기화 뒤에 지나면 반영을 중단한다',t=>fixture(
  async({input,data,archive,name,check})=>{
    const before=Date.parse('2024-05-10T14:59:59Z'),after=before+1000
    let now=before
    t.mock.method(Date,'now',()=>now)
    const {reviewDigest}=await check(name,'--review')
    now=after
    await assert.rejects(check(name,'--apply-reviewed',reviewDigest),/다시 검토/)
    now=before
    await afterSync(t,input,()=>{now=after})
    await assert.rejects(check(name,'--apply-reviewed',reviewDigest),/기준일/)
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(current))
    assert.deepEqual(await readdir(data),['dart-annual.json'])
  }
))

for(const target of ['후보','보관','임시','잠금']){
  test('동기화 뒤 '+target+' 파일의 변경을 감지하면 검토 결과를 저장하지 않는다',t=>fixture(
    async({root,input,archive,data,name,check})=>{
      const {reviewDigest}=await check(name,'--review')
      const replacement=join(root,'other.json')
      const changed=JSON.stringify(batch(other))
      await writeFile(replacement,changed)
      await afterSync(t,input,async()=>{
        if(target==='임시'){
          const temporary=(await readdir(data)).find(path=>path.endsWith('.tmp'))
          await writeFile(join(data,temporary),changed)
        }else await rename(replacement,target==='후보'?input:target==='보관'?archive:archive+'.lock')
      })
      await assert.rejects(check(name,'--apply-reviewed',reviewDigest),/파일이 변경/)
      assert.ok(await readFile(archive,'utf8')===(target==='보관'?changed:JSON.stringify(current)))
      const remaining=['dart-annual.json']
      if(target==='잠금'){
        remaining.push('dart-annual.json.lock')
        assert.ok(await readFile(archive+'.lock','utf8')===changed)
      }
      assert.deepEqual((await readdir(data)).sort(),remaining)
    }
  ))
}

test('격리된 CLI는 정확한 인자만 받고 오류·결과에 원문, 식별자, 경로를 노출하지 않는다',()=>fixture(
  async({root,archive,input,name})=>{
    const run=promisify(execFile)
    await mkdir(join(root,'scripts'))
    for(const script of ['kpick-disclosures.mjs','kpick-programs.mjs','kpick-preview.mjs']){
      await cp(new URL('../scripts/'+script,import.meta.url),join(root,'scripts',script))
    }
    await cp(new URL('../src/',import.meta.url),join(root,'src'),{recursive:true})
    await writeFile(join(root,'package.json'),'{"type":"module"}\n')
    const incorrect='A'.repeat(43)
    async function command(...args){
      let result
      try{
        const script=['--experimental-strip-types','scripts/kpick-disclosures.mjs']
        result={code:0,...await run(process.execPath,[...script,...args],{cwd:root})}
      }catch(error){result=error}
      const {code,stdout,stderr}=result
      for(const raw of [root,name,row.companyId,row.name,row.receipt,other.receipt,'revenue','bytes',incorrect]){
        assert.ok(!stdout.includes(raw)&&!stderr.includes(raw))
      }
      if(code===0){
        assert.equal(stderr,'')
        return JSON.parse(stdout)
      }
      assert.equal(code,1)
      assert.equal(stdout,'')
      return stderr
    }
    for(const args of [[name,'--apply'],[name,'--review','extra'],[name,'--apply-reviewed'],
      [name,'--apply-reviewed',name],[name,'--apply-reviewed',incorrect,'--review'],['--review',name]]){
      assert.match(await command(...args),/사용법/)
    }
    assert.deepEqual(await command(name),expected)
    const {reviewDigest,...counts}=await command(name,'--review')
    assert.match(reviewDigest,/^[A-Za-z0-9_-]{43}$/)
    assert.deepEqual(counts,{...expected,applied:false,checkedAdvanced:false})
    assert.match(await command(name,'--apply-reviewed',incorrect),/다시 검토/)
    await writeFile(input,'{"revenue":"'+row.name+'",')
    const invalid=await command(name,'--apply-reviewed',reviewDigest)
    assert.match(invalid,/UTF-8/)
    assert.ok(!invalid.includes(reviewDigest))
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(current))
    await writeFile(input,JSON.stringify(incoming))
    assert.deepEqual(await command(name,'--apply-reviewed',reviewDigest),{...counts,applied:true})
    assert.ok(await readFile(archive,'utf8')===JSON.stringify(incoming))
  }
))
