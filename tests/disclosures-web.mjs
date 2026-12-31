import assert from 'node:assert/strict'
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {once} from 'node:events'
import {chromium} from 'playwright'
import {createWebOrigin,readWebManifest} from '../scripts/web-origin.mjs'
import {executablePath} from './chromium.mjs'
import {child,prepareClone,scratch} from './program-fixture.mjs'
import {verifyCompanyPeriodFallback} from './company-analysis-browser.mjs'

// Use an isolated copy for both the receiver and the website. Numeric test
// identifiers exercise the public format, and outgoing requests are blocked.
await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'disclosure-web-'))
const root=join(directory,'dist-web'),archive=join(directory,'data','dart-annual.json')
const initial={companyId:'99990001',name:'검토 연습 기업',year:2025,month:12,filed:'2026-03-01',
  scope:'CFS',receipt:'20260301999998',reviewed:true,period:'annual',currency:'KRW',unit:'원',
  revenue:320_000_000,operatingProfit:12_000_000,assets:250_000_000,liabilities:150_000_000,equity:100_000_000}
const separate={...initial,scope:'OFS',revenue:280_000_000}
const correction={...initial,receipt:'20260302999999',replaces:initial.receipt,filed:'2026-03-02',revenue:450_000_000}
// A matching year alone must not make these two fiscal periods interchangeable.
const june={...separate,year:2024,month:6,receipt:'20240901999991',filed:'2024-09-01',revenue:160_000_000}
const december={...initial,year:2024,receipt:'20250301999992',filed:'2025-03-01',revenue:210_000_000}
const batch=records=>JSON.stringify({schemaVersion:1,source:'DART',checked:'2026-04-01',records})
const before=batch([initial,separate])
const after=batch([correction,initial,separate,june,december])
const candidate=join(directory,'candidate.json')
const build=()=>child(directory,'scripts/web-build.mjs')
const check=(...flags)=>child(directory,'scripts/kpick-disclosures.mjs',['candidate.json',...flags])
let server,browser
try{
  await prepareClone(directory)
  await cp(new URL('../scripts/kpick-disclosures.mjs',import.meta.url),join(directory,'scripts','kpick-disclosures.mjs'))
  await writeFile(archive,before)
  await build()
  const old=(await readWebManifest(root)).manifest
  assert.equal(old.version,4)
  assert.equal(old.disclosureLedger.length,2)
  server=await createWebOrigin({root})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:await executablePath()})
  const page=await browser.newPage({locale:'ko-KR',viewport:{width:390,height:820},acceptDownloads:false,serviceWorkers:'block'})
  const errors=[]
  page.setDefaultTimeout(8000)
  page.on('pageerror',()=>errors.push('page error'))
  page.on('download',()=>errors.push('download'))
  await page.route('**/*',route=>{
    const req=route.request()
    if(new URL(req.url()).origin===base&&req.method()==='GET')return route.continue()
    errors.push('unexpected request')
    return route.abort()
  })
  const revenue=()=>page.locator('.ca-metric strong').first().innerText()
  const visit=async()=>{
    const response=await page.goto(base+'/company/')
    await page.locator('.company-analysis').waitFor()
    return response.headers()['x-kguard-release']
  }
  const checkReports=async(count,release)=>{
    const response=await page.goto(base+'/sources/')
    assert.equal(response.headers()['x-kguard-release'],release)
    const reports=page.locator('.sd-reports')
    assert.equal(await reports.locator('strong').innerText(),'1개사 · 사업보고서 '+count+'건')
    assert.ok((await reports.innerText()).includes('연결·별도 요약재무정보 '+(count===1?2:4)+'건'))
  }
  await checkReports(1,old.release)
  assert.equal(await visit(),old.release)
  assert.equal(await revenue(),'3.2억 원')
  await writeFile(candidate,batch([correction,separate]))
  await assert.rejects(check)
  await writeFile(candidate,after)
  assert.deepEqual(JSON.parse(await check()),{added:2,corrections:1,latest:4,companies:1,minYear:2024,maxYear:2025})
  assert.equal(await readFile(archive,'utf8'),before)
  // An invalid checked-in candidate cannot displace the usable release.
  await writeFile(archive,batch([initial,{...separate,unit:'백만원'}]))
  await assert.rejects(build)
  assert.equal((await readWebManifest(root)).manifest.release,old.release)
  assert.equal(await visit(),old.release)
  await writeFile(archive,before)
  const reviewed=JSON.parse(await check('--review'))
  assert.equal(reviewed.applied,false)
  assert.equal(reviewed.corrections,1)
  assert.equal(await readFile(archive,'utf8'),before)
  const apply=()=>check('--apply-reviewed',reviewed.reviewDigest)
  assert.equal(JSON.parse(await apply()).applied,true)
  assert.equal(await readFile(archive,'utf8'),after)
  await assert.rejects(apply)
  await checkReports(1,old.release)
  await build()
  const updated=(await readWebManifest(root)).manifest
  assert.equal(updated.version,4)
  assert.equal(updated.disclosureLedger.length,5)
  assert.notEqual(updated.catalog,old.catalog)
  assert.notEqual(updated.release,old.release)
  assert.equal(await visit(),old.release)
  await server.reloadWeb()
  assert.equal(await revenue(),'3.2억 원')
  await checkReports(4,updated.release)
  assert.equal(await visit(),updated.release)
  assert.equal(await revenue(),'4.5억 원')
  assert.equal(await page.locator('.ca-revision').innerText(),'정정 자료 반영')
  await page.getByRole('combobox',{name:'재무제표 기준'}).selectOption('OFS')
  assert.equal(await revenue(),'2.8억 원')
  assert.equal(await page.locator('.ca-revision').innerText(),'사업보고서')
  await verifyCompanyPeriodFallback(page,{june,december,correction,separate})
  // Each of these would be a valid snapshot on its own. The shipped history
  // must also stay intact if the archive is replaced outside the receiver.
  for(const candidate of [before,after.replace('320000000','325000000'),after.replace('2026-04-01','2026-03-31')]){
    await writeFile(archive,candidate)
    await assert.rejects(build,error=>error.stderr?.includes('공시 판본 이력 확인 필요'))
    assert.equal((await readWebManifest(root)).manifest.release,updated.release)
  }
  await writeFile(archive,after)
  await checkReports(4,updated.release)
  assert.deepEqual(errors,[])
  console.log('공시 인계 검토와 수동 반영, 빌드 보호, 출처 집계 및 결산별 정정 판본 전환 통과')
}finally{
  await browser?.close()
  if(server?.listening)await new Promise(resolve=>server.close(resolve))
  await rm(directory,{recursive:true,force:true})
}
