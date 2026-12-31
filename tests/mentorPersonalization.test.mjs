import test from 'node:test'
import assert from 'node:assert/strict'
import { createMentorAdvisor } from '../src/mentor.ts'
import { initialDesk } from '../src/deskBackup.ts'
import { applicationKey, postAward } from '../src/company.ts'
import { workHref } from '../src/workLinks.ts'
import { forMentor, library } from '../src/library.ts'
import editions from '../data/official.json' with {type:'json'}

const today='2026-12-26'
const recommendQuestion='내 조건에 맞는 지원사업과 지원제도를 추천해줘'
const nextQuestion='내 신청 준비 기록에서 다음 할 일을 알려줘'
let serial=0

function synthetic(id,patch={}) {
  const n={
    id,kind:'support',version:1,title:'합성 시험 공고 '+id,agency:'가상 시험 기관',
    published:'2026-12-20',start:'2026-12-20',end:'2027-01-15',
    source:{bizinfo:'PBLN_'+String(++serial).padStart(15,'0'),checked:today},
    guide:{target:'서울 중소기업',method:'합성 안내',purposes:['tech'],keywords:['시험'],details:[]},
    summary:'합성 신청 안내',benefit:'합성 지원',rules:{region:'서울',size:'small',verify:['세부 자격 확인']},
    checklist:['첫 확인 항목','두 번째 준비 항목'],...patch,
  }
  return {id,kind:n.kind,title:n.title,agency:n.agency,href:'/support/'+id+'/',n}
}

function personal() {
  const desk=initialDesk()
  desk.profiles.early.preferences={audience:'sme',interests:['tech']}
  return {desk,services:[]}
}

test('standalone personalized recommendation returns active public programs, reasons and edition-specific preparation',()=>{
  const active=synthetic('active')
  const benefit=synthetic('benefit',{kind:'benefit',start:undefined,end:undefined})
  const past=synthetic('past',{end:'2026-12-25'})
  const cancelled=synthetic('cancelled',{status:'cancelled'})
  const mismatch=synthetic('mismatch',{rules:{region:'부산'}})
  const unsourced=synthetic('unsourced',{source:undefined})
  const search=createMentorAdvisor([active,past,cancelled,mismatch,benefit,unsourced])
  const data=personal()
  const key=applicationKey(data.desk.company,active.n)
  data.desk.steps.push(key+':0')
  data.desk.applications[key]={stage:'preparing',next:'2027-01-01'}
  const reply=search(recommendQuestion,undefined,today,data)
  assert.equal(reply.personal.mode,'recommend')
  assert.deepEqual(reply.suggestions.map(item=>item.id),['active','benefit'])
  const row=reply.personal.rows[0]
  assert.deepEqual(row.recommendation.interests,['tech'])
  assert.deepEqual(row.recommendation.matched.map(r=>r.label),['소재지','기업 유형'])
  assert.ok(row.recommendation.unverified.some(r=>r.detail==='세부 자격 확인'))
  assert.equal(row.work.checked,1)
  assert.deepEqual(row.work.pending,['두 번째 준비 항목'])
  assert.equal(row.work.next,'2027-01-01')
  const onlyBenefits=search('내 조건에 맞는 지원제도를 알려줘',undefined,today,data)
  assert.deepEqual(onlyBenefits.suggestions.map(item=>item.id),['benefit'])
  assert.deepEqual(search('지원사업 추천해줘',undefined,today,data).suggestions.map(item=>item.id),['active'])
  assert.equal(search('내 조건으로 추천해줘',undefined,today,data).personal.mode,'recommend')
  assert.equal(search('지원사업 추천해줘','active',today,data).personal,undefined)
  assert.equal(search(recommendQuestion,undefined,today).personal,undefined)
})

