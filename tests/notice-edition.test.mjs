import assert from 'node:assert/strict'
import test from 'node:test'
import { archivedNoticeActivity } from '../src/agenda.ts'
import { canonicalNoticeFamily, earlierNoticeEditions, noticeEditionChain, sameEarlierNoticeEdition, validPublicNoticeEdition } from '../src/notices.ts'
import { webPlanChoices } from '../src/plans/webStore.ts'
import { requestedWorkVersion, resolveNoticeWorkAddress } from '../src/workLinks.ts'

const sourceId='PBLN_000000000000001'
const path='/sii/siia/selectSIIA200Detail.do?pblancId='+sourceId
const source={bizinfo:sourceId,checked:'2026-12-27'}
const current={id:'synthetic-edition',kind:'support',title:'합성 시험',agency:'가상 기관',summary:'합성 안내',benefit:'가상 지원',
  rules:{},checklist:['가상 확인 항목'],status:'active',source,version:4,published:'2026-12-25'}
const older={...current,version:2,published:'2026-12-20'}
const first={...older,version:1,published:'2026-12-19'}
const desk={company:'early',saved:[],steps:[],applications:{}}
const item=n=>({id:n.id,kind:n.kind,title:n.title,agency:n.agency,href:'/support/'+n.id+'/',n})

test('public notice family accepts the equivalent Bizinfo forms and identifies other exact public sources by address',()=>{
  for(const host of ['bizinfo.go.kr','www.bizinfo.go.kr']){
    const raw={...older,source:{url:'https://'+host+path,label:'기업마당',checked:'2026-12-28'}}
    assert.equal(canonicalNoticeFamily(raw),canonicalNoticeFamily(current))
    assert.equal(sameEarlierNoticeEdition(current,raw),true)
  }
  const raw={url:'https://www.mss.go.kr/example?k=1',label:'공공 안내',checked:'2026-12-27'}
  const alternate={...current,source:raw}
  assert.equal(sameEarlierNoticeEdition(alternate,{...older,source:{...raw}}),true)
  assert.equal(sameEarlierNoticeEdition(alternate,{...older,source:{...raw,url:'https://www.mss.go.kr/example?k=2'}}),false)
  for(const value of [{...source,bizinfo:'PBLN_1'},
    {...raw,url:'https://www.mss.go.kr/example?token=x'}, {...raw,url:'http://www.mss.go.kr/example?k=1'}])
    assert.equal(canonicalNoticeFamily({...older,source:value}),undefined)
})

test('only independently dated editions sharing the public family, id and kind may be connected',()=>{
  assert.ok(validPublicNoticeEdition(current))
  assert.ok(sameEarlierNoticeEdition(current,older))
  assert.ok(sameEarlierNoticeEdition(current,{...older,source:{...source,checked:'2026-12-28'}}))
  assert.ok(sameEarlierNoticeEdition(current,{...older,source:{...source,checked:'2026-12-27T15:00:00Z'}}))
  for(const patch of [{id:'another'}, {kind:'benefit'}, {version:4}, {version:0}, {version:1.1},
    {source:{...source,bizinfo:'PBLN_000000000000002'}}, {published:'2026-12-26'},
    {published:'2026-02-30'}, {published:''}, {source:{...source,checked:'2026-12-19'}},
    {source:{...source,checked:'invalid'}}]){
    assert.equal(sameEarlierNoticeEdition(current,{...older,...patch}),false)
  }
  assert.equal(sameEarlierNoticeEdition({...current,published:'2026-12-28'},older),false)
})

test('undated publication metadata is limited to benefits and does not hide dated reversals',()=>{
  const benefit={...current,kind:'benefit',published:''}
  const olderBenefit={...older,kind:'benefit',published:''}
  assert.equal(validPublicNoticeEdition(benefit),true)
  assert.equal(sameEarlierNoticeEdition(benefit,olderBenefit),true)
  assert.equal(validPublicNoticeEdition({...current,kind:'policy',published:''}),false)
  assert.equal(validPublicNoticeEdition({...current,published:''}),false)

  const newest={...benefit,published:'2026-12-25',version:4}
  const middle={...benefit,version:3,previous:olderBenefit}
  const reversed={...olderBenefit,version:2,published:'2026-12-27'}
  assert.throws(()=>noticeEditionChain({...newest,previous:{...middle,previous:reversed}}),/게시일 순서/)
  const index=new Map([[newest.id,[newest,middle,reversed]]])
  assert.deepEqual(earlierNoticeEditions(newest,index),[])
})

