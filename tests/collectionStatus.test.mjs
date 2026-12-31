import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateCollection, searchRelaxations } from '../src/collectionSearch.ts'
import { initialCollectionFilters, restoreCollectionFilters, changeCollectionFilter, withDiscoveryField, discoveryField } from '../src/useDiscoveryState.ts'
import { compareSearchOrder, searchOrderOptions, sortBenefitResults, sortPolicyResults, sortSearchResults } from '../src/searchFilters.ts'
import { presets } from '../src/company.ts'
import editions from '../data/official.json' with {type:'json'}

const today='2026-12-27'
let serial=0
function notice(id,kind,patch={}) {
  const n={id,kind,title:'합성 '+id,agency:'합성 기관',summary:'합성 안내',benefit:'합성 지원',status:'active',version:1,
    published:'2026-12-20',source:{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:today},
    rules:{},checklist:['확인'],...patch}
  return {id,kind,title:n.title,agency:n.agency,href:'/'+(kind==='benefit'?'benefits':kind==='policy'?'policy':'support')+'/'+id+'/',n}
}
const stale={published:'2026-11-20',source:{bizinfo:'PBLN_999999999999001',checked:'2026-11-26'}}
const unverified={source:{bizinfo:'PBLN_999999999999002',checked:'2026-12-28'}}

const near=notice('near','benefit',{title:'합성 하하',start:'2026-12-20',end:'2026-12-29'})
const far=notice('far','benefit',{title:'합성 가나다',start:'2026-12-20',end:'2027-02-01'})
const standing=notice('standing','benefit',{period:'이용기관에 확인'})
const upcoming=notice('upcoming','benefit',{start:'2027-01-01',end:'2027-02-01'})
const closed=notice('closed','benefit',{start:'2026-12-20',end:'2026-12-26'})
const withdrawn=notice('withdrawn','benefit',{status:'cancelled',version:2})
const staleBenefit=notice('stale-benefit','benefit',{...stale,start:'2026-12-20',end:'2027-01-01'})
const badBenefit=notice('bad-benefit','benefit',{...unverified,start:'2026-12-20',end:'2027-01-01'})
const sample=notice('sample','benefit',{source:undefined})
const benefits=[near,far,standing,upcoming,closed,withdrawn,staleBenefit,badBenefit,sample]
const policy=notice('policy','policy')
const changed=notice('changed','policy',{version:2,published:'2026-12-24'})
const oldPolicy=notice('old-policy','policy',{...stale,version:3})
const withdrawnPolicy=notice('withdrawn-policy','policy',{status:'cancelled',version:2,published:today})
const policies=[policy,changed,oldPolicy,withdrawnPolicy]

function context(items,page,records) {return {items,page,records,profile:presets.early,services:[],today}}
function filters(page,patch={}) {return {...initialCollectionFilters(page),...patch}}
const ids=items=>items.map(item=>item.id)

test('benefit dates distinguish dated availability, standing guidance, upcoming, ended and withdrawn notices',()=>{
  const scope=context(benefits,'benefit')
  const visible=patch=>ids(evaluateCollection(scope,filters('benefit',patch)).visible)
  assert.deepEqual(visible({sub:'available'}),['near','far'])
  assert.deepEqual(visible({sub:'standing'}),['standing'])
  assert.deepEqual(visible({sub:'upcoming'}),['upcoming'])
  assert.deepEqual(visible({sub:'past'}),['closed'])
  assert.deepEqual(visible({sub:'cancelled'}),['withdrawn'])
  assert.deepEqual(visible({sourceStatus:'stale'}),['stale-benefit'])
  assert.deepEqual(visible({sourceStatus:'unverified',samples:true}),['bad-benefit'])
  assert.deepEqual(visible({sourceStatus:'fresh'}),['near','far','standing','upcoming','closed','withdrawn'])
  assert.deepEqual(visible({sub:'available',sourceStatus:'stale'}),[])
  const choices=searchRelaxations(scope,filters('benefit',{sub:'available',sourceStatus:'stale'}))
  assert.equal(choices.find(choice=>choice.field==='sub')?.count,1)
  assert.equal(choices.find(choice=>choice.field==='sourceStatus')?.count,2)
})

