import { checks } from './calendar.ts'
import { diagramFields } from './diagram.ts'
import { budgetKeys, lineKeys, stageNames } from './evidence.ts'
import { financeMarkets, financeYears } from './finance.ts'
import { obstacles, purposes, stages } from './guide.ts'
import { psst, type Plan } from './psst.ts'

type FieldLabel = {key:string;section:string;name:string}
const labels:FieldLabel[]=[
  {key:'purpose',section:'작성 설정',name:'용도'},
  {key:'stage',section:'작성 설정',name:'사업 단계'},
  {key:'focus',section:'작성 설정',name:'집중할 영역'},
  {key:'title',section:'첫 장',name:'아이템 이름'},
]
for(const [i,section] of psst.entries()){
  for(const [key,name] of section.items)labels.push({key,section:section.name,name})
  const keys=lineKeys(i)
  labels.push(
    {key:keys.criteria,section:section.name,name:'공고 기준'},
    {key:keys.evidence,section:section.name,name:'증빙 위치'},
    {key:keys.schedule,section:section.name,name:'일정과 산출물'},
  )
}
for(const {groups,title} of Object.values(diagramFields))
  for(const {nodes} of groups)for(const {key,label} of nodes)labels.push({key,section:title,name:label})
labels.push({key:'grant',section:'집행 계획',name:'신청 희망액'},{key:'self',section:'집행 계획',name:'자부담'})
for(const [i] of stageNames.entries()){
  const {stage,item,amount,basis}=budgetKeys(i)
  const section='집행 계획 '+(i+1)+'행'
  labels.push({key:stage,section,name:'PSST 단계'},{key:item,section,name:'비목'},
    {key:amount,section,name:'금액'},{key:basis,section,name:'산출 근거'})
}
for(const {key,name,formula,source} of financeMarkets)
  labels.push({key,section:'시장·재무',name:name+' 규모'},{key:formula,section:'시장·재무',name:name+' 산식'},
    {key:source,section:'시장·재무',name:name+' 출처·기준일'})
for(const [key,name] of [['finLtv','고객 생애 가치'],['finCac','고객 획득 비용'],['finLtvBasis','LTV 근거'],['finCacBasis','CAC 근거']])
  labels.push({key,section:'시장·재무',name})
for(const {name,revenue,cost,basis} of financeYears)
  labels.push({key:revenue,section:'시장·재무',name:name+' 매출'},{key:cost,section:'시장·재무',name:name+' 비용'},
    {key:basis,section:'시장·재무',name:name+' 근거'})
labels.push(
  {key:'finRisk',section:'시장·재무',name:'주요 위험'},
  {key:'finResponse',section:'시장·재무',name:'대응 방안'},
  {key:'summary',section:'요약·검토',name:'핵심 요약'},
  {key:'ask',section:'요약·검토',name:'공고 부합성'},
  {key:'format',section:'요약·검토',name:'지정 서식'},
  {key:'limit',section:'요약·검토',name:'제한 쪽수'},
  {key:'pages',section:'요약·검토',name:'최종본 쪽수'},
)

const enumLabel=(key:string,value:string)=>{
  if(key==='purpose'&&Object.hasOwn(purposes,value))return purposes[value as keyof typeof purposes][0]
  if(key==='stage'&&Object.hasOwn(stages,value))return stages[value as keyof typeof stages][0]
  if(key==='focus'&&Object.hasOwn(obstacles,value))return obstacles[value as keyof typeof obstacles]
  if(key.startsWith('budgetStage')&&/^[0-3]$/.test(value))return stageNames[Number(value)]
  return value
}
export type PlanDifference = {
  key:string;section:string;name:string;type:'added'|'changed'|'removed';stored:string;current:string
}
export function compareWebPlans(previous:Plan,current:Plan):PlanDifference[] {
  const changes:PlanDifference[]=[]
  for(const label of labels){
    const stored=previous.answers[label.key]??'', latest=current.answers[label.key]??''
    if(stored===latest)continue
    changes.push({...label,type:!stored?'added':!latest?'removed':'changed',
      stored:enumLabel(label.key,stored),current:enumLabel(label.key,latest)})
  }
  checks.forEach((name,index)=>{
    const stored=previous.checks[index]===true, latest=current.checks[index]===true
    if(stored===latest)return
    changes.push({key:'check-'+index,section:'원문 확인',name,type:latest?'added':'removed',
      stored:stored?'확인 표시':'미확인',current:latest?'확인 표시':'미확인'})
  })
  return changes
}
