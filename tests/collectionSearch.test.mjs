import test from 'node:test'
import assert from 'node:assert/strict'
import { searchNotice, searchPublicNotice } from '../src/discovery.ts'
import { emptyCollection, evaluateCollection, searchCoverage, searchRelaxations } from '../src/collectionSearch.ts'
import { initialCollectionFilters, changeCollectionFilter } from '../src/useDiscoveryState.ts'
import { curatedPublications } from '../src/curated-notices.ts'
import { presets } from '../src/company.ts'
import { library } from '../src/library.ts'
import { sortMixedResults } from '../src/searchFilters.ts'
import editions from '../data/official.json' with {type:'json'}

const today='2026-12-27'
const byId=id=>curatedPublications.find(n=>n.id===id)

test('everyday compounds retain both words and only explicit synonyms expand textual evidence',()=>{
  assert.ok(searchPublicNotice(byId('sinchon-youth-store'),'청년창업'))
  assert.ok(searchPublicNotice(byId('startup-education'),'예비창업교육'))
  assert.ok(searchPublicNotice(byId('startup-education'),'온라인교육'))
  assert.ok(searchPublicNotice(byId('finance-plan'),'대출'))
  assert.ok(searchPublicNotice(byId('finance-plan'),'창업자금'))
  const match=query=>curatedPublications.filter(n=>searchPublicNotice(n,query)).map(n=>n.id)
  assert.deepEqual(match('창업자금'),match('창업 자금'))
  assert.deepEqual(match('청년창업'),match('청년 창업'))
  assert.deepEqual(match('주거지원'),['housing-benefit'])
  assert.deepEqual(match('교육비'),['school-expense'])
  assert.deepEqual(match('장학금'),['student-work-scholarship'])
  for(const query of ['월세','청년월세','생활비지원','청년교육비','학자금지원']) {
    assert.deepEqual(match(query),[],query)
  }
  assert.ok(searchNotice(byId('gangwon-ir'),'자금'))
  assert.equal(searchPublicNotice(byId('gangwon-ir'),'자금'),false)
  assert.equal(searchPublicNotice(byId('test-equipment'),'월세'),false)
})

let serial=0
function item(id,{kind='support',agency='합성 기관 A',title='합성 교육 지원 '+id,rules={},purposes=['mentoring'],source=true,...patch}={}) {
  const n={
    id,kind,title,agency,summary:'합성 시험 안내',benefit:'합성 교육 프로그램',
    source:source===true?{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:today}:source||undefined,
    guide:{target:'대상 확인',method:'합성 교육',keywords:[],purposes,details:[]},
    version:1,published:'2026-12-21',start:'2026-12-21',end:'2027-01-04',checklist:['확인'],rules,...patch,
  }
  const path=kind==='benefit'?'/benefits/':'/support/'
  return {id,kind,title,agency,n,href:path+id+'/'}
}
const context=(items,page='search',records)=>({items,records,page,profile:presets.early,services:[],today})
const filters=patch=>({...initialCollectionFilters('search'),...patch})

test('source selection uses public references, independently of agency names and display labels',()=>{
  const site=host=>({url:'https://www.'+host+'/synthetic',label:'기업마당',checked:today})
  const record={kind:'법령',serial:'999991',title:'합성 법령',agency:'기업마당',law_id:'000999',number:'1',change:'제정',
    url:'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=999991',published:'2026-12-01',effective:'2026-12-07',checked_at:today+'T00:00:00Z'}
  const law={id:'law:법령:999991',title:record.title,agency:record.agency,href:'/laws/law-999991/',kind:'law',
    edition:{origin:'reference',record,pack:{topic:'privacy',summary:'합성 해설',criteria:[]}}}
  const rows={
    bizinfo:item('a',{agency:'정부24'}),kstartup:item('b',{source:site('k-startup.go.kr')}),
    gov:item('c',{kind:'benefit',source:site('gov.kr')}),mss:item('d',{kind:'policy',source:site('mss.go.kr')}),law,
  }
  const ctx=context([...Object.values(rows),item('demo',{source:false}),item('unknown',{source:site('synthetic.invalid')})])
  for(const [source,expected] of Object.entries(rows)){
    const {visible,agencies}=evaluateCollection(ctx,filters({source,term:'합성',samples:true}))
    assert.deepEqual(visible.map(row=>row.id),[expected.id])
    assert.deepEqual(Object.keys(agencies),['all',expected.agency])
  }
})

