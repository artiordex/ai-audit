import {awardKeys,documentLabels} from '../src/company.ts'
import {extractRecord,memberDesk} from '../src/memberRecord.ts'
import memberWrite from '../src/member-write-limit.json' with {type:'json'}

const list=(length,make)=>Array.from({length},(_,i)=>make(i))
const notice=i=>'early:'+'a'.repeat(40)+':'+(1000+i)
const serial=i=>String(i+1).padStart(32,'0')
const review=i=>'early:law:행정규칙:'+serial(i)+':ABCDEF-1234:SVC-005'
export const writeBytes=(record,revision=Number.MAX_SAFE_INTEGER)=>
  Buffer.byteLength(JSON.stringify({workspaceId:'0'.repeat(32),revision,record}))

// Only synthetic fields. Shorten leading zeroes in serials so that the full
// UTF-8 request is exactly the requested distance from the gateway limit.
export function nearLimitRecord(spare=64,revision=Number.MAX_SAFE_INTEGER){
  const desk=memberDesk(null,'early'),date='2026-12-27'
  const due=Object.fromEntries(awardKeys.map(key=>[key,date]))
  const documents=Object.fromEntries(Object.keys(documentLabels).map(key=>[key,'missing']))
  desk.saved=list(1998,i=>'early:law:행정규칙:'+serial(i))
  desk.steps=list(2000,i=>notice(Math.floor(i/4))+':'+(i%4===3?0:100+i%4))
  desk.steps[0]='early:seoul-ir:1:0'
  desk.applications=Object.fromEntries(list(500,i=>[notice(i),{stage:'awarded',next:date,due,documents}]))
  desk.impactReviews=Object.fromEntries(list(500,i=>[review(i),{stage:'reviewing',due:date,followup:'conditions',next:date}]))
  const receipts=list(500,i=>'review-conditions:'+review(i)+':'+date+':today')
  const record=extractRecord(desk,'early',receipts)
  let extra=writeBytes(record,revision)-memberWrite.maxBodyBytes+spare
  for(let i=0;i<record.saved.length&&extra>0;i++){
    const trim=Math.min(extra,32-String(i+1).length)
    record.saved[i]='early:law:행정규칙:'+serial(i).slice(trim)
    extra-=trim
  }
  if(extra!==0)throw new Error('합성 회원 기록 크기 확인 필요')
  return record
}
