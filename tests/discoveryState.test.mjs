import test from 'node:test'
import assert from 'node:assert/strict'
import { changeCollectionFilter, discoveryField, initialCollectionFilters, restoreCollectionFilters, withDiscoveryField } from '../src/useDiscoveryState.ts'
import { sourceFromSearch } from '../src/searchFilters.ts'

test('history fields are scoped to the current path and coexist with other state',()=>{
  const first=withDiscoveryField({unrelated:{step:2}},'/support/','filters',{term:'창업'})
  const second=withDiscoveryField(first,'/support/','compare-selection',['seoul-ir:1'])
  assert.deepEqual(second.unrelated,{step:2})
  assert.deepEqual(discoveryField(second,'/support/','filters'),{term:'창업'})
  assert.deepEqual(discoveryField(second,'/support/','compare-selection'),['seoul-ir:1'])
  assert.equal(discoveryField(second,'/benefits/','filters'),undefined)
  assert.equal(discoveryField(first,'/support/','compare-selection'),undefined)
  assert.equal(withDiscoveryField(second,'/support/','filters',{term:'창업'}),second)
  const third=withDiscoveryField(second,'/benefits/','filters',{term:'멘토링'})
  assert.deepEqual(third.unrelated,{step:2})
  assert.equal(discoveryField(third,'/support/','filters'),undefined)
  assert.equal(discoveryField(third,'/benefits/','compare-selection'),undefined)
})

test('applied filters restore from the saved history entry',()=>{
  const original={...initialCollectionFilters('support'),term:'해외 전시',purpose:'global',sub:'open',compatible:true,samples:true}
  const history=withDiscoveryField(null,'/support/','filters',original)
  assert.deepEqual(restoreCollectionFilters(discoveryField(history,'/support/','filters'),'support'),original)
  const home={...initialCollectionFilters('home'),term:'창업',purpose:'startup',kind:'benefit',showAll:true}
  assert.deepEqual(restoreCollectionFilters(home,'home'),home)
  assert.equal(initialCollectionFilters('home').showAll,false)
})

test('obsolete or malformed filters cannot invalidate a collection route',()=>{
  const invalid={term:' '.repeat(10)+'가'.repeat(100),purpose:'constructor',samples:'yes',kind:'law',showAll:false,sub:'future',compatible:1}
  const filters=restoreCollectionFilters(invalid,'support')
  assert.deepEqual(filters,{...initialCollectionFilters('support'),term:'가'.repeat(80)})
  assert.equal(restoreCollectionFilters({sub:'packed'},'law').sub,'packed')
  assert.equal(restoreCollectionFilters({compatible:true},'law').compatible,false)
  assert.deepEqual(restoreCollectionFilters(null,'benefit'),initialCollectionFilters('benefit'))
  assert.equal(discoveryField({'kguard.discovery.v1':{path:'/support/',fields:null}},'/support/','filters'),undefined)
  const existing=['other','entry']
  assert.equal(withDiscoveryField(existing,'/support/','filters',{}),existing)
})

test('advanced search fields restore within the same history and membership scope',()=>{
  const state={...initialCollectionFilters('search'),kind:'support',sub:'soon',
    region:'서울',regionMode:'condition',agency:'합성 기관',order:'deadline',compatible:true,source:'bizinfo'}
  const entry=withDiscoveryField(null,'/search/@synthetic-member-scope','filters',state)
  assert.deepEqual(restoreCollectionFilters(discoveryField(entry,'/search/@synthetic-member-scope','filters'),'search'),state)
  const defaults=initialCollectionFilters('search')
  assert.deepEqual(restoreCollectionFilters(discoveryField(entry,'/search/','filters'),'search'),defaults)
  const old={term:'지원',kind:'all',showAll:true}
  assert.deepEqual(restoreCollectionFilters(old,'home'),{...initialCollectionFilters('home'),term:'지원',showAll:true})
  assert.deepEqual(restoreCollectionFilters({region:'unknown',regionMode:'constructor',agency:'\n',order:'constructor'},'search'),defaults)
  const law=changeCollectionFilter(state,'search','kind','law')
  assert.equal(law.region,'all')
  assert.equal(law.regionMode,'mention')
  assert.equal(law.sub,'all')
  assert.equal(law.agency,'all')
  assert.equal(law.source,'bizinfo')
  assert.equal(law.compatible,false)
  assert.equal(law.order,'deadline')
  assert.equal(changeCollectionFilter(law,'search','sub','packed').sub,'packed')
  assert.equal(changeCollectionFilter(state,'search','kind','benefit').sub,'all')
})

test('only one known public source can scope integrated search and reset clears it',()=>{
  const initial=initialCollectionFilters('search')
  assert.equal(initial.source,'all')
  for(const source of ['bizinfo','kstartup','gov','mss','law']){
    assert.equal(sourceFromSearch('?source='+source),source)
    const selected=changeCollectionFilter(initial,'search','source',source)
    assert.equal(selected.source,source)
    assert.equal(changeCollectionFilter(selected,'search','term','합성 검색').source,source)
    assert.deepEqual(changeCollectionFilter(selected,'search','source','all'),initial)
    for(const page of ['home','saved','law','benefit','support','policy']){
      assert.equal(restoreCollectionFilters(selected,page).source,'all')
    }
  }
  for(const query of ['','?source=','?source=all','?source=constructor','?source=__proto__','?source=Gov',
    '?source=gov&source=law','?source=law&source=law','?source=gov%20','?source[]=bizinfo']){
    assert.equal(sourceFromSearch(query),'all')
  }
  for(const source of [undefined,{},['law'],'constructor','unknown']){
    assert.deepEqual(restoreCollectionFilters({source},'search'),initial)
  }
})
