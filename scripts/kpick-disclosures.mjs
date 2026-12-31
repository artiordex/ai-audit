// A complete DART delivery is read-only by default. Only an explicit
// --apply-reviewed can replace the local archive. No filing URL is followed.
import { createHash, randomUUID } from 'node:crypto'
import { lstat, open, realpath, rename, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { parsePublicDisclosures } from '../src/disclosures.ts'
import { dateToday } from '../src/logic.ts'
import { assertFileSnapshot, readJSONSnapshot, readOpenJSONSnapshot } from './kpick-programs.mjs'

const projectRoot=fileURLToPath(new URL('..',import.meta.url))
const limit=2*1024*1024
const key=row=>row.receipt+':'+row.scope
const sameFile=(a,b)=>a.dev===b.dev&&a.ino===b.ino
const digestPattern=/^[A-Za-z0-9_-]{43}$/
class PreflightError extends Error {}

export function compareDisclosures(current,candidate,today=dateToday()){
  parsePublicDisclosures(current,today)
  const latest=parsePublicDisclosures(candidate,today)
  if(candidate.checked<current.checked)throw new PreflightError('기존 자료보다 확인일이 이릅니다.')

  // Compare the full ledger, including superseded versions. Comparing only
  // the latest rows would miss changes to a corrected statement's history.
  const remaining=new Map(current.records.map(row=>[key(row),row]))
  let added=0,corrections=0
  for(const row of candidate.records){
    const id=key(row),before=remaining.get(id)
    if(before){
      if(!isDeepStrictEqual(before,row))throw new PreflightError('기존 공시 판본의 값이 변경됐습니다. 정정 판본을 별도로 포함하세요.')
      remaining.delete(id)
    }else if(row.replaces)corrections++
    else added++
  }
  if(remaining.size)throw new PreflightError('기존 공시 판본이 누락됐습니다. 전체 이력을 포함하세요.')
  const years=latest.map(row=>row.year)
  return {added,corrections,latest:latest.length,companies:new Set(latest.map(row=>row.companyId)).size,
    minYear:Math.min(...years),maxYear:Math.max(...years)}
}

async function directDirectory(path){
  if(await realpath(dirname(path))!==dirname(path))throw new PreflightError('직접 보관한 프로젝트 내부 경로를 지정하세요.')
}

async function snapshot(path,options){
  await directDirectory(path)
  const named=await lstat(path,{bigint:true})
  if(!named.isFile()||named.nlink!==1n)throw new PreflightError('링크가 아닌 별도 일반 파일을 지정하세요.')
  const result=await readJSONSnapshot(path,limit,options)
  await assertFileSnapshot(path,named)
  return result
}

// Both names are private to this writer. A different writer's lock or a
// replacement of our temporary file must never be removed on failure.
async function exclusiveFile(path,operation){
  await directDirectory(path)
  const file=await open(path,'wx+',0o600).catch(error=>{
    if(error.code==='EEXIST')throw new PreflightError('공시 저장 작업이 진행 중입니다.')
    throw error
  })
  try{
    const owned=await file.stat({bigint:true})
    try{return await operation(file,owned)}
    finally{
      const named=await lstat(path,{bigint:true}).catch(error=>{if(error.code!=='ENOENT')throw error})
      if(named&&sameFile(named,owned))await unlink(path)
    }
  }finally{await file.close()}
}

export async function preflightDisclosures(args,root=projectRoot){
  const review=args.length===2&&args[1]==='--review'
  const requestedDigest=args[2]
  const apply=args.length===3&&args[1]==='--apply-reviewed'&&typeof requestedDigest==='string'&&digestPattern.test(requestedDigest)
  if((args.length!==1&&!review&&!apply)||typeof args[0]!=='string'||!args[0]||args[0].startsWith('-'))
    throw new PreflightError('사용법 · npm run --silent kpick:disclosures -- <프로젝트 내부 인계 JSON> [--review|--apply-reviewed <reviewDigest>]')
  const input=resolve(root,args[0]),archive=join(root,'data','dart-annual.json')
  const lockPath=archive+'.lock'
  const part=relative(root,input)
  if(!part||isAbsolute(part)||part==='..'||part.startsWith('..'+sep)||input===archive||input===lockPath)
    throw new PreflightError('프로젝트 안의 별도 공시 인계 파일을 지정하세요.')

  async function inspect(lock){
    const today=dateToday()
    const candidate=await snapshot(input,{withDigest:review||apply,withBytes:apply})
    const current=await snapshot(archive,{withDigest:review||apply})
    if(sameFile(candidate.snapshot,current.snapshot))throw new PreflightError('별도 공시 인계 파일을 지정하세요.')
    const summary=compareDisclosures(current.value,candidate.value,today)
    async function checkFiles(temporary,staged){
      try{
        await directDirectory(input)
        await directDirectory(archive)
        if(lock)await assertFileSnapshot(lockPath,lock)
        await assertFileSnapshot(input,candidate.snapshot)
        await assertFileSnapshot(archive,current.snapshot)
        if(staged)await assertFileSnapshot(temporary,staged)
      }catch{throw new PreflightError('검토 중 파일이 변경되었습니다. 다시 검토하세요.')}
      if(dateToday()!==today)throw new PreflightError('한국 기준일이 변경되었습니다. 다시 검토하세요.')
    }
    await checkFiles()
    if(!review&&!apply)return summary

    const checkedAdvanced=candidate.value.checked>current.value.checked
    const counts={...summary,checkedAdvanced}
    // The full candidate bytes are also the intended output. This comparison
    // value carries no authority to approve the source or its contents.
    const reviewDigest=createHash('sha256').update(JSON.stringify([
      'kguard-disclosure-review-v1',today,candidate.digest,current.digest,counts,
    ])).digest('base64url')
    if(review)return {...counts,applied:false,reviewDigest}
    if(reviewDigest!==requestedDigest)throw new PreflightError('검토한 내용과 현재 반영 내용이 다릅니다. 다시 검토하세요.')
    if(!summary.added&&!summary.corrections&&!checkedAdvanced)return {...counts,applied:false}

    const temporary=archive+'.'+randomUUID()+'.tmp'
    await exclusiveFile(temporary,async file=>{
      await file.writeFile(candidate.bytes)
      await file.sync()
      const staged=await readOpenJSONSnapshot(file,temporary,limit,{withDigest:true})
      if(staged.digest!==candidate.digest||staged.snapshot.nlink!==1n)
        throw new PreflightError('임시 파일이 변경되었습니다. 다시 검토하세요.')
      await checkFiles(temporary,staged.snapshot)
      await rename(temporary,archive)
    })
    return {...counts,applied:true}
  }

  try{
    return apply?await exclusiveFile(lockPath,(_,lock)=>inspect(lock)):await inspect()
  }catch(error){
    if(error instanceof PreflightError)throw error
    // System errors and JSON diagnostics may contain paths or source excerpts.
    throw new PreflightError('2MiB 이하의 완성된 UTF-8 JSON 파일과 검토 완료 공시 형식, 보관 상태를 확인하세요.')
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  preflightDisclosures(process.argv.slice(2)).then(summary=>console.log(JSON.stringify(summary))).catch(error=>{
    console.error(error instanceof PreflightError?error.message:'공시 인계 검사를 완료하지 못했습니다.')
    process.exitCode=1
  })
}
