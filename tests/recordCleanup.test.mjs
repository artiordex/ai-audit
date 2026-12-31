import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {initialDesk} from '../src/deskBackup.ts'
import {cleanupRows,removeApplicationRecord} from '../src/recordCleanup.ts'

const empty=()=>({stage:'watch',next:''})
const award=()=>({
  stage:'awarded',next:'2026-12-27',due:{agreement:'2026-12-27',settlement:'2027-01-02'},
  documents:{plan:'ready',form:'missing'},
})
function notice(id,version,previous,kind='support'){
  return {id,version,kind,previous,title:'합성 자료 '+id+' '+version,published:kind==='benefit'?'':'2026-12-20',
    source:{url:'https://www.gov.kr/'+id,label:'합성 안내',checked:'2026-12-27'}}
}
const item=n=>({id:n.id,title:n.title,kind:n.kind,n})
const first=notice('sample',1)
const current=notice('sample',3,first)
const guide=notice('guide',2,notice('guide',1,undefined,'benefit'),'benefit')
const catalog=[item(current),item(guide)]
const original='early:sample:1'
function example(){
  const desk=initialDesk()
  desk.applications={
    [original]:award(),'early:sample:3':award(),'growth:sample:1':award(),
    'early:guide:1':{stage:'watch',next:'2026-12-27'},'early:guide:2':empty(),
  }
  desk.saved=['early:sample','growth:sample']
  desk.steps=[original+':0',original+':101','early:sample:3:0','growth:sample:1:0']
  desk.impactReviews={'early:policy:sample:1:0':{stage:'reviewing',due:'2026-12-27',followup:'none',next:''}}
  return desk
}

test('only the selected edition is removed and untouched work stays in the desk',()=>{
  const desk=example(),before=structuredClone(desk)
  const rows=cleanupRows(desk,catalog)
  assert.equal(rows.length,4)
  assert.ok(rows.every(row=>row.company==='early'))
  const row=rows.find(row=>row.key===original)
  assert.ok(row.title===first.title&&row.edition==='previous'&&row.kind==='support'&&row.version===1)
  assert.ok(rows.some(entry=>entry.title===current.title&&entry.edition==='current'))
  assert.ok(row.application!==desk.applications[original]&&isDeepStrictEqual(row.application,desk.applications[original]))
  const patch=removeApplicationRecord(desk,row)
  assert.deepEqual(Object.keys(patch),['applications'])
  assert.ok(isDeepStrictEqual(desk,before))
  delete before.applications[original]
  assert.ok(isDeepStrictEqual({...desk,...patch},before))
  assert.ok(!removeApplicationRecord({...desk,...patch},row))
})

test('undated benefits retain their own title, and an empty record still occupies a removable slot',()=>{
  const desk=example(),rows=cleanupRows(desk,catalog)
  const previous=rows.find(row=>row.key==='early:guide:1')
  const blank=rows.find(row=>row.key==='early:guide:2')
  assert.ok(previous.title===guide.previous.title&&previous.kind==='benefit'&&previous.edition==='previous')
  assert.ok(blank.title===guide.title&&blank.kind==='benefit'&&blank.edition==='current')
  const patch=removeApplicationRecord(desk,blank)
  assert.ok(!Object.hasOwn(patch.applications,blank.key))
  assert.ok(patch.applications[previous.key]===desk.applications[previous.key])
})

