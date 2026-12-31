import { companies, presets, type Application, type Company, type Profile } from './company.ts'
import { deskEditLimit, initialDesk, validDesk, type Desk } from './deskBackup.ts'
import { validReceipts } from './alerts.ts'
import { validImpactReviews, type ImpactReviews } from './impactReview.ts'
import memberWrite from './member-write-limit.json' with { type:'json' }

export type MemberRecord = {
  profile: Profile
  saved: string[]
  steps: string[]
  applications: Record<string, Application>
  readAlerts?: string[]
  impactReviews?: ImpactReviews
}

const companiesList = Object.keys(companies) as Company[]
const recordFields = ['profile','saved','steps','applications'] as const
const publicServices = new Set(['SVC-001','SVC-002','SVC-003','SVC-004','SVC-005'])

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function owned(key: string, company: Company) {
  return key.startsWith(company+':')
}

// Only the synthetic public profiles and the selected company's records are
// sent. The shared guest snapshot stays in its existing browser store.
export function validRecord(value: unknown, company: Company): value is MemberRecord {
  if (!Object.hasOwn(companies,company) || !object(value)) return false
  const withAlerts=Object.hasOwn(value,'readAlerts')
  const withReviews=Object.hasOwn(value,'impactReviews')
  if ((withAlerts&&!validReceipts(value.readAlerts,company)) ||
      (withReviews&&!validImpactReviews(value.impactReviews,company)) ||
      Object.keys(value).length !== recordFields.length + Number(withAlerts) + Number(withReviews) ||
      !recordFields.every(key=>Object.hasOwn(value,key))) return false
  const {profile, saved, steps, applications} = value
  const desk = {
    ...initialDesk(), company,
    profiles: {...presets, [company]:profile},
    saved, steps, applications,
  }
  if (!validDesk(desk,'web')) return false
  return desk.profiles[company].services.every(id=>publicServices.has(id)) &&
    desk.saved.every(key=>owned(key,company)) &&
    desk.steps.every(key=>owned(key,company)) &&
    Object.keys(desk.applications).every(key=>owned(key,company))
}

function memberFields(desk:Desk, company:Company, readAlerts:string[]) {
  return {
    profile:desk.profiles[company],
    saved:desk.saved, steps:desk.steps, applications:desk.applications,
    ...(readAlerts.length?{readAlerts}:{}),
    ...(desk.impactReviews===undefined?{}:{impactReviews:desk.impactReviews}),
  }
}

// Called after schema validation. Each bounded item and the profile with the
// envelope fit within 1 KiB apiece. Avoid serializing ordinary edits twice.
export function memberWriteFits(record:MemberRecord, revision=Number.MAX_SAFE_INTEGER) {
  const items=record.saved.length+record.steps.length+Object.keys(record.applications).length+
    (record.readAlerts?.length??0)+Object.keys(record.impactReviews??{}).length
  if ((items+1)*1024<=memberWrite.maxBodyBytes) return true
  const body=JSON.stringify({workspaceId:'0'.repeat(32),revision,record})
  return new TextEncoder().encode(body).byteLength<=memberWrite.maxBodyBytes
}

// A rejected edit must leave even an in-flight snapshot valid for retry or comparison.
export function prepareMemberEdit(desk:Desk, patch:Partial<Desk>, company:Company, readAlerts:string[]=[], revision?:number) {
  const next = {...desk,...patch}
  const limit = deskEditLimit(next)
  if (limit) return {ok:false,message:limit} as const
  const record=memberFields(next,company,readAlerts)
  if (next.company!==company || next.simulation || !validRecord(record,company))
    return {ok:false,message:'변경을 반영하지 못했습니다. 입력한 날짜와 기록 형식을 확인해 주세요.'} as const
  if (!memberWriteFits(record,revision))
    return {ok:false,message:'회원 기록의 저장 용량을 초과했습니다. 필요 없는 관심 표시나 체크를 해제한 뒤 다시 시도하세요.'} as const
  return {ok:true,desk:next} as const
}

export function extractRecord(desk: Desk, company: Company, readAlerts:string[]=[]): MemberRecord {
  if (!Object.hasOwn(companies,company)) throw new Error('invalid company')
  const record = {
    ...memberFields(desk,company,readAlerts),
    saved:desk.saved.filter(key=>owned(key,company)),
    steps:desk.steps.filter(key=>owned(key,company)),
    applications:Object.fromEntries(Object.entries(desk.applications).filter(([key])=>owned(key,company))),
  }
  if (!validRecord(record,company)) throw new Error('invalid member record')
  return structuredClone(record)
}

export function memberDesk(record: MemberRecord|null, company: Company): Desk {
  if (!Object.hasOwn(companies,company) || (record !== null && !validRecord(record,company))) {
    throw new Error('invalid member record')
  }
  const desk = initialDesk()
  desk.company = company
  for (const other of companiesList) {
    if (other !== company) desk.profiles[other] = {region:'unknown',sector:'unknown',size:'unknown',founded:'',services:[]}
  }
  if (record !== null) {
    const {profile, saved, steps, applications, impactReviews} = structuredClone(record)
    desk.profiles[company] = profile
    desk.saved = saved
    desk.steps = steps
    desk.applications = applications
    if (impactReviews) desk.impactReviews = impactReviews
  }
  return desk
}
