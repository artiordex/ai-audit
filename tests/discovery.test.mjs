import test from 'node:test'
import assert from 'node:assert/strict'
import { categories, describe, purposes, searchLaw, searchNotice } from '../src/discovery.ts'
import { notices, publications } from '../src/notices.ts'
import { curatedPublications } from '../src/curated-notices.ts'
import { library, paths, section } from '../src/library.ts'
import official from '../data/official.json' with {type:'json'}
import { agencyOptions, compareSearchOrder, matchesRecruitment, recruitmentState, regionEvidence } from '../src/searchFilters.ts'

const all = notices(false)
const find = id => all.find(n=>n.id===id)

test('each curated program, policy, and benefit has one category and distinct purpose tags', () => {
  assert.deepEqual(categories,{support:'지원사업',benefit:'지원제도',policy:'정책 소식',law:'법령·규정'})
  for (const n of all) {
    assert.ok(Object.hasOwn(categories,n.kind))
    const result = describe(n)
    assert.ok(result.purposes.length > 0)
    assert.equal(result.purposes.length,new Set(result.purposes).size)
    assert.ok(result.purposes.every(p=>Object.hasOwn(purposes,p)))
    assert.ok(result.target && result.method && result.keywords.length)
  }
  assert.equal(find('seoul-ir').kind,'support')
  assert.equal(find('startup-policy').kind,'policy')
  assert.equal(find('demo-advice').kind,'benefit')
  assert.equal(find('demo-facility').kind,'benefit')
  assert.deepEqual(Object.fromEntries(['support','benefit','policy'].map(kind=>[
    kind,curatedPublications.filter(n=>n.kind===kind).length,
  ])),{support:12,benefit:12,policy:5})
  assert.equal(find('modoo-round-two').kind,'support')
  assert.equal(find('modoo-year').kind,'policy')
  assert.equal(find('startup-onestop').kind,'benefit')
  assert.equal(find('test-equipment').kind,'benefit')
  assert.ok(describe(find('sinchon-youth-store')).purposes.includes('space'))
  assert.ok(describe(find('standard-patent')).purposes.includes('tech'))
  assert.deepEqual(describe(find('demo-advice')).purposes,['startup','mentoring'])
  assert.deepEqual(describe(find('demo-facility')).purposes,['tech','space'])
  assert.ok(describe(find('seoul-ir')).purposes.includes('global'))
  assert.ok(describe(find('startup-policy')).purposes.includes('funds'))
  assert.deepEqual(describe(notices(true).find(n=>n.id==='demo-ai')),describe(find('demo-ai')))
})

test('category aliases respect category boundaries with or without spaces', () => {
  for (const query of ['정부정책','정부 정책','정 부 정 책']) {
    assert.ok(all.every(n=>searchNotice(n,query)))
    assert.ok(official.every(e=>searchLaw(e,query)))
  }
  for (const query of ['정책지원','정책 지원','정책·지원','정책ㆍ지원']) {
    assert.deepEqual(all.filter(n=>searchNotice(n,query)).map(n=>n.id),
      all.filter(n=>n.kind==='support'||n.kind==='benefit').map(n=>n.id),query)
    assert.ok(official.every(e=>!searchLaw(e,query)))
  }
  for (const query of ['사업지원','사업 지원','사업・지원']) {
    assert.deepEqual(all.filter(n=>searchNotice(n,query)).map(n=>n.id),all.filter(n=>n.kind==='support').map(n=>n.id),query)
    assert.ok(official.every(e=>!searchLaw(e,query)))
  }
  assert.ok(searchNotice(find('demo-advice'),'정책 지원 멘토링'))
  assert.ok(!searchNotice(find('demo-advice'),'사업 지원 멘토링'))
  assert.ok(searchNotice(find('startup-onestop'),'정책 지원 법무'))
  assert.ok(!searchNotice(find('startup-onestop'),'사업 지원 법무'))
  assert.ok(searchNotice(find('expressway-research'),'사업 지원 기술개발'))
  assert.ok(!searchNotice(find('modoo-year'),'정책 지원 모두의창업'))
})

