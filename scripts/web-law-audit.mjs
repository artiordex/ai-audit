import { articleLabel, articleTitles, officialLink } from '../src/catalog.ts'
import { createHash } from 'node:crypto'
import { lawEditionStatus } from '../src/lawImpact.ts'
import { dateToday, priorities, tags, topics } from '../src/logic.ts'
import { checkedDate, validCalendarDate } from '../src/sourceDates.ts'

const maxEditions=500
const editionFields=['origin','record','pack']
const recordFields=['kind','serial','law_id','title','agency','url','published','effective','number','change','checked_at']
const packFields=['topic','summary','criteria']
const criterionFields=['id','article','tag','priority','question','action']
const criterionId=/^[A-Z]{2,6}-[0-9]{2,4}$/
const timestamp=/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

function requireThat(condition,message) {
  if(!condition)throw new Error(message)
}

function object(value) {
  return value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype
}

function fields(value,allowed) {
  return object(value)&&Object.keys(value).length===allowed.length&&allowed.every(key=>Object.hasOwn(value,key))
}

function choice(value,allowed) {
  return typeof value==='string'&&Object.hasOwn(allowed,value)
}

function normalizedDigits(value) {
  if(typeof value!=='string'||!/^[0-9]{1,32}$/.test(value))return ''
  return value.replace(/^0+/,'')
}

function validDate(value) {
  return validCalendarDate(value)&&!value.startsWith('0000')
}

