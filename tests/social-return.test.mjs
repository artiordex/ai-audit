import assert from 'node:assert/strict'
import test from 'node:test'
import { socialReturnPath } from '../src/socialReturn.ts'
import { awardKeys, documentLabels } from '../src/company.ts'
import { paths } from '../src/library.ts'
import { sourceNames } from '../src/sourceRegistry.ts'
import { socialFlow, socialSettings } from '../scripts/social.mjs'

const origin='http://127.0.0.1:4180'
const notice='/support/seoul-ir/'
const plan='/plans/?notice=seoul-ir&v=1'

async function callback(path) {
  const mock=socialFlow(socialSettings('demo'),{request:()=>{throw Error('unexpected request')}})
  const started=mock.begin(origin,'',{intent:'register',company:'early',provider:'kakao',path})
  const cookies=started.cookies.map(line=>line.split(';')[0]).join('; ')
  const local=new URL(started.url)
  assert.equal(local.origin,origin)
  assert.ok(!local.searchParams.has('path'))
  const result=await mock.finish(origin,cookies,local.pathname+local.search)
  assert.ok(result.identity)
  return result.path
}

test('social return preserves only canonical page and plan identifiers',async()=>{
  for(const page of Object.values(paths)){
    const path=page==='/'?page:page+'/'
    assert.equal(socialReturnPath(path,'?label=synthetic'),path)
    assert.equal(await callback(path),path)
  }
  assert.equal(socialReturnPath('/plans/','?tracking=synthetic&v=1&notice=seoul-ir'),plan)
  assert.equal(await callback(plan),plan)
  for(const search of ['?notice=not-public&v=1','?notice=seoul-ir&v=0001','?notice=seoul-ir&v=1&v=1',
    '?notice=seoul-ir&v=1&notice=gangwon-ir','?notice=seoul-ir&v=0','?notice=startup-education&v=1']){
    assert.equal(socialReturnPath('/plans/',search),'/plans/')
  }
  assert.equal(socialReturnPath('/support/unlisted/',''),'/')
  assert.equal(socialReturnPath('//',''),'/')
  assert.equal(socialReturnPath('/laws/law-12345/','?private=1'),'/laws/law-12345/')
})

test('통합 검색으로 돌아올 때 출처 키만 허용한다',async()=>{
  for(const source of Object.keys(sourceNames)){
    const path='/search/?source='+source
    assert.equal(socialReturnPath('/search/','?term=example&source='+source),path)
    assert.equal(await callback(path),path)
  }
  for(const query of ['?source=constructor','?source=law&source=mss','?source=test','?source=law%23text','?source=gov%26text%3Dterm']){
    assert.equal(socialReturnPath('/search/',query),'/search/')
    assert.equal(await callback('/search/'+query),'/')
  }
  assert.equal(await callback('/search/?source=mss&text=example'),'/')
})

test('edition returns keep their exact version and supported field, without other query data',async()=>{
  const targets=['record','conditions','stage','next','documents','check-14','award-check-1',
    ...awardKeys.map(k=>'due-'+k),...Object.keys(documentLabels).map(k=>'document-'+k)]
  for(const name of targets){
    const search='?work=1&version=4&focus='+name
    const safe=socialReturnPath(notice,search+'&tracking=synthetic')
    assert.equal(safe,notice+search)
    assert.equal(await callback(safe),safe)
  }
  for(const search of ['?version=1&version=2&work=1','?work=1&version=0','?work=0&version=1','?version=1','?focus=stage']){
    assert.equal(socialReturnPath(notice,search),'/saved/')
  }
  assert.equal(socialReturnPath(notice,'?work=1&version=5&focus=unlisted'),notice+'?work=1&version=5')
  assert.equal(socialReturnPath(notice,'?work=1'),notice+'?work=1')
  for(const direct of [plan+'&label=synthetic',notice+'?work=1&version=1&focus=unknown',
    notice+'?work=1&version=1&version=1',notice+'?work=1&version=1#other',notice+'\n','/mypage/extra/']){
    assert.equal(await callback(direct),'/')
  }
})
