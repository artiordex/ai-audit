import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { checkRelease } from '../scripts/check-release.mjs'
import { assertContinuity, validDisclosureLedger } from '../scripts/web-continuity.mjs'
import { readWebManifest, recomputeWebManifest, webManifest } from '../scripts/web-origin.mjs'
import { pageCache, webHeaders } from '../scripts/web-policy.mjs'

const day='2025-04-10'
const row={
  reviewed:true,period:'annual',currency:'KRW',unit:'원',companyId:'99990001',name:'합성기업',
  year:2024,month:12,scope:'CFS',receipt:'20250331999991',filed:'2025-03-31',
  revenue:876543210987,operatingProfit:-963852741,assets:67890000123,liabilities:7890000123,equity:60000000000,
}
const separate={...row,scope:'OFS',revenue:765432109876}
const correction={...row,receipt:'20250401999992',filed:'2025-04-01',replaces:row.receipt,revenue:876543210988}
const records=[row,separate,correction]
const batch=(records,checked=day)=>({schemaVersion:1,source:'DART',checked,records})
const catalog='K'.repeat(43)
const entry=['A'.repeat(43),'B'.repeat(43),day]
const release=disclosureLedger=>({version:4,catalog,ledger:[],lawLedger:[],disclosureLedger})

async function directory(t){
  const root=await mkdtemp(join(tmpdir(),'kguard-disclosure-history-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}

// web-catalog imports three JSON files at module initialization. Only load it
// in an isolated project with synthetic archives, never from the live tree.
async function syntheticCatalog(t){
  const root=await directory(t)
  await mkdir(join(root,'scripts'))
  await mkdir(join(root,'data'))
  await writeFile(join(root,'package.json'),'{"type":"module"}')
  await cp(new URL('../src/',import.meta.url),join(root,'src'),{recursive:true})
  for(const script of ['web-catalog.mjs','web-law-audit.mjs','kpick-programs.mjs','kpick-preview.mjs']){
    await cp(new URL('../scripts/'+script,import.meta.url),join(root,'scripts',script))
  }
  for(const name of ['official.json','kpick-programs.json'])await writeFile(join(root,'data',name),'[]')
  await writeFile(join(root,'data','dart-annual.json'),JSON.stringify(batch(records)))
  return import(pathToFileURL(join(root,'scripts','web-catalog.mjs')))
}

test('공시 이력에는 정정 전후 연결·별도 각 판본의 해시 두 개와 전체 확인일만 담는다',async t=>{
  const {buildDisclosureLedger,publishedDisclosureLedger}=await syntheticCatalog(t)
  const ledger=publishedDisclosureLedger()
  assert.equal(ledger.length,3)
  assert.ok(validDisclosureLedger(ledger))
  assert.ok(ledger.every(([,,date])=>date===day))
  const encoded=JSON.stringify(ledger)
  for(const record of records){
    for(const field of ['receipt','companyId','name','filed','revenue','operatingProfit','assets','liabilities','equity']){
      assert.ok(!encoded.includes(String(record[field])))
    }
  }
  const reversed=records.toReversed().map(record=>Object.fromEntries(Object.entries(record).reverse()))
  assert.deepEqual(buildDisclosureLedger(batch(reversed)),ledger)
  const later=buildDisclosureLedger(batch(records,'2025-04-11'))
  assert.deepEqual(later,ledger.map(([id,facts])=>[id,facts,'2025-04-11']))
  for(const invalid of [batch([correction]),batch([row,row]),batch([{...row,reviewed:false}]),batch(records,'2025-04-11')]){
    assert.throws(()=>buildDisclosureLedger(invalid,{today:day}))
  }
})

test('정상 형식의 교체본에서도 수치 변경·판본 누락·정정 관계 변경·확인일 후퇴를 구분한다',async t=>{
  const {buildDisclosureLedger}=await syntheticCatalog(t)
  const version=(rows,checked)=>release(buildDisclosureLedger(batch(rows,checked)))
  const first=version([row,separate])
  const full=version(records)
  assertContinuity(first,full)
  assertContinuity(full,version(records,'2025-04-11'))
  for(const target of records){
    for(const change of [{revenue:0},{operatingProfit:null},{assets:row.assets+1,liabilities:row.liabilities+1}]){
      const next=version(records.map(record=>record===target?{...record,...change}:record))
      assert.throws(()=>assertContinuity(full,next),{message:'공시 판본 이력 확인 필요 · 누락 0건 · 동일 판본 변경 1건 · 확인일 후퇴 0건'})
    }
  }
  const intermediate={...correction,receipt:'20250401999993'}
  const rewired=version([row,separate,intermediate,{...correction,replaces:intermediate.receipt}])
  assert.throws(()=>assertContinuity(full,rewired),/동일 판본 변경 1건/)
  assert.throws(()=>assertContinuity(full,first),/누락 1건/)
  assert.throws(()=>assertContinuity(full,version([row,correction])),/누락 1건/)
  assert.throws(()=>assertContinuity(full,version(records,'2025-04-09')),/확인일 후퇴 3건/)
})

const files=['index.html','robots.txt','licenses.txt','logo.svg','404.html']
async function artifacts(t){
  const root=await directory(t)
  for(const name of files)await writeFile(join(root,name),'sample')
  const save=manifest=>writeFile(join(root,'.web-manifest.json'),JSON.stringify(manifest))
  const legacy={version:1,headers:webHeaders,pages:['/'],assets:[]}
  const second=await webManifest(root,['/'],[],catalog)
  const third=await webManifest(root,['/'],[],catalog,[])
  const make=rows=>webManifest(root,['/'],[],catalog,[],[],rows)
  const fourth=await make([entry])
  return {root,save,legacy,second,third,fourth,make}
}

test('기존 명세와 배포 해시를 유지하고 같은 원본의 직전 v3에서만 v4로 전환한다',async t=>{
  const {root,save,legacy,second,third,fourth}=await artifacts(t)
  const historical=createHash('sha256').update('catalog\0'+catalog+'\0')
  for(const [index,manifest] of [legacy,second,third,fourth].entries()){
    assert.equal(manifest.version,index+1)
    await save(manifest)
    assert.deepEqual((await readWebManifest(root)).manifest,manifest)
    if(index>0)assert.deepEqual(await recomputeWebManifest(root,manifest),manifest)
    if(index===1||index===2){
      const hash=historical.copy()
      if(index===2)hash.update('ledger\0[]\0laws\0[]\0')
      for(const path of files)hash.update(path+'\0'+'6\0sample')
      assert.equal(manifest.release,hash.digest('base64url'))
    }
  }
  assertContinuity(second,third)
  assertContinuity(third,fourth)
  for(const previous of [legacy,second,{...third,catalog:'Y'.repeat(43)}]){
    assert.throws(()=>assertContinuity(previous,fourth),/같은 원본/)
  }
  for(const next of [legacy,second,third])assert.throws(()=>assertContinuity(fourth,next),/공시 판본 이력이 누락/)
  assertContinuity(fourth,{...fourth,catalog:'Y'.repeat(43)})
  assert.notEqual(third.release,fourth.release)
})

test('잘못된 이력 형식과 구판 명세에 삽입된 공시 이력은 기록·수신 단계에서 거부한다',async t=>{
  const {root,save,legacy,second,third,fourth,make}=await artifacts(t)
  const [id,facts]=entry
  const full=Array.from({length:4000},(_,i)=>[String(i).padStart(43,'z'),facts,day])
  assert.ok(validDisclosureLedger(full))
  for(const invalid of [null,[],[...full,entry],[entry,entry],[[row.receipt,facts,day]],[[id,row.name,day]],
    [[id,facts,'2025-02-29']],[[...entry,1]],[entry,[facts,id,'2025-04-11']]]){
    assert.equal(validDisclosureLedger(invalid),false)
    await assert.rejects(make(invalid),/Invalid public edition history/)
    await save({...fourth,disclosureLedger:invalid})
    await assert.rejects(readWebManifest(root),/Invalid web manifest/)
  }
  await assert.rejects(webManifest(root,['/'],[],catalog,undefined,undefined,[entry]),/Invalid public edition history/)
  await save({...fourth,disclosureLedger:undefined})
  await assert.rejects(readWebManifest(root),/Invalid web manifest/)
  for(const version of [legacy,second,third]){
    await save({...version,disclosureLedger:[entry]})
    await assert.rejects(readWebManifest(root),/Invalid web manifest/)
  }
})

test('실제 서버 없이 배포 해시와 공개 자료 점검 양쪽에서 이력 변경을 확인한다',async t=>{
  const {root,save,third,fourth}=await artifacts(t)
  const [id,facts]=entry
  for(const changed of [[facts,facts,day],[id,id,day],[id,facts,'2025-04-11']]){
    const updated=await recomputeWebManifest(root,{...fourth,disclosureLedger:[changed]})
    assert.notEqual(updated.release,fourth.release)
  }
  await save(fourth)
  let active=fourth
  const request=async(url,options)=>{
    if(options.method==='HEAD')return new Response(null,{headers:{
      'x-kguard-release':active.release,'x-kguard-catalog':catalog,'cache-control':pageCache,etag:'sample','content-length':'6',
    }})
    const path=new URL(url).pathname
    if(path==='/')return new Response('<meta name="kguard-members" content="enabled">',{headers:{
      'content-security-policy':"frame-ancestors 'none'; connect-src 'self'",'referrer-policy':'no-referrer',
    }})
    return new Response(null,{status:path==='/member/session'?401:path==='/internal/ready'?404:200,headers:{'cache-control':'no-store'}})
  }
  const check=disclosureLedger=>checkRelease({root,request,catalog:async()=>({
    version:catalog,paths:['/'],ledger:[],lawLedger:[],disclosureLedger,verify:async()=>{},
  })})
  assert.equal((await check([entry])).ok,true)
  for(const invalid of [undefined,[[id,id,day]]]){
    const result=await check(invalid)
    assert.equal(result.ok,false)
    assert.deepEqual(result.checks.filter(check=>!check.ok),[{name:'기업 공시 판본 이력',ok:false}])
    assert.ok(!JSON.stringify(result).includes(id))
  }
  active=third
  await save(active)
  const legacy=await check([entry])
  assert.equal(legacy.ok,true)
  assert.ok(!legacy.checks.some(check=>check.name.includes('공시')))
})
