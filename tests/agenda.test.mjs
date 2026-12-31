import assert from 'node:assert/strict'
import test from 'node:test'
import { agendaLabel, buildAgenda, calendarFile, exportableAgenda, filterAgenda, summarizeAgenda } from '../src/agenda.ts'
import { applicationKey, companies } from '../src/company.ts'

const today = '2026-12-26'
const now = new Date('2026-12-26T11:42:18.890Z')

function item(id, overrides = {}) {
  const n = {
    id, kind:'support', title:id+' 지원사업', agency:'공개 기관',
    summary:'공개 안내 요약', benefit:'사업 지원', rules:{}, checklist:[],
    version:1, published:'2026-12-01', start:'2026-12-10', end:today,
    source:{bizinfo:'PBLN_000000000000001',checked:today}, ...overrides,
  }
  return { id, kind:n.kind, n, title:n.title, agency:n.agency, href:(n.kind==='benefit'?'/benefits/':'/support/')+id }
}
function desk(overrides = {}) {
  return { company:'early', saved:[], steps:[], applications:{}, ...overrides }
}
function app(company, item, stage, next = '') {
  return [applicationKey(company,item.n), {stage,next}]
}

test('saved deadlines are sorted, deduplicated, and date buckets have inclusive boundaries',()=>{
  const late=item('late',{end:'2026-12-25'})
  const due=item('today')
  const soon=item('soon',{end:'2027-01-02'})
  const future=item('future',{end:'2027-01-03'})
  const far=item('far',{end:'2027-01-10'})
  const items=[future,due,late,far,soon,late]
  const events=buildAgenda(items,desk({saved:items.map(i=>'early:'+i.id)}),today)
  assert.deepEqual(events.map(e=>e.days),[-1,0,7,8,15])
  assert.deepEqual(summarizeAgenda(events),{overdue:1,today:1,soon:1})
  assert.ok(events.every(e=>e.kind==='deadline'&&e.stage==='watch'))
  assert.deepEqual(filterAgenda(events,'preparing'),[])
  assert.deepEqual(filterAgenda(events,'all'),events)
  assert.deepEqual(filterAgenda(events,'all','overdue').map(e=>e.days),[-1])
  assert.deepEqual(filterAgenda(events,'watch','today').map(e=>e.days),[0])
  assert.deepEqual(filterAgenda(events,'watch','soon').map(e=>e.days),[7])
  assert.deepEqual(filterAgenda(events,'awarded','soon'),[])
})

test('active applications split post-award dates from preparation and exclude ended stages',()=>{
  const prepare=item('prepare')
  const applied=item('applied')
  const award=item('award')
  const watch=item('watch',{end:undefined})
  const discarded=item('discarded')
  const done=item('done')
  const silent=item('silent')
  const checklist=item('checklist')
  const items=[prepare,applied,award,watch,discarded,done,silent,checklist]
  const applications=Object.fromEntries([
    app('early',prepare,'preparing',today),
    app('early',applied,'applied','2027-01-01'),
    app('early',award,'awarded','2027-01-02'),
    app('early',watch,'watch','2027-01-03'),
    app('early',discarded,'declined',today),
    app('early',done,'done',today),
    app('early',silent,'watch'),
  ])
  const events=buildAgenda(items,desk({
    saved:['early:discarded','early:done','early:applied'],
    steps:['early:checklist:1:0','early:done:1:0'],
    applications,
  }),today)
  assert.deepEqual(events.map(e=>[e.href,e.kind]),[
    ['/support/checklist','deadline'],
    ['/support/prepare','deadline'],
    ['/support/prepare','followup'],
    ['/support/applied','followup'],
    ['/support/award','award'],
    ['/support/watch','followup'],
  ])
  assert.equal(filterAgenda(events,'preparing').length,2)
  assert.deepEqual(filterAgenda(events,'awarded').map(e=>e.kind),['award'])
})

