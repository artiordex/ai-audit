import assert from 'node:assert/strict'
import test from 'node:test'
import { changeReceipts, memberAlerts } from '../src/alerts.ts'
import { noticeChanges } from '../src/company.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { mergeProgramIntake } from '../scripts/kpick-programs.mjs'

const today='2026-12-27'
const base={
  kind:'benefit',title:'합성 제도',agency:'가상 기관',summary:'합성 안내',published:'2026-12-21',
  source:{bizinfo:'PBLN_999999999999111',checked:'2026-12-22'},period:'이용기관에 확인',
  guide:{target:'시험 중소기업',method:'이용 안내',purposes:['tech','startup'],keywords:['합성','안내'],
    details:[['신청','가상 신청 내용'],['이용','가상 확인 내용']]},
  benefit:'합성 제도 안내',rules:{},checklist:['먼저 확인','다음 확인'],version:1,status:'active',
}
const options={today,curated:[]}
const envelope=(...records)=>({schemaVersion:2,reviewed:true,records})
const first=mergeProgramIntake([],envelope(base),options).records[0]
const item=n=>({id:n.id,kind:n.kind,title:n.title,agency:n.agency,href:'/benefits/'+n.id,n})

test('metadata-only editions show the registered version without claiming a content correction',()=>{
  const changed={...first,version:2,previous:first,published:today,source:{...first.source,checked:today},
    guide:{...first.guide,purposes:[...first.guide.purposes].reverse(),keywords:[...first.guide.keywords].reverse()}}
  assert.deepEqual(noticeChanges(changed),[])
  const desk=initialDesk()
  desk.saved=['early:'+first.id]
  const result=memberAlerts([item(changed)],desk,[],today).filter(row=>row.group==='change')
  assert.equal(result.length,1)
  assert.equal(result[0].label,'등록 판본 v2')
  assert.match(result[0].detail,/표시할 변경 항목이 없습니다/)
  const {id,previous,...incoming}=changed
  const preview=mergeProgramIntake([first],envelope(incoming),{...options,preview:true}).preview.byKind.benefit
  assert.equal(preview.unchanged,1)
  assert.equal(preview.amended,0)
})

test('a current edition registered before its predecessor retains the same alert receipt after historical backfill',()=>{
  const current={...first,version:3,published:today,source:{...first.source,checked:today}}
  const desk=initialDesk()
  desk.saved=['early:'+first.id]
  const alerts=n=>memberAlerts([item(n)],desk,[],today).filter(row=>row.group==='change')
  const [before]=alerts(current)
  assert.equal(before.label,'등록 판본 v3')
  assert.match(before.detail,/이전 내용 미수록/)
  const receipts=changeReceipts([],[before.id],true)
  const prior={...first,version:2,benefit:'이전 합성 이용 안내'}
  const [after]=alerts({...current,previous:prior})
  assert.equal(after.id,before.id)
  assert.ok(receipts.includes(after.id))
  assert.equal(after.label,'제도 안내 변경')
  const [pastRefreshed]=alerts({...current,previous:{...prior,source:{...prior.source,checked:today}}})
  assert.equal(pastRefreshed.id,after.id)
  assert.equal(pastRefreshed.detail,after.detail)
  assert.equal(alerts({...first,source:{...first.source,checked:today}}).length,0)
})

test('notice comparison reports actual guidance content, timing, and sequence differences',()=>{
  const current={...first,version:2,previous:first,period:undefined,start:'2026-12-27',end:'2027-01-01',
    guide:{...first.guide,purposes:['tech'],keywords:['새 안내'],details:[['이용','변경된 가상 확인 내용'],['신청','가상 신청 내용']]},
    checklist:[...first.checklist].reverse()}
  const changes=noticeChanges(current)
  assert.ok(changes.some(change=>change.label==='기간 안내'&&change.before==='이용기관에 확인'))
  assert.ok(changes.some(change=>change.label==='지원 목적'))
  assert.ok(changes.some(change=>change.label==='검색어'))
  assert.ok(changes.some(change=>change.label==='세부 안내 · 이용'&&change.after==='변경된 가상 확인 내용'))
  assert.ok(changes.some(change=>change.label==='세부 안내 순서'&&change.after==='이용\n신청'))
  assert.ok(changes.some(change=>change.label==='준비 항목 순서'&&change.after==='다음 확인\n먼저 확인'))
})
