import assert from 'node:assert/strict'
import test from 'node:test'
import {sourceInventory} from '../scripts/kpick-sources.mjs'
import {catalog} from '../scripts/web-catalog.mjs'
import {filingUrl,parsePublicDisclosures} from '../src/disclosures.ts'
import archive from '../data/kpick-programs.json' with {type:'json'}
import dart from '../data/dart-annual.json' with {type:'json'}

test('수신 기능과 공개 출처, 인계 자료와 단순 링크를 따로 집계한다',()=>{
  const report=sourceInventory()
  assert.equal(report.schedule,'미확인')
  assert.deepEqual(report.receivers.map(row=>row.host),['www.law.go.kr','www.bizinfo.go.kr','www.k-startup.go.kr','www.iris.go.kr'])
  assert.equal(report.programArchiveRows,archive.length)
  assert.equal(report.lawSnapshotRows,4)
  assert.equal(report.web.total,catalog.length)
  assert.equal(report.web.total,report.web.sources.reduce((n,row)=>n+row.total,0))
  for(const row of report.web.sources){
    assert.equal(row.total,catalog.filter(item=>new URL(item.source.url).hostname===row.host).length)
    assert.equal(row.total,Object.values(row.byCategory).reduce((n,count)=>n+count,0))
  }
  assert.ok(report.footerLinks.some(row=>row.host==='www.youthcenter.go.kr'))
  assert.ok(!report.receivers.some(row=>row.host==='www.youthcenter.go.kr'))
  assert.equal(report.company.source,'DART')
  assert.equal(report.company.statements,parsePublicDisclosures(dart).length)
  assert.ok(report.company.reports<=report.company.statements)
  assert.ok(!JSON.stringify(report).includes('rcpNo='))
})

test('공개 공시의 확인일과 연습용 기업을 검사하고 개별 공시로만 연결한다',()=>{
  const batch={schemaVersion:1,source:'DART',checked:'2025-05-03',records:[{
    companyId:'99990001',name:'가상기업',year:2024,month:12,scope:'OFS',receipt:'20250411000001',
    filed:'2025-04-11',reviewed:true,period:'annual',currency:'KRW',unit:'원',
    revenue:123,operatingProfit:5,assets:100,liabilities:40,equity:60,
  }]}
  const parse=snapshot=>parsePublicDisclosures(snapshot,'2025-06-01')
  assert.equal(parse(batch).length,1)
  for(const change of [{checked:'2025-06-02'},{checked:'2025-03-01'},{schemaVersion:2},{source:'기타'},
    {body:'불필요'},{records:[]},{records:[{...batch.records[0],companyId:'DEMO-ABC',receipt:'DEMO-123'}]}])
    assert.throws(()=>parse({...batch,...change}))
  assert.equal(filingUrl('20250411000001'),'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20250411000001')
  for(const value of ['00000000000000','DEMO-123','20250411000001?','https://example.invalid'])assert.equal(filingUrl(value),undefined)
})