test('each pending post-award obligation has a stable schedule entry until checked off',()=>{
  const notice=item('award')
  const key=applicationKey('early',notice.n)
  const awarded={stage:'awarded',next:today,due:{agreement:today,spending:today,settlement:today}}
  const state=desk({applications:{[key]:awarded}})
  const events=buildAgenda([notice],state,today)
  assert.deepEqual(events.map(e=>e.kind),['agreement','award','settlement','spending'])
  assert.equal(new Set(events.map(e=>e.id)).size,4)
  assert.ok(events.every(e=>e.href===notice.href&&e.date===today&&e.stage==='awarded'))
  assert.deepEqual(summarizeAgenda(events),{overdue:0,today:4,soon:0})
  assert.equal(filterAgenda(events,'awarded','today').length,4)

  const checkedOff=buildAgenda([notice],{...state,steps:[key+':100',key+':102']},today)
  assert.deepEqual(checkedOff,events.filter(e=>e.kind==='award'||e.kind==='spending'))
  assert.deepEqual(buildAgenda([notice],{...state,steps:[]},today),events)
  const moved=buildAgenda([notice],desk({applications:{[key]:{...awarded,due:{...awarded.due,spending:'2027-01-02'}}}}),today)
  assert.equal(moved.find(e=>e.kind==='spending').id,events.find(e=>e.kind==='spending').id)
  assert.deepEqual(filterAgenda(moved,'awarded','soon').map(e=>e.kind),['spending'])
})

test('obligation dates are included only for the matching company, edition and active award stage',()=>{
  const notice=item('award')
  const key=applicationKey('early',notice.n)
  const awarded={stage:'awarded',next:'',due:{agreement:'2026-12-25',spending:'2026-02-30',settlement:'2027-01-02',unknown:today}}
  const state=desk({applications:{[key]:awarded}})
  assert.deepEqual(buildAgenda([notice],state,today).map(e=>[e.kind,e.days]),[['agreement',-1],['settlement',7]])
  assert.deepEqual(buildAgenda([notice],{...state,company:'growth'},today),[])
  assert.deepEqual(buildAgenda([item('award',{version:2})],state,today),[])
  for (const stage of ['watch','preparing','applied','declined','done']) {
    const events=buildAgenda([notice],desk({applications:{[key]:{...awarded,stage}}}),today)
    assert.ok(events.every(e=>e.kind==='deadline'))
  }
  const unrelatedSteps=['growth:award:1:100','early:award:2:102']
  assert.deepEqual(buildAgenda([notice],{...state,steps:unrelatedSteps},today),buildAgenda([notice],state,today))
})

test('company and edition selection isolate records while keeping saved interests',()=>{
  const old=item('edition',{version:1})
  const revised=item('edition',{version:2,end:'2027-01-15',previous:old.n})
  const other=item('other')
  const missed=item('missed')
  const applications=Object.fromEntries([
    app('early',old,'awarded','2027-01-10'),
    app('growth',revised,'preparing','2027-01-06'),
    app('early',missed,'awarded','2027-01-09'),
  ])
  const state=desk({saved:['early:edition','growth:other'],steps:['growth:other:1:0'],applications})
  const oldEvents=buildAgenda([old,other],state,today)
  assert.deepEqual(oldEvents.map(e=>[e.version,e.kind,e.date]),[[1,'award','2027-01-10']])
  const newEvents=buildAgenda([revised,other],state,today)
  assert.deepEqual(newEvents.map(e=>[e.version,e.kind,e.date]),[
    [1,'award','2027-01-10'],[2,'deadline','2027-01-15'],
  ])
  assert.equal(newEvents[0].id,oldEvents[0].id)
  assert.notEqual(newEvents[1].id,oldEvents[0].id)
  const growthEvents=buildAgenda([revised,other],{...state,company:'growth'},today)
  assert.deepEqual(growthEvents.map(e=>[e.href,e.kind]),[
    ['/support/other','deadline'],
    ['/support/edition','followup'],
    ['/support/edition','deadline'],
  ])
  assert.notEqual(growthEvents[2].id,newEvents[1].id)
  assert.deepEqual(buildAgenda([revised],desk({steps:['early:edition:1:0']}),today),[])
})

test('cancelled or superseded collected notices retain only manually recorded dates',()=>{
  const old=item('collected',{status:'active',end:'2027-01-04'})
  const revised=item('collected',{status:'active',version:2,end:'2027-01-10',previous:old.n})
  const cancelled=item('collected',{status:'cancelled',version:2,end:'2027-01-10',previous:old.n})
  const key=applicationKey('early',old.n)
  const state=desk({saved:['early:collected'],steps:[key+':0'],applications:{
    [key]:{stage:'preparing',next:'2027-01-02'},
  }})
  assert.deepEqual(buildAgenda([revised],state,today).map(event=>[event.version,event.kind,event.date,event.archived]),[
    [1,'followup','2027-01-02',true], [2,'deadline','2027-01-10',undefined],
  ])
  const events=buildAgenda([cancelled],state,today)
  assert.deepEqual(events.map(event=>[event.version,event.kind,event.date]),[[1,'followup','2027-01-02']])
  assert.equal(events[0].href,cancelled.href)
  assert.match(events[0].title,/이전 판본 v1/)
  assert.equal(buildAgenda([cancelled],desk({saved:['early:collected']}),today).length,0)
  const award=desk({applications:{[key]:{stage:'awarded',next:'2027-01-02',due:{agreement:today,settlement:today}}},steps:[key+':102']})
  assert.deepEqual(buildAgenda([cancelled],award,today).map(event=>[event.version,event.kind]),[
    [1,'agreement'],[1,'award'],
  ])
  assert.deepEqual(buildAgenda([cancelled],{...award,company:'growth'},today),[])
})

