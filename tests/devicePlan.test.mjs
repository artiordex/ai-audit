import test from 'node:test'
import assert from 'node:assert/strict'
import {
  devicePlanHref,devicePlanStatus,devicePlanSummaries,verifiedPlanOwner,
} from '../src/plans/devicePlan.ts'
import { emptyPlan } from '../src/plans/psst.ts'
import { recoverWebPlan,webPlanIdentity,webPlanKey,writeWebPlan } from '../src/plans/webStore.ts'

const owner={workspaceId:'a'.repeat(32),company:'early',sessionMarker:'c'.repeat(24)}
const marker=owner.sessionMarker
const other={workspaceId:'b'.repeat(32),company:'early',sessionMarker:'d'.repeat(24)}
const today='2026-12-27'
const now=new Date(today+'T00:00:00.000Z')
const notice={id:'device-status',version:1,kind:'support',title:'공개 합성 공고',agency:'가상 기관',
  source:{bizinfo:'PBLN_000000000000001',checked:today},published:today,
  start:today,end:'2026-12-30',summary:'공개 안내',benefit:'가상 지원',rules:{},checklist:[]}
const item=(n=notice)=>({id:n.id,title:n.title,agency:n.agency,kind:n.kind,n,href:'/support/'+n.id+'/'})
const guide={purpose:'grant',stage:'idea',focus:'outline'}
const secret='합성 비공개 초안 제목'
const plan={answers:{...guide,title:secret,customer:'합성 고객 입력'},checks:[true,false,false]}
function memory(){
  const values=new Map()
  return {
    getItem:key=>values.get(key)??null,
    setItem:(key,value)=>{values.set(key,value)},
    removeItem:key=>{values.delete(key)},
  }
}
const identity=(n=notice,member=owner,company=member.company)=>webPlanIdentity(member.workspaceId,company,n)

test('no browser storage read occurs for a visitor, wrong company, malformed workspace or mismatched issued marker',()=>{
  const storage={getItem(){throw new Error('forbidden read')}}
  for(const [candidate,company,hint] of [
    [undefined,'early',marker],[owner,'growth',marker],[owner,'early',''],[owner,'early',other.sessionMarker],
    [{...owner,sessionMarker:'x'},'early','x'],[{...owner,workspaceId:'bad'},'early',marker],
    [{...owner,company:'constructor'},'constructor',marker],
  ]){
    assert.equal(verifiedPlanOwner(candidate,company,hint),false)
    let reads=0
    const watched={getItem(){reads++;return storage.getItem()}}
    assert.equal(devicePlanStatus(watched,candidate,company,hint,item(),1,today),undefined)
    assert.equal(devicePlanSummaries(watched,candidate,company,hint,[item()],today),undefined)
    assert.equal(reads,0)
  }
  assert.equal(verifiedPlanOwner(owner,'early',marker),true)
})

test('only the requested public edition contributes its own status and an unknown edition reads no draft keys',()=>{
  const storage=memory()
  const revised={...notice,version:2,previous:notice}
  assert.equal(writeWebPlan(storage,identity(notice),null,plan,now).status,'saved')
  const current=devicePlanStatus(storage,owner,'early',marker,item(revised),2,today)
  assert.equal(current.state,'empty')
  assert.equal(current.otherEditions,1)
  assert.equal(current.remaining,null)
  assert.equal(devicePlanHref(current),'/plans/?notice=device-status&v=2')
  const previous=devicePlanStatus(storage,owner,'early',marker,item(revised),1,today)
  assert.equal(previous.state,'draft')
  assert.equal(previous.historical,true)
  assert.equal(previous.readOnly,true)
  assert.equal(previous.remaining,36)
  assert.equal(devicePlanHref(previous),'/plans/?notice=device-status&v=1')
  let reads=0
  assert.deepEqual(devicePlanStatus({getItem(){reads++;return null}},owner,'early',marker,item(revised),99,today),{state:'edition-unknown'})
  assert.equal(reads,0)
  for(const unsupported of [item({...notice,source:undefined}),item({...notice,kind:'benefit'})])
    assert.equal(devicePlanStatus({getItem(){reads++;return null}},owner,'early',marker,unsupported,1,today),undefined)
  assert.equal(reads,0)
})

