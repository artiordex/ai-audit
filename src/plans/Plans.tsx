// =============================================================================
// 파일명: Plans.tsx
// 경로: src/plans/Plans.tsx
// 목적: Kguard의 기업·신청 화면과 브라우저 전용 계획서 작업을 연결함
// 작성자: AI전략팀
// 작성일: 2026-12-26
// 수정일: 2026-12-26
// =============================================================================
import { useEffect, useRef, useState } from 'react'
import { Bookmark, CalendarDays, ExternalLink } from 'lucide-react'
import { Header } from '../Home'
import { flip, ProfileBar, useDesk } from '../Profile'
import { applicationKey, applicationStages, companies, screen } from '../company'
import { useApp } from '../ui'
import { searchNotice } from '../discovery'
import { canSchedule, checks, planSource, saveCalendar, statusLabel } from './calendar'
import { emptyPlan, type Plan } from './psst'
import { blank, options, parseBook, planKey, saveBook, storageKey, type Book } from './store'
import { PolicyText, Tools } from './Tools'
import { Writer } from './Writer'
import './plans.css'

function read(key: string) {
  try {
    const raw = localStorage.getItem(key)
    return { raw, book: raw ? parseBook(JSON.parse(raw)) : blank(), invalid: false }
  } catch {
    return { raw: null, book: blank(), invalid: true }
  }
}

