import assert from 'node:assert/strict'

// Called on the isolated, active Seoul plan after guide setup. The original
// synthetic draft content and browser clock are restored before returning.
export async function verifyPlanContinuity(page){
  const title=page.locator('[data-answer="title"]')
  const stage=page.locator('.plan-steps')
  const saveStatus=()=>page.getByText('이 기기에 자동 저장됨',{exact:true}).waitFor()
  const baseline=await title.inputValue()
  const originalClock=await page.evaluate(()=>Date.now())
  await stage.getByRole('button',{name:'성장 전략',exact:true}).click()
  const difference=page.locator('[data-answer="difference"]')
  const originalDifference=await difference.inputValue()
  await difference.fill('합성 차별점 위치 검증')
  await saveStatus()
  await page.reload()
  const growth=stage.getByRole('button',{name:'성장 전략',exact:true})
  await growth.waitFor()
  assert.equal(await growth.getAttribute('aria-pressed'),'true')
  await page.locator('[data-answer="difference"]:focus').waitFor()
  await difference.fill(originalDifference)
  await saveStatus()

  // Changing the history entry to an unknown edition cannot leave a writable
  // editor for the previous edition. Return to the exact public address.
  await page.evaluate(()=>{
    history.pushState(history.state,'',location.pathname+'?notice=seoul-ir&v=9999')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.getByText('공고 또는 판본 주소를 확인할 수 없습니다. 정확한 공고를 선택해 주세요.',{exact:true}).waitFor()
  assert.equal(await title.count(),0)
  await page.evaluate(()=>history.back())
  await growth.waitFor()
  assert.equal(new URL(page.url()).searchParams.get('v'),'1')
  assert.equal(await growth.getAttribute('aria-pressed'),'true')
  await stage.getByRole('button',{name:'문제 인식',exact:true}).click()
  await title.waitFor()

  // A suspended/background page may miss a storage event. Focus must recheck
  // the exact draft snapshot before allowing additional edits.
  await page.evaluate(()=>{
    const get=Storage.prototype.getItem
    const frozen=new Map()
    Storage.prototype.getItem=function(key){
      if(this!==localStorage||!key.startsWith('kguard.web.plans.v1.'))return get.call(this,key)
      if(!frozen.has(key))frozen.set(key,get.call(this,key))
      return frozen.get(key)
    }
    // Capture the current exact draft snapshot before the second tab writes.
    window.dispatchEvent(new Event('focus'))
    const ignorePlanEvent=event=>{
      if(event.key?.startsWith('kguard.web.plans.v1.'))event.stopImmediatePropagation()
    }
    const suspendReturn=event=>event.stopImmediatePropagation()
    window.addEventListener('storage',ignorePlanEvent,true)
    window.addEventListener('focus',suspendReturn,true)
    window.addEventListener('pageshow',suspendReturn,true)
    document.addEventListener('visibilitychange',suspendReturn,true)
    window.addEventListener('synthetic-plan-listener-restore',()=>{
      Storage.prototype.getItem=get
      window.removeEventListener('storage',ignorePlanEvent,true)
      window.removeEventListener('focus',suspendReturn,true)
      window.removeEventListener('pageshow',suspendReturn,true)
      document.removeEventListener('visibilitychange',suspendReturn,true)
    },{once:true})
  })
  const other=await page.context().newPage()
  other.setDefaultTimeout(8000)
  try{
    await other.goto(page.url())
    const otherTitle=other.locator('[data-answer="title"]')
    await otherTitle.fill('합성 다른 탭 복귀 검증')
    await other.getByText('이 기기에 자동 저장됨',{exact:true}).waitFor()
    const stale=await page.evaluate(()=>{
      const before=!!document.querySelector('[data-answer="title"]')
      window.dispatchEvent(new Event('synthetic-plan-listener-restore'))
      window.dispatchEvent(new Event('focus'))
      return before
    })
    assert.ok(stale,'suspended tab did not retain its pre-change editor')
    await page.getByRole('alert').filter({hasText:'다른 탭에서 초안을 변경했습니다'}).waitFor()
    assert.equal(await title.count(),0)
    await page.getByRole('button',{name:'저장된 초안 다시 불러오기',exact:true}).click()
    assert.ok(await title.inputValue()==='합성 다른 탭 복귀 검증')
  }finally{
    await page.evaluate(()=>window.dispatchEvent(new Event('synthetic-plan-listener-restore')))
    await other.close()
  }
  await title.fill(baseline)
  await saveStatus()

  // A temporary quota error leaves the in-memory text visible and protected
  // by the shared voluntary logout confirmation.
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem
    Storage.prototype.setItem=function(key,value){
      if(key.startsWith('kguard.web.plans.v1.'))throw new DOMException('Synthetic storage quota','QuotaExceededError')
      return write.call(this,key,value)
    }
    window.addEventListener('synthetic-plan-write-restore',()=>{Storage.prototype.setItem=write},{once:true})
  })
  const unsaved='합성 미저장 입력 보호'
  try{
    await title.fill(unsaved)
    await page.getByRole('alert').filter({hasText:'저장 공간을 사용할 수 없거나 용량이 부족합니다'}).waitFor()
    await page.locator('header').getByRole('button',{name:'로그아웃',exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'로그아웃',exact:true})
    await dialog.getByText(/저장되지 않은 사업계획서 변경/).waitFor()
    await dialog.getByRole('button',{name:'취소',exact:true}).click()
    assert.ok(await title.inputValue()===unsaved)
  }finally{
    await page.evaluate(()=>window.dispatchEvent(new Event('synthetic-plan-write-restore')))
  }
  await page.getByRole('button',{name:'다시 저장',exact:true}).click()
  await saveStatus()

  // The first input event after Korean midnight following the deadline is
  // denied, even though the writable form was rendered earlier.
  try{
    await page.clock.setFixedTime(new Date('2027-01-03T15:00:01Z'))
    await title.evaluate(el=>{
      const value=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')
      value.set.call(el,'합성 마감 후 거부 입력')
      el.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await page.getByText('이 판본의 저장된 초안을 읽기 전용으로 확인하세요.',{exact:true}).waitFor()
    assert.equal(await title.count(),0)
    const preview=page.locator('.plan-paper')
    assert.ok(await preview.evaluate((el,expected)=>el.textContent.includes(expected)&&
      !el.textContent.includes('합성 마감 후 거부 입력'),unsaved),'deadline edit entered the read-only draft')
    assert.equal(await page.getByRole('button',{name:'복원 지점 저장',exact:true}).count(),0)
  }finally{
    await page.clock.setFixedTime(new Date(originalClock))
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  }
  await title.waitFor()
  assert.ok(await title.inputValue()===unsaved)
  await title.fill(baseline)
  await saveStatus()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'continued writer mobile overflow')
}
