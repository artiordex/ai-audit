import test from 'node:test'
import assert from 'node:assert/strict'
import editions from '../data/official.json' with {type:'json'}
import {changeReceipts,memberAlerts,receiptLimit,validReceipts} from '../src/alerts.ts'
import {initialDesk} from '../src/deskBackup.ts'
import {library,publicItem} from '../src/library.ts'
import {extractRecord,validRecord} from '../src/memberRecord.ts'
import {impactReviewTargets} from '../src/impactReview.ts'

const items=library({revision:1,editions},false)
const seoul=items.find(i=>i.id==='seoul-ir')
const today='2026-12-27'
const deadline='deadline:seoul-ir:1:2027-01-03:week'
const watched=()=>{
  const desk=initialDesk()
  desk.saved=['early:seoul-ir']
  return desk
}
const ids=(desk,day=today)=>memberAlerts([seoul],desk,[],day).map(a=>a.id)

test('member review reminders follow the active edition, selected service and follow-up task',()=>{
  const desk=initialDesk()
  desk.profiles.early.services=['SVC-001']
  const services=[{id:'SVC-001',name:'합성 서비스',tags:['generative','personal']}]
  const targets=impactReviewTargets(items,editions,desk,services,today)
  const law=targets.find(target=>target.kind==='law')
  assert.ok(law)
  const key=law.key
  const due='2026-12-28'
  desk.impactReviews={[key]:{stage:'reviewing',due,followup:'scope',next:due}}
  const alerts=(day=today)=>memberAlerts(items,desk,services,day,editions).filter(a=>a.group==='review')
  const reminders=alerts()
  assert.deepEqual(reminders.map(a=>a.id),['review-due:'+key+':'+due+':tomorrow','review-scope:'+key+':'+due+':tomorrow'])
  assert.ok(reminders.every(row=>row.href==='/mypage#impact-reviews'&&!row.href.includes(key)))
  assert.ok(validReceipts(reminders.map(row=>row.id),'early'))
  assert.ok(!validReceipts(reminders.map(row=>row.id),'growth'))
  assert.ok(alerts(due).every(row=>row.id.endsWith(':today')))
  desk.impactReviews[key].stage='recorded'
  assert.deepEqual(alerts(),[reminders[1]])
  desk.impactReviews[key].followup='source'
  assert.equal(alerts()[0].id,'review-source:'+key+':'+due+':tomorrow')
  assert.equal(alerts('2027-01-03')[0].id,'review-source:'+key+':'+due+':late')
  assert.deepEqual(alerts('2027-01-04'),[])
  desk.profiles.early.services=[]
  assert.deepEqual(alerts(),[])
  desk.profiles.early.services=['SVC-001']
  desk.profiles.early.preferences={audience:'individual',interests:[]}
  assert.deepEqual(alerts(),[])
  for(const invalid of [reminders[1].id.replace('scope','none'),reminders[1].id+':late',
    reminders[1].id.replace('scope','custom'),reminders[1].id.replace('SVC-001','SVC-009'),
    reminders[1].id.replace(due,'2027-02-29')])assert.ok(!validReceipts([invalid]))
})

test('a corrected policy never inherits review progress or reminders from its previous version',()=>{
  const desk=initialDesk()
  const policy=items.find(item=>item.kind==='policy'&&publicItem(item)&&item.n.checklist.length)
  assert.ok(policy)
  desk.saved=['early:'+policy.id]
  const key=['early','policy',policy.id,policy.n.version,0].join(':')
  desk.impactReviews={[key]:{stage:'planned',due:today,followup:'none',next:''}}
  const first=memberAlerts([policy],desk,[],today)
  assert.equal(first[0].id,'review-due:'+key+':'+today+':today')
  const updated={...policy,n:{...policy.n,summary:'합성 정정 요약',version:policy.n.version+1,previous:policy.n}}
  const changed=memberAlerts([policy,updated],desk,[],today)
  assert.deepEqual(changed.map(row=>row.label),['정책 안내 변경'])
  desk.saved=[]
  assert.equal(memberAlerts([updated],desk,[],today).length,1)
  desk.profiles.early.preferences={audience:'individual',interests:[]}
  assert.equal(memberAlerts([updated],desk,[],today).length,0)
  assert.deepEqual(memberAlerts([{...policy,n:{...policy.n,source:undefined}}],desk,[],today),[])
})

