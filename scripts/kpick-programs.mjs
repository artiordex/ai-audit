// Receives reviewed public summaries without accessing their sources.
import { constants } from 'node:fs'
import { lstat, open, realpath, rename, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { regions, sectors, validCalendarDate } from '../src/company.ts'
import { dateToday, tags } from '../src/logic.ts'
import { purposes } from '../src/discovery.ts'
import { curatedPublications, programIdentity } from '../src/curated-notices.ts'
import { checkedDate } from '../src/sourceDates.ts'
import { programPreview } from './kpick-preview.mjs'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const archivePath = join(projectRoot,'data','kpick-programs.json')
const maxInputBytes = 2 * 1024 * 1024
const maxArchiveBytes = 8 * 1024 * 1024
const maxRecords = 200
const maxArchiveRecords = 5000
const sourcePattern = /^PBLN_[0-9]{15}$/
const reviewDigestPattern = /^[A-Za-z0-9_-]{43}$/
const fields = ['kind','title','agency','summary','published','source','guide','benefit','rules','checklist','version']
const kinds = ['support','benefit','policy']
const policyPeriod = '개별 공고에서 확인'
const benefitPeriod = '이용기관에 확인'

const blockedPublicText = [
  /(?:[a-z][a-z0-9+.-]*:\/\/|https?:|ftp:|www\.|mailto:|(?:^|\s)\/\/\S+)/iu,
  /(?:\b[a-z0-9-]+\.)+(?:com|net|org|kr|gov|edu|io|co|invalid|app|dev|ai|me|info|biz|cloud)(?:\b|[/:?])/iu,
  /(?:\b[a-z0-9-]+\.)+[a-z]{2,63}[/?#]/iu,
  /\S+@[^\s@]+\.[a-z\p{L}]{2,}/iu,
  /\b\d{2,4}[- .]\d{3,4}[- .]\d{4}\b/u,
  /(?:^|\D)(?:\+82[ .-]?|0)1[016789][ .-]?\d{3,4}[ .-]?\d{4}(?!\d)/u,
  /\(0\d{1,2}\)[ .-]?\d{3,4}[ .-]?\d{4}(?!\d)/u,
  /(?:\b\d{3}[- ]\d{2}[- ]\d{5}\b|\b\d{6}[- ]?[1-8]\d{6}\b)/u,
  /(?:\b(?:bearer|api[_ -]?key|secret|password|access[_ -]?token|refresh[_ -]?token)\s*[:= ]\s*\S|\bsk-[\w-]{12,})/iu,
]

class IntakeError extends Error {}
function requireThat(condition,message) {
  if (!condition) throw new IntakeError(message)
}
const object = value => value !== null && typeof value === 'object' &&
  Object.getPrototypeOf(value) === Object.prototype
function structure(value, required, optional = []) {
  return object(value) && required.every(key => Object.hasOwn(value,key)) &&
    Object.keys(value).every(key => required.includes(key) || optional.includes(key))
}
function publicText(value,limit) {
  // Only reviewed summaries are accepted. These checks also reject obvious
  // contact details, credential indicators, hyperlinks and embedded markup.
  const normalized = typeof value === 'string' ? value.normalize('NFKC') : ''
  requireThat(typeof value === 'string' && value.length > 0 && value.length <= limit &&
    value.trim() === value && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(value) &&
    !blockedPublicText.some(pattern=>pattern.test(normalized)),
  '공개 요약의 길이 또는 표시 형식을 확인하세요.')
  return value
}
function date(value) {
  requireThat(validCalendarDate(value) && value >= '1900-01-01','공고 날짜를 확인하세요.')
  return value
}
function choice(value,allowed) {
  requireThat(typeof value === 'string' && Object.hasOwn(allowed,value),'공고 분류 값을 확인하세요.')
  return value
}
function list(value,limit,normalize,min=1) {
  requireThat(Array.isArray(value) && value.length >= min && value.length <= limit,'공고 목록 항목 수를 확인하세요.')
  const result = value.map(normalize)
  requireThat(new Set(result.map(item=>JSON.stringify(item))).size === result.length,'공고 목록 중복을 확인하세요.')
  return result
}
function guide(value) {
  requireThat(structure(value,['target','method','purposes','keywords','details']),'공고 안내 필드를 확인하세요.')
  const details = list(value.details,12,item=>{
    requireThat(Array.isArray(item) && item.length === 2,'공고 세부 안내 형식을 확인하세요.')
    return [publicText(item[0],60),publicText(item[1],320)]
  })
  requireThat(new Set(details.map(item=>item[0])).size === details.length,'공고 세부 안내 항목 중복을 확인하세요.')
  return {
    target:publicText(value.target,240), method:publicText(value.method,240),
    purposes:list(value.purposes,Object.keys(purposes).length,item=>choice(item,purposes)),
    keywords:list(value.keywords,16,item=>publicText(item,60)), details,
  }
}
function rules(value) {
  requireThat(structure(value,[],['region','sector','size','since','asOf','service','verify']),'공고 조건 필드를 확인하세요.')
  const result = {}
  if (Object.hasOwn(value,'region')) {
    requireThat(value.region !== 'unknown','공고 지역 조건을 확인하세요.')
    result.region = choice(value.region,regions)
  }
  if (Object.hasOwn(value,'sector')) {
    requireThat(value.sector !== 'unknown','공고 업종 조건을 확인하세요.')
    result.sector = choice(value.sector,sectors)
  }
  if (Object.hasOwn(value,'size')) {
    requireThat(['small','planned','operating'].includes(value.size),'공고 기업 유형을 확인하세요.')
    result.size = value.size
  }
  if (Object.hasOwn(value,'since')) result.since = date(value.since)
  if (Object.hasOwn(value,'asOf')) result.asOf = date(value.asOf)
  requireThat(!result.since || !result.asOf || result.since <= result.asOf,'창업일 조건 범위를 확인하세요.')
  if (Object.hasOwn(value,'service')) result.service = choice(value.service,tags)
  if (Object.hasOwn(value,'verify')) result.verify = list(value.verify,20,item=>publicText(item,240),0)
  return result
}
function source(value) {
  requireThat(structure(value,['bizinfo','checked']) && typeof value.bizinfo === 'string' &&
    sourcePattern.test(value.bizinfo),'기업마당 공고 식별자·확인일을 확인하세요.')
  return {bizinfo:value.bizinfo,checked:date(value.checked)}
}
function schedule(value) {
  const hasDates = Object.hasOwn(value,'start') || Object.hasOwn(value,'end')
  const hasPeriod = Object.hasOwn(value,'period')
  if (value.kind === 'policy') {
    requireThat(!hasDates && (!hasPeriod || value.period === policyPeriod),'정책 안내 기간을 확인하세요.')
    return {period:policyPeriod}
  }
  if (value.kind === 'benefit' && !hasDates) {
    requireThat(hasPeriod && value.period === benefitPeriod,'지원제도 이용 기간을 확인하세요.')
    return {period:benefitPeriod}
  }
  requireThat(!hasPeriod,'공고의 날짜와 기간 안내를 확인하세요.')
  const start = date(value.start)
  const end = date(value.end)
  requireThat(start <= end,'공고 날짜의 순서를 확인하세요.')
  return {start,end}
}
function normalizeRecord(value,today,archived,curated,schemaVersion=2) {
  const required = [...fields]
  if (archived) required.push('id')
  else required.push('status')
  const optional = ['start','end','period']
  if (archived) optional.push('status')
  requireThat(structure(value,required,optional) && kinds.includes(value.kind) &&
    (schemaVersion === 2 || value.kind === 'support'),'수신 공고 필드를 확인하세요.')
  const origin = source(value.source)
  const identity = programIdentity(origin.bizinfo,value.kind,curated)
  requireThat(identity,'기존 공개 자료와 원천 식별자가 충돌합니다.')
  const {id,baseline} = identity
  requireThat(!archived || value.id === id,'공고 저장 식별자를 확인하세요.')
  requireThat(Number.isSafeInteger(value.version) && value.version >= 1 && value.version <= 9999,'공고 판본 번호를 확인하세요.')
  const status = Object.hasOwn(value,'status') ? value.status : 'active'
  requireThat(['active','cancelled'].includes(status),'공고 상태를 확인하세요.')
  const published = date(value.published)
  requireThat(published <= origin.checked && origin.checked <= today,'공고 날짜의 순서를 확인하세요.')
  if (baseline) {
    requireThat(value.version > baseline.version,'기존 공개 공고보다 큰 판본 번호를 지정하세요.')
    // An earlier edition can be independently rechecked after the latest one.
    const checked=checkedDate(baseline.source.checked)
    requireThat(checked && checked<=today && (baseline.kind==='benefit'&&baseline.published===''||
      validCalendarDate(baseline.published)&&baseline.published<=checked&&published>=baseline.published),
      '기존 공개 공고와 게시일·확인일의 순서를 확인하세요.')
  }
  return {
    id,kind:value.kind,title:publicText(value.title,120),agency:publicText(value.agency,100),
    summary:publicText(value.summary,400),published,source:origin,guide:guide(value.guide),
    ...schedule(value),benefit:publicText(value.benefit,240),rules:rules(value.rules),
    checklist:list(value.checklist,30,item=>publicText(item,180)),version:value.version,status,
  }
}
function byEdition(a,b) {
  return a.id.localeCompare(b.id) || a.version-b.version
}
const editionKey = record => record.id+':'+record.version

export function validateProgramArchive(value,{today=dateToday(),curated=curatedPublications}={}) {
  requireThat(Array.isArray(value) && value.length <= maxArchiveRecords,'공고 보관 판본 수를 확인하세요.')
  const result = value.map(record=>normalizeRecord(record,today,true,curated)).sort(byEdition)
  let previous
  for (const record of result) {
    if (previous?.id === record.id) {
      requireThat(previous.kind === record.kind && previous.source.bizinfo === record.source.bizinfo,
        '공고 분류 또는 원천 식별자가 충돌합니다.')
      requireThat(previous.version < record.version,'저장소에 같은 공고 판본이 중복되었습니다.')
      requireThat(previous.published <= record.published,'공고 판본과 게시일의 순서를 확인하세요.')
    }
    previous = record
  }
  requireThat(Buffer.byteLength(JSON.stringify(result,null,2)+'\n') <= maxArchiveBytes,'공고 보관 파일 크기를 확인하세요.')
  return result
}

export function mergeProgramIntake(archive,batch,options={}) {
  const today = options.today ?? dateToday()
  requireThat(structure(batch,['schemaVersion','reviewed','records']) && [1,2].includes(batch.schemaVersion) &&
    batch.reviewed === true && Array.isArray(batch.records) && batch.records.length > 0 &&
    batch.records.length <= maxRecords,'검토 완료된 공고 인계 형식과 행 수를 확인하세요.')
  const existing = validateProgramArchive(archive,{...options,today})
  const editions = new Map(existing.map(record=>[editionKey(record),record]))
  const touched = options.preview ? new Set() : undefined
  const summary = {received:batch.records.length,added:0,refreshed:0,duplicates:0}
  for (const value of batch.records) {
    const record = normalizeRecord(value,today,false,options.curated ?? curatedPublications,batch.schemaVersion)
    touched?.add(record.id)
    const key = editionKey(record)
    const original = editions.get(key)
    if (!original) {
      editions.set(key,record)
      summary.added++
      continue
    }
    // A later review of unchanged facts only updates the confirmation date.
    requireThat(isDeepStrictEqual({...original,source:record.source},record),'같은 공고 판본의 내용이 충돌합니다.')
    if (record.source.checked > original.source.checked) {
      editions.set(key,record)
      summary.refreshed++
    } else summary.duplicates++
  }
  const records = validateProgramArchive([...editions.values()],{...options,today})
  const latest = new Map(records.map(record=>[record.id,record]))
  return {
    records,
    summary:{...summary,total:records.length,programs:latest.size,
      cancelled:[...latest.values()].filter(record=>record.status === 'cancelled').length},
    ...(touched?{preview:programPreview(existing,records,touched,options.curated ?? curatedPublications,today)}:{}),
  }
}

// JSON.parse accepts duplicate property names and retains the last value. Scan
// object keys before parsing so neither escaped nor ordinary duplicate keys can
// silently replace review flags, dates or contents.
function requireUniqueJSONKeys(text) {
  const stack = []
  let stringStart = -1
  let stringEnd = -1
  for (let index=0; index<text.length; index++) {
    const code = text.charCodeAt(index)
    if (code===34) {
      stringStart = index
      while (++index<text.length) {
        const character = text.charCodeAt(index)
        if (character===92) index++
        else if (character===34) break
      }
      requireThat(index<text.length,'UTF-8 JSON 형식을 확인하세요.')
      stringEnd = index+1
    } else if (code===123 || code===91) {
      stack.push(code===123?new Set():null)
      requireThat(stack.length<=32,'JSON 객체 중첩 한도를 확인하세요.')
    } else if (code===125 || code===93) {
      stack.pop()
    } else if (code===58) {
      const keys = stack.at(-1)
      requireThat(keys instanceof Set && stringStart>=0,'UTF-8 JSON 형식을 확인하세요.')
      const key = JSON.parse(text.slice(stringStart,stringEnd))
      requireThat(!keys.has(key),'JSON 객체의 중복 필드를 확인하세요.')
      keys.add(key)
    }
  }
}

function parseReviewedJSON(buffer) {
  try {
    const text = new TextDecoder('utf-8',{fatal:true}).decode(buffer)
    requireUniqueJSONKeys(text)
    return JSON.parse(text)
  } catch (error) {
    if (error instanceof IntakeError) throw error
    throw new IntakeError('UTF-8 JSON 형식을 확인하세요.')
  }
}

const sameFile = (left,right) => left.dev===right.dev && left.ino===right.ino
const sameSnapshot = (left,right) => right.isFile() && sameFile(left,right) && left.size===right.size &&
  left.mtimeNs===right.mtimeNs && left.ctimeNs===right.ctimeNs
const sha256 = value => createHash('sha256').update(value).digest('base64url')

export async function assertFileSnapshot(path,snapshot) {
  const named = await lstat(path,{bigint:true}).catch(()=>undefined)
  requireThat(named && sameSnapshot(snapshot,named),'검토 중 파일이 변경되었습니다. 완성된 파일로 다시 진행하세요.')
}

export async function readOpenJSONSnapshot(file,path,limit,{withDigest=false,withBytes=false}={}) {
  const stat = await file.stat({bigint:true})
  requireThat(stat.isFile() && stat.size<=BigInt(limit),'인계 파일 형식과 크기를 확인하세요.')
  const buffer = Buffer.alloc(Number(stat.size)+1)
  let offset = 0
  while (offset<buffer.length) {
    const {bytesRead} = await file.read(buffer,offset,buffer.length-offset,offset)
    if (!bytesRead) break
    offset += bytesRead
  }
  requireThat(offset===Number(stat.size) && sameSnapshot(stat,await file.stat({bigint:true})),
    '검토 중 파일이 변경되었습니다. 완성된 파일로 다시 진행하세요.')
  await assertFileSnapshot(path,stat)
  const bytes=buffer.subarray(0,offset)
  return {value:parseReviewedJSON(bytes),snapshot:stat,...(withDigest?{digest:sha256(bytes)}:{}),...(withBytes?{bytes}:{})}
}

export async function readJSONSnapshot(path,limit,options) {
  const file = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {return await readOpenJSONSnapshot(file,path,limit,options)}
  finally {await file.close()}
}

export async function ingestPrograms(input,destination,{apply=false,review=false,applyReviewed,...options}={}) {
  const reviewedApply=applyReviewed!==undefined
  const applying=apply||reviewedApply
  const reviewedFlow=review||reviewedApply
  requireThat(!(apply&&options.preview),'미리보기와 저장을 함께 지정할 수 없습니다.')
  requireThat(!(reviewedApply&&options.preview)&&!(review&&(applying||options.preview))&&!(apply&&reviewedApply),
    '검토·미리보기·저장 방식을 함께 지정할 수 없습니다.')
  requireThat(!reviewedApply||typeof applyReviewed==='string'&&reviewDigestPattern.test(applyReviewed),
    '검토 결과의 비교 식별자를 확인하세요.')
  const merge = async () => {
    const today=options.today??dateToday()
    const curated=options.curated??curatedPublications
    if(reviewedFlow)requireThat(validCalendarDate(today),'검토 기준일을 확인하세요.')
    const baselineDigest=reviewedFlow?sha256(JSON.stringify(curated)):undefined
    const batch = await readJSONSnapshot(input,maxInputBytes,{withDigest:reviewedFlow})
    const archive = await readJSONSnapshot(destination,maxArchiveBytes,{withDigest:reviewedFlow})
    requireThat(!sameFile(batch.snapshot,archive.snapshot),'별도의 인계 파일을 지정하세요.')
    const checkFiles = async () => {
      await assertFileSnapshot(input,batch.snapshot)
      await assertFileSnapshot(destination,archive.snapshot)
      if(reviewedFlow){
        requireThat((options.today??dateToday())===today&&sha256(JSON.stringify(curated))===baselineDigest,
          '검토 기준일 또는 공개 기준 자료가 변경되었습니다. 다시 검토하세요.')
      }
    }
    const {records,summary,preview} = mergeProgramIntake(archive.value,batch.value,{...options,today,curated,
      preview:options.preview||reviewedFlow})
    const encoded = JSON.stringify(records,null,2)+'\n'
    requireThat(Buffer.byteLength(encoded) <= maxArchiveBytes,'공고 보관 파일 크기를 확인하세요.')
    // Bind exact reviewed bytes, the current public baseline, the Korean day,
    // and the resulting records/aggregates. This public comparison value is
    // not an authorization credential or a substitute for source verification.
    const reviewDigest=reviewedFlow?sha256(JSON.stringify(['kguard-program-review-v1',today,batch.digest,archive.digest,
      baselineDigest,sha256(encoded),summary,preview])):undefined
    await checkFiles()
    if(reviewedApply)requireThat(reviewDigest===applyReviewed,'검토한 내용과 현재 반영 내용이 다릅니다. 다시 검토하세요.')
    if (!applying || !(summary.added || summary.refreshed)) return {...summary,applied:false,
      ...(!reviewedApply&&preview?{preview}:{}),...(review?{reviewDigest}:{})}
    const temporary = destination+'.'+randomUUID()+'.tmp'
    const file = await open(temporary,'wx',0o600)
    try {
      try {
        await file.writeFile(encoded,{encoding:'utf-8'})
        await file.sync()
      } finally {await file.close()}
      await checkFiles()
      await rename(temporary,destination)
    } finally {
      await unlink(temporary).catch(error=>{if(error.code !== 'ENOENT')throw error})
    }
    return {...summary,applied:true}
  }
  if (!applying) return merge()
  // Serialize writers while readers continue to see the previous complete file.
  const lockPath = destination+'.lock'
  const lock = await open(lockPath,'wx',0o600).catch(error=>{
    if (error.code === 'EEXIST') throw new IntakeError('공고 저장 작업이 진행 중입니다.')
    throw error
  })
  try {return await merge()}
  finally {
    try {await lock.close()} finally {await unlink(lockPath)}
  }
}

async function projectInput(value) {
  const path = resolve(projectRoot,value)
  const inside = candidate => {
    const part = relative(projectRoot,candidate)
    return !!part && part !== '..' && !part.startsWith('../') && !isAbsolute(part)
  }
  requireThat(inside(path) && path !== archivePath,'프로젝트 안의 별도 인계 파일을 지정하세요.')
  const directory = await realpath(dirname(path))
  requireThat(directory === resolve(projectRoot) || inside(directory),'프로젝트 안의 별도 인계 파일을 지정하세요.')
  return path
}
async function main() {
  const args = process.argv.slice(2)
  const mode=args[1]
  const ordinary=args.length===1||args.length===2&&['--apply','--preview','--review'].includes(mode)
  const reviewed=args.length===3&&mode==='--apply-reviewed'&&reviewDigestPattern.test(args[2])
  requireThat((ordinary||reviewed)&&!args[0].startsWith('--'),
    '사용법 · npm run kpick:programs -- <프로젝트 내부 인계 JSON> [--preview|--apply|--review|--apply-reviewed <reviewDigest>]')
  const input = await projectInput(args[0])
  // Only the dedicated checked-in archive is updated by this command.
  requireThat(await realpath(dirname(archivePath)) === dirname(archivePath),'공고 보관 경로를 확인하세요.')
  console.log(JSON.stringify(await ingestPrograms(input,archivePath,{apply:mode==='--apply',preview:mode==='--preview',
    review:mode==='--review',applyReviewed:reviewed?args[2]:undefined})))
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error=>{
    // Never include file paths, source data or parse error excerpts in logs.
    console.error(error instanceof IntakeError ? error.message : '공고 인계를 완료하지 못했습니다.')
    process.exitCode = 1
  })
}
