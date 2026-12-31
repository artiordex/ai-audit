import { chromium } from 'playwright'
import { once } from 'node:events'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { assetCache, pageCache, webHeaders } from '../scripts/web-policy.mjs'
import { readFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { executablePath } from './chromium.mjs'
import { audit, pages } from '../scripts/web-catalog.mjs'
import assert from 'node:assert/strict'
import { assessMentor } from './web-mentor.mjs'
import { verifyWork } from './web-work.mjs'
import { verifySearchRecovery } from './search-recovery-browser.mjs'
import { verifyPersonalBenefits } from './personal-benefits-browser.mjs'
import { verifyKoreanMidnight } from './korean-day-browser.mjs'
import { verifyFooter } from './footer-browser.mjs'
import { verifyCompanyAnalysis } from './company-analysis-browser.mjs'
import { verifySourceDirectory } from './source-directory-browser.mjs'

const site=audit()
const mentorExamples=assessMentor()
const proof='.local/web-proof'
await mkdir(proof,{recursive:true})
const server=await createWebOrigin()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port
const errors=[]
let browser
try {
  for(const path of ['/api/workspace','/api/catalog','/api/action','/data/seed.json','/src/web.tsx','/support/demo-ai/',
    '/.web-manifest.json','/_headers','/plans/private/','/server/Cargo.toml']){
    assert.equal((await fetch(base+path)).status,404,path)
  }
  for(const path of ['/healthz','/readyz']){
    const res=await fetch(base+path)
    assert.equal(res.status,200)
    assert.equal(res.headers.get('cache-control'),'no-store')
  }
  for(const file of await readdir('dist-web/assets')){
    const url=base+'/assets/'+file
    const asset=await fetch(url,{method:'HEAD',headers:{'accept-encoding':'br'}})
    assert.equal(asset.status,200)
    assert.equal(asset.headers.get('cache-control'),assetCache)
    const tag=asset.headers.get('etag')
    assert.ok(tag)
    if(!file.endsWith('.js'))continue
    assert.equal(asset.headers.get('content-encoding'),'br')
    const revalidate=await fetch(url,{headers:{'accept-encoding':'br','if-none-match':tag}})
    assert.equal(revalidate.status,304)
    const js=await readFile('dist-web/assets/'+file,'utf8')
    assert.ok(!/\/api\/(workspace|catalog|action|report)|DOC-101|EVD-001/.test(js),'internal API or workflow data in web build')
  }
  browser=await chromium.launch({executablePath:await executablePath()})
  const context=await browser.newContext({locale:'ko-KR',viewport:{width:1440,height:960},acceptDownloads:false})
  const localOnly=route=>{
    const req=route.request()
    const url=new URL(req.url())
    if(url.origin===base&&!url.pathname.startsWith('/api/')&&req.method()==='GET')return route.continue()
    errors.push('unexpected request')
    return route.abort()
  }
  await context.route('**/*',localOnly)
  const page=await context.newPage()
  page.on('download',()=>errors.push('unexpected file download'))
  page.setDefaultTimeout(5500)
  page.on('pageerror',e=>errors.push(e.name))
  page.on('console',m=>{if(m.type()==='error')errors.push('console error')})
  const button=name=>page.getByRole('button',{name,exact:true})
  const label=name=>page.getByLabel(name,{exact:true})
  const size=(width,height=880)=>page.setViewportSize({width,height})
  async function fit(path){
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path)
  }
  async function shot(name){
    await fit(name)
    await page.screenshot({path:proof+'/'+name+'.png',animations:'disabled'})
  }
  async function visit(path){
    const response=await page.goto(base+path)
    assert.equal(response.status(),200,path)
    const headers=response.headers()
    assert.equal(headers['cache-control'],pageCache)
    for(const [key,value] of Object.entries(webHeaders))assert.equal(headers[key.toLowerCase()],value)
    await page.waitForSelector('.discover-home main h1')
    assert.equal(await button('업무 관리').count(),0)
    assert.equal(await page.locator('header.home-top').getByRole('button',{name:/^(로그인|회원가입|로그아웃)$/}).count(),0)
    assert.equal(await label('가상 자료 포함').count(),0)
    await fit(path)
  }
  await visit('/#overview')
  const coldHome=await page.evaluate(()=>{
    const entries=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
    const total=rows=>rows.reduce((sum,item)=>sum+item.encodedBodySize,0)
    return {
      requests:entries.length,bodyBytes:total(entries),
      fontBytes:total(entries.filter(r=>r.name.endsWith('.woff2'))),
      jsBytes:total(entries.filter(r=>r.name.endsWith('.js'))),
      extraFeatures:entries.filter(r=>/\/assets\/(?:MyPage|SavedOverview|WebPlans|DevicePlanSummary|Mentor|CompanyAnalysis|SourceDirectory)-[^/]+\.js$/.test(new URL(r.name).pathname)).length,
      framework:entries.filter(r=>new URL(r.name).pathname.startsWith('/assets/react-runtime-')).length,
    }
  })
  assert.ok(coldHome.fontBytes>0&&coldHome.fontBytes<=400_000,'한글 글꼴 전송량 확인 필요')
  assert.ok(coldHome.jsBytes>0&&coldHome.bodyBytes<=650_000&&coldHome.requests<=24,'첫 방문 전송량 확인 필요')
  assert.equal(coldHome.extraFeatures,0,'비회원 홈에서 부가 화면을 요청했습니다.')
  assert.equal(coldHome.framework,1,'React 실행 코드는 한 번만 요청합니다.')
  console.log('첫 방문 홈 응답 본문',coldHome)
  await page.evaluate(()=>localStorage.setItem('kguard.policy.v1','{"company":"growth"}'))
  await shot('home')
  await button('이용 안내').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await size(390)
  await shot('mobile')
  const footer=await verifyFooter(page,base)
  const companyAnalysis=await verifyCompanyAnalysis(page,base)
  console.log('푸터와 빠른 메뉴',footer)
  console.log('기업분석과 공시 근거',companyAnalysis)
  console.log('자료 출처와 검색 복귀',await verifySourceDirectory(page,base))
  const plain=await browser.newContext({locale:'ko-KR',javaScriptEnabled:false,acceptDownloads:false,serviceWorkers:'block'})
  try{
    await plain.route('**/*',localOnly)
    const page=await plain.newPage()
    await page.goto(base+'/sources/')
    const sourceLinks=page.locator('main section ul li a')
    assert.deepEqual((await sourceLinks.evaluateAll(a=>a.map(node=>node.pathname))).sort(),
      pages.filter(page=>page.source).map(page=>page.href+'/').sort())
    await sourceLinks.first().click()
    assert.equal(await page.locator('main a[rel="noreferrer"]').count(),1)
  }finally{await plain.close()}
  const known=new Set(pages.map(p=>p.href==='/'?'/':p.href+'/'))
  await size(320)
  for(const path of known){
    await visit(path)
    if(['/plans/','/notifications/'].includes(path)){
      await page.locator('.member-gate').waitFor()
      assert.equal(await page.locator('.alert-row, [data-answer]').count(),0)
    }
    assert.equal(await page.locator('a[download],input[type=file]').count(),0)
    const description=await page.locator('meta[name="description"]').getAttribute('content')
    assert.ok(description?.length>4)
    const links=await page.locator('a[href^="/"]').evaluateAll(a=>a.map(el=>el.pathname))
    assert.ok(links.every(link=>known.has(link)),'unknown link in '+path)
    if(path.split('/').length>3){
      assert.equal(await page.locator('.reading-page').count(),1)
      assert.ok(await page.locator('.reading-page a[target="_blank"]').count()>0)
    }
  }
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
  await visit('/')
  await button('해외 전시').click()
  await label('지역 선택').selectOption('서울')
  await label('모집 상태').selectOption('soon')
  await button('모두의 창업').click()
  assert.equal(await label('지역 선택').inputValue(),'all')
  assert.equal(await label('모집 상태').inputValue(),'all')
  await page.locator('header.home-top').getByRole('link',{name:'통합 검색'}).click()
  await label('지역 선택').selectOption('서울')
  await label('지역 검색 기준').selectOption('condition')
  await label('주관기관').selectOption('서울특별시')
  await label('정렬').selectOption('deadline')
  await label('모집 상태').selectOption('open')
  await fit('상세 검색 조건')
  assert.equal(new URL(page.url()).search,'')
  await page.locator('.find-open[href="/support/seoul-ir/"]').click()
  await page.locator('.reading-page').waitFor()
  await page.goBack()
  await label('지역 검색 기준').waitFor()
  for(const [field,value] of [['지역 선택','서울'],['지역 검색 기준','condition'],['주관기관','서울특별시'],['정렬','deadline'],['모집 상태','open']]){
    assert.equal(await label(field).inputValue(),value)
  }
  await button('초기화').click()
  assert.equal(await label('지역 선택').inputValue(),'all')
  assert.equal(await label('지역 검색 기준').count(),0)
  assert.equal(await label('정렬').inputValue(),'default')
  await size(1366,950)
  await visit('/support/')
  await label('조건 불일치 제외').check()
  assert.equal(await page.locator('a[href="/support/busan-energy-voucher/"]').count(),0)
  await label('조건 불일치 제외').uncheck()
  await button('비교 열기').click()
  const choices=page.locator('.compare-option input')
  await choices.nth(0).check()
  await choices.nth(1).check()
  assert.equal(await page.locator('.compare-result').count(),2)
  await fit('comparison')
  await page.locator('.compare').screenshot({path:proof+'/comparison.png',animations:'disabled'})
  await choices.nth(2).check()
  assert.ok(await choices.nth(3).isDisabled())
  await size(320)
  await fit('mobile comparison')
  await label('비교 대상 가상 기업').selectOption('growth')
  assert.equal(await page.locator('.compare-result').count(),0)
  await label('비교 대상 가상 기업').selectOption('early')
  await visit('/support/seoul-ir/')
  await page.locator('.checklist input').first().check()
  await page.locator('.home-tools a').click()
  await page.locator('.find-card').waitFor()
  await page.locator('.agenda-row[data-agenda-kind="deadline"]').waitFor()
  await page.locator('.agenda-link').first().click()
  await label('신청 상태 기록').selectOption('awarded')
  await label('다음 확인일').fill('2027-02-16')
  await page.locator('.home-tools a').click()
  await page.locator('.agenda-row[data-agenda-kind="award"]').waitFor()
  await fit('mobile saved')
  assert.equal(await page.locator('.agenda-row[data-agenda-kind="deadline"]').count(),0)
  await button('달력 보기').click()
  await button('2027.02.16 일정 1건').click()
  await fit('mobile calendar')
  assert.equal(await page.locator('.agenda-row').count(),1)
  await button('이달 전체').click()
  await button('목록 보기').click()
  await size(1366,950)
  await shot('saved')
  await button('복원 지점 저장').click()
  await page.locator('.desk-backup-point time').waitFor()
  assert.equal(await page.evaluate(()=>localStorage.getItem('kguard.policy.v1')),'{"company":"growth"}')
  assert.ok(await page.evaluate(()=>localStorage.getItem('kguard.web.v1')!==null))
  await label('기업 전환').selectOption('growth')
  assert.equal(await page.locator('.agenda-row').count(),0)
  await page.reload()
  assert.equal(await label('기업 전환').inputValue(),'growth')
  await button('복원 지점 확인').click()
  await button('기록 복원').waitFor()
  assert.equal(await label('기업 전환').inputValue(),'growth')
  await button('기록 복원').click()
  await page.locator('.agenda-row').waitFor()
  await page.reload()
  assert.equal(await label('기업 전환').inputValue(),'early')
  await button('복원 지점 삭제').click()
  await button('지점 삭제').click()
  await page.locator('.desk-backup-point time').waitFor({state:'detached'})
  assert.ok(await page.evaluate(()=>localStorage.getItem('kguard.web.v1.restore-point')===null))
  assert.equal(await page.locator('.agenda-row').count(),1)
  await page.locator('.agenda-link').first().click()
  await page.locator('.read-button.ask').click()
  await button('언제까지야?').click()
  await page.locator('.mentor-answer').getByText(/2027\.01\.03/).waitFor()
  await label('멘토에게 질문').fill('개인정보 처리방침은 무엇을 점검해?')
  await button('질문 보내기').click()
  await page.locator('.mentor-clause').getByText(/제30조/).waitFor()
  await shot('mentor')
  assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('점검해')))
  await label('멘토에게 질문').fill('오늘 신청 가능한 사업 추천')
  await button('질문 보내기').click()
  if(site.open)await page.locator('.answer-tag').filter({hasText:'공고상 마감일 순'}).waitFor()
  else await page.locator('.mentor-empty').waitFor()
  await verifyWork({page,visit,size,fit,button,label,proof})
  const search=await browser.newPage({locale:'ko-KR',acceptDownloads:false})
  search.setDefaultTimeout(8000)
  search.on('pageerror',()=>errors.push('검색 화면 오류'))
  search.on('download',()=>errors.push('다운로드 발생'))
  await search.route('**/*',localOnly)
  await search.goto(base+'/search/')
  await verifySearchRecovery(search)
  const personalBenefits=await verifyPersonalBenefits(search,base)
  await search.close()
  const midnight=await browser.newPage({locale:'ko-KR',timezoneId:'America/Los_Angeles',acceptDownloads:false})
  midnight.setDefaultTimeout(8000)
  midnight.on('pageerror',()=>errors.push('한국 날짜 전환 오류'))
  await midnight.route('**/*',localOnly)
  await verifyKoreanMidnight(midnight,base)
  await midnight.close()
  const noJS=await browser.newPage({javaScriptEnabled:false})
  await noJS.route('**/*',localOnly)
  await noJS.goto(base+'/support/seoul-ir/')
  assert.match(await noJS.locator('h1').innerText(),/4YFN/)
  assert.ok(await noJS.locator('a[href^="https://www.bizinfo.go.kr"]').count())
  assert.deepEqual(errors,[])
  const result={...site,coldHome,footer,companyAnalysis,mentorExamples,personalBenefits,internalApiRequests:0,externalRequests:0,verifiedWidths:[320,390,1366,1440],workflow:'passed'}
  await writeFile(proof+'/results.json',JSON.stringify(result,null,2)+'\n')
  console.log('공개 웹 검증 통과',known.size,'개 주소 · 검색 복귀 · 비교 · 의무별 일정 · 보관함 이어서 확인 · 브라우저 복원 · 멘토')
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
