import test from 'node:test'
import assert from 'node:assert/strict'
import {advise} from '../src/mentor.ts'
import {audit,items} from '../scripts/web-catalog.mjs'

const reference=items.find(item=>item.id==='seoul-ir')
const date='2026-12-27'
const example={...reference.n,published:'2026-11-26',source:{...reference.n.source,checked:'2026-11-27'}}
const current=(fields={})=>advise('오늘 신청 가능한 지원사업',[{...reference,n:{...example,...fields}}],undefined,date)

test('mentor distinguishes calendar-day availability from unsupported current recommendations',()=>{
  assert.equal(current().suggestions.length,1)
  for(const fields of [
    {source:{...example.source,checked:'2026-11-26'}},
    {source:{...example.source,checked:'2026-12-28'}},
    {source:{...example.source,checked:'2026-02-29'}},
    {published:'2026-12-28'},{published:'2026-12-01'},{published:''},
    {start:'2027-01-01'},{end:'2027-02-30'},{start:undefined},{end:undefined},
    {local:{status:'closed'}},{status:'cancelled'},
  ]){
    const result=current(fields)
    assert.equal(result.suggestions.length,0)
  }
  const stale={...reference,n:{...example,source:{...example.source,checked:'2026-11-26'}}}
  assert.equal(advise('지원사업 추천',[stale],undefined,date).suggestions.length,0)
  assert.equal(advise('언제까지야?',[stale],stale.id,date).suggestions[0].id,stale.id)
})

test('public build review age is computed using the same Korean calendar as discovery',()=>{
  const checked=audit('2026-12-27').checkedThrough
  const after=days=>new Date(Date.parse(checked)+days*86_400_000).toISOString().slice(0,10)
  assert.ok(audit(after(30)).review.length<items.length)
  assert.equal(audit(after(31)).review.length,items.length)
  assert.equal(audit(after(31)).open,0)
  assert.throws(()=>audit('2027-02-29'))
})
