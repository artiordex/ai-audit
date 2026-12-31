import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { join } from 'node:path'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { accountService } from '../scripts/web-members.mjs'
import { initialDesk } from '../src/deskBackup.ts'
import { extractRecord } from '../src/memberRecord.ts'
import { receiptLimit, validReceipts } from '../src/alerts.ts'
import { resultPageSize } from '../src/resultPage.ts'
import { verifyRecommendationPagination } from './recommendations-scale-browser.mjs'

export async function verifyAlertScale(browser,directory,ids,today){
  const account=await accountService('sqlite://'+join(directory,'alerts.sqlite')+'?mode=rwc')
  let origin,context
  try {
    origin=await createWebOrigin({root:join(directory,'dist-web'),memberHandler:account.memberHandler})
    origin.listen(0,'127.0.0.1')
    await once(origin,'listening')
    const base='http://127.0.0.1:'+origin.address().port
    context=await browser.newContext({locale:'ko-KR',viewport:{width:320,height:850},acceptDownloads:false,serviceWorkers:'block'})
    const errors=[]
    await context.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin===base&&!url.pathname.startsWith('/api/'))return route.continue()
      errors.push('unexpected request')
      return route.abort()
    })
    async function request(path,method='GET',data){
      const reply=await context.request.fetch(base+'/member/'+path,{
        method,headers:{'X-Kguard-Request':'1',Origin:base},data,maxRedirects:0,timeout:10000,
      })
      assert.equal(reply.status(),200)
      return reply.json()
    }
    const {workspaceId}=await request('register','POST',{
      username:'test_'+randomBytes(5).toString('hex'),password:randomBytes(16).toString('hex'),company:'early',
    })
    const record=extractRecord(initialDesk(),'early')
    for(const id of ids)record.applications['early:'+id+':1']={stage:'awarded',next:today,
      due:{agreement:today,spending:today,settlement:today}}
    const total=ids.length*4
    assert.ok(total>receiptLimit)
    await request('desk','PUT',{workspaceId,revision:0,record})
    const page=await context.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror',()=>errors.push('page error'))
    page.on('download',()=>errors.push('download'))
    await page.clock.setFixedTime(new Date(today+'T12:00:00+09:00'))
    await page.goto(base+'/notifications/')
    const rows=page.locator('.alert-row')
    const batch=page.getByRole('button',{name:'이 페이지 읽음',exact:true})
    const pagination=page.getByRole('navigation',{name:'알림 페이지'})
    const next=pagination.getByRole('button',{name:'다음'})
    await batch.waitFor()
    await page.getByText(/최근 500건까지 저장/).waitFor()
    assert.equal(await page.getByRole('button',{name:'모두 읽음'}).count(),0)
    assert.equal(await rows.count(),resultPageSize)
    const seen=new Set()
    let writes=0
    const pages=Math.ceil(total/resultPageSize)
    for(let index=0;index<pages;index++){
      const entries=await rows.locator('a').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('href')+'|'+el.querySelector('strong').textContent))
      for(const value of entries)seen.add(value)
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      if(writes*resultPageSize<=receiptLimit){
        const saved=page.waitForResponse(r=>r.url()===base+'/member/desk'&&r.request().method()==='PUT')
        await batch.click()
        assert.equal((await saved).status(),200)
        await page.locator('.alert-row[data-read="false"]').first().waitFor({state:'hidden'})
        writes++
      }
      if(index+1<pages)await next.click()
    }
    assert.equal(seen.size,total)
    assert.ok(await next.isDisabled())
    const latest=await request('session')
    assert.equal(latest.revision,writes+1)
    assert.equal(latest.record.readAlerts.length,receiptLimit)
    assert.ok(validReceipts(latest.record.readAlerts,'early'))
    await page.reload()
    await batch.waitFor()
    await page.locator('.alert-toolbar h2 b').getByText((total-receiptLimit)+'건',{exact:true}).waitFor()
    assert.deepEqual(errors,[])
    console.log('모바일 알림',total,'건 ·',pages,'페이지 · 읽음 표시',receiptLimit,'건 보존 검증 통과')
  } finally {
    await context?.close()
    if(origin?.listening)await new Promise(resolve=>origin.close(resolve))
    await account.stop()
  }
}

