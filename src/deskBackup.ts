import { applicationStages, awardKeys, companies, isProfile, presets, readApplications, validCalendarDate, validDocuments, type Application, type Company, type Profile } from './company.ts'
import type { ImpactReviews } from './impactReview.ts'

export type Desk = {
  company: Company
  profiles: Record<Company, Profile>
  saved: string[]
  steps: string[]
  applications: Record<string, Application>
  // Member-only state. Deliberately excluded from guest storage and backups.
  impactReviews?: ImpactReviews
  simulation: boolean
}

export type DeskScope = 'web'|'local'
export const deskStorageKey = (scope: DeskScope) => scope === 'web' ? 'kguard.web.v1' : 'kguard.policy.v1'
export const BACKUP_MAX_BYTES = 512 * 1024
export const applicationLimit = 500
export const itemLimit = 2000
export const deskLimitMessages = {
  applications:`신청 기록과 제도 확인일은 이전 판본을 포함해 ${applicationLimit}건까지 저장할 수 있습니다. 현재 판본의 기존 기록은 수정할 수 있습니다. 필요 없는 제도 확인일이 있다면 지운 뒤 다시 시도하세요.`,
  steps:`확인 항목은 ${itemLimit}개까지 체크할 수 있습니다. 필요 없는 체크를 해제한 뒤 다시 시도하세요.`,
  saved:`관심 자료는 ${itemLimit}건까지 저장할 수 있습니다. 필요 없는 자료의 관심 표시를 해제한 뒤 다시 시도하세요.`,
}

export function deskEditLimit(desk:Desk) {
  if (Object.keys(desk.applications).length > applicationLimit) return deskLimitMessages.applications
  if (desk.steps.length > itemLimit) return deskLimitMessages.steps
  if (desk.saved.length > itemLimit) return deskLimitMessages.saved
}

const savedId = /^(early|growth|team):([a-z-]{1,40}|law:(법령|행정규칙):\d{1,32})$/
const stepId = /^(early|growth|team):[a-z-]{1,40}:\d{1,4}:\d{1,3}$/
const appId = /^(early|growth|team):[a-z-]{1,40}:\d{1,4}$/
const companiesList = Object.keys(companies) as Company[]

export function initialDesk(): Desk {
  return {company:'early', profiles:structuredClone(presets), saved:[], steps:[], applications:{}, simulation:false}
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function exactFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return record(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field))
}

function company(value: unknown): value is Company {
  return typeof value === 'string' && Object.hasOwn(companies,value)
}

function validIds(value: unknown, pattern: RegExp): value is string[] {
  return Array.isArray(value) && value.length <= itemLimit &&
    value.every(id => typeof id === 'string' && pattern.test(id)) &&
    new Set(value).size === value.length
}

function validAwardDue(value:unknown) {
  return record(value) && Object.entries(value).every(([key,date])=>
    awardKeys.some(allowed=>allowed===key) && validCalendarDate(date))
}

function validApplication(app:unknown): app is Application {
  if (!record(app)) return false
  const hasDue = Object.hasOwn(app,'due')
  const hasDocs=Object.hasOwn(app,'documents')
  return exactFields(app,['stage','next',...(hasDue?['due']:[]),...(hasDocs?['documents']:[])]) &&
    (!hasDocs || validDocuments(app.documents)) &&
    (!hasDue || validAwardDue(app.due)) && typeof app.stage === 'string' &&
    Object.hasOwn(applicationStages,app.stage) && (app.next === '' || validCalendarDate(app.next))
}

function validApplications(value: unknown): value is Record<string, Application> {
  if (!record(value) || Object.keys(value).length > applicationLimit) return false
  return Object.entries(value).every(([id, app]) => appId.test(id) && validApplication(app))
}