test('search combines words across titles, agencies, curated targets and support methods', () => {
  assert.ok(searchNotice(find('seoul-ir'),'해외 전시'))
  assert.ok(searchNotice(find('seoul-ir'),'4yfn 서울특별시'))
  assert.ok(searchNotice(find('seoul-ir'),'  ４ＹＦＮ  서울  '))
  assert.ok(searchNotice(find('startup-policy'),'창업 지원 융자'))
  assert.ok(searchNotice(find('startup-policy'),'연구개발 중소벤처기업부'))
  assert.ok(searchNotice(find('export-policy'),'소상공인 온라인 판로'))
  assert.ok(searchNotice(find('demo-facility'),'가상 제도 장비 감면'))
  assert.ok(searchNotice(find('demo-advice'),'창업 상담'))
  assert.ok(!searchNotice(find('demo-facility'),'해외 진출 전시'))
  assert.ok(!searchNotice(find('seoul-ir'),'강원 특구'))
  assert.ok(all.every(n=>searchNotice(n,'  ')))
})

test('new official titles and details match purpose-specific searches and source IDs',()=>{
  for (const [id,query] of [
    ['sinchon-youth-store','청년 창업 점포'],
    ['expressway-research','고속도로 보행로봇'],
    ['standard-patent','표준·특허 기고'],
    ['busan-energy-voucher','동백전 공공요금'],
    ['industry-voucher','수출 서비스 기업 분담금'],
    ['finance-plan','정책 자금 이차보전'],
    ['modoo-round-two','모두의 창업 단계별 평가'],
    ['startup-onestop','창업 상담 법무'],
    ['startup-education','온라인 교육 수료증'],
    ['field-clinic','현장클리닉 생산관리'],
    ['technology-escrow','기술자료 임치 영업비밀'],
    ['test-equipment','시험 장비 제품 검증'],
    ['self-employed-insurance','자영업자 고용보험 환급'],
  ]) {
    assert.ok(searchNotice(find(id),query),id)
  }
  for (const n of publications.filter(n=>'bizinfo' in n.source)) {
    assert.deepEqual(all.filter(other=>searchNotice(other,n.source.bizinfo)).map(other=>other.id),[n.id])
  }
  assert.ok(!searchNotice(find('standard-patent'),'동백전'))
  assert.ok(!searchNotice(find('test-equipment'),'현장클리닉'))
})

test('library items retain stable category routes and law edition identifiers',()=>{
  const items=library({revision:0,editions:official},false)
  assert.equal(items.length,all.length+official.length)
  assert.equal(new Set(items.map(item=>item.id)).size,items.length)
  assert.equal(new Set(items.map(item=>item.href)).size,items.length)
  for (const n of publications) {
    const item=items.find(item=>item.id===n.id)
    assert.equal(item.href,`${paths[n.kind]}/${n.id}`)
    assert.equal(section(item.href),n.kind)
    assert.deepEqual(item.n,n)
  }
  for (const edition of official) {
    const {record:r}=edition
    const item=items.find(item=>item.id===`law:${r.kind}:${r.serial}`)
    const type=r.kind==='법령'?'law':'rule'
    assert.equal(item.href,`/laws/${type}-${r.serial}`)
    assert.equal(section(item.href),'law')
    assert.deepEqual(item.edition,edition)
  }
})

test('law discovery searches exact edition fields and curated criteria from local metadata', () => {
  const ai = official.find(e=>e.record.serial==='282791')
  const privacy = official.find(e=>e.record.title==='개인정보 보호법')
  assert.ok(searchLaw(ai,'21311 과학기술정보통신부'))
  assert.ok(searchLaw(ai,'고영향 투명성'))
  assert.ok(searchLaw(ai,ai.record.effective))
  assert.ok(searchLaw(privacy,'개인정보 보호법'))
  assert.ok(searchLaw(privacy,'개인정보보호 유출'))
  assert.ok(searchLaw(privacy,'법제도'))
  assert.ok(searchLaw(privacy,'컴플라이언스'))
  assert.ok(!searchLaw(ai,'창업 지원사업'))
  const metadataOnly = {...ai,pack:null}
  assert.ok(searchLaw(metadataOnly,'인공지능 기본법'))
  assert.ok(!searchLaw(metadataOnly,'고영향 투명성'))
})