export async function verifyRecommendationScale(browser,directory,fixture,today){
  const account=await accountService('sqlite://'+join(directory,'recommendations.sqlite')+'?mode=rwc')
  let origin,context
  try {
    origin=await createWebOrigin({root:join(directory,'dist-web'),memberHandler:account.memberHandler})
    origin.listen(0,'127.0.0.1')
    await once(origin,'listening')
    const base='http://127.0.0.1:'+origin.address().port
    context=await browser.newContext({locale:'ko-KR',viewport:{width:390,height:850},acceptDownloads:false,serviceWorkers:'block'})
    const errors=[]
    await context.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin===base&&!url.pathname.startsWith('/api/'))return route.continue()
      errors.push('unexpected request')
      return route.abort()
    })
    async function request(path,method='GET',data){
      const reply=await context.request.fetch(base+'/member/'+path,{
        method,headers:{'X-Kguard-Request':'1',Origin:base},data,maxRedirects:0,timeout:10000,
      })
      assert.equal(reply.status(),200)
      return reply.json()
    }
    const {workspaceId}=await request('register','POST',{
      username:'test_'+randomBytes(5).toString('hex'),password:randomBytes(16).toString('hex'),company:'early',
    })
    const desk=initialDesk()
    desk.profiles.early.preferences={audience:'sme',interests:['tech']}
    const record=extractRecord(desk,'early')
    await request('desk','PUT',{workspaceId,revision:0,record})
    const page=await context.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror',()=>errors.push('page error'))
    page.on('download',()=>errors.push('download'))
    await page.clock.setFixedTime(new Date(today+'T12:00:00+09:00'))
    await page.goto(base+'/mypage/')
    const report=await verifyRecommendationPagination(page,fixture)
    assert.equal((await page.goto(base+'/mentor/')).status(),200)
    await page.getByRole('switch',{name:'AI 멘토 개인화',exact:true}).waitFor()
    const answer=page.locator('.mentor-answer')
    const question=page.getByLabel('멘토에게 질문',{exact:true})
    const submit=page.getByRole('button',{name:'질문 보내기',exact:true})
    const recommendation=page.getByRole('button',{name:'내 조건에 맞는 지원사업과 지원제도를 추천해줘',exact:true})
    const inputs=[]
    async function ask(text){
      inputs.push(text)
      await question.fill(text)
      await submit.click()
      await page.waitForFunction(()=>document.querySelector('textarea[aria-label="멘토에게 질문"]')?.value==='')
      await answer.waitFor({state:'visible'})
    }
    const invalidRequest=request=>{
      const url=new URL(request.url())
      if(url.origin!==base||request.method()!=='GET'||url.search||url.pathname.startsWith('/api/')||
        url.pathname.startsWith('/member/')&&url.pathname!=='/member/session')errors.push('mentor request')
    }
    const socket=()=>errors.push('mentor websocket')
    page.on('request',invalidRequest)
    page.on('websocket',socket)
    try {
      await recommendation.click()
      await answer.getByRole('heading',{name:'내 조건에 맞는 추천',exact:true}).waitFor()
      const top=await answer.locator('.mentor-personal-item h3 a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
      assert.ok(JSON.stringify(top)===JSON.stringify(report.top),'mentor and web ranked recommendations differ')
      assert.ok(top.every(href=>!fixture.excluded.includes(href)))

      await ask('합성 대량 검증 오늘 마감 공고')
      await answer.getByText(/공고상 마감일.*해당하는 모집 공고가 없습니다/).waitFor()
      assert.equal(await answer.locator('a').count(),0)
      await ask('7일 이내 마감하는 합성 대량 검증 지원사업')
      await answer.locator('.mentor-note').filter({hasText:/공고상 마감일 기준으로 찾았습니다/}).waitFor()
      const dated=await answer.locator('.mentor-response h2 a').getAttribute('href')
      assert.ok(fixture.required.includes(dated)||fixture.excluded.includes(dated))

      const cases=[
        ['서울 부산 합성 대량 검증 지원사업 추천해줘',/지금 찾을 지역 하나/],
        ['예비창업자와 대학생 합성 대량 검증 지원사업 추천해줘',/지금 찾을 신청 대상 하나/],
        ['제주 합성 대량 검증 지원사업 추천해줘',/조건과 일치하는 근거/],
        ['부산 대학생 개인 합성 대량 검증 지원사업 추천해줘',/조건과 일치하는 근거/],
        ['서울 예비창업자 합성 대량 검증 지원사업 추천해줘',/조건과 일치하는 근거/],
        ['아무거나 추천해줘',/사업명이나 지역/],
      ]
      for(const [text,expected] of cases){
        await ask(text)
        await answer.getByText(expected).waitFor()
        assert.equal(await answer.locator('a').count(),0,'unrelated suggestion')
        assert.equal(await page.locator('.mentor-context').count(),0,'stale context remained')
      }
      await ask('언제까지야?')
      await answer.getByText(/사업명이나 지역/).waitFor()
      assert.equal(await answer.locator('a').count(),0)
      assert.ok(await page.evaluate(phrases=>{
        const entries=[JSON.stringify(history.state),...Object.values(localStorage),...Object.values(sessionStorage)]
        return phrases.every(phrase=>entries.every(value=>!value?.includes(phrase)))
      },inputs))
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }finally{
      page.off('request',invalidRequest)
      page.off('websocket',socket)
    }
    const latest=await request('session')
    assert.equal(latest.revision,1)
    assert.deepEqual(latest.record,record,'mentor changed saved profile')
    assert.deepEqual(errors,[])
    console.log('합성 추천',fixture.required.length,'건 포함 ·',fixture.excluded.length,'건 제외 · 웹/멘토 상위 3건 일치 및 모호한 질문',inputs.length,'건 검증 통과')
  } finally {
    await context?.close()
    if(origin?.listening)await new Promise(resolve=>origin.close(resolve))
    await account.stop()
  }
}