test('empty search can relax the source alone while retaining agency, dates, region and search text',()=>{
  const selected=filters({source:'gov',agency:'합성 기관 A',term:'교육',kind:'support',sourceStatus:'fresh',
    sub:'open',region:'서울',regionMode:'condition',order:'deadline'})
  const rules={region:'서울'}
  const ctx=context([
    item('a',{rules}),item('b',{rules,agency:'합성 기관 B'}),item('other-region'),
    item('c',{rules,agency:'합성 기관 B',source:{url:'https://www.gov.kr/synthetic',label:'합성',checked:today}}),
  ])
  const {visible,agencies}=evaluateCollection(ctx,selected)
  assert.equal(visible.length,0)
  assert.match(agencies[selected.agency],/현재 자료 없음/)
  const {coverage,choices}=emptyCollection(ctx,selected)
  assert.equal(coverage.matched,4)
  assert.deepEqual(choices.map(({field,count})=>[field,count]),[['agency',1],['source',1]])
  for(const {field,value,count} of choices){
    const next=changeCollectionFilter(selected,'search',field,value)
    assert.deepEqual(next,{...selected,[field]:'all'})
    assert.equal(evaluateCollection(ctx,next).visible.length,count)
  }
  assert.deepEqual(searchRelaxations(ctx,{...selected,term:'합성미수록어'}),[])
})

test('broad search surfaces all four groups on the first page without moving stale or cancelled records ahead',()=>{
  const official=library({revision:1,editions},false).filter(entry=>entry.kind==='law'||entry.n.source)
  const stale=item('stale',{published:'2026-08-12'})
  stale.n.source.checked='2026-08-13'
  const inputs=[
    item('withdrawn',{status:'cancelled'}),item('demo',{source:false}),stale,
    ...Array.from({length:90},(_,i)=>item('filler-'+i)),...official,
  ]
  const ids=inputs.map(entry=>entry.id)
  const mixed=sortMixedResults(inputs,today,'정부 정책')
  assert.deepEqual(mixed.slice(0,4).map(entry=>entry.kind),['support','benefit','policy','law'])
  assert.deepEqual(mixed.map(entry=>entry.id).sort(),[...ids].sort())
  assert.deepEqual(inputs.map(entry=>entry.id),ids)
  assert.deepEqual(sortMixedResults(inputs,today,'정부 정책'),mixed)
  const place=id=>mixed.findIndex(entry=>entry.id===id)
  assert.ok(place('stale')>place('filler-89'))
  assert.ok(place('withdrawn')>place('stale'))
  assert.equal(mixed.at(-1).id,'demo')
  assert.equal(sortMixedResults(inputs,today,'주거급여')[0].id,'housing-benefit')
  assert.deepEqual(sortMixedResults([],today,''),[])
})

