import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Compass, Landmark, ArrowRight, ChevronDown, CircleAlert, CircleCheck, ClipboardList, FileChartColumn, FileStack, FolderCheck, History, Inbox, LayoutDashboard, PanelsTopLeft, Search, X } from 'lucide-react'
import type { Catalog, PortalRecord, CriteriaPack, Edition } from './catalog'
import type { Action, Review, Stage, Workspace } from './model'
import { deadline, fmt, keys, overdue, stages } from './logic'

export const pages = {
  home: { name: '정책 찾기', icon: Search },
  overview: { name: '대시보드', icon: LayoutDashboard },
  impact: { name: '맞춤 정책', icon: Compass },
  catalog: { name: '법령 기준 DB', icon: Landmark },
  policies: { name: '정책 라이브러리', icon: FileStack },
  services: { name: '서비스 관리', icon: PanelsTopLeft },
  tasks: { name: '검토 과제', icon: ClipboardList },
  evidence: { name: '증적 관리', icon: FolderCheck },
  reports: { name: '보고서', icon: FileChartColumn },
  history: { name: '활동 이력', icon: History },
}
export type Page = keyof typeof pages
export type Filter = Stage | 'all' | 'soon' | 'late'
export type Modal =
  | { kind: 'policy' | 'review'; id: string }
  | { kind: 'service'; id?: string }
  | { kind: 'report-view'; html: string }
  | { kind: 'import' | 'search' | 'alerts' | 'help' | 'report' }
export interface Scope { filter?: Filter; service?: string; document?: string; edition?: string; focus?: string }
export interface AppContext {
  catalog: Catalog
  ingest: (records: PortalRecord[]) => Promise<void>
  attach: (edition: Edition, pack: CriteriaPack) => Promise<void>
  publish: (edition: Edition, due: string) => Promise<void>
  data: Workspace
  busy: boolean
  error: string
  open: (next: Modal | null) => void
  navigate: (p: Page, scope?: Scope) => void
  save: (action: Action, success: string, next?: Modal | null) => Promise<void>
  report: (service?: string) => Promise<void>
}
export const Context = createContext<AppContext | null>(null)
export const useApp = () => useContext(Context)!

export function Select<T extends string>({ label, options, value, onChange, className = '' }: {
  label: string; options: Record<T, string>; value: T; onChange: (s: T) => void; className?: string
}) {
  return <div className={'select ' + className}>
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value as T)}>
      {keys(options).map(k => <option key={k} value={k}>{options[k]}</option>)}
    </select><ChevronDown size={15} />
  </div>
}

export function Find({ hint, value, change }: { hint: string; value: string; change: (q: string) => void }) {
  return <div className="find"><Search size={17}/><input type="search" placeholder={hint} aria-label={hint}
    value={value} onChange={e => change(e.target.value)} /></div>
}

export function Blank({ children = '조건에 맞는 결과가 없습니다.' }: {children?: ReactNode}) {
  return <div className="blank"><Inbox size={28}/>{children}</div>
}

export function More({ onClick, label = '전체 보기' }: {onClick: () => void; label?: string}) {
  return <button className="more" onClick={onClick}>{label}<ArrowRight size={15}/></button>
}

export function Status({ stage }: { stage: Stage }) {
  return <span className={'status ' + stage}><i/>{stages[stage]}</span>
}
export function Due({ item }: { item: Review }) {
  return item.stage === 'done' ? fmt(item.due) :
    <span className={'due ' + (overdue(item) ? 'late' : '')}>{deadline(item.due)}</span>
}

export function Note({ children }: {children: ReactNode}) {
  return <div className="note"><CircleAlert size={16}/><div>{children}</div></div>
}

export function Popup({ title, children, large = false, onClose }: {onClose?: () => void; title: string; children: ReactNode; large?: boolean}) {
  const { open, error, busy } = useApp()
  const close = onClose ?? (() => open(null))
  const ref = useRef<HTMLDialogElement>(null)
  // Close before DOM removal so the native dialog restores focus to its trigger.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => el.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="modal-title" className={large ? 'large' : ''}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}
    onClick={e => { if (e.target === ref.current && !busy) close() }}>
    <div className="popup">
      <header><h2 id="modal-title">{title}</h2>
        <button className="icon" aria-label="닫기" onClick={close} disabled={busy}><X/></button>
      </header>
      <div className="modal-body">{children}</div>
      {error && <div role="alert" className="error">{error}</div>}
    </div>
  </dialog>
}

export function Submit({ children, disabled }: {children: ReactNode; disabled?: boolean}) {
  const { open, busy } = useApp()
  return <div className="actions">
    <button type="button" className="btn" disabled={busy} onClick={() => open(null)}>취소</button>
    <button className="btn primary" disabled={disabled || busy}><CircleCheck size={17}/>{children}</button>
  </div>
}