test('descriptors are independent copies and fall back to actual fields for unknown notice IDs', () => {
  const n = find('demo-advice')
  const result = describe(n)
  result.keywords.push('외부 시험 키워드')
  result.purposes.length = 0
  assert.ok(describe(n).purposes.length)
  assert.ok(!searchNotice(n,'외부 시험 키워드'))
  const unknown = {...find('demo-make'),id:'synthetic-new'}
  const fallback = describe(unknown)
  assert.deepEqual(fallback.purposes,[])
  assert.deepEqual(fallback.keywords,[])
  assert.equal(fallback.method,unknown.benefit)
  assert.match(fallback.target,/부산.*제조.*중소기업/)
  assert.ok(searchNotice(unknown,'부산 장비'))
})

test('region search distinguishes public text references from explicit eligibility conditions',()=>{
  assert.equal(regionEvidence(find('seoul-ir'),'서울'),'condition')
  assert.equal(regionEvidence(find('gangwon-ir'),'강원'),'mention')
  assert.equal(regionEvidence(find('seoul-ir'),'부산'),'none')
  const synthetic={...find('demo-make'),id:'synthetic-region',title:'경기도 행사와 경상남도 전시 안내',
    agency:'합성 기관',summary:'경기 침체 대응 자료',rules:{region:'부산'},
    guide:{...find('sinchon-youth-store').guide,target:'전시 참가 기업',method:'시험 안내',keywords:['시험'],details:[]}}
  assert.equal(regionEvidence(synthetic,'부산'),'condition')
  assert.equal(regionEvidence(synthetic,'경기'),'mention')
  assert.equal(regionEvidence(synthetic,'경남'),'mention')
  assert.equal(regionEvidence({...synthetic,title:'기업 안내'},'경기'),'none')
})

test('recruitment status uses date boundaries and never treats cancelled or non-program items as open',()=>{
  const today='2026-12-26'
  const active={...find('seoul-ir'),start:'2026-12-26',end:'2027-01-02'}
  assert.equal(recruitmentState(active,today),'open')
  assert.ok(matchesRecruitment(active,'soon',today))
  assert.ok(matchesRecruitment({...active,end:today},'soon',today))
  assert.ok(!matchesRecruitment({...active,end:'2027-01-03'},'soon',today))
  assert.ok(matchesRecruitment({...active,start:'2026-12-27'},'upcoming',today))
  assert.ok(!matchesRecruitment({...active,start:'2026-12-27'},'soon',today))
  assert.ok(matchesRecruitment({...active,status:'cancelled'},'cancelled',today))
  assert.ok(matchesRecruitment({...active,status:'cancelled'},'past',today))
  assert.ok(!matchesRecruitment({...active,status:'cancelled'},'open',today))
  assert.ok(matchesRecruitment({...active,start:'2026-12-20',end:'2026-12-25'},'past',today))
  assert.ok(matchesRecruitment({...active,end:undefined},'undated',today))
  assert.ok(!matchesRecruitment(find('demo-advice'),'open',today))
  assert.ok(matchesRecruitment(find('demo-advice'),'all',today))
})

test('search sorting is deterministic and lists known active deadlines before closed or non-program items',()=>{
  const today='2026-12-26'
  const notice=(id,title,end,status)=>({
    id,kind:'support',agency:'합성 기관',title,href:'/support/'+id,
    n:{...find('seoul-ir'),id,title,published:'2026-12-25',start:'2026-12-20',end,status},
  })
  const near=notice('near','가 사업','2026-12-29','active')
  const far=notice('far','나 사업','2027-01-08','active')
  const cancelled=notice('cancelled','다 사업','2026-12-27','cancelled')
  const regulation={id:'law:법령:1',title:'마 법령',kind:'law',agency:'다른 기관',
    href:'/laws/law-1',edition:official[0]}
  const items=[far,cancelled,regulation,near]
  assert.deepEqual(items.toSorted((a,b)=>compareSearchOrder(a,b,'deadline',today)).map(item=>item.id),
    [near.id,far.id,cancelled.id,regulation.id])
  assert.deepEqual(items.toSorted((a,b)=>compareSearchOrder(a,b,'title',today)).map(item=>item.id),
    [near.id,far.id,cancelled.id,regulation.id])
  const fresher={...far,n:{...far.n,published:'2026-12-26'}}
  assert.equal([near,fresher].sort((a,b)=>compareSearchOrder(a,b,'recent',today))[0].id,far.id)
  assert.deepEqual(Object.keys(agencyOptions(items)).sort(),['all','다른 기관','합성 기관'].sort())
})