test('schedule reminders change independently at seven days, tomorrow, today and overdue',()=>{
  const desk=watched()
  assert.deepEqual(ids(desk,'2026-12-26'),[])
  assert.deepEqual(ids(desk),[deadline])
  for(const [day,phase] of [['2027-01-01','week'],['2027-01-02','tomorrow'],['2027-01-03','today'],['2027-01-09','late']]){
    assert.deepEqual(ids(desk,day),[deadline.replace('week',phase)])
  }
  assert.deepEqual(ids(desk,'2027-01-10'),[])
  assert.deepEqual(ids(desk,'2026-02-30'),[])
  desk.company='growth'
  assert.deepEqual(ids(desk),[])
})

test('reissued notices retain links to earlier work and cancellation removes the new deadline',()=>{
  const desk=watched()
  desk.applications['early:seoul-ir:1']={stage:'preparing',next:'2026-12-28'}
  const n={...seoul.n,status:'active',previous:seoul.n,version:2,published:today,end:'2026-12-30',source:{...seoul.n.source,checked:today}}
  const updates=memberAlerts([{...seoul,n}],desk,[],today)
  assert.equal(updates[0].label,'접수 마감 변경')
  assert.ok(updates.some(a=>a.href===seoul.href+'?work=1&version=1'))
  assert.ok(updates.some(a=>a.id==='deadline:seoul-ir:2:2026-12-30:week'))
  const cancelled=memberAlerts([{...seoul,n:{...n,status:'cancelled'}}],desk,[],today)
  assert.equal(cancelled[0].id,'cancelled:seoul-ir:2:2026-12-27:published')
  assert.ok(!cancelled.some(a=>a.id.startsWith('deadline:')))
  assert.ok(validReceipts(cancelled.map(a=>a.id)))
  assert.deepEqual(memberAlerts([{...seoul,n:{...n,source:undefined}}],desk,[],today),[])
})

test('benefit and policy notice corrections work only for reviewed editions from the same public source',()=>{
  for(const kind of ['benefit','policy']){
    const desk=initialDesk()
    const item=items.find(row=>row.kind===kind&&publicItem(row))
    desk.steps=['early:'+item.id+':1:0']
    const n={...item.n,summary:'합성 정정 요약',previous:item.n,version:2,status:'active',published:today,source:{...item.n.source,checked:today}}
    const rows=fields=>memberAlerts([{...item,n:{...n,...fields}}],desk,[],today)
    const changes=rows({})
    assert.equal(changes.length,1)
    assert.equal(changes[0].group,'change')
    assert.equal(changes[0].label,kind==='benefit'?'제도 안내 변경':'정책 안내 변경')
    assert.ok(validReceipts([changes[0].id],'early'))
    const withdrawn=rows({status:'cancelled'})
    assert.equal(withdrawn[0].label,kind==='benefit'?'제도 안내 철회':'정책 안내 철회')
    assert.ok(!withdrawn[0].detail.includes('모집이 취소'))
    for(const patch of [{published:'2026-12-28'},{previous:{...item.n,id:'another'}},
      {previous:{...item.n,source:seoul.n.source}},{previous:{...item.n,version:2}},
      {source:{...n.source,checked:'2026-12-26'}}])assert.deepEqual(rows(patch),[])
  }
})

test('undated benefit editions use a stable benefit receipt and keep new alerts dated only',()=>{
  const sourceId='PBLN_000000099999991'
  const family='https://bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId='+sourceId
  const prior={id:'synthetic-undated-benefit',kind:'benefit',title:'합성 이용 제도',agency:'가상 기관',published:'',
    source:{url:family,label:'기업마당',checked:'2026-12-26'},summary:'합성 안내',benefit:'합성 이용',period:'이용기관에 확인',
    rules:{},checklist:['합성 확인 항목'],version:1,status:'active'}
  const current={...prior,source:{bizinfo:sourceId,checked:'2026-12-25'},version:2,previous:prior,
    summary:'갱신한 합성 안내'}
  const notice={id:current.id,kind:current.kind,title:current.title,agency:current.agency,href:'/benefits/'+current.id,n:current}
  const desk=initialDesk()
  desk.saved=['early:'+current.id]
  const rows=memberAlerts([notice],desk,[],today)
  assert.equal(rows.length,1)
  assert.deepEqual([rows[0].id,rows[0].date,rows[0].label],
    ['changed:synthetic-undated-benefit:2:undated:benefit','','등록 판본 v2'])
  assert.ok(validReceipts([rows[0].id],'early'))
  const receipts=changeReceipts([],[rows[0].id],true)
  const refreshed={...notice,n:{...current,source:{...current.source,checked:today}}}
  assert.equal(memberAlerts([refreshed],desk,[],today)[0].id,rows[0].id)
  assert.ok(receipts.includes(memberAlerts([refreshed],desk,[],today)[0].id))
  const withdrawn=memberAlerts([{...notice,n:{...current,status:'cancelled'}}],desk,[],today)
  assert.deepEqual([withdrawn[0].id,withdrawn[0].date],
    ['cancelled:synthetic-undated-benefit:2:undated:benefit',''])
  assert.ok(validReceipts([withdrawn[0].id],'early'))
  for(const id of [
    'changed:synthetic-undated-benefit:0:undated:benefit',
    'changed:synthetic-undated-benefit:01:undated:benefit',
    'changed:synthetic-undated-benefit:10000:undated:benefit',
    'changed:synthetic-undated-benefit:2:undated:published',
    'new:synthetic-undated-benefit:2:undated:benefit',
    'changed:synthetic-undated-benefit:2:2026-12-27:benefit',
  ])assert.equal(validReceipts([id]),false)
  const wrong={...current,previous:{...prior,source:{...prior.source,url:family+'x'}}}
  assert.deepEqual(memberAlerts([{...notice,n:wrong}],desk,[],today),[])
})