test('selection cannot be retargeted or confirmed after a company or nested application change',()=>{
  const desk=example(),row=cleanupRows(desk,catalog).find(entry=>entry.key===original)
  assert.ok(!removeApplicationRecord({...desk,company:'growth'},row))
  assert.ok(!removeApplicationRecord(desk,{...row,key:'early:sample:3',version:3}))
  assert.ok(!removeApplicationRecord(desk,{...row,key:'growth:sample:1',company:'growth'}))
  assert.ok(!removeApplicationRecord(desk,{...row,key:original+':0'}))
  for(const change of [
    app=>{app.stage='done'},app=>{app.next=''},app=>{app.due.agreement='2026-12-28'},
    app=>{delete app.due.settlement},app=>{app.documents.form='ready'},app=>{delete app.documents},
    app=>{app.documents.tax='missing'},app=>{app.extra=true},
  ]){
    const copy=example(),selection=cleanupRows(copy,catalog).find(entry=>entry.key===original)
    change(copy.applications[original])
    assert.ok(!removeApplicationRecord(copy,selection))
  }
  desk.applications[original].documents={form:'missing',plan:'ready'}
  desk.applications['early:sample:3'].next='2026-12-28'
  const patch=removeApplicationRecord(desk,row)
  assert.ok(patch.applications['early:sample:3'].next==='2026-12-28')
})

test('unresolved IDs, edition gaps, mismatched histories and duplicate catalog IDs keep only the ID',()=>{
  const desk=initialDesk()
  desk.applications={[original]:award(),'early:sample:2':empty(),'early:missing:1':empty()}
  for(const items of [
    [],[item(current),item({...current,title:'합성 중복'})],
    [item({...current,previous:notice('different',1)})],
    [item({...current,previous:{...first,source:guide.source}})],
    [item({...current,previous:{...first,kind:'benefit'}})],
    [item({...current,kind:'policy'})],
  ]){
    const rows=cleanupRows(desk,items)
    assert.equal(rows.length,3)
    assert.ok(rows.every(row=>row.edition==='unknown'&&row.kind==='unknown'&&row.title===row.id))
    assert.ok(!Object.hasOwn(removeApplicationRecord(desk,rows[2]).applications,rows[2].key))
  }
  const gap=cleanupRows(desk,catalog).find(row=>row.version===2)
  assert.ok(gap.edition==='unknown'&&gap.title===gap.id)
})

test('malformed, inherited, foreign and lossy records cannot become cleanup selections',()=>{
  const desk=initialDesk()
  desk.applications=Object.create({[original]:award()})
  for(const key of ['early:sample:0','early:sample:01','early:sample:10000','early:sample:1:0',
    'early:---:1','early:BAD:1','early:sample1:1','early:'+('a'.repeat(41))+':1',
    'growth:sample:1','early:law:법령:1','early:__proto__:1','early::1','early:sample:1\n']){
    desk.applications[key]=empty()
  }
  desk.applications['early:invalid:1']={stage:'watch',next:'2026-02-29'}
  desk.applications['early:invalid:2']={...empty(),documents:{unknown:'ready'}}
  desk.applications['early:invalid:3']={...empty(),due:{agreement:''}}
  desk.applications['early:invalid:4']={...empty(),extra:true}
  assert.equal(cleanupRows(desk,catalog).length,0)
  assert.ok(!removeApplicationRecord(desk,cleanupRows(example(),catalog)[0]))
})

test('500 editions use one catalog pass and one history lookup, freeing precisely one slot',()=>{
  const desk=initialDesk()
  let latest
  for(let i=1;i<=500;i++){
    latest=notice('series',i,latest)
    desk.applications['early:series:'+i]=empty()
  }
  let reads=0,historyReads=0
  const previous=latest.previous
  Object.defineProperty(latest,'previous',{get(){historyReads++;return previous}})
  const items=Array.from({length:10000},()=>({get id(){reads++;return 'unrelated'},kind:'law'}))
  items.push(item(latest))
  const rows=cleanupRows(desk,items)
  assert.equal(rows.length,500)
  assert.equal(reads,10000)
  assert.ok(historyReads>0&&historyReads<10)
  assert.equal(rows.filter(row=>row.edition==='previous').length,499)
  assert.ok(rows[499].edition==='current')
  const patch=removeApplicationRecord(desk,rows[249])
  assert.equal(Object.keys(patch.applications).length,499)
  assert.ok(!Object.hasOwn(patch.applications,rows[249].key))
  assert.ok(Object.hasOwn(patch.applications,rows[250].key))
})
