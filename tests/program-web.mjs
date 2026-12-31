import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { child, intake, prepareClone, scratch } from './program-fixture.mjs'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { initialDesk } from '../src/deskBackup.ts'
import { dateToday, fmt } from '../src/logic.ts'
import { executablePath } from './chromium.mjs'

const today=dateToday()
const dateFromToday=days=>new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10)
const extended=dateFromToday(30)
const original=dateFromToday(7)

// Unmistakably synthetic sources. No documents are retrieved from these IDs.
const amendedOrigin='PBLN_999999999991101'
const cancelledOrigin='PBLN_999999999991102'
const amendedName='합성 정정검증 지원사업'
const latestName='합성 정정검증 확대 지원사업'
const cancelledName='합성 취소검증 지원사업'

function sample(bizinfo,title) {
  return {
    kind:'support',title,agency:'가상 시험기관',summary:'수신과 웹 반영 검증용 합성 공고입니다.',
    published:dateFromToday(-3),source:{bizinfo,checked:dateFromToday(-1)},
    guide:{target:'서울 중소기업',method:'합성 지원',purposes:['tech'],keywords:['합성 검증'],
      details:[['시험 절차','공고 판본 및 진행 기록을 확인합니다.']]},
    start:dateFromToday(-3),end:original,benefit:'최초 시험 지원 범위',
    rules:{region:'서울',size:'small',verify:['세부 조건 확인']},
    checklist:['최초 확인 항목','공고 조건 확인'],
    version:1,status:'active',
  }
}

const first=sample(amendedOrigin,amendedName)
const second=sample(cancelledOrigin,cancelledName)
const seeded={...sample('PBLN_999999999991103','합성 기존 공고'),id:'seeded-example'}
const changed={
  ...first,title:latestName,version:2,published:dateFromToday(-1),source:{bizinfo:amendedOrigin,checked:today},
  end:extended,benefit:'변경된 시험 지원 범위',checklist:[...first.checklist,'정정 공고 추가 확인'],
}
const cancelled={...second,version:2,published:dateFromToday(-1),source:{bizinfo:cancelledOrigin,checked:today},status:'cancelled'}

