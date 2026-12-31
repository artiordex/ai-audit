import assert from 'node:assert/strict'
import test from 'node:test'
import { metrics, parseDisclosures } from '../src/disclosures.ts'

const base={
  reviewed:true,period:'annual',currency:'KRW',unit:'원',
  companyId:'DEMO-A',name:'시험기업',year:2023,month:12,scope:'CFS',receipt:'DEMO-1',filed:'2024-02-29',
  revenue:120,operatingProfit:-12,assets:300,liabilities:100,equity:200,
}
const amend={...base,receipt:'DEMO-2',replaces:base.receipt,filed:'2024-03-10',revenue:130}
const last={...amend,receipt:'DEMO-3',replaces:amend.receipt,revenue:140}
const prior={...base,year:2022,receipt:'DEMO-0',filed:'2023-03-17',revenue:100}
const reject=input=>assert.throws(()=>parseDisclosures(input))

test('검토 완료 연간 원화 공시만 입력하고 한 행이라도 불확실하면 전체를 거부한다',()=>{
  assert.equal(parseDisclosures([]).length,0)
  for(const input of [null,{},base,[null],[[]],Array(1)])reject(input)
  for(const change of [{reviewed:false},{reviewed:1},{period:'quarter'},{currency:'USD'},{unit:'천원'},
    {unit:'백만원'},{description:'미허용'},{scope:'별도'},{scope:null},{replaces:undefined}]){
    reject([prior,{...base,...change}])
  }
  for(const key of Object.keys(base)){
    const incomplete={...base}
    delete incomplete[key]
    reject([incomplete])
  }
  const [output]=parseDisclosures([Object.freeze({...base})])
  for(const key of ['reviewed','period','currency','unit','replaces'])assert.ok(!Object.hasOwn(output,key))
  assert.equal(output.revenue,120)
  let read=false
  reject([{...base,get reviewed(){read=true;return true}}])
  assert.equal(read,false)
})

test('가상 기업과 숫자 공시의 식별자 및 표시명은 서로 섞거나 임의 경로로 사용하지 않는다',()=>{
  const numeric={...base,companyId:'00000001',receipt:'20240229000001'}
  assert.equal(parseDisclosures([numeric]).length,1)
  for(const change of [{receipt:123},{receipt:'2024022900000'},{receipt:'202402290000001'},
    {receipt:base.receipt},{companyId:base.companyId},{companyId:'1234567'},{companyId:'00000000'},
    {name:''},{name:'기업 '},{name:'<b>기업</b>'},{name:'기업\u202e'},{name:'가상@예시'}]){
    reject([{...numeric,...change}])
  }
  for(const receipt of ['DEMO-','DEMO-A/2','DEMO-X?x','DEMO-A#3'])reject([{...base,receipt}])
})

test('윤일과 결산일 이후의 유효한 접수일만 허용한다',()=>{
  assert.equal(parseDisclosures([base]).length,1)
  for(const filed of ['2024-02-30','2023-02-29','2024-2-29','2024-02-29T12:00:00Z','2023-12-31','9999-12-31']){
    reject([{...base,filed}])
  }
  for(const change of [{year:2023.5},{year:'2023'},{month:0},{month:13},{month:1.5},{month:'12'}]){
    reject([{...base,...change}])
  }
})

test('모든 금액은 안전정수 또는 명시적 미확인이고 자산과 부채 및 자본의 합계를 대조한다',()=>{
  for(const key of ['revenue','operatingProfit','assets','liabilities','equity']){
    for(const value of ['1','',1.5,Infinity,NaN,undefined,false,Number.MAX_SAFE_INTEGER+1]){
      reject([{...base,[key]:value}])
    }
    assert.equal(parseDisclosures([{...base,[key]:null}])[0][key],null)
  }
  reject([{...base,assets:301}])
  reject([{...base,liabilities:-1,equity:301}])
  reject([{...base,assets:-1,equity:-101}])
  reject([{...base,assets:null,equity:-101}])
  reject([{...base,liabilities:null,equity:301}])
  assert.equal(parseDisclosures([{...base,assets:99,equity:-1}])[0].equity,-1)
  assert.equal(parseDisclosures([{...base,revenue:Number.MAX_SAFE_INTEGER}])[0].revenue,Number.MAX_SAFE_INTEGER)
})