test('each offered relaxation changes one logical condition and counts actual visible records',()=>{
  const a=item('a',{rules:{region:'서울'}})
  const b=item('b',{agency:'합성 기관 B',rules:{region:'부산'}})
  const c=item('c',{agency:'합성 기관 B',rules:{region:'부산'},title:'다른 내용',benefit:'다른 안내',
    summary:'다른 요약',guide:{target:'대상 확인',method:'다른 프로그램',purposes:['tech'],keywords:[],details:[]}})
  const ctx=context([a,b,c])
  const selected=filters({term:'교육',kind:'support',agency:a.agency,region:'부산',regionMode:'condition'})
  assert.equal(evaluateCollection(ctx,selected).visible.length,0)
  const suggestions=searchRelaxations(ctx,selected)
  assert.deepEqual(suggestions.map(({field,count})=>[field,count]),[['region',1],['agency',1]])
  for(const choice of suggestions) {
    const changed=changeCollectionFilter(selected,'search',choice.field,choice.value)
    assert.equal(changed.term,'교육')
    assert.equal(evaluateCollection(ctx,changed).visible.length,choice.count)
  }
  const stillBlocked=filters({term:'교육',kind:'support',purpose:'global',agency:a.agency,region:'부산',regionMode:'condition'})
  assert.deepEqual(searchRelaxations(ctx,stillBlocked),[])
})

test('regional mention expansion does not claim a verified regional requirement',()=>{
  const mentioned=item('mentioned',{title:'부산 합성 교육'})
  const ctx=context([mentioned])
  const selected=filters({term:'교육',region:'부산',regionMode:'condition'})
  const options=searchRelaxations(ctx,selected)
  assert.deepEqual(options.map(({field,count})=>[field,count]),[['regionMode',1],['region',1]])
  const sameRegion=changeCollectionFilter(selected,'search','regionMode','mention')
  assert.equal(sameRegion.region,'부산')
  assert.deepEqual(evaluateCollection(ctx,sameRegion).visible.map(i=>i.id),['mentioned'])
})

test('an unavailable agency remains visible and continues participating in selection counts',()=>{
  const ctx=context([item('visible')])
  const selected=filters({agency:'합성 이전 기관'})
  const {visible,agencies}=evaluateCollection(ctx,selected)
  assert.equal(visible.length,0)
  assert.equal(agencies['합성 이전 기관'],'합성 이전 기관 (현재 자료 없음)')
  assert.deepEqual(searchRelaxations(ctx,selected).map(({field,count})=>[field,count]),[['agency',1]])
})

test('type relaxation is offered only when the route and independent filters allow it',()=>{
  const benefit=item('benefit',{kind:'benefit'})
  const mixed=context([benefit])
  const selected=filters({term:'교육',kind:'support'})
  assert.deepEqual(searchRelaxations(mixed,selected).map(({field,count})=>[field,count]),[['kind',1]])
  const pinned=context([benefit],'support')
  assert.deepEqual(searchRelaxations(pinned,selected),[])
  assert.deepEqual(searchRelaxations(mixed,{...selected,compatible:true}),[])
  assert.deepEqual(searchRelaxations(mixed,{...selected,sub:'open'}),[])
  assert.deepEqual(searchRelaxations(mixed,{...selected,agency:'합성 기관 A'}),[])
})

test('public coverage counts actual matching available materials and avoids unrelated sample substitutions',()=>{
  const demo=item('sample',{source:false,title:'청년 월세 합성 예시'})
  const publicPolicy=item('other',{title:'청년 창업 합성 안내',purposes:['startup','space']})
  const ctx=context([demo,publicPolicy])
  assert.equal(searchCoverage(ctx,'청년월세').total,1)
  assert.equal(searchCoverage(ctx,'청년월세').matched,0)
  assert.deepEqual(searchRelaxations(ctx,filters({term:'청년월세'})),[])
  const curatedIds=new Set(curatedPublications.map(n=>n.id))
  const publicItems=library({revision:1,editions},false).filter(item=>item.kind==='law'||curatedIds.has(item.id))
  const catalog=context(publicItems)
  const youth=searchCoverage(catalog,'청년창업')
  assert.ok(youth.matched>=1)
  assert.equal(youth.types.reduce((sum,r)=>sum+r.count,0),youth.matched)
  assert.equal(searchCoverage(catalog,'월세').matched,0)
  const saved=context(publicItems,'saved',new Map())
  assert.equal(searchCoverage(saved,'청년창업').total,0)
})
