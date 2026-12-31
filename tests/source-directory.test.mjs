import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceKey,sourceNames,sourceSummary} from '../src/sourceDirectory.ts'
import {sourceHosts,receivers} from '../src/sourceRegistry.ts'
import {library,paths,section} from '../src/library.ts'
import {sourceInventory} from '../scripts/kpick-sources.mjs'
import {catalog,items,pages} from '../scripts/web-catalog.mjs'
import {dateToday} from '../src/logic.ts'
import {disclosureSummary} from '../src/disclosureSummary.ts'
import {categories} from '../src/discovery.ts'
import {previousSearchHref,previousListMatches} from '../src/useDiscoveryState.ts'
import editions from '../data/official.json' with {type:'json'}

test('출처 화면과 수신 목록은 같은 현행 자료만 집계하며 푸터·공시·연습 건은 합산하지 않는다',()=>{
  const today=dateToday()
  const rows=sourceSummary(library({revision:1,editions},true),today)
  const report=sourceInventory()
  assert.equal(section('/sources/'),'sources')
  assert.ok(pages.some(page=>page.href===paths.sources&&page.title==='자료 출처'))
  assert.equal(rows.reduce((sum,row)=>sum+row.total,0),catalog.length)
  assert.deepEqual(rows.map(row=>row.host),report.web.sources.map(row=>row.host))
  for(const row of rows){
    const matches=catalog.filter(page=>new URL(page.source.url).hostname.replace(/^www\./,'')===row.host.replace(/^www\./,''))
    assert.equal(row.total,matches.length)
    assert.equal(row.name,sourceNames[row.key])
    assert.equal(row.host,sourceHosts[row.key])
    assert.equal(row.latestChecked,matches.map(page=>page.source.checked).sort().at(-1))
    for(const [kind,label] of Object.entries(categories)){
      assert.equal(row.byKind[kind]??0,matches.filter(page=>page.category===label).length)
    }
  }
  assert.equal(receivers.length,4)
  assert.ok(receivers.some(row=>row.name==='IRIS'))
  assert.ok(!rows.some(row=>row.name==='IRIS'||row.name==='DART'))
  const {companies,reports,statements}=disclosureSummary()
  assert.ok(companies>0&&reports>=companies&&statements>=reports)
  assert.equal(report.company.reports,reports)
  assert.equal(report.company.statements,statements)
  assert.deepEqual(sourceSummary([],today),[])
})

test('기관명·레이블이 아닌 검증된 원문 주소를 사용하고 연습 자료와 해설이 없는 수집본을 제외한다',()=>{
  const real=items.find(i=>i.kind==='support')
  const law=items.find(i=>i.kind==='law')
  const from=url=>sourceKey({...real,agency:'기업마당',n:{...real.n,source:{url,label:'기업마당',checked:'2026-01-01'}}})
  assert.equal(from('https://mss.go.kr/test'),'mss')
  assert.equal(from('https://www.gov.kr/example'),'gov')
  assert.equal(from('https://k-startup.go.kr/example'),'kstartup')
  assert.equal(from('https://www.bizinfo.go.kr.example.invalid/'),undefined)
  assert.equal(from('https://example.invalid/?www.bizinfo.go.kr'),undefined)
  assert.equal(from('http://www.bizinfo.go.kr/example'),undefined)
  assert.equal(sourceKey({...real,n:{...real.n,source:undefined}}),undefined)
  assert.equal(sourceKey({...law,edition:{...law.edition,origin:'kpick'}}),undefined)
  assert.equal(sourceKey({...law,edition:{...law.edition,pack:null}}),undefined)
  assert.equal(sourceKey({...law,edition:{...law.edition,record:{...law.edition.record,url:'https://example.invalid/'}}}),undefined)
})

test('확인일 30일 경계와 과거·미래·역전 날짜를 항목별로 판별하고 최신 표시에 잘못된 날짜를 쓰지 않는다',()=>{
  const n=items.find(i=>i.kind==='support')
  const item=(checked,published='2025-01-01')=>({...n,n:{...n.n,published,source:{bizinfo:'PBLN_000000000000001',checked}}})
  const valid=item('2026-01-02'),stale=item('2026-01-01'),future=item('2026-02-02')
  const reversed=item('2026-01-31','2026-02-01'),unknown=item('2026-01-32')
  const [row]=sourceSummary([future,stale,valid,unknown,reversed],'2026-02-01')
  assert.equal(row.latestChecked,'2026-01-02')
  assert.equal(row.total,5)
  assert.equal(row.needsReview,4)
  const [noDate]=sourceSummary([future,reversed,unknown],'2026-02-01')
  assert.equal(noDate.latestChecked,undefined)
  assert.equal(noDate.needsReview,noDate.total)
  const law=items.find(i=>i.kind==='law')
  const edition={...law.edition,record:{...law.edition.record,checked_at:'2026-01-01T15:02:03Z',published:'2025-12-01'}}
  const [local]=sourceSummary([{...law,edition}],'2026-02-01')
  assert.equal(local.latestChecked,'2026-01-02')
  assert.equal(local.needsReview,0)
})

test('검색 복귀는 직전 탭 기록의 같은 사이트 공개 경로와 단일 출처만 재사용한다',()=>{
  const origin='http://127.0.0.1:4180'
  let url=null,path='/search/?source=law'
  const previous={get url(){return url},getState:()=>({'kguard.list-path.v1':path})}
  const nav={currentEntry:{index:1},entries:()=>[previous]}
  const win=globalThis.window,location=globalThis.location
  try{
    globalThis.window={navigation:nav}
    globalThis.location={origin}
    assert.equal(previousSearchHref(),path)
    assert.equal(previousListMatches(origin+path),true)
    assert.equal(previousListMatches(origin+'/search/?source=bizinfo'),false)
    assert.equal(previousListMatches('https://example.invalid'+path),false)
    for(const value of ['/search/?source=mss&note=example','/search/?source=mss#extra','/search/?source=law&source=law',
      '/search/?source=constructor','/search/?term=test','/search/other/','//example.invalid/search/']){
      path=value
      assert.equal(previousSearchHref(),undefined)
    }
    url='https://example.invalid/search/'
    assert.equal(previousSearchHref(),undefined)
    url=origin+'/search/?source=gov'
    assert.equal(previousSearchHref(),'/search/?source=gov')
    url=origin+'/search/'
    assert.equal(previousSearchHref(),'/search/')
    url=origin+'/support/'
    assert.equal(previousSearchHref(),undefined)
    assert.equal(previousListMatches(url),true)
    nav.currentEntry.index=0
    assert.equal(previousListMatches(url),false)
    globalThis.window={}
    assert.equal(previousSearchHref(),undefined)
  }finally{
    if(win===undefined)delete globalThis.window
    else globalThis.window=win
    if(location===undefined)delete globalThis.location
    else globalThis.location=location
  }
})
