// JSON contract shared with the local Kguard API. Dates are YYYY-MM-DD in Korea.
export type Topic = 'ai' | 'privacy' | 'security' | 'public'
export type Tag = 'ai_use' | 'generative' | 'decision' | 'personal' | 'cloud' | 'public'
export type Team = 'product' | 'engineering' | 'security' | 'legal' | 'operations'
export type Stage = 'todo' | 'doing' | 'done'
export type EvidenceKind = 'notice' | 'procedure' | 'record' | 'assessment'
export type Priority = 'high' | 'medium' | 'low'

export interface Service {
  id: string
  name: string
  team: Team
  tags: Tag[]
}

// Service workspace reference. The local version is distinct from a law edition serial.
export interface KpickEvent {
  source_id: string
  document_id: string
  title: string
  organization: string
  source_url: string
  published_at: string
  collected_at: string // RFC3339
  document_type: '행정규칙' | '법령' | '시행령' | '가이드라인' | '고시' | '지침'
  version: number
  content_hash: string // SHA-256 for samples only, empty for metadata-only law records
  change_type: 'created' | 'updated' | 'deleted'
  content_ref: string // sample://<document_id>/<version> or law:<kind>:<serial>
  promulgation_number?: string
  law_id?: string
}

export interface Criterion {
  id: string
  article: string
  tag: Tag  // applies when present
  question: string
  action: string
  priority: Priority
}
export interface Policy {
  event: KpickEvent
  topic: Topic
  effective: string
  summary: string
  criteria: Criterion[]
  previous: KpickEvent[]
  history?: { version: number; summary: string; effective: string; criteria: Criterion[] }[]
}

export interface Review {
  id: string
  service: string
  document: string
  criterion: string
  version: number
  team: Team
  due: string
  stage: Stage
  evidence: { id: string; kind: EvidenceKind; date: string }[]
}

export interface Activity {
  date: string // YYYY-MM-DD
  kind: 'import' | 'service' | 'review' | 'evidence'
  ref: string // document, service or review id
  stage?: Stage
  version?: number
  evidence?: string // evidence id
}
export interface Workspace {
  revision: number
  services: Service[]
  policies: Policy[]
  reviews: Review[] // active only, one per applicable service x criterion
  activities: Activity[] // newest first, includes history
}

export type Action =
  | { type: 'service'; id?: string; name: string; team: Team; tags: Tag[] }
  | { type: 'import'; event: KpickEvent; topic: Topic; effective: string; summary: string; criteria: Criterion[] }
  | { type: 'review'; id: string; team: Team; due: string; stage: Stage }
  | { type: 'evidence'; id: string; kind: EvidenceKind }

export type Mutation = { revision: number; action: Action }
// Error response JSON { error: string } (409 for stale revisions).