test('a change links only to this company’s most recent recorded edition, never to a bookmark alone',()=>{
  const first={...seoul.n,version:1}
  const second={...first,version:2,previous:first}
  const item={...seoul,n:{...second,version:3,previous:second}}
  const desk=watched()
  const change=()=>memberAlerts([item],desk,[],today).find(row=>row.group==='change')
  assert.equal(change().previousRecord,undefined)
  desk.applications['growth:seoul-ir:2']={stage:'applied',next:today}
  desk.steps=['growth:seoul-ir:2:1','early:seoul-ir:3:0']
  assert.equal(change().previousRecord,undefined)
  desk.steps.push('early:seoul-ir:1:0')
  assert.deepEqual(change().previousRecord,{version:1,href:seoul.href+'?work=1&version=1'})
  desk.applications['early:seoul-ir:2']={stage:'preparing',next:''}
  const alert=change()
  assert.equal(alert.href,seoul.href)
  assert.deepEqual(alert.previousRecord,{version:2,href:seoul.href+'?work=1&version=2'})
  item.n.status='cancelled'
  assert.deepEqual(change().previousRecord,alert.previousRecord)
  assert.notEqual(change().id,alert.id)
})

test('each open post-award obligation can be read and completed separately',()=>{
  const desk=initialDesk()
  desk.applications['early:seoul-ir:1']={stage:'awarded',next:'',due:{agreement:today,spending:today,settlement:today}}
  const reminders=ids(desk)
  assert.equal(reminders.length,3)
  assert.ok(validReceipts(reminders))
  desk.steps=['early:seoul-ir:1:100']
  assert.deepEqual(ids(desk),reminders.filter(key=>!key.startsWith('agreement:')))
  desk.applications['early:seoul-ir:1'].stage='done'
  assert.deepEqual(ids(desk),[])
})

test('recent matches require preferences and exclude watched, cancelled, expired and old material',()=>{
  const desk=initialDesk()
  assert.deepEqual(ids(desk),[])
  desk.profiles.early.preferences={audience:'startup',interests:['global']}
  assert.deepEqual(ids(desk),['new:seoul-ir:1:2026-12-24:published'])
  for(const patch of [{status:'cancelled'},{end:'2026-12-26'},{published:'2026-12-20'},{published:'2026-12-28'}]){
    assert.deepEqual(memberAlerts([{...seoul,n:{...seoul.n,...patch}}],desk,[],today),[])
  }
  desk.saved=['early:seoul-ir']
  assert.deepEqual(ids(desk),[deadline])
})

test('only a saved public law edition generates its effective-date reminder',()=>{
  const original=items.find(item=>item.kind==='law'&&publicItem(item))
  const law=structuredClone(original)
  const day=law.edition.record.effective
  law.edition.record.checked_at=day
  const desk=initialDesk()
  assert.deepEqual(memberAlerts([law],desk,[],day),[])
  desk.saved=['early:'+law.id]
  const rows=memberAlerts([law],desk,[],day)
  assert.equal(rows.length,1)
  assert.equal(rows[0].group,'law')
  assert.equal(rows[0].href,law.href)
  assert.ok(validReceipts([rows[0].id]))
  law.edition.record.checked_at=day+'T17:00:00Z'
  assert.deepEqual(memberAlerts([law],desk,[],day),[])
})