function Notebook({ store }: { store: ReturnType<typeof useDesk> }) {
  const { desk, change } = store
  const { company, simulation } = desk
  const { data } = useApp()
  const key = storageKey(company)
  const [loaded] = useState(() => read(key))
  const raw = useRef(loaded.raw)
  const [book, setBook] = useState<Book>(() => {
    const params = new URLSearchParams(location.search)
    const target = params.get('notice')
    const choices = options(loaded.book, simulation)
    const linked = target
      ? choices.find((n) => n.id === target && String(n.version) === params.get('v'))
      : undefined
    return linked ? { ...loaded.book, current: planKey(linked) } : loaded.book
  })
  const latest = useRef(book)
  const [warning, warn] = useState('')
  const [query, search] = useState('')
  const [onlySaved, filter] = useState(false)
  const [compatible, prefer] = useState(false)
  const [pending, setPending] = useState(false)
  const list = options(book, simulation)
  const n = list.find((row) => planKey(row) === book.current)
  const id = planKey(n)
  const plan = book.drafts[id] ?? emptyPlan()
  const source = n && planSource(n)
  const profile = desk.profiles[company]
  const result = n && screen(n, profile, data.services)
  const app = n && desk.applications[applicationKey(company, n)]
  const saved = (item: (typeof list)[number]) =>
    item.local ? book.saved.includes(planKey(item)) : desk.saved.includes(company + ':' + item.id)
  const matches = list.filter(
    (item) =>
      searchNotice(item, query) &&
      (!onlySaved || saved(item) || !!book.drafts[planKey(item)]) &&
      (!compatible || screen(item, profile, data.services).verdict !== 'miss'),
  )
  const params = new URLSearchParams(location.search)
  const invalidLink = params.has('notice') && !list.some(
    row => row.id === params.get('notice') && String(row.version) === params.get('v')
  )
  useEffect(() => {
    if (!pending) return
    function protect(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [pending])

  function commit(next: Book, importing = false) {
    let ok = false
    try {
      if (loaded.invalid) throw new Error('기존 저장소를 읽을 수 없습니다.')
      raw.current = saveBook(localStorage, key, raw.current, next)
      ok = true
      warn('')
      setPending(false)
    } catch (e) {
      warn(
        e instanceof Error && !(e instanceof DOMException)
          ? e.message
          : '저장소가 차단됐거나 용량이 부족합니다.',
      )
      if (importing) return false
      setPending(true)
    }
    latest.current = next
    setBook(next)
    return ok
  }

  function switchBook(next: Book, importing = false) {
    if (!commit(next, importing) && importing) return false
    window.history.replaceState({}, '', '/plans')
    search('')
    filter(false)
    prefer(false)
    return true
  }
  function patch(next: Partial<Plan>) {
    const current = latest.current
    if (current.current !== id) return
    const prior = current.drafts[id] ?? emptyPlan()
    const merged = { ...prior, ...next, answers: { ...prior.answers, ...next.answers } }
    commit({ ...current, drafts: { ...current.drafts, [id]: merged } })
  }
  return (
    <>
      <div className="plan-row plan-status">
        <p>합성 자료로 작성하세요. 초안과 이미지는 이 브라우저에만 보관합니다.</p>
        <span>{pending || loaded.invalid ? '자동 저장 중지' : companies[company] + ' · 자동 저장'}</span>
      </div>
      {(warning || loaded.invalid) && (
        <p className="error" role="alert">
          {warning || '기존 기록을 열 수 없습니다.'} 기존 저장 내용은 유지됩니다. 이 탭을 닫기 전에 계획서
          백업을 저장하세요.
        </p>
      )}
      <Tools company={company} book={book} apply={(next) => switchBook(next, true)} />
      <PolicyText />
      <div className="plan-panel plan-fields">
        <div className="plan-row plan-filter">
          <input
            type="search"
            aria-label="연결 공고 검색"
            placeholder="공고명·기관·지역 검색"
            maxLength={100}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <label>
            <input type="checkbox" checked={onlySaved} onChange={(e) => filter(e.target.checked)} /> 관심·작성
            중
          </label>
          <label>
            <input type="checkbox" checked={compatible} onChange={(e) => prefer(e.target.checked)} /> 조건
            불일치 제외
          </label>
        </div>
        <label className="field">
          연결 공고 · 검색 결과 {matches.length}건
          <select
            aria-label="연결 공고"
            value={id}
            onChange={(e) => switchBook({ ...book, current: e.target.value })}
          >
            <option value="free">공고 없이 작성{book.drafts.free ? ' · 작성 중' : ''}</option>
            {n && !matches.includes(n) && <option value={id}>현재 선택 · {n.title}</option>}
            {matches.map((row) => (
              <option key={planKey(row)} value={planKey(row)}>
                {book.drafts[planKey(row)] ? '작성 중 · ' : ''}
                {row.local?.origin === 'official'
                  ? 'Kseed 보관본 · '
                  : !row.local && !row.source
                    ? '가상 · '
                    : ''}
                {row.title} · v{row.version} · {statusLabel(row)}
              </option>
            ))}
          </select>
        </label>
        {n && result && (
          <>
            <div className="plan-row">
              <strong>
                {n.agency || '기관 미확인'} · {n.benefit || '지원 내용 확인'}
              </strong>
              <button
                className="btn small"
                aria-pressed={saved(n)}
                onClick={() =>
                  n.local
                    ? commit({ ...book, saved: flip(book.saved, id) })
                    : change({ saved: flip(desk.saved, company + ':' + n.id) })
                }
              >
                <Bookmark size={15} fill={saved(n) ? 'currentColor' : 'none'} />
                {saved(n) ? '관심 저장됨' : '관심 저장'}
              </button>
              {canSchedule(n) && (n.local || n.source) && (
                <button className="btn small" onClick={() => saveCalendar(n)}>
                  <CalendarDays size={15} />
                  마감 일정 .ics
                </button>
              )}
            </div>
            <div className="plan-row">
              <p>
                {n.start || '시작일 미상'} ~ {n.end || '기한 확인'} · {statusLabel(n)} · 확인일{' '}
                {source?.checked || n.local?.checked || '미확인'}
                {n.local?.revision && ' · 원본 차수 ' + n.local.revision}
              </p>
              {source && (
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {n.local?.origin === 'manual' ? '등록 주소' : '공고 원문'} <ExternalLink size={14} />
                </a>
              )}
              {!n.local && (
                <a href={'/support/' + n.id}>
                  신청 관리 · {app ? applicationStages[app.stage] : '공고 상세'}
                </a>
              )}
            </div>
            <details>
              <summary>
                신청 조건과 원문 확인 · {result.verdict === 'miss' ? '조건 불일치' : '추가 확인'} ·{' '}
                {plan.checks.filter(Boolean).length}/3
              </summary>
              <div className="plan-fields">
                <p>{n.summary}</p>
                {result.reasons.map((reason, i) => (
                  <p key={i}>
                    {reason.verdict === 'match' ? '일치' : reason.verdict === 'miss' ? '불일치' : '확인 필요'}{' '}
                    · {reason.detail}
                  </p>
                ))}
                {checks.map((text, i) => (
                  <label key={text}>
                    <input
                      type="checkbox"
                      checked={plan.checks[i]}
                      onChange={() => patch({ checks: plan.checks.map((c, j) => (i === j ? !c : c)) })}
                    />{' '}
                    {text}
                  </label>
                ))}
                <small>
                  원문 확인 기록만 남습니다. 신청 자격과 실제 마감 시각은 해당 기관에서 확인하세요.
                </small>
              </div>
            </details>
          </>
        )}
      </div>
      {invalidLink || book.current !== id ? (
        <p role="alert">연결할 공고 판본이 없습니다. <a href="/plans">저장한 계획서로 돌아가기</a></p>
      ) : (
        <Writer key={id} n={n} plan={plan} update={(answers) => patch({ answers })} />
      )}
    </>
  )
}

export default function Plans() {
  const store = useDesk()
  useEffect(() => {
    document.title = '사업계획서 · Kguard'
  }, [])
  return (
    <div className="discover-home">
      <Header page="plans" />
      <main className="plans">
        <div className="plan-title">
          <h1>사업계획서</h1>
          <a href="/support">지원사업 찾기 →</a>
        </div>
        <ProfileBar {...store} />
        {(store.error || store.message) && (
          <p role="alert" className="error">
            {store.message || '기업 설정을 저장할 수 없습니다.'}
          </p>
        )}
        <Notebook key={store.desk.company} store={store} />
      </main>
    </div>
  )
}