function guidance(kind,origin,title) {
  const {start,end,...record}=sample(origin,title)
  return {...record,kind,...(kind==='benefit'?{period:'이용기관에 확인'}:{})}
}
function revisionOf(record,changes) {
  return {...record,version:2,published:dateFromToday(-1),source:{...record.source,checked:today},...changes}
}
const benefit=guidance('benefit','PBLN_999999999991104','합성 장비 이용 제도')
const withdrawnBenefit=guidance('benefit','PBLN_999999999991105','합성 철회검증 제도')
const policy=guidance('policy','PBLN_999999999991106','합성 창업 기술 정책')
const withdrawnPolicy=guidance('policy','PBLN_999999999991107','합성 철회검증 정책')
const guidanceSet=[benefit,withdrawnBenefit,policy,withdrawnPolicy]
const revisedGuidance=[
  revisionOf(benefit,{period:undefined,start:dateFromToday(-1),end:dateFromToday(4),guide:{...benefit.guide,method:'변경된 이용 절차'}}),
  revisionOf(withdrawnBenefit,{status:'cancelled'}),
  revisionOf(policy,{summary:'정책 안내 변경을 검증하는 합성 요약입니다.',checklist:['새 확인 항목','정책별 조건 확인']}),
  revisionOf(withdrawnPolicy,{status:'cancelled'}),
]

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'program-web-'))
let server
let browser
try {
  await prepareClone(directory,{seeded})
  const inserted=await intake(directory,'initial.json',[first,second])
  assert.equal(inserted.applied,true)
  assert.equal(inserted.added,2)
  assert.equal(inserted.total,2)
  const revised=await intake(directory,'revisions.json',[changed,cancelled])
  assert.equal(revised.applied,true)
  assert.equal(revised.added,2)
  assert.equal(revised.total,4)
  assert.equal(revised.cancelled,1)
  const {id:seededId,...seed}=seeded
  await intake(directory,'mapped.json',[{...seed,version:2,title:'합성 기존 공고 연장',end:extended}])
  const guidanceAdded=await intake(directory,'guidance.json',guidanceSet,2)
  assert.equal(guidanceAdded.added,4)
  const guidanceChanged=await intake(directory,'revised-guidance.json',revisedGuidance,2)
  assert.equal(guidanceChanged.added,4)
  // The archive reports current withdrawals across all batches and kinds.
  assert.equal(guidanceChanged.cancelled,revised.cancelled+2)

  const archive=JSON.parse(await readFile(join(directory,'data','kpick-programs.json'),'utf8'))
  const revisedId=archive.find(e=>e.source.bizinfo===amendedOrigin&&e.version===2)?.id
  const cancelledId=archive.find(e=>e.source.bizinfo===cancelledOrigin&&e.version===2)?.id
  assert.match(revisedId,/^kp-[a-z]{15}$/)
  assert.match(cancelledId,/^kp-[a-z]{15}$/)
  assert.equal(archive.find(e=>e.source.bizinfo===amendedOrigin&&e.version===1)?.id,revisedId)
  const revisedPath='/support/'+revisedId+'/'
  const cancelledPath='/support/'+cancelledId+'/'
  const guides=guidanceSet.map(record=>{
    const matches=archive.filter(e=>e.source.bizinfo===record.source.bizinfo).sort((a,b)=>a.version-b.version)
    const id=matches[0].id
    assert.match(id,/^kp-[a-z]{15}$/)
    assert.deepEqual(matches.map(e=>[e.id,e.kind,e.version]),[[id,record.kind,1],[id,record.kind,2]])
    return {id,path:(record.kind==='policy'?'/policy/':'/benefits/')+id+'/',notice:matches[1]}
  })
  const [aid,removedAid,brief,removedBrief]=guides

  // Check a populated JSON store through both the compiler and member ranking.
  await child(directory,'node_modules/typescript/bin/tsc',['--noEmit'])
  await child(directory,'--input-type=module',['-e',`
    import assert from 'node:assert/strict'
    import { items } from './scripts/web-catalog.mjs'
    import { recommend } from './src/recommendations.ts'
    import { presets } from './src/company.ts'
    import { initialDesk } from './src/deskBackup.ts'
    import { memberAlerts } from './src/alerts.ts'
    import { impactReviewTargets } from './src/impactReview.ts'
    import { dateToday } from './src/logic.ts'
    import { forMentor } from './src/library.ts'
    const picks=recommend(items,{...presets.early,preferences:{audience:'sme',interests:['tech']}},[])
    const incoming=picks.filter(p=>p.item.id.startsWith('kp-')||p.item.id==='seeded-example')
    assert.deepEqual(incoming.map(p=>p.item.kind).sort(),['benefit','support','support'])
    assert.ok(incoming.every(p=>p.item.n.version===2&&p.item.n.status==='active'&&p.item.n.previous?.version===1))
    const guides=items.filter(item=>item.id.startsWith('kp-')&&item.kind!=='support')
    assert.equal(guides.length,4)
    assert.ok(guides.every(item=>forMentor(item)===(item.n.status==='active')))
    const brief=guides.find(item=>item.kind==='policy'&&item.n.status==='active')
    const desk=initialDesk()
    desk.saved=guides.filter(item=>item.id!==brief.id).map(item=>'early:'+item.id)
    const oldKey='early:policy:'+brief.id+':1:0'
    desk.impactReviews={[oldKey]:{stage:'reviewing',due:dateToday(),next:'',followup:'none'}}
    const tasks=impactReviewTargets(items,[],desk,[])
    assert.equal(tasks.filter(row=>row.href===brief.href).length,2)
    assert.ok(tasks.filter(row=>row.href===brief.href).every(row=>row.key.startsWith('early:policy:'+brief.id+':2:')))
    const alerts=memberAlerts(items,desk,[],dateToday(),[])
    assert.ok(!alerts.some(row=>row.reviewKey===oldKey))
    const labels=alerts.filter(row=>row.group==='change').map(row=>row.label).sort()
    assert.deepEqual(labels,['정책 안내 변경','정책 안내 철회','제도 안내 변경','제도 안내 철회'].sort())
    assert.ok(alerts.some(row=>row.group==='due'&&row.label.startsWith('이용 기간 종료')))
    assert.deepEqual(Object.keys(desk.impactReviews),[oldKey])
  `])
  await child(directory,'scripts/web-build.mjs')
  // A duplicate field in a hand-edited archive must not silently override a
  // reviewed value during native JSON import, even if the last value is valid.
  const file=join(directory,'data','kpick-programs.json')
  const home=join(directory,'dist-web','index.html')
  const before=await readFile(home,'utf8')
  const valid=await readFile(file,'utf8')
  const duplicate=valid.replace('"title":','"title":"SYNTHETIC_UNPUBLISHED","title":')
  assert.ok(valid!==duplicate)
  await writeFile(file,duplicate)
  await assert.rejects(child(directory,'scripts/web-build.mjs'),error=>
    !String(error.stderr).includes('SYNTHETIC_UNPUBLISHED')&&/중복/.test(error.stderr))
  assert.ok(before===await readFile(home,'utf8'))
  await writeFile(file,valid)
  server=await createWebOrigin({root:join(directory,'dist-web')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:await executablePath()})
  const context=await browser.newContext({
    locale:'ko-KR',viewport:{width:390,height:850},acceptDownloads:false,serviceWorkers:'block',
  })
  const errors=[]
  await context.route('**/*',route=>{
    const request=route.request()
    const url=new URL(request.url())
    if (url.origin===base && request.method()==='GET' && !url.pathname.startsWith('/api/')) return route.continue()
    errors.push('unexpected request')
    return route.abort()
  })
  const page=await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror',()=>errors.push('page error'))
  page.on('download',()=>errors.push('unexpected download'))

  async function visit(path) {
    assert.equal((await page.goto(base+path)).status(),200)
    await page.locator('main h1').waitFor()
  }
  async function search(term) {
    await page.getByLabel('정책 검색',{exact:true}).fill(term)
    await page.getByRole('button',{name:'검색하기',exact:true}).click()
  }
  const card=path=>page.locator('.find-card').filter({has:page.locator('.find-open[href="'+path+'"]')})

  await visit('/support/'+seededId+'/')
  await page.getByRole('heading',{level:1,name:'합성 기존 공고 연장'}).waitFor()
  assert.ok((await page.locator('.read-period').innerText()).includes(fmt(extended)))
  await visit('/support/')
  // Create a record for v1 only. The bookmark for the cancelled program must
  // remain visible after cancellation but must not create a recruitment deadline.
  const oldKey='early:'+revisedId+':1'
  const desk=initialDesk()
  desk.saved.push('early:'+cancelledId)
  desk.steps.push(oldKey+':0')
  for(const {id} of guides)desk.steps.push('early:'+id+':1:0')
  desk.applications[oldKey]={stage:'preparing',next:dateFromToday(2)}
  await page.evaluate(record=>localStorage.setItem('kguard.web.v1',JSON.stringify(record)),desk)
  await page.reload()
  await page.locator('main h1').waitFor()

  await search('합성 정정검증')
  await card(revisedPath).waitFor()
  assert.equal(await card(revisedPath).count(),1)
  assert.equal(await card(revisedPath).locator('.find-open').innerText(),latestName)
  assert.ok((await card(revisedPath).innerText()).includes(changed.benefit))
  await card(revisedPath).locator('.find-open').click()
  await page.getByRole('heading',{level:1,name:latestName,exact:true}).waitFor()
  assert.equal(new URL(page.url()).pathname,revisedPath)
  assert.ok((await page.locator('.read-period').innerText()).includes(fmt(extended)))
  await page.locator('.diff-block').getByText(fmt(original),{exact:true}).waitFor()
  await page.locator('.diff-block').getByText(fmt(extended),{exact:true}).waitFor()
  assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).inputValue(),'watch')
  assert.equal(await page.locator('.checklist input:checked').count(),0)

  await visit('/support/')
  await search('합성 취소검증')
  await card(cancelledPath).waitFor()
  assert.match(await card(cancelledPath).innerText(),/취소/)
  await page.getByLabel('모집 상태',{exact:true}).selectOption('open')
  await card(cancelledPath).waitFor({state:'hidden'})
  await page.getByLabel('모집 상태',{exact:true}).selectOption('all')
  await card(cancelledPath).locator('.find-open').click()
  await page.getByRole('heading',{level:1,name:cancelledName,exact:true}).waitFor()
  assert.match(await page.locator('.read-period').innerText(),/취소/)
  await page.locator('.read-cancelled').waitFor()
  assert.equal(await page.getByRole('link',{name:'AI 멘토에게 질문',exact:true}).count(),0)
  assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).count(),0)
  assert.equal(await page.locator('.checklist input').count(),0)

  await visit('/saved/')
  await card(revisedPath).getByText('이전 판본 기록 1건',{exact:true}).waitFor()
  await card(cancelledPath).waitFor()
  // Neither an obsolete recruitment deadline nor a cancelled one should be
  // regenerated. An explicitly entered follow-up for v1 must be preserved.
  assert.equal(await page.locator('.agenda-row[data-agenda-kind="deadline"]').count(),0)
  const followup=page.locator('.agenda-row[data-agenda-kind="followup"]')
  await followup.locator('.agenda-link[href="'+revisedPath+'?work=1&version=1"]').waitFor()
  assert.equal(await followup.locator('time').getAttribute('datetime'),dateFromToday(2))
  await card(revisedPath).locator('.find-open').click()
  const history=page.getByRole('region',{name:'이전 판본 기록'})
  const old=history.locator('#notice-record-v1')
  await old.waitFor()
  await old.locator('summary').click()
  assert.ok(await old.evaluate(el=>el.open))
  assert.match(await old.innerText(),/신청 준비 중/)
  await old.locator('.version-checks li').filter({hasText:'최초 확인 항목'})
    .getByText('확인 완료',{exact:true}).waitFor()
  assert.equal(await page.locator('.checklist input:checked').count(),0)
  assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).inputValue(),'watch')

  await visit('/saved/')
  await page.locator('.agenda-link[href="'+revisedPath+'?work=1&version=1"]').click()
  await page.locator('#notice-record-v1[open]').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('version'),'1')

  for(const {id,path,notice} of guides) {
    await visit(path+'?work=1&version=1')
    await page.getByRole('heading',{name:notice.title,level:1,exact:true}).waitFor()
    assert.equal(await page.getByLabel('신청 상태 기록',{exact:true}).count(),0)
    assert.equal(await page.locator('.checklist input:checked').count(),0)
    const prior=page.locator('.archived-records #notice-record-v1[open]')
    await prior.waitFor()
    assert.ok((await prior.innerText()).includes('최초 확인 항목'))
    assert.doesNotMatch(await prior.innerText(),/신청 단계|선정 후 확인|당시 신청 준비/)
    assert.equal(await prior.locator('input,select,textarea,button').count(),0)
    assert.equal(await prior.getByText('확인 완료',{exact:true}).count(),1)
    const listing=await page.locator('.read-period').innerText()
    if(id===aid.id||id===brief.id) {
      assert.equal(await page.locator('.checklist input').count(),2)
      assert.ok(listing.includes(id===aid.id?fmt(notice.end):'개별 공고에서 확인'))
      const diff=await page.locator('.diff-block').innerText()
      assert.ok(diff.includes(id===aid.id?'변경된 이용 절차':notice.summary))
      assert.equal(await page.getByRole('link',{name:'AI 멘토에게 질문'}).count(),1)
    } else {
      assert.equal(listing,id===removedAid.id?'제도 안내 철회':'정책 안내 철회')
      assert.match(await page.locator('.read-cancelled').innerText(),/운영 여부/)
      assert.equal(await page.locator('.checklist input').count(),0)
      assert.equal(await page.getByRole('link',{name:'AI 멘토에게 질문'}).count(),0)
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await visit('/benefits/')
  await card(removedAid.path).getByText('제도 안내 철회',{exact:true}).first().waitFor()
  await visit('/policy/')
  await card(removedBrief.path).getByText('정책 안내 철회',{exact:true}).first().waitFor()
  await visit(aid.path)
  await page.locator('.checklist input').first().check()
  await visit('/saved/')
  const deadline=page.locator('.agenda-row[data-agenda-kind="deadline"]')
  assert.equal(await deadline.count(),1)
  assert.match(await deadline.innerText(),/이용 기간 종료/)
  assert.doesNotMatch(await deadline.innerText(),/접수 마감/)

  const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('kguard.web.v1')))
  assert.ok(persisted.steps.includes(oldKey+':0'))
  assert.equal(persisted.applications[oldKey].stage,'preparing')
  assert.equal(persisted.applications[oldKey].next,dateFromToday(2))
  assert.equal(Object.hasOwn(persisted.applications,'early:'+revisedId+':2'),false)
  for(const {id} of guides) {
    assert.ok(persisted.steps.includes('early:'+id+':1:0'))
    assert.equal(persisted.steps.includes('early:'+id+':2:0'),id===aid.id)
  }
  assert.deepEqual(errors,[])
  console.log('Kpick 합성 지원사업·지원제도·정책 인계, 정정·취소·철회, 이전 판본과 알림 웹 검증 통과')
} finally {
  try {
    await browser?.close()
  } finally {
    try {
      if (server?.listening) await new Promise(resolve=>server.close(resolve))
    } finally {
      await rm(directory,{recursive:true,force:true})
    }
  }
}