function safeText(value,limit,optional=false) {
  if(optional&&value==='')return true
  if(typeof value!=='string'||!value||value!==value.trim()||Array.from(value).length>limit)return false
  const normalized=value.normalize('NFKC')
  return !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>@\\`]/u.test(normalized)&&
    !/(?:https?:|:\/\/|sk-|bearer\s|\b(?:oc|api[_ -]?key|service[_ -]?key|token|secret|password)\s*[:=]\s*\S)/iu.test(normalized)&&
    !/(?:\b\d{2,4}[- .]\d{3,4}[- .]\d{4}\b|\b\d{6}[- ]?[1-8]\d{6}\b|(?:^|\D)(?:\+82[ .-]?|0)1[016789][ .-]?\d{3,4}[ .-]?\d{4}(?!\d))/u.test(normalized)
}

// Recognize the location formats already used by the public readers, including
// lists/ranges of paragraphs or items, appended article numbers and annexes.
// The format alone cannot verify that a listed clause exists in the source.
const number='[1-9][0-9]*'
const article='(?:부칙)?제'+number+'조(?:의'+number+')?'
const part='(?:제'+number+'(?:항|호)(?:의'+number+')?|[가나다라마바사아자차카타파하]목)'
const qualifier='(?:본문|단서|전단|후단|각호외의부분|각호|각항)'
const annex='(?:별표(?:제)?'+number+'(?:의'+number+')?|별지(?:제)?'+number+'호(?:서식)?)'
const completeLocation=new RegExp('^(?:'+article+'|부칙|'+annex+')'+part+'*'+qualifier+'*$')
const continuedLocation=new RegExp('^'+part+'+'+qualifier+'*$')

function validArticle(value) {
  if(!safeText(value,80))return false
  const compact=value.replace(/\s+/gu,'').replace(/(?:및|또는|내지|부터)/g,'·').replace(/까지(?=$|[,·~∼〜–-])/g,'')
  const locations=compact.split(/[,·~∼〜–-]/u).map(location=>location.replace(/^\[(.*)\]$/,'$1'))
  return locations.every((location,index)=>completeLocation.test(location)||(index>0&&continuedLocation.test(location)))
}

function validateRecord(record,today) {
  requireThat(fields(record,recordFields)&&['법령','행정규칙'].includes(record.kind),
    '공개 법령 메타데이터 형식을 확인하세요.')
  requireThat(normalizedDigits(record.serial)&&
    (record.law_id===''||normalizedDigits(record.law_id))&&typeof record.url==='string'&&officialLink(record),
    '공개 법령 출처와 판본 식별자를 확인하세요.')
  requireThat(safeText(record.title,240)&&safeText(record.agency,120,true)&&safeText(record.number,80)&&
    safeText(record.change,80,true),'공개 법령 제목·기관·공포번호 형식을 확인하세요.')
  const checked=typeof record.checked_at==='string'&&record.checked_at.length<=40&&timestamp.test(record.checked_at)&&
    validDate(record.checked_at.slice(0,10))?
    checkedDate(record.checked_at):undefined
  requireThat(validDate(today)&&validDate(record.published)&&validDate(record.effective)&&validDate(checked)&&
    record.published<=checked&&checked<=today,'공개 법령 공포·시행·확인 날짜를 확인하세요.')
}

function validatePack(pack,counts) {
  requireThat(fields(pack,packFields)&&choice(pack.topic,topics)&&safeText(pack.summary,400)&&
    Array.isArray(pack.criteria)&&pack.criteria.length>=1&&pack.criteria.length<=12,
    '공개 법령 검토 기준 묶음을 확인하세요.')
  const ids=new Set(),contents=new Set()
  for(const criterion of pack.criteria) {
    requireThat(fields(criterion,criterionFields)&&typeof criterion.id==='string'&&criterionId.test(criterion.id)&&
      validArticle(criterion.article)&&choice(criterion.tag,tags)&&choice(criterion.priority,priorities)&&
      safeText(criterion.question,180)&&safeText(criterion.action,180),
      '공개 법령 조문·검토 기준 형식을 확인하세요.')
    requireThat(!ids.has(criterion.id),'한 판본의 검토 기준 ID가 중복되었습니다.')
    ids.add(criterion.id)
    const content=JSON.stringify([criterion.article.replace(/\s+/gu,''),criterion.tag,criterion.priority,criterion.question,criterion.action])
    if(contents.has(content))counts.duplicateCriteria++
    contents.add(content)
    counts.criteria++
  }
}

function validateEditorialTitles(editions,editorialTitles,counts) {
  requireThat(object(editorialTitles),'공개 법령 조문 제목 목록의 형식을 확인하세요.')
  const matched=new Set()
  for(const [serial,labels] of Object.entries(editorialTitles)) {
    requireThat(normalizedDigits(serial)&&object(labels)&&Object.keys(labels).length>0,
      '공개 법령 조문 제목의 판본 식별자를 확인하세요.')
    const editionsWithSerial=editions.filter(edition=>edition.record.serial===serial)
    requireThat(editionsWithSerial.length<=1,'공개 법령 조문 제목의 판본이 서로 충돌합니다.')
    const edition=editionsWithSerial[0]
    const groups=new Set(edition?.pack.criteria.map(criterion=>articleLabel(criterion.article))??[])
    if(!edition)counts.orphanEditorialTitles++
    else matched.add(serial)
    const titles=new Set()
    for(const [group,title] of Object.entries(labels)) {
      requireThat(validArticle(group)&&safeText(title,240),'공개 법령 조문 제목 형식을 확인하세요.')
      if(titles.has(title))counts.duplicateEditorialLabels++
      titles.add(title)
      if(edition&&!groups.has(group))counts.unmatchedEditorialGroups++
    }
  }
  counts.missingEditorialTitles=editions.filter(edition=>!matched.has(edition.record.serial)).length
}

/** Verify the local reviewed public bundle and count ambiguous relationships.
 * Errors and return values deliberately contain no source text or identifiers. */
export function validatePublicLawEditions(value,{today=dateToday(),editorialTitles:titles=articleTitles}={}) {
  requireThat(validDate(today),'공개 법령 검증 기준일을 확인하세요.')
  requireThat(Array.isArray(value)&&value.length>0&&value.length<=maxEditions,'공개 법령 보관 판본 수를 확인하세요.')
  const counts={editions:value.length,criteria:0,effectiveBeforePublished:0,ambiguousEditions:0,sharedTitleGroups:0,
    duplicateCriteria:0,missingEditorialTitles:0,orphanEditorialTitles:0,unmatchedEditorialGroups:0,duplicateEditorialLabels:0}
  const keys=new Set(),titleGroups=new Map()
  for(const edition of value) {
    requireThat(fields(edition,editionFields)&&edition.origin==='reference','검토된 공개 참고 판본만 포함할 수 있습니다.')
    const {record,pack}=edition
    validateRecord(record,today)
    const key=record.kind+':'+normalizedDigits(record.serial)
    requireThat(!keys.has(key),'공개 법령 판본 식별자가 중복되었습니다.')
    keys.add(key)
    validatePack(pack,counts)
    if(record.effective<record.published)counts.effectiveBeforePublished++
    const titleKey=record.kind+':'+record.title
    const knownIds=titleGroups.get(titleKey)??new Set()
    if(record.law_id)knownIds.add(normalizedDigits(record.law_id))
    titleGroups.set(titleKey,knownIds)
  }
  counts.ambiguousEditions=value.filter(edition=>lawEditionStatus(value,edition,today)==='ambiguous').length
  counts.sharedTitleGroups=[...titleGroups.values()].filter(ids=>ids.size>1).length
  validateEditorialTitles(value,titles,counts)
  return counts
}

function fingerprint(fields){
  return createHash('sha256').update(JSON.stringify(fields)).digest('base64url')
}

// The legal edition's actual serial remains the public identity. A separate
// row per criterion keeps its reviewed meaning independent of display order
// and lets new criteria be added without reusing an existing review's key.
export function lawLedger(value,{today=dateToday(),editorialTitles:titles=articleTitles}={}) {
  validatePublicLawEditions(value,{today,editorialTitles:titles})
  const rows=[]
  for(const {record,pack} of value){
    const {kind,serial}=record
    const checked=checkedDate(record.checked_at)
    const metadata=recordFields.filter(key=>key!=='checked_at').map(key=>record[key])
    rows.push([kind,serial,'',fingerprint(['law-edition',metadata,pack.topic,pack.summary]),checked])
    for(const criterion of pack.criteria){
      const title=titles[serial]?.[articleLabel(criterion.article)]??''
      const fields=criterionFields.map(key=>criterion[key])
      rows.push([kind,serial,criterion.id,fingerprint(['law-criterion',kind,serial,fields,title]),checked])
    }
  }
  return rows.sort((a,b)=>{
    for(let index=0;index<3;index++)if(a[index]!==b[index])return a[index]<b[index]?-1:1
    return 0
  })
}