test('the indexed archive excludes conflicting versions and publication reversal without substituting another edition',()=>{
  const index=entries=>new Map([[current.id,entries]])
  assert.deepEqual(earlierNoticeEditions(current,index([first,current,older])).map(n=>n.version),[2,1])
  assert.deepEqual(earlierNoticeEditions(current,index([first,{...first,title:'충돌'},older,current])).map(n=>n.version),[2])
  assert.deepEqual(earlierNoticeEditions(current,index([current,older,{...first,published:'2026-12-21'}])),[])
  assert.deepEqual(earlierNoticeEditions({...current,previous:{...older,id:'another'}},new Map()),[])
  assert.deepEqual(earlierNoticeEditions({...current,previous:{...older,id:'another'}},index([current,older])),[])
})

test('an explicit known old edition opens even without records and mixed-family archived records are excluded from agenda and plans',()=>{
  const revised={...current,previous:older}
  const oldKey='early:'+older.id+':'+older.version
  const state={...desk,applications:{[oldKey]:{stage:'applied',next:'2027-01-05'}}}
  assert.equal(archivedNoticeActivity(revised,desk).length,0)
  assert.equal(archivedNoticeActivity(revised,desk,undefined,2)[0].notice.version,2)
  assert.equal(archivedNoticeActivity({...revised,status:undefined},desk,undefined,2)[0].notice.version,2)
  assert.equal(archivedNoticeActivity(revised,state)[0].app.stage,'applied')
  assert.equal(archivedNoticeActivity(revised,desk,undefined,3).length,0)
  assert.deepEqual(webPlanChoices([item(revised)]).map(({notice,historical})=>[notice.version,historical]),[[4,false],[2,true]])
  const wrong={...revised,previous:{...older,source:{...source,bizinfo:'PBLN_000000000000002'}}}
  assert.equal(archivedNoticeActivity(wrong,state).length,0)
  assert.equal(archivedNoticeActivity(wrong,state,undefined,2).length,0)
  assert.deepEqual(webPlanChoices([item(wrong)]).map(({notice})=>notice.version),[4])
})

test('agenda keeps personal records on registered undated benefit editions and rejects a broken chain',()=>{
  const first={...older,kind:'benefit',version:1,published:''}
  const middle={...older,kind:'benefit',version:2,published:'',previous:first}
  const latest={...current,kind:'benefit',version:3,published:'',previous:middle}
  const key='early:'+first.id+':'+first.version
  const state={...desk,applications:{[key]:{stage:'watch',next:'2027-01-05'}}}
  assert.deepEqual(archivedNoticeActivity(latest,state).map(({notice})=>notice.version),[1])
  const reversed={...first,published:'2026-12-27'}
  const broken={...latest,published:'2026-12-25',previous:{...middle,previous:reversed}}
  assert.deepEqual(archivedNoticeActivity(broken,state),[])
})

test('work addresses require exact version fields to enable current focus or registered history',()=>{
  const resolve=search=>resolveNoticeWorkAddress(search,4,[2,1])
  assert.equal(resolve('').mode,'standard')
  assert.equal(resolve('?ref=public').mode,'standard')
  assert.deepEqual(resolve('?work=1'),{mode:'current',exactCurrent:false,invalidFocus:false})
  assert.deepEqual(resolve('?work=1&version=4&focus=stage'),{mode:'current',version:4,exactCurrent:true,focus:'stage',invalidFocus:false})
  assert.equal(requestedWorkVersion('?work=1&version=2'),2)
  assert.equal(resolve('?work=1&version=2&focus=stage').mode,'archived')
  assert.equal(resolve('?work=1&version=2&focus=stage').focus,undefined)
  for(const query of ['?work=1&version=3','?work=1&version=9999'])assert.equal(resolve(query).mode,'invalid')
  for(const query of ['?work=1&version=04','?work=1&version=','?work=1&version=0','?work=1&version=10000',
    '?work=1&version=4&version=2','?work=1&work=1&version=4','?version=4','?work=0&version=4',
    '?focus=stage','?work=1&focus=stage']){
    assert.equal(requestedWorkVersion(query),undefined)
    assert.equal(resolve(query).mode,'invalid')
    assert.equal(resolve(query).exactCurrent,false)
  }
  for(const query of ['?work=1&version=4&focus=','?work=1&version=4&focus=stage&focus=next','?work=1&version=4&focus=unknown']){
    assert.equal(resolve(query).exactCurrent,true)
    assert.equal(resolve(query).invalidFocus,true)
    assert.equal(resolve(query).focus,undefined)
  }
})
