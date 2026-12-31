import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {initialDesk} from '../src/deskBackup.ts'
import {extractRecord} from '../src/memberRecord.ts'

const target='early:seoul-ir:1'
const later='early:seoul-ir:2'
const other='early:gangwon-ir:1'
const success='선택한 판본의 기록 1건을 삭제했습니다.'
const targetApp={stage:'preparing',next:'2027-01-03',due:{spending:'2027-02-08'},documents:{plan:'ready'}}
const laterApp={stage:'awarded',next:'2027-02-10',due:{agreement:'2027-03-12'},documents:{business:'missing'}}
const otherApp={stage:'applied',next:'2027-01-11',due:{settlement:'2027-03-20'}}

function letters(value){
  let result=''
  do{
    result=String.fromCharCode(97+value%26)+result
    value=Math.floor(value/26)-1
  }while(value>=0)
  return result
}

function deskFixture({full=false,crossCompany=false}={}){
  const desk=initialDesk()
  desk.saved=['early:seoul-ir','early:gangwon-ir']
  desk.steps=[target+':0',later+':1',other+':2']
  const apps=[[target,targetApp],[later,laterApp],[other,otherApp]]
  if(crossCompany){
    apps.push(['growth:seoul-ir:1',{stage:'watch',next:'2027-04-02'}])
    desk.saved.push('growth:seoul-ir')
    desk.steps.push('growth:seoul-ir:1:0')
  }
  if(full){
    let index=0
    while(apps.length<500){
      const id='early:cleanup-'+letters(index++)+':1'
      apps.push([id,{stage:'watch',next:''}])
    }
  }
  desk.applications=Object.fromEntries(apps)
  return desk
}

async function setGuest(page,desk){
  await page.evaluate(value=>localStorage.setItem('kguard.web.v1',JSON.stringify(value)),desk)
  await page.reload()
}

async function memberPut(page,record){
  return page.evaluate(async value=>{
    const options={headers:{'X-Kguard-Request':'1','Content-Type':'application/json'},
      credentials:'same-origin',mode:'same-origin',referrerPolicy:'origin',cache:'no-store',redirect:'error'}
    const session=await fetch('/member/session',options)
    if(!session.ok)return session.status
    const member=await session.json()
    return (await fetch('/member/desk',{...options,method:'PUT',body:JSON.stringify({
      workspaceId:member.workspaceId,revision:member.revision,record:value,
    })})).status
  },record)
}

async function memberRead(page){
  return page.evaluate(async()=>{
    const response=await fetch('/member/session',{headers:{'X-Kguard-Request':'1'},
      credentials:'same-origin',mode:'same-origin',referrerPolicy:'origin',cache:'no-store',redirect:'error'})
    if(!response.ok)return undefined
    const value=await response.json()
    return {record:value.record,revision:value.revision}
  })
}

async function openTarget(page,fit){
  await page.getByRole('button',{name:'신청 기록 정리',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'신청 기록 정리',exact:true})
  await dialog.waitFor()
  await fit()
  await dialog.getByLabel('신청 기록 찾기',{exact:true}).fill('seoul-ir')
  const row=dialog.getByRole('button',{name:/ v1 정리$/})
  await row.waitFor()
  assert.equal(await row.count(),1)
  return {dialog,row}
}

async function returnFromConfirm(page,dialog){
  await dialog.getByRole('button',{name:'돌아가기',exact:true}).click()
  await dialog.getByLabel('신청 기록 찾기',{exact:true}).waitFor()
  assert.equal(await page.getByText(success,{exact:true}).count(),0)
}

async function confirmDelete(page,dialog){
  await dialog.getByRole('button',{name:'이 기록만 삭제',exact:true}).click()
  await page.getByText(success,{exact:true}).waitFor()
}

async function verifyGuest(client){
  const {page,fit,go}=await client(320)
  const benefit='/benefits/training-account/'
  await go(benefit)
  const before=deskFixture({full:true,crossCompany:true})
  await setGuest(page,before)
  await fit()
  await page.getByRole('link',{name:'보관함에서 신청 기록 정리',exact:true}).click()
  await page.waitForURL(url=>url.pathname==='/saved/'&&url.hash==='#application-records')
  const trigger=page.getByRole('button',{name:'신청 기록 정리',exact:true})
  await trigger.waitFor()
  assert.ok(await trigger.evaluate(button=>button===document.activeElement))
  await page.getByText('저장 한도 도달',{exact:false}).waitFor()
  const {dialog,row}=await openTarget(page,fit)
  await row.click()
  await dialog.getByRole('button',{name:'이 기록만 삭제',exact:true}).waitFor()
  await returnFromConfirm(page,dialog)
  await dialog.getByRole('button',{name:/ v1 정리$/}).click()
  await confirmDelete(page,dialog)

  const after=await page.evaluate(()=>JSON.parse(localStorage.getItem('kguard.web.v1')))
  const expected=structuredClone(before)
  delete expected.applications[target]
  assert.deepEqual(after,expected)
  assert.ok(Object.hasOwn(after.applications,later))
  assert.ok(Object.hasOwn(after.applications,'growth:seoul-ir:1'))
  assert.deepEqual(after.steps,before.steps)
  assert.deepEqual(after.saved,before.saved)

  await go(benefit)
  await page.getByLabel('제도 확인일',{exact:true}).fill('2027-01-15')
  assert.ok(await page.evaluate(()=>{
    const {applications}=JSON.parse(localStorage.getItem('kguard.web.v1'))
    return Object.keys(applications).length===500&&applications['early:training-account:1']?.next==='2027-01-15'
  }))
  await go('/saved/')
  // The same article's other company record is listed only after switching scope.
  await page.getByLabel('기업 전환',{exact:true}).selectOption('growth')
  await fit()
  await page.getByText('신청 기록·제도 확인일 1건',{exact:false}).waitFor()
  const second=await openTarget(page,fit)
  await second.row.click()
  await returnFromConfirm(page,second.dialog)
  const switched=await page.evaluate(()=>JSON.parse(localStorage.getItem('kguard.web.v1')))
  assert.equal(switched.company,'growth')
  assert.ok(Object.hasOwn(switched.applications,'growth:seoul-ir:1'))
  assert.ok(Object.hasOwn(switched.applications,later))
}