test('a saved law links only to unambiguous registered successors, even after a title change',()=>{
  const original=items.find(item=>item.kind==='law'&&publicItem(item))
  const edition=(serial,published,effective,patch={})=>{
    const record={...original.edition.record,law_id:'00123',serial,title:'합성 판본 '+serial,
      published,effective,checked_at:today,url:'https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq='+serial,...patch}
    return {...original,id:'law:법령:'+serial,href:'/laws/law-'+serial,title:record.title,
      edition:{...original.edition,record}}
  }
  const old=edition('101','2026-02-01','2026-02-05')
  const previous=edition('102','2026-04-01','2026-05-01')
  const recent=edition('103','2026-06-01','2026-11-01',{law_id:'123',checked_at:'2026-11-05'})
  const upcoming=edition('104','2026-12-20','2027-01-20')
  const farther=edition('105','2026-12-25','2027-03-01')
  const desk=initialDesk()
  desk.saved=['early:'+old.id,'early:'+previous.id]
  const changes=(...more)=>memberAlerts([old,previous,...more],desk,[],today).filter(row=>row.group==='change')
  const rows=changes(recent,upcoming,farther)
  assert.deepEqual(rows.map(row=>row.href),[upcoming.href,recent.href])
  assert.deepEqual(rows.map(row=>row.sourceReview.status),['fresh','stale'])
  assert.equal(rows[0].id,'edition:law:104:2026-12-20:published')
  assert.match(rows[0].label,/시행 예정/)
  assert.ok(validReceipts(rows.map(row=>row.id)))
  assert.deepEqual(changes(recent,edition('106','2026-06-01','2026-11-01')),[])
  for(const patch of [{law_id:''},{law_id:'999',title:old.title},{checked_at:'2026-12-28'},
    {effective:'2026-02-30'},{published:'2026-12-28'},{url:''},{kind:'행정규칙',url:'https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq=111'}]){
    assert.deepEqual(changes(edition('111','2026-06-01','2026-11-01',patch)),[])
  }
  desk.saved.push('early:'+recent.id)
  assert.deepEqual(changes(recent),[])
  desk.company='team'
  assert.deepEqual(changes(upcoming),[])
})

test('old source warnings follow changed notices and their exact schedule entries',()=>{
  const desk=watched()
  const n={...seoul.n,version:2,published:'2026-11-05',start:'2026-11-06',end:today,
    source:{...seoul.n.source,checked:'2026-11-06'}}
  const rows=memberAlerts([{...seoul,n}],desk,[],today)
  assert.deepEqual(rows.map(row=>[row.group,row.sourceReview?.status]),[['change','stale'],['due','stale']])
})

test('a large batch keeps upcoming tasks on the first page without dropping any later notifications',()=>{
  const desk=initialDesk()
  const many=Array.from({length:240},(_,i)=>{
    const id='sample-'+String.fromCharCode(97+Math.floor(i/26),97+i%26)
    desk.saved.push('early:'+id)
    const n={...seoul.n,id,version:2,published:today,end:today,source:{...seoul.n.source,checked:today}}
    return {...seoul,id,href:'/support/'+id,n}
  })
  const rows=memberAlerts(many,desk,[],today)
  assert.equal(rows.length,480)
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
  assert.ok(rows.slice(0,24).some(row=>row.group==='due'))
  assert.ok(rows.slice(0,24).some(row=>row.group==='change'))
  for(const group of ['due','change']){
    const groupIds=rows.filter(row=>row.group===group).map(row=>row.id)
    assert.deepEqual(groupIds,groupIds.toSorted((a,b)=>a.localeCompare(b)))
  }
})

test('receipt storage is bounded and backwards compatible, and rejects malformed input',()=>{
  const record=extractRecord(watched(),'early')
  assert.ok(validRecord(record,'early'))
  assert.equal(Object.hasOwn(record,'readAlerts'),false)
  const keys=Array.from({length:receiptLimit},(_,index)=>'effective:law:'+(index+1)+':2027-01-01:week')
  const marked=changeReceipts(keys,[deadline,deadline],true)
  assert.deepEqual(marked,[deadline,...keys.slice(0,-1)])
  assert.deepEqual(changeReceipts(marked,[deadline],false),keys.slice(0,-1))
  assert.ok(validRecord({...record,readAlerts:marked},'early'))
  for(const readAlerts of [null,{},[''],[null],[deadline,deadline],[...marked,keys.at(-1)],
    [deadline+' '],['changed:seoul-ir:2:2026-02-30:published'],['effective:other:42:2027-01-01:week'],
    ['deadline:seoul-ir:1:2027-01-03:published'],['new:seoul-ir:1:2027-01-03:today'],
    ['edition:law:0000:2027-02-28:published'],['edition:law:123456:2027-02-28:week'],
    ['edition:other:123:2027-02-28:published']]){
    assert.equal(validRecord({...record,readAlerts},'early'),false)
  }
})