test('personalized next steps respect current edition, application stage and recruitment dates',()=>{
  const current=synthetic('current',{version:2})
  const prepared=synthetic('prepared')
  const completed=synthetic('completed')
  const expired=synthetic('expired',{end:'2026-12-25'})
  const canceled=synthetic('canceled',{status:'cancelled'})
  const data=personal()
  const key=applicationKey(data.desk.company,prepared.n)
  data.desk.steps.push(key+':0','early:current:1:0')
  data.desk.applications[key]={stage:'preparing',next:'2027-01-01'}
  data.desk.applications['early:current:1']={stage:'preparing',next:'2027-01-01'}
  for (const item of [expired,canceled,completed]) {
    data.desk.applications[applicationKey(data.desk.company,item.n)]={stage:item===completed?'done':'preparing',next:'2027-01-01'}
  }
  const search=createMentorAdvisor([current,prepared,completed,expired,canceled])
  const reply=search(nextQuestion,undefined,today,data)
  assert.equal(reply.personal.mode,'next')
  assert.deepEqual(reply.suggestions.map(item=>item.id),['prepared'])
  assert.deepEqual(reply.personal.rows[0].work.pending,['두 번째 준비 항목'])
  const specific=search('준비 서류는?',current.id,today,data)
  assert.equal(specific.personal,undefined)
  assert.equal(specific.work.checked,0)
  assert.deepEqual(specific.work.pending,current.n.checklist)
  assert.equal(search('준비 서류는?',expired.id,today,data).work,undefined)
})

test('next work includes unfinished awarded obligations after recruitment and prioritizes their recorded dates',()=>{
  const award=synthetic('awarded',{version:2,end:'2026-12-24'})
  const other=synthetic('other',{end:'2026-12-25'})
  const future=synthetic('future-award',{start:'2027-01-01',end:'2027-01-15'})
  const undated=synthetic('undated',{end:'2026-12-24'})
  const cancelled=synthetic('cancelled-award',{end:'2026-12-24',status:'cancelled'})
  const declined=synthetic('declined-award',{end:'2026-12-24'})
  const complete=synthetic('complete-award',{end:'2026-12-25'})
  const older=synthetic('older-award',{version:2,end:'2026-12-25'})
  const prepared=synthetic('prepared-expired',{end:'2026-12-25'})
  const data=personal()
  const key=item=>applicationKey(data.desk.company,item.n)
  data.desk.applications[key(award)]={stage:'awarded',next:'2027-01-10',
    due:{agreement:'2026-12-21',spending:'2027-01-05',settlement:'2026-12-28'}}
  data.desk.steps.push(key(award)+':100','early:awarded:1:102')
  data.desk.applications[key(other)]={stage:'awarded',next:'',due:{spending:'2027-01-01'}}
  data.desk.applications[key(undated)]={stage:'awarded',next:'',due:{agreement:'2027-01-01'}}
  data.desk.steps.push(key(undated)+':100')
  for (const item of [cancelled,future,complete]) {
    data.desk.applications[key(item)]={stage:'awarded',next:'',due:{agreement:'2026-12-22'}}
  }
  data.desk.steps.push(...[100,101,102].map(index=>key(complete)+':'+index))
  data.desk.applications[key(declined)]={stage:'declined',next:'2026-12-27',due:{agreement:'2026-12-22'}}
  data.desk.applications['early:older-award:1']={stage:'awarded',next:'2026-12-27',due:{agreement:'2026-12-22'}}
  data.desk.applications[key(prepared)]={stage:'preparing',next:'2026-12-27'}
  const search=createMentorAdvisor([other,cancelled,declined,complete,older,prepared,award,undated,future])
  const result=search(nextQuestion,undefined,today,data)
  assert.deepEqual(result.suggestions.map(item=>item.id),['awarded','other','undated'])
  const work=result.personal.rows[0].work
  assert.equal(work.stage,'awarded')
  assert.equal(work.checked,1)
  assert.deepEqual(work.pending,[postAward[2],postAward[1]])
  assert.deepEqual(work.obligations,[
    {kind:'settlement',task:postAward[2],due:'2026-12-28'},
    {kind:'spending',task:postAward[1],due:'2027-01-05'},
  ])
  assert.equal(result.personal.rows[2].work.obligations.every(obligation=>obligation.due===undefined),true)
  assert.equal(search('준비 서류는?',award.id,today,data).work,undefined)
  assert.equal(search(recommendQuestion,undefined,today,data).suggestions.length,0)
})

