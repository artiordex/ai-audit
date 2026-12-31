import test from 'node:test'
import assert from 'node:assert/strict'
import { bizinfoLink, chapters, noticePeriod, noticeSource, notices, publications, revision } from '../src/notices.ts'
import { applicationKey, noticeChanges, presets, readApplications, screen } from '../src/company.ts'
import { curatedPublications } from '../src/curated-notices.ts'

const day = '2026-12-26'
const find = id => curatedPublications.find(n=>n.id===id)
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0,10)===value

test('the reference collection and imported items have unique identifiers and allowlisted public references',()=>{
  assert.equal(curatedPublications.length,29)
  const ids=notices(false).map(n=>n.id)
  assert.equal(new Set(ids).size,ids.length)
  assert.ok(publications.every(n=>/^[a-z-]{1,40}$/.test(n.id) && !n.id.startsWith('demo-')))
  const hosts=['www.bizinfo.go.kr','bizinfo.go.kr','www.mss.go.kr','mss.go.kr','www.k-startup.go.kr','k-startup.go.kr','www.gov.kr']
  const links=publications.map(n=>{
    const source=noticeSource(n)
    assert.ok(source, n.id)
    assert.ok(source.label && date(source.checked),n.id)
    const url=new URL(source.url)
    assert.equal(url.protocol,'https:')
    assert.ok(hosts.includes(url.hostname),n.id)
    assert.ok(!url.username && !url.password && !url.port && !url.hash,n.id)
    if ('bizinfo' in n.source) {
      assert.match(n.source.bizinfo,/^PBLN_\d{15}$/)
      assert.equal(source.url,bizinfoLink(n))
      assert.match(source.url,/^https:\/\/www\.bizinfo\.go\.kr\/sii\/siia\/selectSIIA200Detail\.do\?pblancId=PBLN_\d{15}$/)
    } else {
      assert.equal(bizinfoLink(n),undefined)
      assert.equal(source.url,n.source.url)
    }
    return source.url
  })
  assert.equal(new Set(links).size,publications.length)
  assert.ok(notices(true).filter(n=>!n.source).every(n=>!bizinfoLink(n) && !noticeSource(n)))
})

test('source links reject injected parameters, unknown hosts, and credential-bearing URLs',()=>{
  const n=publications[0]
  const altered={...n,source:{...n.source,bizinfo:n.source.bizinfo+'&x=1'}}
  assert.equal(bizinfoLink(altered),undefined)
  assert.equal(noticeSource(altered),undefined)
  for (const url of [
    'https://www.mss.go.kr.evil.invalid/notice',
    'https://evil.invalid/?host=www.mss.go.kr',
    'http://www.mss.go.kr/notice',
    'https://name:secret@www.mss.go.kr/notice',
    'https://www.mss.go.kr:444/notice',
    'https://www.mss.go.kr/notice#fragment',
    'https://www.mss.go.kr/notice?token=secret',
    'https://www.mss.go.kr/login',
    'https://www.mss.go.kr/notice?redirect=anywhere',
    'invalid-url',
  ]) {
    assert.equal(noticeSource({...n,source:{url,label:'합성 출처 시험',checked:day}}),undefined)
  }
})

test('public entries retain valid dates and actionable local reading guides',()=>{
  const undated=publications.filter(n=>n.published==='')
  assert.ok(undated.length>0)
  assert.ok(undated.every(n=>n.kind==='benefit'))
  for (const n of publications) {
    assert.ok(n.published==='' || date(n.published),n.id)
    assert.ok(!n.published || n.published<=n.source.checked,n.id)
    assert.ok(n.start===undefined || date(n.start),n.id)
    assert.ok(n.end===undefined || date(n.end),n.id)
    assert.ok(!n.start || !n.end || n.start<=n.end,n.id)
    const sections=chapters(n)
    assert.ok(sections.length>=1,n.id)
    assert.equal(new Set(sections.map(([heading])=>heading)).size,sections.length,n.id)
    assert.ok(sections.every(([heading,content])=>heading.trim() && content.trim()),n.id)
    assert.ok(n.checklist.length>=1 && n.checklist.every(step=>step.trim()),n.id)
  }
  for (const n of curatedPublications) {
    assert.ok(chapters(n).length>=3&&chapters(n).every(([,text])=>text.trim().length>=25),n.id)
    assert.ok(n.checklist.length>=3,n.id)
    assert.ok(n.rules.verify?.length>0,n.id)
  }
})

