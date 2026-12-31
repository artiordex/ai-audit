// Public identifiers, content digests and check dates only. A previous
// edition can still be referenced by a member who has not signed in recently.
const validHash=hash=>typeof hash==='string'&&/^[a-zA-Z0-9_-]{43}$/.test(hash)
function validEvidence(hash,day){
  return validHash(hash)&&
    typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&!day.startsWith('0000')&&
    Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day
}

export function validLedger(rows) {
  if(!Array.isArray(rows)||rows.length>50000)return false
  const seen=new Set()
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==4)return false
    const [id,version,hash,day]=row
    if(typeof id!=='string'||!/^[a-z-]{1,40}$/.test(id)||
      !Number.isInteger(version)||version<1||version>9999||!validEvidence(hash,day))return false
    const key=id+':'+version
    if(seen.has(key))return false
    seen.add(key)
  }
  return true
}

export function validLawLedger(rows){
  if(!Array.isArray(rows)||rows.length>6500)return false
  const byEdition=new Map()
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==5)return false
    const [kind,serial,id,hash,day]=row
    if(!['법령','행정규칙'].includes(kind)||typeof serial!=='string'||!/^\d{1,32}$/.test(serial)||!/[1-9]/.test(serial)||
      typeof id!=='string'||id!==''&&!/^[A-Z]{2,6}-[0-9]{2,4}$/.test(id)||!validEvidence(hash,day))return false
    const key=kind+':'+serial.replace(/^0+/,'')
    const group=byEdition.get(key)??{serial,day,ids:new Set()}
    if(group.day!==day||group.serial!==serial||group.ids.has(id))return false
    group.ids.add(id)
    byEdition.set(key,group)
  }
  return byEdition.size<=500&&[...byEdition.values()].every(({ids})=>ids.has('')&&ids.size>=2&&ids.size<=13)
}

export function validDisclosureLedger(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>4000)return false
  const seen=new Set()
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==3)return false
    const [edition,facts,day]=row
    // One complete delivery has a single confirmation date.
    if(!validHash(edition)||seen.has(edition)||!validEvidence(facts,day)||day!==rows[0][2])return false
    seen.add(edition)
  }
  return true
}

export function assertContinuity(previous,next){
  // A v3 catalog already covers the complete DART archive. Do not establish
  // its first per-filing history from a different or unverified baseline.
  if(previous.version===4){
    if(next.version!==4)throw Error('공시 판본 이력이 누락되었습니다.')
    checkRows('공시',previous.disclosureLedger,next.disclosureLedger)
  }else if(next.version===4&&(previous.version!==3||!previous.catalog||previous.catalog!==next.catalog)){
    throw Error('공시 판본 이력 전환 전 직전 v3 빌드와 같은 원본으로 먼저 빌드하세요.')
  }
  if(!previous.ledger){
    if(previous.catalog&&next.ledger&&previous.catalog!==next.catalog)
      throw Error('판본 이력 전환 전 기존 자료와 같은 원본으로 먼저 빌드하세요.')
    return
  }
  if(!next.ledger)throw Error('공개 판본 이력이 누락되었습니다.')
  checkRows('공개',previous.ledger,next.ledger)
  checkRows('법령·기준',previous.lawLedger,next.lawLedger)
}

function checkRows(label,before,rows){
  const key=row=>row.slice(0,-2).join(':')
  const after=new Map(rows.map(row=>[key(row),row]))
  let missing=0,changed=0,older=0
  for(const row of before){
    const current=after.get(key(row))
    if(!current)missing++
    else if(current.at(-2)!==row.at(-2))changed++
    else if(current.at(-1)<row.at(-1))older++
  }
  if(missing||changed||older)throw Error(label+' 판본 이력 확인 필요 · 누락 '+missing+'건 · 동일 판본 변경 '+changed+'건 · 확인일 후퇴 '+older+'건')
}