export function validDesk(value: unknown, scope: DeskScope): value is Desk {
  if (!exactFields(value,['company','profiles','saved','steps','applications','simulation']) ||
    !company(value.company) || !exactFields(value.profiles,companiesList)) return false
  const profiles = value.profiles
  return companiesList.every(id => record(profiles[id]) && isProfile(profiles[id] as Profile)) &&
    validIds(value.saved,savedId) && validIds(value.steps,stepId) &&
    validApplications(value.applications) && typeof value.simulation === 'boolean' &&
    (scope === 'local' || !value.simulation)
}

// Tolerant loading keeps existing browser records compatible, while files
// selected for restoration must satisfy the strict versioned format.
export function parseStoredDesk(raw: string|null, scope: DeskScope): Desk {
  const initial = initialDesk()
  if (!raw) return initial
  const parsed: unknown = JSON.parse(raw)
  if (!record(parsed)) throw new Error('invalid desk')
  const profiles = initial.profiles
  if (record(parsed.profiles)) {
    for (const id of companiesList) {
      const profile = parsed.profiles[id]
      if (record(profile) && isProfile(profile as Profile)) profiles[id] = profile as Profile
    }
  }
  const readIds = (value: unknown, pattern: RegExp) => Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string' && pattern.test(id)))].slice(0,itemLimit) : []
  return {
    company:company(parsed.company) ? parsed.company : initial.company,
    profiles,
    saved:readIds(parsed.saved,savedId),
    steps:readIds(parsed.steps,stepId),
    applications:readApplications(parsed.applications),
    simulation:scope === 'local' && parsed.simulation === true,
  }
}

type BackupEnvelope = {format:'kguard-desk';version:1;scope:DeskScope;desk:Desk}

export function serializeBackup(desk: Desk, scope: DeskScope): string {
  if (!validDesk(desk,scope)) throw new Error('invalid backup data')
  const envelope: BackupEnvelope = {format:'kguard-desk',version:1,scope,desk}
  const content = JSON.stringify(envelope,null,2)
  if (new TextEncoder().encode(content).length > BACKUP_MAX_BYTES) throw new Error('oversized backup')
  return content
}

export type BackupParseResult =
  | {ok:true;desk:Desk}
  | {ok:false;reason:'size'|'format'|'scope'}

export function deserializeBackup(content: string, scope: DeskScope): BackupParseResult {
  if (content.length > BACKUP_MAX_BYTES || new TextEncoder().encode(content).length > BACKUP_MAX_BYTES) {
    return {ok:false,reason:'size'}
  }
  try {
    const value: unknown = JSON.parse(content)
    if (!exactFields(value,['format','version','scope','desk']) || value.format !== 'kguard-desk' || value.version !== 1 ||
      (value.scope !== 'web' && value.scope !== 'local')) return {ok:false,reason:'format'}
    if (scope !== value.scope) return {ok:false,reason:'scope'}
    if (!validDesk(value.desk,scope)) return {ok:false,reason:'format'}
    return {ok:true,desk:value.desk}
  } catch {
    return {ok:false,reason:'format'}
  }
}

export function backupSummary(desk: Desk) {
  return {
    companies:Object.keys(desk.profiles).length,
    saved:desk.saved.length,
    applications:Object.keys(desk.applications).length,
    schedules:Object.values(desk.applications).reduce((count,app)=>count + Number(!!app.next) +
      Object.keys(app.due ?? {}).length,0),
    steps:desk.steps.length,
  }
}

export type DeskWriteResult =
  | {status:'saved';raw:string}
  | {status:'conflict';raw:string|null}
  | {status:'unavailable'|'invalid'}

// Storage writes are synchronous. A read immediately before each write
// prevents an outdated tab from replacing a change already in storage.
export function writeDesk(storage: Pick<Storage,'getItem'|'setItem'>, scope: DeskScope,
  expected: string|null|undefined, desk: Desk): DeskWriteResult {
  if (!validDesk(desk,scope)) return {status:'invalid'}
  try {
    const key = deskStorageKey(scope)
    const raw = storage.getItem(key)
    if (raw !== expected) return {status:'conflict',raw}
    const next = JSON.stringify(desk)
    storage.setItem(key,next)
    return {status:'saved',raw:next}
  } catch {
    return {status:'unavailable'}
  }
}