test('validates dates and uses explicit benefit periods while skipping policy and law guides',()=>{
  const invalidEnd=item('bad-end',{end:'2026-02-30'})
  const invalidStart=item('bad-start',{start:'2026-12-27'})
  const invalidYear=item('bad-year',{end:'9999-12-31'})
  const invalidNext=item('bad-next',{end:undefined})
  const leap=item('leap',{end:'2028-02-29'})
  const benefit=item('benefit',{kind:'benefit',end:'2026-12-31'})
  const policy=item('policy',{kind:'policy'})
  const law={id:'law:법령:123',kind:'law'}
  const items=[law,policy,benefit,leap,invalidEnd,invalidYear,invalidStart,invalidNext]
  const events=buildAgenda(items,desk({
    saved:items.map(i=>'early:'+i.id),
    applications:Object.fromEntries([app('early',invalidNext,'preparing','2027-02-29')]),
  }),today)
  assert.deepEqual(events.map(e=>e.date),['2026-12-31','2028-02-29'])
  assert.deepEqual(events.map(agendaLabel),['이용 기간 종료','접수 마감'])
  assert.deepEqual(buildAgenda(items,desk(),'2026-13-01'),[])
})

test('calendar uses all-day events, exclusive next dates and stable deduplicated UIDs',()=>{
  const year=item('year',{end:'2026-12-31'})
  const leap=item('leap',{end:'2028-02-29'})
  const events=buildAgenda([year,leap],desk({saved:['early:year','early:leap']}),today)
  const calendar=calendarFile([...events,events[0]],now)
  assert.match(calendar,/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/)
  assert.ok(calendar.endsWith('END:VCALENDAR\r\n'))
  assert.equal(calendar.match(/BEGIN:VEVENT/g).length,2)
  assert.ok(calendar.includes('DTSTAMP:20261226T114218Z'))
  assert.ok(calendar.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101'))
  assert.ok(calendar.includes('DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301'))
  const ids = output => output.match(/^UID:.*$/gm)
  assert.deepEqual(ids(calendar),ids(calendarFile(events,new Date('2027-01-01T00:00:00Z'))))
})

test('calendar folds Korean titles at UTF-8 octet boundaries and escapes reserved characters',()=>{
  const title='한글 지원사업 '.repeat(12)+'쉼표,세미콜론;역슬래시\\\r\nEND:VEVENT'
  const record=item('long-title',{title})
  const events=buildAgenda([record],desk({saved:['early:long-title']}),today)
  const calendar=calendarFile(events,now)
  for (const line of calendar.split('\r\n')) {
    assert.ok(Buffer.byteLength(line,'utf8')<=75)
    assert.ok(!line.includes('\ufffd'))
  }
  const unfold=calendar.replaceAll('\r\n ','')
  const expected='SUMMARY:접수 마감 · '+'한글 지원사업 '.repeat(12)
    +'쉼표\\,세미콜론\\;역슬래시\\\\\\nEND:VEVENT\r\n'
  assert.ok(unfold.includes(expected),unfold)
  assert.equal(unfold.match(/^END:VEVENT\r$/gm).length,1)
  assert.equal(calendar.replaceAll('\r\n','').includes('\n'),false)
})

test('exports public schedule rows only without company names or raw notice contents',()=>{
  const official=item('official',{summary:'제외 대상 요약',checklist:['제외 대상 기록']})
  const demo=item('demo',{source:undefined,title:'가상 자료 내보내기 제외'})
  const unsafe=item('unsafe',{source:{url:'https://example.invalid',label:'외부 자료',checked:today}})
  const events=buildAgenda([official,demo,unsafe],desk({
    saved:['early:official','early:demo','early:unsafe'],
  }),today)
  assert.equal(events.length,3)
  assert.equal(exportableAgenda(events).length,1)
  const calendar=calendarFile(events,now)
  assert.ok(calendar.includes('official 지원사업'))
  for (const text of [
    ...Object.keys(companies), ...Object.values(companies),
    '제외 대상 요약','제외 대상 기록','가상 자료 내보내기 제외','https://','/support/',
  ]) assert.ok(!calendar.includes(text),text)
})