test('policy guidance state and source confirmation can be refined independently',()=>{
  const scope=context(policies,'policy')
  const visible=patch=>ids(evaluateCollection(scope,filters('policy',patch)).visible)
  assert.deepEqual(visible({sub:'registered'}),['policy','changed','old-policy'])
  assert.deepEqual(visible({sub:'changed'}),['changed','old-policy'])
  assert.deepEqual(visible({sub:'cancelled'}),['withdrawn-policy'])
  assert.deepEqual(visible({sub:'changed',sourceStatus:'stale'}),['old-policy'])
  assert.deepEqual(visible({sub:'changed',sourceStatus:'fresh'}),['changed'])
  assert.deepEqual(ids(sortPolicyResults(policies,today)),['changed','policy','old-policy','withdrawn-policy'])
})

function law(serial,patch) {
  const edition={...editions[0],record:{...editions[0].record,serial,law_id:'0009999',title:'합성 법령',
    url:'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq='+serial,checked_at:'2026-12-27T03:00:00Z',...patch}}
  return {id:'law:법령:'+serial,kind:'law',title:edition.record.title,agency:edition.record.agency,href:'/laws/law-'+serial+'/',edition}
}
const oldLaw=law('999991',{published:'2026-11-01',effective:'2026-11-02',checked_at:'2026-11-20T03:00:00Z'})
const newLaw=law('999992',{published:'2026-12-20',effective:'2026-12-22',title:'합성 법령 변경 명칭',law_id:'9999'})
const futureLaw=law('999993',{published:'2026-12-26',effective:'2027-01-01'})
const lawItems=[newLaw,oldLaw,futureLaw]

test('law statuses use the registered family even when only a historical edition is saved',()=>{
  const scope=context(lawItems,'law')
  assert.deepEqual(ids(evaluateCollection(scope,filters('law',{sub:'registered'})).visible),[newLaw.id])
  assert.deepEqual(ids(evaluateCollection(scope,filters('law',{sub:'future'})).visible),[futureLaw.id])
  assert.deepEqual(ids(evaluateCollection(scope,filters('law',{sub:'historical',sourceStatus:'stale'})).visible),[oldLaw.id])
  const saved=context(lawItems,'saved',new Set([oldLaw]))
  assert.deepEqual(ids(evaluateCollection(saved,filters('saved',{kind:'law',sub:'historical'})).visible),[oldLaw.id])
})

test('source filter and status restore within their collection and remain independent when the type is changed',()=>{
  const state=filters('search',{kind:'benefit',sub:'available',sourceStatus:'fresh',region:'서울',order:'deadline'})
  const restored=restoreCollectionFilters(discoveryField(withDiscoveryField(null,'/search/','filters',state),'/search/','filters'),'search')
  assert.deepEqual(restored,state)
  const policy=changeCollectionFilter(restored,'search','kind','policy')
  assert.equal(policy.sub,'all')
  assert.equal(policy.sourceStatus,'fresh')
  assert.equal(policy.region,'서울')
  assert.equal(policy.order,'deadline')
  assert.equal(restoreCollectionFilters({kind:'support',sub:'review'},'search').sub,'review')
  assert.equal(restoreCollectionFilters({sourceStatus:'constructor'},'search').sourceStatus,'all')
})

test('the displayed date sort follows the kind and keeps unknown dates after known dates',()=>{
  assert.equal(searchOrderOptions('benefit').deadline,'이용 종료 가까운 순')
  const all=[far,standing,closed,near,staleBenefit]
  assert.deepEqual(ids(sortSearchResults(all,'deadline',today,'benefit').slice(0,2)),['near','far'])
  assert.deepEqual(sortSearchResults(all,'deadline',today,'benefit'),all.toSorted((a,b)=>compareSearchOrder(a,b,'deadline',today,'benefit')))
  assert.deepEqual(ids(sortSearchResults(lawItems,'deadline',today,'law')),[oldLaw.id,newLaw.id,futureLaw.id])
  assert.deepEqual(ids(sortSearchResults(policies,'deadline',today,'policy')),['old-policy','policy','changed','withdrawn-policy'])
  assert.ok(sortBenefitResults(benefits,today).findIndex(item=>item.id==='stale-benefit')>sortBenefitResults(benefits,today).findIndex(item=>item.id==='near'))
})
