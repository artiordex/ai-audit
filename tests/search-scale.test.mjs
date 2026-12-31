import assert from 'node:assert/strict'
import test from 'node:test'
import { pageWindow, resultPageSize } from '../src/resultPage.ts'
import { compareSearchOrder, recruitmentFilterState, sortSearchResults, sortSupportResults } from '../src/searchFilters.ts'
import { comparisonKeys, compareItems, retainedKeys, retainedSelection } from '../src/compare.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { buildAgenda, noticeActivity, noticeActivityIndex } from '../src/agenda.ts'
import { savedProgress } from '../src/progress.ts'

const today='2026-12-27'
function item(index,patch={}) {
  const id='kp-'+String(index).padStart(15,'0').replace(/\d/g,value=>String.fromCharCode(97+Number(value)))
  const n={id,kind:'support',title:'합성 검증 '+index,agency:'가상 기관 '+(index%12),summary:'합성 시험 안내',
    benefit:'합성 안내',published:'2026-12-20',source:{bizinfo:'PBLN_'+String(index).padStart(15,'0'),checked:index%7?'2026-12-25':'2026-10-10'},
    version:1,status:index%13?'active':'cancelled',start:'2026-12-20',end:index%3?'2027-01-08':'2026-12-26',checklist:['확인'],rules:{},...patch}
  return {id,kind:n.kind,title:n.title,agency:n.agency,href:'/support/'+id+'/',n}
}
const records=Array.from({length:241},(_,index)=>item(index+1))

test('bounded result pages retain every unique item and clamp a restored page after results shrink',()=>{
  const views=[]
  for(let page=1;page<=pageWindow(1,records.length).pages;page++){
    const {start,end}=pageWindow(page,records.length)
    assert.ok(end-start<=resultPageSize)
    views.push(...records.slice(start,end))
  }
  assert.deepEqual(views,records)
  assert.deepEqual(pageWindow(11,5),{current:1,pages:1,start:0,end:5})
  assert.deepEqual(pageWindow(3,0),{current:1,pages:1,start:0,end:0})
})

test('precomputed date sort keeps the existing ordered results across large mixed dates',()=>{
  const rank={open:0,upcoming:0,review:1,unverified:1,undated:1,past:2,cancelled:2}
  const baseline=records.toSorted((a,b)=>rank[recruitmentFilterState(a.n,today)??'undated']-
    rank[recruitmentFilterState(b.n,today)??'undated']||a.n.end.localeCompare(b.n.end))
  assert.deepEqual(sortSupportResults(records,today),baseline)
  for(const order of ['recent','title','deadline']){
    assert.deepEqual(sortSearchResults(records,order,today),records.toSorted((a,b)=>compareSearchOrder(a,b,order,today)))
  }
})

test('a closed comparison uses the same edition keys and pruning as a fully evaluated comparison',()=>{
  const revised=item(1,{version:2}),policy=item(242,{kind:'policy'})
  const all=[...records,revised,records[0],policy]
  const profile=initialDesk().profiles.early
  const candidates=compareItems(all,profile,[],today)
  const keys=comparisonKeys(all)
  assert.equal(keys.size,242)
  assert.equal(keys.size,candidates.length)
  const chosen=[records[0].id+':1',revised.id+':2',policy.id+':1',records[24].id+':1',records[25].id+':1']
  assert.deepEqual(retainedKeys(keys,chosen),retainedSelection(candidates,chosen))
  assert.equal(retainedKeys(comparisonKeys(records.slice(0,24)),chosen).length,1)
})

test('indexed work retains exact company and edition links and no duplicate agenda event',()=>{
  const desk=initialDesk()
  const eligible=records.filter(item=>item.n.status==='active'&&item.n.end>today)
  desk.saved=eligible.map(item=>'early:'+item.id)
  desk.steps=eligible.map(item=>'early:'+item.id+':1:0')
  const first=eligible[0],key='early:'+first.id+':1'
  desk.applications[key]={stage:'preparing',next:first.n.end}
  desk.steps.push('growth:'+records[0].id+':1:0','early:'+records[0].id+':2:0')
  const indexed=noticeActivityIndex(desk)
  for(const item of records)assert.deepEqual(noticeActivity(item.n,desk,indexed),noticeActivity(item.n,desk))
  const events=buildAgenda([...records,first],desk,today)
  assert.equal(new Set(events.map(event=>event.id)).size,events.length)
  assert.equal(events.filter(event=>event.href===first.href).length,2)
  assert.deepEqual(savedProgress(records,desk,today).events,buildAgenda(records,desk,today))
})