async function verifyMember(client){
  const {page,fit,go,auth}=await client(390)
  await go('/saved/')
  await auth('cleanup_'+randomBytes(5).toString('hex'),true)
  const before=deskFixture()
  const record=extractRecord(before,'early')
  assert.equal(await memberPut(page,record),200)
  await page.reload()
  await page.locator('.member-state.saved').waitFor()
  await fit()

  const {dialog,row}=await openTarget(page,fit)
  await row.click()
  await returnFromConfirm(page,dialog)
  await dialog.getByRole('button',{name:/ v1 정리$/}).click()
  await confirmDelete(page,dialog)
  await page.locator('.member-state.saved').waitFor()

  const expected=structuredClone(record)
  delete expected.applications[target]
  const persisted=await memberRead(page)
  assert.ok(persisted&&persisted.revision===2)
  assert.deepEqual(persisted.record,expected)
  assert.ok(Object.hasOwn(persisted.record.applications,later))
  assert.deepEqual(persisted.record.steps,record.steps)
  assert.deepEqual(persisted.record.saved,record.saved)
  await fit()
}

async function verifyWriteFailure(client){
  const {page,fit,go}=await client(320)
  await go('/saved/')
  const before=deskFixture()
  await setGuest(page,before)
  const {dialog,row}=await openTarget(page,fit)
  await row.click()
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem
    Object.defineProperty(Storage.prototype,'setItem',{configurable:true,value:function(key,value){
      if(key==='kguard.web.v1')throw new DOMException('synthetic storage failure','QuotaExceededError')
      return original.call(this,key,value)
    }})
  })
  await dialog.getByRole('button',{name:'이 기록만 삭제',exact:true}).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await page.getByText(success,{exact:true}).count(),0)
  const stillStored=await page.evaluate(()=>JSON.parse(localStorage.getItem('kguard.web.v1')))
  assert.ok(Object.hasOwn(stillStored.applications,target))
  assert.deepEqual(stillStored, before)
}

async function verifyGuestRace(client){
  const {page,fit,go}=await client(320)
  await go('/saved/')
  const before=deskFixture()
  await setGuest(page,before)
  const {dialog,row}=await openTarget(page,fit)
  await row.click()
  const remote=structuredClone(before)
  remote.saved.push('early:standard-patent')
  await page.evaluate(value=>localStorage.setItem('kguard.web.v1',JSON.stringify(value)),remote)
  await dialog.getByRole('button',{name:'이 기록만 삭제',exact:true}).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await page.getByText(success,{exact:true}).count(),0)
  const latest=await page.evaluate(()=>JSON.parse(localStorage.getItem('kguard.web.v1')))
  assert.deepEqual(latest,remote)
  assert.ok(Object.hasOwn(latest.applications,target))
}

async function verifyMemberFailureAndRace(client){
  const {page,fit,go,auth}=await client(390)
  await go('/saved/')
  await auth('cleanup_race_'+randomBytes(5).toString('hex'),true)
  const record=extractRecord(deskFixture(),'early')
  assert.equal(await memberPut(page,record),200)
  await page.reload()
  await page.locator('.member-state.saved').waitFor()

  const base=new URL(page.url()).origin
  await page.route(base+'/member/desk',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}),{times:1})
  let {dialog,row}=await openTarget(page,fit)
  await row.click()
  await dialog.getByRole('button',{name:'이 기록만 삭제',exact:true}).click()
  await page.locator('.member-state.error').waitFor()
  assert.equal(await page.getByText(success,{exact:true}).count(),0)
  const afterFailure=await memberRead(page)
  assert.ok(afterFailure&&Object.hasOwn(afterFailure.record.applications,target))

  await page.reload()
  await page.locator('.member-state.saved').waitFor()
  const beforeRace=await memberRead(page)
  assert.ok(beforeRace)
  const competing=structuredClone(beforeRace.record)
  competing.saved.push('early:standard-patent')
  assert.equal(await memberPut(page,competing),200)

  ;({dialog,row}=await openTarget(page,fit))
  await row.click()
  await dialog.getByRole('button',{name:'이 기록만 삭제',exact:true}).click()
  await page.locator('.member-state.conflict').waitFor()
  assert.equal(await page.getByText(success,{exact:true}).count(),0)
  const afterRace=await memberRead(page)
  assert.ok(afterRace)
  assert.deepEqual(afterRace.record,competing)
  assert.ok(Object.hasOwn(afterRace.record.applications,target))
  await fit()
}

export async function verifyRecordCleanup(client){
  await verifyGuest(client)
  await verifyMember(client)
  await verifyWriteFailure(client)
  await verifyGuestRace(client)
  await verifyMemberFailureAndRace(client)
}
