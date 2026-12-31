import test from 'node:test'
import assert from 'node:assert/strict'
import { individualBenefits } from '../src/individualBenefits.ts'
import { regionalPrograms } from '../src/regionalPrograms.ts'
import { noticePeriod, noticeSource } from '../src/notices.ts'
import { describe, searchPublicNotice } from '../src/discovery.ts'
import { programIdentity } from '../src/curated-notices.ts'
import { individualGuide, isProfile, presets, purposes, screen } from '../src/company.ts'

const today='2026-12-27'
const personal={...presets.growth,preferences:{audience:'individual',interests:['living','employment']}}

test('personal interests and the nine-purpose profile survive structured validation',()=>{
  assert.equal(isProfile(personal),true)
  for(const audience of ['individual','youth']){
    assert.equal(isProfile({...personal,preferences:{audience,interests:Object.keys(purposes)}}),true)
    assert.equal(isProfile({...personal,preferences:{audience,interests:['living','living']}}),false)
    assert.equal(isProfile({...personal,preferences:{audience,interests:['employment','made-up']}}),false)
  }
})

test('individual guides are discoverable by vocabulary and point only to the corresponding public service',()=>{
  const services=new Map([
    ['job-support',['14920000086','구직촉진수당']],
    ['training-account',['14920000078','국민내일배움카드']],
    ['job-placement',['14900000003','구직등록확인증']],
    ['housing-benefit',['16130000040','주거급여']],
    ['student-work-scholarship',['13410000008','국가근로장학금']],
    ['school-expense',['13410000010','급식비']],
  ])
  assert.equal(individualBenefits.length,services.size)
  for(const n of individualBenefits){
    const [code,query]=services.get(n.id)
    assert.equal(individualGuide(n),true,n.id)
    assert.equal(searchPublicNotice(n,query),true,n.id)
    assert.equal(describe(n).purposes.some(p=>p==='living'||p==='employment'),true,n.id)
    assert.deepEqual(noticeSource(n),{url:'https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD='+code,label:'정부24',checked:today})
    services.delete(n.id)
  }
  assert.equal(services.size,0)
})

test('visitor text queries require evidence for each topic even when purpose groups overlap',()=>{
  const match=term=>[...individualBenefits,...regionalPrograms].filter(n=>searchPublicNotice(n,term)).map(n=>n.id)
  for(const [term,id] of [
    ['주거','housing-benefit'],['주거급여신청','housing-benefit'],['취업훈련','training-account'],
    ['대학생장학금','student-work-scholarship'],['구직등록','job-placement'],['청년카페','nowon-cafe'],
    ['스마트 공장','smart-manufacturing'],['경주 청년창업지원','gyeongju-golden'],['교육비신청','school-expense'],
  ])assert.deepEqual(match(term),[id],term)
  for(const term of ['청년주거','청년월세','부산 청년카페','대학생 주거','합성미등록 장학금'])assert.deepEqual(match(term),[],term)
})

test('government editorial dates are not application periods or confirmations of eligibility',()=>{
  for(const n of individualBenefits){
    assert.equal(n.kind,'benefit')
    assert.equal(n.published,'')
    assert.equal(n.start,undefined)
    assert.equal(n.end,undefined)
    assert.equal(noticePeriod(n),n.id==='student-work-scholarship'?
      '학기별 신청 기간은 한국장학재단에 확인':'신청 일정은 담당 기관에 확인')
    for(const profile of [personal,presets.team,presets.early]){
      const review=screen(n,profile,[],today)
      assert.equal(review.timing,'benefit')
      assert.equal(review.verdict,'unknown')
      assert.ok(review.days==null)
      assert.ok(review.reasons.length>=2)
      assert.ok(review.reasons.every(reason=>reason.label==='추가 확인'))
    }
  }
})

test('local residency is reviewed separately from headquarters and manufacturing criteria',()=>{
  assert.equal(regionalPrograms.length,4)
  for(const n of regionalPrograms){
    assert.equal(programIdentity(n.source.bizinfo,'support',regionalPrograms)?.baseline,n)
    assert.equal(programIdentity(n.source.bizinfo,'benefit',regionalPrograms),undefined)
    const company=screen(n,presets.early,[],today)
    assert.equal(company.timing,'open')
    assert.equal(company.verdict,n.id==='smart-manufacturing'?'miss':'unknown')
    assert.equal(screen(n,personal,[],today).verdict,'unknown')
    assert.equal(screen(n,presets.growth,[],today).verdict,'unknown')
  }
})
