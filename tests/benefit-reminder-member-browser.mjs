import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// A personal member's own benefit reminder is independent of interest,
// preparation checks, institutional deadlines and other member records.
export async function verifyBenefitReminders(client){
  const {page,button,fit,go,auth,logout}=await client(390)
  const primary='benefit_'+randomBytes(5).toString('hex')
  const secondary='benefit_'+randomBytes(5).toString('hex')
  const detail='/benefits/housing-benefit/'
  const work=detail+'?work=1&version=1&focus=next'
  const taskLink=detail+'?work=1&version=1&focus=check-1'
  const first='2026-12-28'
  const second='2026-12-31'
  const key='early:housing-benefit:1'
  const date=target=>target.getByLabel('제도 확인일',{exact:true})
  const check=target=>target.locator('input[data-work-target="check-0"]')
  const interest=target=>target.getByRole('button',{name:'관심 저장',exact:true})
  const sync=target=>target.locator('header.home-top').getByText('내 기록 동기화됨',{exact:true}).waitFor({state:'attached'})
  const agenda=target=>target.locator('.agenda-row[data-agenda-kind="followup"]').filter({
    has:target.locator('a.agenda-link[href="'+work+'"]'),
  })
  const card=target=>target.locator('.find-card').filter({has:target.locator('a.find-open[href="'+detail+'"]')})
  const upcoming=target=>target.locator('.my-activity a.my-row[href="'+work+'"]')
  const continuation=target=>target.locator('.my-activity a.my-row[href="'+taskLink+'"]')
  const activityCount=target=>target.locator('.my-summary > div').filter({
    has:target.getByText('이어서 확인',{exact:true}),
  }).locator('strong')
  const alert=target=>target.locator('.alert-row[data-group="due"]').filter({
    has:target.locator('a[href="'+work+'"]'),
  })
  let lastShape
  const observed=new Map()
  page.context().on('request',request=>{
    if(request.method()!=='PUT'||new URL(request.url()).pathname!=='/member/desk')return
    try{
      const application=request.postDataJSON()?.record?.applications?.[key]
      if(application===undefined){lastShape='empty';return}
      const exact=application.stage==='watch'&&typeof application.next==='string'&&
        Object.keys(application).sort().join(',')==='next,stage'
      lastShape=exact?'date':'invalid'
      if(application.next===first||application.next===second)observed.set(application.next,exact)
    }catch{lastShape='invalid'}
  })
  async function personal(setup){
    await setup.getByText('일반 개인',{exact:true}).click()
    await button('다음').click()
    await button('주거·생활').click()
    await button('맞춤 설정 저장').click()
  }
  async function expectDate(target,value){
    await date(target).waitFor()
    assert.equal(await date(target).inputValue(),value)
  }
  async function savedReminder(value){
    await go('/saved/')
    await sync(page)
    await agenda(page).waitFor()
    assert.equal(await agenda(page).locator('time').getAttribute('datetime'),value)
    assert.match(await agenda(page).innerText(),/제도 확인일/)
    await card(page).locator('time[datetime="'+value+'"]').waitFor()
    assert.equal(await page.locator('.agenda-row[data-agenda-kind="deadline"]').count(),0)
    await fit()
  }
  async function myReminder(value){
    await go('/mypage/')
    await sync(page)
    await upcoming(page).waitFor()
    assert.match(await upcoming(page).innerText(),/제도 확인일/)
    assert.ok((await upcoming(page).innerText()).includes(value.replaceAll('-','.')))
    assert.equal(await page.locator('.my-activity a.my-row[href*="focus=stage"]').count(),0)
    await continuation(page).waitFor()
    assert.match(await continuation(page).innerText(),/제도 확인 1\/3/)
    assert.equal(await activityCount(page).innerText(),'1건')
    assert.equal(await page.locator('.my-links').getByRole('link',{name:'지원제도 찾기',exact:true}).getAttribute('href'),'/benefits/')
  }
  async function dueAlerts(){
    await go('/notifications/')
    await sync(page)
    await button('마감·일정').click()
  }

  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'))
  await go(detail)
  await auth(primary,true,personal)
  await sync(page)
  await expectDate(page,'')
  assert.equal(await check(page).isChecked(),false)
  assert.equal(await interest(page).getAttribute('aria-pressed'),'false')
  assert.equal(await page.locator('.read-work .application,input[type=file],a[download]').count(),0)
  assert.equal(await date(page).getAttribute('data-work-target'),'next')

  const tab=await page.context().newPage()
  tab.setDefaultTimeout(8000)
  try{
    await tab.goto(page.url())
    await sync(tab)
    await expectDate(tab,'')
    await date(page).fill(first)
    await sync(page)
    assert.equal(observed.get(first),true,'reminder payload is not a watch/next pair')
    await check(page).check()
    await sync(page)
    assert.equal(await interest(page).getAttribute('aria-pressed'),'false')
    await savedReminder(first)
    await myReminder(first)

    await dueAlerts()
    const row=alert(page)
    await row.waitFor()
    assert.equal(await row.locator('time').getAttribute('datetime'),first)
    assert.equal(await row.getAttribute('data-read'),'false')
    assert.match(await row.innerText(),/제도 확인일 · 내일/)
    await row.locator('a').click()
    await page.locator('input[type=date][data-work-target="next"]:focus').waitFor()
    const returned=new URL(page.url())
    assert.equal(returned.pathname+returned.search,work)
    await expectDate(page,first)
    assert.ok(await check(page).isChecked())
    await date(page).fill(second)
    await sync(page)
    assert.equal(observed.get(second),true)

    // Interest is separate: adding and removing a bookmark keeps the reminder
    // and the already checked preparation item.
    await interest(page).click()
    await sync(page)
    assert.equal(await interest(page).getAttribute('aria-pressed'),'true')
    await interest(page).click()
    await sync(page)
    assert.equal(await interest(page).getAttribute('aria-pressed'),'false')
    await expectDate(page,second)
    assert.ok(await check(page).isChecked())
    await tab.reload()
    await sync(tab)
    await expectDate(tab,second)
    assert.ok(await check(tab).isChecked())
    assert.equal(await interest(tab).getAttribute('aria-pressed'),'false')

    await savedReminder(second)
    await myReminder(second)
    await dueAlerts()
    await row.waitFor()
    assert.equal(await row.locator('time').getAttribute('datetime'),second)
    assert.equal(await row.getAttribute('data-read'),'false','new reminder date inherited the previous receipt')
    await row.locator('a').click()
    await page.locator('input[data-work-target="next"]:focus').waitFor()
    await expectDate(page,second)

    // Return to the regular detail view so account controls are at the top,
    // rather than re-running the work link's focus on the guest screen.
    await go(detail)
    await sync(page)
    await logout()
    await tab.locator('header.home-top').getByRole('button',{name:'로그인',exact:true}).waitFor()
    await expectDate(tab,'')
    assert.equal(await check(tab).isChecked(),false)
  }finally{await tab.close()}

  await auth(secondary,true,personal)
  await sync(page)
  await expectDate(page,'')
  assert.equal(await check(page).isChecked(),false)
  assert.equal(await interest(page).getAttribute('aria-pressed'),'false')
  await go('/saved/')
  await sync(page)
  assert.equal(await agenda(page).count(),0)
  assert.equal(await card(page).count(),0)
  await dueAlerts()
  assert.equal(await alert(page).count(),0)
  await logout()

  await go(detail)
  await auth(primary)
  await sync(page)
  await expectDate(page,second)
  assert.ok(await check(page).isChecked())
  await button('제도 확인일 지우기').click()
  await sync(page)
  await page.locator('input[data-work-target="next"]:focus').waitFor()
  await expectDate(page,'')
  assert.equal(lastShape,'empty','cleared reminder remained in the member application record')
  assert.ok(await check(page).isChecked())
  assert.equal(await interest(page).getAttribute('aria-pressed'),'false')
  await page.reload()
  await sync(page)
  await expectDate(page,'')
  assert.ok(await check(page).isChecked())
  await go('/saved/')
  await sync(page)
  await card(page).waitFor()
  assert.equal(await agenda(page).count(),0)
  assert.equal(await card(page).locator('.saved-next time').count(),0)
  await go('/mypage/')
  await sync(page)
  assert.equal(await upcoming(page).count(),0)
  await continuation(page).waitFor()
  assert.match(await continuation(page).innerText(),/제도 확인 1\/3/)
  await continuation(page).click()
  await page.locator('input[data-work-target="check-1"]:focus').waitFor()
  assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,taskLink)
  await expectDate(page,'')
  assert.ok(await check(page).isChecked())
  for(const index of [1,2]){
    await page.locator('input[data-work-target="check-'+index+'"]').check()
    await sync(page)
  }
  await go('/mypage/')
  await sync(page)
  assert.equal(await continuation(page).count(),0)
  assert.equal(await activityCount(page).innerText(),'0건')
  await go('/saved/')
  await sync(page)
  await card(page).waitFor()
  assert.match(await card(page).innerText(),/확인 3\s*\/\s*3/)
  assert.equal(await agenda(page).count(),0)
  await dueAlerts()
  assert.equal(await alert(page).count(),0)
}