test('public status distinguishes empty, setup only, entered answers, recovery history, invalid and unavailable storage',()=>{
  const storage=memory()
  const ownerKey=webPlanKey(identity())
  const read=()=>devicePlanStatus(storage,owner,'early',marker,item(),1,today)
  assert.equal(read().state,'empty')
  const setup=writeWebPlan(storage,identity(),null,{answers:guide,checks:[true,false,false]},now)
  assert.equal(read().state,'setup')
  assert.equal(read().remaining,38)
  assert.equal(read().updatedAt,now.toISOString())
  const draft=writeWebPlan(storage,identity(),setup.raw,plan,now)
  assert.equal(read().state,'draft')
  assert.equal(read().remaining,36)
  const checkpoint=recoverWebPlan(storage,identity(),draft.raw,{kind:'checkpoint'},now)
  assert.equal(checkpoint.status,'saved')
  const restart=recoverWebPlan(storage,identity(),checkpoint.raw,{kind:'restart'},now)
  assert.equal(restart.status,'saved')
  assert.equal(read().state,'recovery')
  assert.equal(read().recoveryPoints,2)
  assert.equal(read().remaining,null)
  assert.ok(!JSON.stringify(read()).includes(secret))
  storage.setItem(ownerKey,'{')
  assert.equal(read().state,'invalid')
  assert.equal(read().remaining,null)
  assert.equal(storage.getItem(ownerKey),'{')
  assert.equal(devicePlanStatus({getItem(){throw new Error('blocked')}},owner,'early',marker,item(),1,today).state,'unavailable')
  const legacy=JSON.stringify({format:1,identity:identity(),plan})
  storage.setItem(ownerKey,legacy)
  assert.equal(read().state,'draft')
  assert.equal(read().updatedAt,null)
  storage.removeItem(ownerKey)
  assert.equal(writeWebPlan(storage,identity(),null,emptyPlan(),now).status,'saved')
  assert.equal(read().state,'empty')
})

test('calendar boundaries, cancelled notices and unknown period are explicit and readonly stays aligned',()=>{
  const storage=memory()
  for(const [changes,period,readOnly] of [
    [{end:today},'open',false],
    [{start:'2026-12-29'},'soon',false],
    [{start:'2026-12-20',end:'2026-12-26'},'closed',true],
    [{status:'cancelled'},'cancelled',true],
    [{start:undefined,end:undefined},'unknown',false],
    [{start:'2026-02-30',end:'2026-12-30'},'unknown',false],
  ]){
    const report=devicePlanStatus(storage,owner,'early',marker,item({...notice,...changes}),1,today)
    assert.equal(report.period,period)
    assert.equal(report.readOnly,readOnly)
  }
})

test('list queries exactly current workspace-company public keys and returns only status metadata',()=>{
  const storage=memory()
  const otherNotice={...notice,id:'other-device'}
  const unlisted={...notice,id:'outside-device'}
  assert.equal(writeWebPlan(storage,identity(),null,plan,now).status,'saved')
  assert.equal(writeWebPlan(storage,identity(otherNotice,other),null,plan,now).status,'saved')
  assert.equal(writeWebPlan(storage,identity(otherNotice,owner,'growth'),null,plan,now).status,'saved')
  assert.equal(writeWebPlan(storage,identity(unlisted),null,plan,now).status,'saved')
  const read=[]
  const result=devicePlanSummaries({getItem(key){read.push(key);return storage.getItem(key)}},
    owner,'early',marker,[item(),item(otherNotice)],today)
  assert.deepEqual(read,[webPlanKey(identity()),webPlanKey(identity(otherNotice))])
  assert.deepEqual(result.map(report=>report.state),['draft','empty'])
  assert.ok(!JSON.stringify(result).includes(secret))
  assert.ok(!JSON.stringify(result).includes(owner.workspaceId))
  assert.ok(!JSON.stringify(result).includes(owner.sessionMarker))
  assert.ok(!result.some(report=>['answers','raw','plan','title','checks'].some(field=>Object.hasOwn(report,field))))
})