test('recorded benefit check dates remain distinct from official use dates and application stages',()=>{
  const benefit=(id,patch={})=>({...synthetic(id,{kind:'benefit',start:undefined,end:undefined,rules:{verify:['이용 요건 확인']},
    guide:{target:'개인 구직자',method:'합성 이용 안내',purposes:['employment'],keywords:[],details:[]},...patch}),href:'/benefits/'+id+'/'})
  const current=benefit('current-benefit',{version:2,end:'2027-01-15'})
  const expired=benefit('expired-benefit',{start:'2026-12-20',end:'2026-12-24'})
  const upcoming=benefit('upcoming-benefit',{start:'2027-01-01',end:'2027-02-01'})
  const finished=benefit('finished-checks')
  const old=benefit('old-reminder',{version:2})
  const cancelled=benefit('cancelled-benefit',{status:'cancelled'})
  const invalidStage=benefit('invalid-stage')
  const wrongCompany=benefit('foreign-reminder')
  const data=personal()
  data.desk.profiles.early.preferences={audience:'individual',interests:['employment']}
  for(const [item,next] of [[current,'2026-12-29'],[expired,'2026-12-27'],[upcoming,'2026-12-28'],[cancelled,'2026-12-27']]){
    data.desk.applications[applicationKey('early',item.n)]={stage:'watch',next}
  }
  for(const item of [current,finished])for(const index of [0,1])data.desk.steps.push(applicationKey('early',item.n)+':'+index)
  data.desk.applications['early:old-reminder:1']={stage:'watch',next:'2026-12-27'}
  data.desk.applications[applicationKey('early',invalidStage.n)]={stage:'preparing',next:'2026-12-27'}
  data.desk.applications[applicationKey('growth',wrongCompany.n)]={stage:'watch',next:'2026-12-27'}
  const before=structuredClone(data.desk)
  const search=createMentorAdvisor([finished,old,current,cancelled,invalidStage,wrongCompany,upcoming,expired])
  const result=search(nextQuestion,undefined,today,data)
  assert.deepEqual(result.suggestions.map(item=>item.id),['expired-benefit','upcoming-benefit','current-benefit'])
  const work=result.personal.rows[2].work
  assert.equal(work.pending.length,0)
  assert.equal(work.stage,undefined)
  assert.equal(work.next,'2026-12-29')
  assert.equal(work.item.n.end,'2027-01-15')
  assert.equal(work.target,'next')
  assert.equal(workHref(work.item.href,work.item.n.version,work.target),'/benefits/current-benefit/?work=1&version=2&focus=next')
  assert.ok(result.personal.rows.every(({work})=>work.target==='next'&&work.stage===undefined&&work.obligations===undefined&&work.missing===undefined))
  assert.deepEqual(data.desk,before)
  const recommended=search(recommendQuestion,undefined,today,data)
  assert.deepEqual(recommended.suggestions.map(item=>item.id),['current-benefit','finished-checks','foreign-reminder'])
  assert.equal(recommended.personal.rows[2].work.next,'')
})

test('profile setting does not intercept explicit law or material questions, including sensitive input',()=>{
  const items=library({revision:1,editions},false).filter(forMentor)
  const search=createMentorAdvisor(items)
  const data=personal()
  for (const [question,context] of [
    ['개인정보 보호법 제30조'],
    ['AI 기본법 시행령 제23조'],
    ['서울 4YFN 언제까지야?'],
    ['서울 4YFN 어떻게 신청해?'],
    ['오늘 신청 가능한 지원사업'],
    ['내가 개인정보 보호법 제30조를 확인하고 싶어'],
    ['내 조건에 맞는 서울 AI 투자 유치 사업 알려줘'],
    ['언제까지야?','seoul-ir'],
  ]) {
    const baseline=search(question,context,today)
    const actual=search(question,context,today,data)
    assert.equal(actual.personal,undefined)
    assert.equal(actual.intent,baseline.intent)
    assert.deepEqual(actual.suggestions.map(item=>item.id),baseline.suggestions.map(item=>item.id))
  }
  assert.deepEqual(search(recommendQuestion+' sample@example.invalid',undefined,today,data),
    {intent:'unknown',suggestions:[],blocked:true})
  const unset=personal()
  delete unset.desk.profiles.early.preferences
  assert.equal(search(recommendQuestion,undefined,today,unset).personal,undefined)
  const empty=createMentorAdvisor([])(recommendQuestion,undefined,today,data)
  assert.deepEqual(empty.personal,{mode:'recommend',rows:[]})
})