test('정정 순서를 입력 순서나 날짜 추측으로 결정하지 않고 당일 연속 정정도 추적한다',()=>{
  for(const rows of [[base,amend,last],[last,amend,base],[amend,base,last]]){
    const latest=parseDisclosures(rows)
    assert.equal(latest.length,1)
    assert.equal(latest[0].revenue,140)
    assert.ok(latest[0].replaces===amend.receipt)
  }
})

test('정정본의 미확인 금액을 이전 판본에서 채우지 않고 비교 대상도 최신판만 이용한다',()=>{
  const corrected={...prior,receipt:'DEMO-4',replaces:prior.receipt,filed:'2024-04-15',revenue:80}
  const [row,previous]=parseDisclosures([base,prior,corrected])
  assert.equal(metrics(row,previous).revenueGrowth,50)
  const [missing]=parseDisclosures([base,{...amend,revenue:null}])
  assert.equal(missing.revenue,null)
  assert.equal(metrics(missing,previous).revenueGrowth,null)
})

test('누락·분기·두 원본·자기 참조·역순·별도 순환이 있으면 최신판을 산출하지 않는다',()=>{
  reject([base,base])
  reject([base,{...base,receipt:'DEMO-9',filed:'2024-03-20'}])
  reject([amend,last])
  reject([base,last])
  reject([base,amend,{...last,replaces:base.receipt}])
  reject([base,{...amend,replaces:amend.receipt}])
  reject([base,amend,{...last,filed:'2024-03-09'}])
  const cycle=[{...amend,replaces:last.receipt},last]
  reject(cycle)
  reject([base,...cycle])
})

test('같은 보고서의 연결·별도 표를 구분하고 다른 기업·결산연월·기준의 정정을 차단한다',()=>{
  const standalone={...base,scope:'OFS',revenue:80}
  const latest=parseDisclosures([amend,standalone,base])
  assert.equal(latest.length,2)
  assert.equal(latest.find(row=>row.scope==='OFS').revenue,80)
  assert.equal(latest.find(row=>row.scope==='CFS').revenue,130)
  for(const change of [{companyId:'DEMO-B'},{year:2022},{month:9},{scope:'OFS'}]){
    reject([base,{...amend,...change}])
  }
  for(const change of [{companyId:'DEMO-B'},{year:2022},{month:9},{filed:'2024-03-10'},{name:'다른 기업'}]){
    reject([base,{...standalone,...change}])
  }
})

test('전년 매출은 같은 기업 식별자·결산월·연결 기준일 때만 쓰고 비율은 %로 반환한다',()=>{
  const [row,previous]=parseDisclosures([base,prior])
  assert.deepEqual(metrics(row,previous),{revenueGrowth:20,operatingMargin:-10,debtRatio:50})
  assert.equal(metrics(row).revenueGrowth,null)
  for(const change of [{companyId:'DEMO-B'},{year:2021},{year:2023},{month:9},{scope:'OFS'}]){
    assert.equal(metrics(row,{...previous,...change}).revenueGrowth,null)
  }
  assert.equal(metrics(row,{...previous,name:'변경 전 명칭'}).revenueGrowth,20)
  assert.equal(metrics({...row,revenue:0},previous).revenueGrowth,-100)
})

test('분자 0과 미확인을 구분하며 0 또는 음수 분모로 비율을 표시하지 않는다',()=>{
  for(const value of [null,0,-1]){
    assert.equal(metrics(base,{...prior,revenue:value}).revenueGrowth,null)
    assert.equal(metrics({...base,revenue:value}).operatingMargin,null)
    assert.equal(metrics({...base,equity:value,assets:null}).debtRatio,null)
  }
  assert.equal(metrics({...base,revenue:null},prior).revenueGrowth,null)
  for(const value of [0,null]){
    assert.deepEqual(metrics({...base,operatingProfit:value,liabilities:value,assets:null}),
      {revenueGrowth:null,operatingMargin:value,debtRatio:value})
  }
})
