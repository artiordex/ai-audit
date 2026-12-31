import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { FileUp, Plus, Trash2 } from 'lucide-react'
import { parsePortal } from './portal'
import portalSnapshot from '../data/kpick-law-snapshot.json'
import privacySnapshot from '../data/kpick-privacy-snapshot.json'
import updateExample from '../data/kpick-update.json'
import newExample from '../data/kpick-new.json'
import { changes, fmt, priorities, tagMatch, tags, topics } from './logic'
import type { Criterion, KpickEvent, Topic } from './model'
import { Note, Popup, Select, Submit, useApp } from './ui'
import './import.css'

const metadataFields = [
  'source_id', 'document_id', 'title', 'organization', 'source_url', 'published_at',
  'collected_at', 'document_type', 'version', 'content_hash', 'change_type', 'content_ref',
]
const documentTypes = ['법령', '시행령', '가이드라인', '고시', '지침']
const maxBytes = 16 * 1024

function validText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 &&
    Array.from(value).length <= max && value === value.trim() &&
    !/[\p{Cc}<>@\\`]/u.test(value) && !value.includes('://') &&
    !value.includes('sk-') && !value.includes('Bearer ')
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && validDate(value.slice(0, 10)) &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) &&
    Number.isFinite(Date.parse(value))
}

// Only the agreed sample metadata crosses the file input boundary.
export function parseKpickEvent(input: unknown): KpickEvent {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Kpick JSON 표본 한 개를 선택하세요.')
  }
  const value = input as Record<string, unknown>
  if (Object.keys(value).length !== metadataFields.length ||
      metadataFields.some(field => !Object.hasOwn(value, field))) {
    throw new Error('Kpick 메타데이터 계약의 필드와 일치하지 않습니다.')
  }
  if (value.source_id !== 'KP-SAMPLE' || typeof value.document_id !== 'string' ||
      !/^DOC-\d{3,8}$/.test(value.document_id) ||
      typeof value.version !== 'number' || !Number.isInteger(value.version) ||
      value.version < 1 || value.version > 99_999_999 ||
      value.source_url !== `https://example.invalid/${value.document_id}` ||
      value.content_ref !== `sample://${value.document_id}/${value.version}`) {
    throw new Error('합성 표본의 출처, 문서 ID, 판본 또는 참조 주소를 확인하세요.')
  }
  if (!validText(value.title, 120) || !validText(value.organization, 80) ||
      !documentTypes.includes(value.document_type as string)) {
    throw new Error('문서 제목, 발행 기관 또는 유형을 확인하세요.')
  }
  if (!validDate(value.published_at) || !validTimestamp(value.collected_at)) {
    throw new Error('게시일과 수집 시각을 확인하세요.')
  }
  if (typeof value.content_hash !== 'string' || !/^[0-9a-f]{64}$/.test(value.content_hash) ||
      typeof value.change_type !== 'string' || !Object.hasOwn(changes, value.change_type)) {
    throw new Error('콘텐츠 해시와 변경 유형을 확인하세요.')
  }
  return value as unknown as KpickEvent
}

interface Draft {
  event: KpickEvent
  topic: Topic
  effective: string
  summary: string
  criteria: Criterion[]
}

function newCriterion(existing: Criterion[]): Criterion {
  let number = 1
  while (existing.some(c => c.id === `CHK-${String(number).padStart(2, '0')}`)) number++
  return {
    id: `CHK-${String(number).padStart(2, '0')}`,
    article: '', tag: 'generative', question: '', action: '', priority: 'medium',
  }
}

function validateDraft(draft: Draft): string {
  if (!validDate(draft.effective)) return '시행일을 입력하세요.'
  if (!validText(draft.summary, 400)) return '변경 요약을 1~400자로 입력하세요.'
  if (draft.event.change_type === 'deleted') return ''
  if (draft.criteria.length < 1 || draft.criteria.length > 5) return '검토 기준은 1~5개를 입력하세요.'
  const ids = new Set<string>()
  for (const criterion of draft.criteria) {
    if (!/^[A-Z]{2,6}-\d{2,4}$/.test(criterion.id) || ids.has(criterion.id)) {
      return '각 기준에 AIT-01 형식의 고유 ID를 입력하세요.'
    }
    ids.add(criterion.id)
    if (!validText(criterion.article, 80) || !validText(criterion.question, 180) ||
        !validText(criterion.action, 180)) {
      return '각 기준의 근거 위치, 검토 질문, 개선 방안을 모두 입력하세요.'
    }
  }
  return ''
}