test('jurisdiction and specific program dates are preserved without replacing policy or benefit timing',()=>{
  const expected={
    'seoul-ir':['2026-12-21','2027-01-03'],
    'gangwon-ir':['2026-12-23','2027-01-13'],
    'industry-voucher':['2026-12-21','2027-01-08'],
    'modoo-round-two':['2026-08-20','2026-09-17'],
    'sinchon-youth-store':['2026-12-23','2027-01-18'],
    'expressway-research':['2026-12-22','2027-01-11'],
    'standard-patent':['2026-12-21','2027-01-18'],
    'busan-energy-voucher':['2026-09-28','2026-12-31'],
    'nowon-cafe':['2026-12-16','2026-12-30'],
    'gyeongju-golden':['2026-12-11','2026-12-31'],
    'gangwon-coal-transition':['2026-12-10','2027-01-08'],
    'smart-manufacturing':['2026-12-07','2027-01-06'],
  }
  assert.equal(curatedPublications.filter(n=>n.kind==='support').length,Object.keys(expected).length)
  for (const [id,[start,end]] of Object.entries(expected)) {
    const n=find(id)
    assert.equal(n.kind,'support')
    assert.deepEqual([n.start,n.end],[start,end],id)
    const expectedPeriod=[start,end].map(d=>d.replaceAll('-','.')).join(' ~ ')
    assert.equal(noticePeriod(n),expectedPeriod)
    assert.equal(screen(n,presets.early,[],start).timing,'open')
    assert.equal(screen(n,presets.early,[],end).timing,'open')
    const before=new Date(Date.parse(start)-86400000).toISOString().slice(0,10)
    const after=new Date(Date.parse(end)+86400000).toISOString().slice(0,10)
    assert.equal(screen(n,presets.early,[],before).timing,'soon')
    assert.equal(screen(n,presets.early,[],after).timing,'closed')
    assert.equal(screen(n,presets.early,[],day).timing,id==='modoo-round-two'?'closed':'open')
  }
  for (const n of publications.filter(n=>n.kind==='policy')) {
    assert.ok(!n.start && !n.end,n.id)
    assert.equal(screen(n,presets.early,[],day).timing,'guide')
    assert.equal(noticePeriod(n),n.period ?? '개별 공고에서 확인')
  }
  for (const n of publications.filter(n=>n.kind==='benefit')) {
    assert.equal(screen(n,presets.early,[],day).timing,'benefit')
  }
  assert.equal(noticePeriod(find('startup-onestop')),'이용기관에 확인')
  assert.equal(noticePeriod(find('self-employed-insurance')),'2026.01.01 ~ 2026.12.31')
  const benefit=find('startup-onestop')
  assert.equal(noticePeriod({...benefit,period:undefined,start:'2026-04-27',end:undefined}),
    '시작일 2026.04.27 · 종료일은 기관에 확인')
  assert.equal(noticePeriod({...benefit,period:undefined,start:undefined,end:'2026-04-30'}),
    '시작일은 기관에 확인 · 종료일 2026.04.30')
  assert.equal(noticePeriod({...benefit,period:undefined,start:'2026-02-30',end:undefined}),'일정 미확인')
})

test('curated programs require review and location alternatives are not silently excluded',()=>{
  for (const n of curatedPublications) {
    for (const profile of Object.values(presets)) {
      assert.notEqual(screen(n,profile,[],day).verdict,'match',n.id)
    }
    if (n.kind==='policy') assert.ok(!n.start && !n.end)
  }
  assert.equal(screen(find('seoul-ir'),presets.growth,[]).verdict,'miss')
  assert.equal(screen(find('gangwon-ir'),presets.early,[]).verdict,'unknown')
})

test('financial and usage conditions stay distinct from eligibility or payment guarantees',()=>{
  const finance=find('finance-plan')
  assert.equal(finance.kind,'policy')
  assert.match(noticePeriod(finance),/예산 소진.*세부 일정/)
  assert.match(chapters(finance).flat().join(' '),/빌리고 상환/)
  const voucher=find('industry-voucher')
  assert.match(voucher.benefit,/기업 분담금/)
  assert.match(chapters(voucher).flat().join(' '),/현금 지급액으로 계산하면 안 됩니다/)
  const busan=find('busan-energy-voucher')
  assert.equal(screen(busan,presets.early,[],day).verdict,'miss')
  assert.equal(screen(busan,presets.growth,[],day).verdict,'unknown')
  assert.ok(busan.rules.verify.some(v=>v.includes('매출')))
  const closed=find('modoo-round-two')
  assert.match(closed.summary,/접수가 끝났습니다/)
  assert.equal(screen(closed,presets.team,[],day).timing,'closed')
})

test('simulation changes only the demo, preserving public facts and separating application records',()=>{
  assert.deepEqual(notices(true).filter(n=>n.source),notices(false).filter(n=>n.source))
  assert.deepEqual(noticeChanges(revision).map(c=>c.label),['접수 마감','지원 내용','준비 항목'])
  assert.notEqual(applicationKey('team',revision), applicationKey('team',revision.previous))
  assert.notEqual(applicationKey('early',revision), applicationKey('team',revision))
})

test('application history loads only enumerated stages and real calendar dates',()=>{
  assert.deepEqual(readApplications({
    'early:demo-ai:1':{stage:'awarded',next:'2027-02-28',extra:'not-stored'},
    'growth:seoul-ir:1':{stage:'done',next:'2027-02-29'},
    'team:seoul-ir:2':{stage:'unrecognized'},
    'unrecognized':{stage:'awarded'},
  }),{
    'early:demo-ai:1':{stage:'awarded',next:'2027-02-28'},
    'growth:seoul-ir:1':{stage:'done',next:''},
  })
})
