// =============================================================================
// 파일명: Tools.tsx
// 경로: src/plans/Tools.tsx
// 목적: 이전 초안·공고 파일을 검증하고 정책 변경 메모를 브라우저에서만 처리함
// 작성자: AI전략팀
// 작성일: 2026-12-26
// 수정일: 2026-12-26
// =============================================================================
import { useState } from 'react'
import { companies, regions, type Company } from '../company'
import { dateToday } from '../logic'
import { compare, sampleBefore, sampleAfter, note } from './compare'
import { download } from './calendar'
import { parseKpick } from './import'
import { addEntries, merge, parseBook, readEntry, readLegacy, type Book } from './store'

export function Tools({
  company,
  book,
  apply,
}: {
  company: Company
  book: Book
  apply: (next: Book) => boolean
}) {
  const [pending, stage] = useState<{ book: Book; prior: Book; summary: string }>()
  const [error, fail] = useState('')
  const [message, tell] = useState('')
  async function open(file: File, format: 'plan' | 'kpick') {
    fail('')
    tell('')
    stage(undefined)
    try {
      if (file.size > 24_000_000) throw new Error('24MB 이하의 JSON을 선택하세요.')
      const text = (await file.text()).replace(/^\uFEFF/, '')
      if (format === 'kpick') {
        const rows = parseKpick(text)
        stage({
          book: addEntries(book, rows),
          prior: book,
          summary: 'Kpick 공고 ' + rows.length + '건 · 판본이 바뀌면 새 초안으로 시작합니다.',
        })
      } else {
        const data = JSON.parse(text)
        const modern = data?.format === 'kguard.plans.v1'
        const incoming = modern ? parseBook(data.book) : readLegacy(data)
        stage({
          book: merge(book, incoming),
          prior: book,
          summary:
            (modern ? 'Kguard' : 'Kseed') +
            ' · 등록 공고 ' +
            incoming.extra.length +
            '건 · 초안 및 확인 기록 ' +
            Object.keys(incoming.drafts).length +
            '건 · 기업 설정은 유지됩니다.',
        })
      }
    } catch (e) {
      fail(e instanceof Error && !(e instanceof SyntaxError) ? e.message : 'JSON 파일 형식을 확인하세요.')
    }
  }
  return (
    <details className="plan-panel plan-data">
      <summary>공고 등록 · Kpick 가져오기 · Kseed 초안 이전 및 백업</summary>
      <div className="plan-fields">
        <p>
          이전 Kseed 화면에서 내려받은 JSON을 선택하세요. 공고 본문·첨부 원문은 가져오지 않습니다. 합성 자료만
          사용하세요.
        </p>
        <div className="plan-pair">
          <label className="field">
            Kseed 또는 Kguard 계획서 백업
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void open(f, 'plan')
              }}
            />
          </label>
          <label className="field">
            Kpick 공고 JSON
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void open(f, 'kpick')
              }}
            />
          </label>
        </div>
        {pending && (
          <div className="plan-row">
            <p>{pending.summary}</p>
            <button className="btn" onClick={() => stage(undefined)}>
              취소
            </button>
            <button
              className="btn primary"
              onClick={() => {
                if (book !== pending.prior)
                  return fail('파일을 읽은 뒤 기록이 바뀌었습니다. 다시 선택하세요.')
                if (apply(pending.book)) {
                  stage(undefined)
                  tell('가져온 내용을 저장했습니다. 연결 공고에서 초안을 확인하세요.')
                }
              }}
            >
              {companies[company]}에 가져오기
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <div className="plan-row">
          <p>현재 기업의 초안·이미지·직접 등록한 공고를 포함합니다. 별도 보관하세요.</p>
          <button
            className="btn"
            onClick={() =>
              download(
                'Kguard-plans-' + company + '-' + dateToday() + '.json',
                JSON.stringify({ format: 'kguard.plans.v1', company, book }),
                'application/json',
              )
            }
          >
            계획서 백업 저장
          </button>
        </div>
        <details>
          <summary>공고 직접 등록</summary>
          <form
            className="plan-fields"
            onSubmit={(event) => {
              event.preventDefault()
              const form = event.currentTarget
              const fields = Object.fromEntries(new FormData(form))
              fail('')
              tell('')
              try {
                const row = readEntry({
                  ...fields,
                  origin: 'manual',
                  id: 'local-' + Date.now(),
                  checked: dateToday(),
                  category: '직접 등록',
                })
                const next = addEntries(book, [row])
                if (apply({ ...next, saved: [...next.saved, next.current] })) {
                  form.reset()
                  tell('공고를 등록했습니다.')
                  stage(undefined)
                }
              } catch (e) {
                fail(e instanceof Error ? e.message : '공고 항목을 확인하세요.')
              }
            }}
          >
            <label className="field">
              공고명
              <input name="title" maxLength={180} required />
            </label>
            <div className="plan-pair">
              <label className="field">
                기관
                <input name="agency" maxLength={80} />
              </label>
              <label className="field">
                마감일
                <input name="end" type="date" />
              </label>
              <label className="field">
                대상 지역
                <select name="region">
                  <option value="">원문 확인</option>
                  {['전국', ...Object.keys(regions).filter((k) => k !== 'unknown')].map((region) => (
                    <option key={region}>{region}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                창업 단계
                <select name="stage">
                  <option value="">원문 확인</option>
                  <option value="예비">예비창업</option>
                  <option>기창업</option>
                </select>
              </label>
            </div>
            <label className="field">
              공고 주소
              <input name="url" type="url" maxLength={900} placeholder="https://" />
            </label>
            <label className="field">
              지원 내용과 규모
              <input name="amount" maxLength={150} />
            </label>
            <label className="field">
              지원 요건 요약
              <textarea name="terms" maxLength={4000} rows={3} />
            </label>
            <button className="btn primary">등록하고 작성하기</button>
          </form>
        </details>
      </div>
    </details>
  )
}

export function PolicyText() {
  const [before, setBefore] = useState('')
  const [after, setAfter] = useState('')
  const [memo, write] = useState('')
  const [error, fail] = useState('')
  const [result, set] = useState<ReturnType<typeof compare>>()
  const example = before === sampleBefore && after === sampleAfter
  function revise(before: string, after: string) {
    setBefore(before)
    setAfter(after)
    set(undefined)
    fail('')
    write('')
  }
  return (
    <details className="plan-panel plan-data">
      <summary>정책 문구 비교</summary>
      <div className="plan-fields">
        <p>이 화면을 벗어나면 문구와 메모가 사라집니다. 행 단위 비교와 키워드는 원문 검토용입니다.</p>
        <div className="plan-pair">
          <label className="field">
            변경 전<textarea rows={6} value={before} onChange={(e) => revise(e.target.value, after)} />
          </label>
          <label className="field">
            변경 후<textarea rows={6} value={after} onChange={(e) => revise(before, e.target.value)} />
          </label>
        </div>
        <div className="plan-row">
          <button
            className="btn"
            onClick={() => {
              if ((before || after || memo) && !confirm('입력한 문구를 가상 예시로 바꿀까요?')) return
              revise(sampleBefore, sampleAfter)
              set(compare(sampleBefore, sampleAfter))
            }}
          >
            가상 예시
          </button>
          <button
            className="btn primary"
            onClick={() => {
              try {
                fail('')
                set(compare(before, after))
              } catch (e) {
                fail(e instanceof Error ? e.message : '문구를 확인하세요.')
              }
            }}
          >
            변경점 비교
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {result && (
          <>
            <b>
              변경 {result.changes.length}행 · {result.signals.join(' · ') || '키워드 없음'}
            </b>
            {result.changes.map((row, i) => (
              <div className="plan-pair" key={i}>
                <p>
                  {row.kind} · {row.beforeLine ?? '—'}행 {row.before}
                </p>
                <p>
                  {row.afterLine ?? '—'}행 {row.after}
                </p>
              </div>
            ))}
            <label className="field">
              검토 메모
              <textarea rows={3} value={memo} maxLength={4000} onChange={(e) => write(e.target.value)} />
            </label>
            <button
              className="btn"
              onClick={() =>
                download(
                  'Kguard-policy-' + dateToday() + '.md',
                  note({ ...result, example, memo }),
                  'text/markdown',
                )
              }
            >
              변경 메모 저장
            </button>
          </>
        )}
      </div>
    </details>
  )
}
