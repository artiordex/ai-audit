import assert from 'node:assert/strict'
import test from 'node:test'
import { searchPortals } from '../src/publicPortals.ts'
import { initialCollectionFilters, restoreCollectionFilters } from '../src/useDiscoveryState.ts'

const lookup=(term,filters={})=>searchPortals({...initialCollectionFilters('search'),term,...filters})
const labels=(term,filters)=>lookup(term,filters).map(portal=>portal.label)

test('public portals keep nationwide and Seoul-only youth searches distinct',()=>{
  assert.deepEqual(labels('청년 월세'),['온통청년','복지로','정부24'])
  assert.deepEqual(labels('합성미수록 청년월세',{region:'서울'}),['온통청년','청년몽땅정보통','복지로'])
  assert.deepEqual(labels('서울시 청년 월세'),['온통청년','청년몽땅정보통','복지로'])
  for(const term of ['부산 청년 주거','서울 제외 청년 월세','서울과 인천 대학생']){
    assert.ok(!labels(term,{region:'서울'}).includes('청년몽땅정보통'))
  }
  assert.ok(!labels('서울 청년창업',{region:'대구'}).includes('청년몽땅정보통'))
})

test('independent portal links never carry input data or credentials',()=>{
  assert.deepEqual(labels('예비창업 사업화 자금'),['K-Startup','기업마당'])
  assert.deepEqual(labels('기초생활 돌봄'),['복지로','정부24'])
  assert.deepEqual(labels('개인정보 보호법 시행령'),['국가법령정보센터'])
  assert.deepEqual(labels('미수록 정책 소식'),['대한민국 정책브리핑'])
  assert.deepEqual(labels('  '),[])
  const all=new Set()
  for(const term of ['서울 청년 복지','청년 임대','소상공인 창업','정책 소식','의무 규정','정부 서비스']){
    const results=lookup(term+' 합성검색어')
    assert.ok(results.length>0&&results.length<=3)
    for(const portal of results){
      const url=new URL(portal.href)
      assert.equal(url.protocol,'https:')
      assert.equal(url.href,'https://'+url.hostname+'/')
      all.add(url.hostname)
    }
  }
  assert.equal(all.size,8)
})

test('a sensitive synthetic term cannot reach portal recommendations or restored search filters',()=>{
  const term='창업 test-user@example.invalid'
  assert.deepEqual(labels(term),[])
  assert.equal(restoreCollectionFilters({term},'search').term,'')
  assert.equal(restoreCollectionFilters({term:'비밀번호 재설정 정책'},'search').term,'비밀번호 재설정 정책')
})

test('financial disclosure hints use the DART home page without search terms or unrelated portal suggestions',()=>{
  for(const term of ['DART','Open DART','ＤａＲＴ 공시','전자 공시','사업 보고서','연결 재무제표','기업 분석','영업이익','부채 비율']){
    assert.deepEqual(lookup(term),[{label:'전자공시시스템 DART',href:'https://dart.fss.or.kr/'}])
  }
  for(const term of ['공시지가','공시송달','사업계획서','dartboard','다트 게임']){
    assert.ok(!labels(term).includes('전자공시시스템 DART'))
  }
  for(const term of ['DART test-company@example.invalid','전자공시 인증 번호 000000','재무제표 test-user@example.invalid']){
    assert.deepEqual(lookup(term),[])
    assert.equal(restoreCollectionFilters({term},'search').term,'')
  }
})