export function ImportPopup() {
  const { data, busy, save, catalog, ingest } = useApp()
  const [batch, setBatch] = useState<ReturnType<typeof parsePortal> | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const readId = useRef(0)

  function loadEvent(event: KpickEvent) {
    const previous = data.policies.find(p => p.event.document_id === event.document_id)
    const next: Draft = {
      event,
      topic: previous?.topic ?? 'ai',
      effective: previous?.effective ?? event.published_at,
      summary: previous?.summary ?? '',
      criteria: previous?.criteria.map(c => ({ ...c })) ?? [newCriterion([])],
    }
    if (event.change_type === 'deleted') {
      next.summary = '삭제 표본 등록 및 기존 검토 과제 보관을 요청합니다.'
      next.criteria = []
    } else if (event.document_id === updateExample.document_id && event.content_hash === updateExample.content_hash) {
      next.effective = '2027-01-15'
      next.summary = 'AI 사용 사실을 알리는 모의 기준에 응답 화면의 안내 위치 및 확인 방법과 정기 검토 절차를 추가했습니다.'
      next.criteria = [
        {
          id: 'AIT-01', article: '제1항', tag: 'generative', priority: 'high',
          question: 'AI 생성 결과에 대한 안내를 이용자가 응답 화면에서 직접 확인할 수 있는가?',
          action: '합성 응답 화면의 안내 위치와 이용자 확인 방법을 문서화합니다.',
        },
        {
          id: 'AIT-02', article: '제2항', tag: 'decision', priority: 'high',
          question: '자동화된 추천 결과의 설명 요청 경로가 안내되어 있는가?',
          action: '설명 요청 경로와 담당 부서의 처리 절차를 검토합니다.',
        },
        {
          id: 'AIT-03', article: '제3항', tag: 'generative', priority: 'medium',
          question: 'AI 이용 안내 문구와 화면을 주기적으로 검토하는가?',
          action: '모의 안내 화면의 정기 점검 주기와 담당자를 지정합니다.',
        },
      ]
    } else if (event.document_id === newExample.document_id && event.content_hash === newExample.content_hash) {
      next.effective = '2027-01-18'
      next.summary = 'AI 생성 결과의 확인 담당자와 검토 절차를 기록하는 모의 기준입니다.'
      next.criteria = [{
        id: 'GRC-01', article: '제1항', tag: 'generative', priority: 'medium',
        question: 'AI 생성 결과의 사실 확인 절차와 검토 담당자가 문서화되어 있는가?',
        action: '합성 사례의 수동 검토 기준과 확인 기록을 마련합니다.',
      }]
    }
    setDraft(next)
    setError('')
  }

  function loadExample(example: unknown, portal = false) {
    readId.current++
    setReading(false)
    setDraft(null)
    setBatch(null)
    setError('')
    try {
      if (portal) setBatch(parsePortal(example))
      else loadEvent(parseKpickEvent(example))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '합성 표본을 불러올 수 없습니다.')
    }
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const currentRead = ++readId.current
    setDraft(null)
    setError('')
    setReading(true)
    setBatch(null)
    try {
      if (file.size === 0 || file.size > 24000000) throw new Error('비어 있지 않은 24MB 이하의 JSON을 선택하세요.')
      let decoded: unknown
      try {
        decoded = JSON.parse(await file.text())
      } catch {
        throw new Error('올바른 JSON 파일을 선택하세요.')
      }
      if (currentRead !== readId.current) return
      if (Array.isArray(decoded) || (decoded && typeof decoded === 'object' && ('records' in decoded || 'rows' in decoded))) {
        setBatch(parsePortal(decoded))
      } else {
        if (file.size > maxBytes) throw new Error('합성 단일 이벤트는 최대 16KiB까지 지원합니다.')
        loadEvent(parseKpickEvent(decoded))
      }
    } catch (caught) {
      if (currentRead === readId.current) {
        setError(caught instanceof Error ? caught.message : '파일을 불러올 수 없습니다.')
      }
    } finally {
      if (currentRead === readId.current) setReading(false)
    }
  }

  const previous = draft && data.policies.find(p => p.event.document_id === draft.event.document_id)
  const archived = draft ? data.reviews.filter(r => r.document === draft.event.document_id) : []
  const affected = draft
    ? data.services.map(s => ({
      service: s,
      newCount: draft.criteria.filter(c => tagMatch(s,c.tag)).length,
      oldCount: archived.filter(r => r.service === s.id).length,
    })).filter(row => row.newCount || row.oldCount)
    : []
  const newCount = affected.reduce((count, row) => count + row.newCount, 0)

  let versionError = ''
  if (draft) {
    const incoming = draft.event
    if (previous) {
      if (incoming.change_type === 'created' || incoming.version <= previous.event.version ||
          previous.event.change_type === 'deleted') {
        versionError = '기존 문서는 더 높은 판본의 개정 또는 삭제 표본을 등록하세요.'
      } else if (incoming.change_type === 'updated' && incoming.content_hash === previous.event.content_hash) {
        versionError = '기존 판본과 동일한 콘텐츠 해시입니다.'
      }
    } else if (incoming.change_type !== 'created') {
      versionError = '등록 이력이 없는 문서는 신규 표본이 필요합니다.'
    }
  }
  const formError = draft ? versionError || validateDraft(draft) : ''

  function updateCriterion(index: number, patch: Partial<Criterion>) {
    setDraft(current => current && ({
      ...current, criteria: current.criteria.map((c, i) => i === index ? { ...c, ...patch } : c),
    }))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || reading) return
    if (batch) {
      if (batch.records.length && !batch.rejected.length) void ingest(batch.records)
      return
    }
    if (!draft || formError) return
    void save({ type: 'import', ...draft }, '정책 표본 등록 및 검토 과제 반영 완료',
      { kind: 'policy', id: draft.event.document_id })
  }

  return <Popup title="Kpick 정책 가져오기" large>
    <form onSubmit={submit} className="kpick-import">
      <Note>Kpick 국가법령정보센터 JSON에서 판본 정보만 선별합니다. 본문, 첨부, 경고 원문은 서버에 보내지 않습니다.</Note>
      <div className="box import-upload">
        <div className="import-upload-icon"><FileUp size={24}/></div>
        <strong>정책 메타데이터 불러오기</strong>
        <span className="muted">법령 JSON 최대 200건 · 24MB / 합성 이벤트 1건 · 16KiB</span>
        <div className="import-file">
          <input type="file" accept=".json,application/json" aria-label="Kpick JSON 파일"
            onChange={loadFile} disabled={busy || reading} />
        </div>
        <div className="import-examples">
          <button type="button" className="btn small" disabled={busy}
            onClick={() => loadExample(portalSnapshot,true)}>Kpick 수집본</button>
          <button type="button" className="btn small" disabled={busy}
            onClick={() => loadExample(privacySnapshot,true)}>개인정보 법령 수집본</button>
          <button type="button" className="btn small" disabled={busy}
            onClick={() => loadExample(updateExample)}>개정 예시</button>
          <button type="button" className="btn small" disabled={busy}
            onClick={() => loadExample(newExample)}>신규 예시</button>
        </div>
        {reading && <span role="status" className="muted">파일 검사 중…</span>}
      </div>
      {error && <div role="alert" className="error">{error}</div>}
      {batch && <>
        <div className="box">
          <strong>법령 판본 미리보기</strong>
          <p>형식 확인 {batch.records.length}건 · 반려 {batch.rejected.length}건 · 수집 경고 {batch.warnings}건</p>
          {batch.rejected.length > 0 && <div role="alert" className="error">
            {batch.rejected.slice(0,5).map(r => <div key={r.row}>{r.row}행 · {r.reason}</div>)}
            <p>반려된 행을 수정해야 일괄 등록할 수 있습니다.</p></div>}
          {!batch.records.length && !batch.rejected.length && <p>가져올 판본이 없습니다.</p>}
          {!!batch.warnings && <p>Kpick에서 수집 경고를 확인한 후 반영하세요.</p>}
        </div>
        {batch.records.map((r,i) => {
          const existing = catalog.editions.some(e => e.record.kind === r.kind && e.record.serial === r.serial)
          return <div className="batch-item" key={i}><div className="inline"><span className="badge">{existing ? '기존 판본 대조' : '신규 후보'}</span><span className="muted">{r.number} · 일련번호 {r.serial}</span></div>
            <strong>{r.title}</strong>
            <span className="muted">공포·발령 {fmt(r.published) || '미확인'}　시행 {fmt(r.effective) || '미확인'}</span></div>
        })}
        <Note>법령 기준 DB에 저장합니다. 검토자가 판본별 기준을 확인해 과제를 생성하기 전까지 현재 업무에는 반영되지 않습니다.</Note>
      </>}
      {draft && <>
        <div className="box import-meta">
          <div className="import-heading">
            <strong>{draft.event.title}</strong>
            <span className="badge">{changes[draft.event.change_type]} · v{draft.event.version}</span>
          </div>
          <div className="muted">{draft.event.organization} · {draft.event.document_type} · {draft.event.document_id}</div>
          <div className="form-grid">
            <div><small>게시일</small><span>{fmt(draft.event.published_at)}</span></div>
            <div><small>수집일</small><span>{fmt(draft.event.collected_at)}</span></div>
            <div><small>출처 주소</small><span>{draft.event.source_url}</span></div>
            <div><small>문서 참조</small><span>{draft.event.content_ref}</span></div>
          </div>
        </div>
        <div className="form-grid">
          <label className="field">정책 영역
            <Select label="정책 영역" options={topics} value={draft.topic}
              onChange={topic => setDraft({ ...draft, topic })}/>
          </label>
          <label className="field">시행일
            <input type="date" required value={draft.effective}
              onChange={e => setDraft({ ...draft, effective: e.target.value })}/>
          </label>
        </div>
        <label className="field">변경 요약
          <textarea rows={3} required maxLength={400} value={draft.summary}
            placeholder="합성 기준에 대한 변경 및 적용 검토 사항을 요약하세요."
            onChange={e => setDraft({ ...draft, summary: e.target.value })}/>
        </label>
        {draft.event.change_type !== 'deleted' && <>
          <div className="import-heading">
            <strong>검토 기준 ({draft.criteria.length}/5)</strong>
            <button type="button" className="btn small" disabled={busy || draft.criteria.length >= 5}
              onClick={() => setDraft({ ...draft, criteria: [...draft.criteria, newCriterion(draft.criteria)] })}>
              <Plus size={16}/> 기준 추가
            </button>
          </div>
          {draft.criteria.map((criterion, i) => <div className="box import-criterion" key={i}>
            <div className="import-heading">
              <strong>기준 {i + 1}</strong>
              <button type="button" className="btn small" aria-label={`기준 ${i + 1} 제거`}
                disabled={busy || draft.criteria.length < 2}
                onClick={() => setDraft({ ...draft, criteria: draft.criteria.filter((_, j) => j !== i) })}>
                <Trash2 size={15}/> 제거
              </button>
            </div>
            <div className="form-grid">
              <label className="field">기준 ID
                <input required value={criterion.id} maxLength={11} pattern="[A-Z]{2,6}-[0-9]{2,4}"
                  placeholder="AIT-01" onChange={e => updateCriterion(i, { id: e.target.value })}/>
              </label>
              <label className="field">근거 위치
                <input required value={criterion.article} maxLength={80} placeholder="제1항"
                  onChange={e => updateCriterion(i, { article: e.target.value })}/>
              </label>
              <label className="field">적용 서비스 특성
                <Select label={`기준 ${i + 1} 적용 서비스 특성`} options={tags} value={criterion.tag}
                  onChange={tag => updateCriterion(i, { tag })}/>
              </label>
              <label className="field">우선순위
                <Select label={`기준 ${i + 1} 우선순위`} options={priorities} value={criterion.priority}
                  onChange={priority => updateCriterion(i, { priority })}/>
              </label>
            </div>
            <label className="field">검토 질문
              <textarea rows={2} required maxLength={180} value={criterion.question}
                placeholder="서비스 담당자가 확인할 점검 질문"
                onChange={e => updateCriterion(i, { question: e.target.value })}/>
            </label>
            <label className="field">개선 방안
              <textarea rows={2} required maxLength={180} value={criterion.action}
                placeholder="준비할 절차 또는 증적"
                onChange={e => updateCriterion(i, { action: e.target.value })}/>
            </label>
          </div>)}
        </>}
        {draft.event.change_type === 'deleted' && <Note>이 정책의 기존 과제와 증적 검토 이력을 보관하고 현재 검토 목록에서 제거합니다.</Note>}
        <div className="box import-preview">
          <strong>정책 변경 영향 미리보기</strong>
          <div className="import-metrics">
            <div><small>영향 서비스</small><b>{affected.length}<small>개</small></b></div>
            <div><small>보관할 기존 과제</small><b>{archived.length}<small>개</small></b></div>
            <div><small>새로운 검토 과제</small><b>{newCount}<small>개</small></b></div>
          </div>
          {affected.length > 0 ? <div className="import-affected">
            {affected.map(row => <div key={row.service.id}><span>{row.service.name}</span>
              <small>기존 {row.oldCount}개 · 신규 {row.newCount}개</small></div>)}
          </div> : <span className="muted">현재 적용되는 서비스가 없습니다.</span>}
          <span className="muted">정책 적용 후보는 서비스 특성과 검토 기준을 대조하여 생성합니다.</span>
        </div>
        {formError && <Note>{formError}</Note>}
      </>}
      {batch ? <Submit disabled={!batch.records.length || !!batch.rejected.length || reading}>법령 DB에 저장</Submit> :
        <Submit disabled={!draft || !!formError || reading}>정책 반영</Submit>}
    </form>
  </Popup>
}
