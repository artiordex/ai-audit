import { useEffect, useState } from 'react'
import { CalendarDays, ChevronRight, FileChartColumn, Plus, X } from 'lucide-react'
import type { EvidenceKind, Review, Stage, Team } from './model'
import { byDue, dateToday, evidenceKinds, fmt, isSoon, keys, matches, overdue, priorities, related, reviewMatch, stages, tags, teams } from './logic'
import { Blank, Due, Find, More, Note, Popup, Select, Status, Submit, useApp, type Filter, type Scope } from './ui'

const filters = { all:'전체', todo:'대기', doing:'진행 중', done:'완료', soon:'기한 임박', late:'기한 초과' }
const activityLabels = { import:'정책 반영', review:'검토 과제 변경', service:'서비스 저장', evidence:'증적 등록' }

export function Tasks({ scope }: {scope: Scope}) {
  const { data, open } = useApp()
  const [q, search] = useState('')
  const [service, pick] = useState(scope.service ?? '')
  const [doc, select] = useState(scope.document)
  const [filter, setFilter] = useState<Filter>(scope.filter ?? 'all')
  const base = data.reviews.filter(r => (!service || r.service === service) && (!doc || doc === r.document) && reviewMatch(data,r,q))
  const apply = (f: Filter) => base.filter(r => f === 'soon' ? isSoon(r) : f === 'late' ? overdue(r) : f === 'all' || f === r.stage)
  const rows = apply(filter).sort(byDue)
  return <section className="card">
    <div className="toolbar">
      <Find hint="정책명, 과제 ID, 부서 검색" value={q} change={search}/>
      <Select label="서비스" value={service} onChange={pick} options={{'':'전체 서비스', ...Object.fromEntries(data.services.map(s => [s.id, s.name]))}}/>
      {doc && <button className="btn small" onClick={() => select(undefined)}>{doc}<X size={15}/></button>}
    </div>
    <div className="tabs">{keys(filters).map(k =>
      <button aria-pressed={filter === k} key={k} onClick={() => setFilter(k)}>{filters[k]} <span>{apply(k).length}</span></button>)}</div>
    <div className="scroll"><table className="tasks-table">
      <thead><tr><th>검토 과제 · 정책</th><th>서비스</th><th>담당 부서</th><th>기한</th><th>증적</th><th>진행 상태</th><th/></tr></thead>
      <tbody>{rows.map(r => {
        const {policy, service, criterion} = related(data,r)
        return <tr key={r.id} onClick={() => open({kind:'review',id:r.id})}>
          <td><button className="item-title">{criterion.question}</button><small>{r.id} · {r.criterion} · {policy.event.title}</small></td>
          <td>{service.name}</td><td>{teams[r.team]}</td><td>{fmt(r.due)}
            {r.stage !== 'done' && <small><Due item={r}/></small>}</td>
          <td>{r.evidence.length}건</td><td><Status stage={r.stage}/></td><td><ChevronRight size={16}/></td>
        </tr>
      })}</tbody>
    </table></div>
    {!rows.length && <Blank/>}
    <div className="table-footer">검토 완료는 업무 처리 상태입니다. 법적 준수 여부는 별도 확인이 필요합니다.</div>
  </section>
}

export function ReviewPopup({ row:r }: {row: Review}) {
  const { data, open, busy, save } = useApp()
  const {policy, service, criterion:c} = related(data,r)
  const [stage, setStage] = useState<Stage>(r.stage)
  const [team, setTeam] = useState<Team>(r.team)
  const [due, setDue] = useState(r.due)
  const [kind, setKind] = useState<EvidenceKind>('record')
  const missing = stage === 'done' && !r.evidence.length
  return <Popup title="검토 과제 상세" large>
    <div className="panel-head">
      <span className="muted">{r.id} · {service.name}</span>
      <More label="정책 상세" onClick={() => open({kind:'policy',id:r.document})}/>
    </div>
    <h2 className="name">{c.question}</h2>
    <div className="box criterion">
      <strong>{policy.event.title} · v{r.version} · {c.article}</strong>
      <p>{c.id} · {tags[c.tag]} · 우선순위 {priorities[c.priority]}</p>
      <p><b>개선 권고　</b>{c.action}</p>
    </div>
    <Note>법적 판정은 미검증입니다. 과제 검토를 마쳐도 실제 법령 준수 여부는 확정되지 않습니다.</Note>
    <section>
      <div className="panel-head"><h3>증적 {r.evidence.length}건</h3><span className="muted">유형과 식별자만 기록</span></div>
      {r.evidence.map(e => <div key={e.id} className="spread"><span>{e.id} · {evidenceKinds[e.kind]}</span>{fmt(e.date)}</div>)}
      <div className="fields">
        <Select label="증적 유형" options={evidenceKinds} value={kind} onChange={setKind}/>
        <button className="btn" disabled={busy || r.evidence.length >= 20}
          onClick={() => save({type:'evidence',id:r.id,kind},'증적을 등록했습니다.')}><Plus size={16}/>증적 등록</button>
      </div>
    </section>
    <form onSubmit={e => {
      e.preventDefault()
      void save({type:'review',id:r.id,stage,team,due},'검토 과제를 저장했습니다.',null)
    }}>
      <div className="fields split">
        <label className="field">담당 부서<Select label="담당 부서" options={teams} value={team} onChange={setTeam}/></label>
        <label className="field">검토 기한<input type="date" required value={due} onChange={e => setDue(e.target.value)}/></label>
        <label className="field">진행 상태<Select label="진행 상태" options={stages} value={stage} onChange={setStage}/></label>
      </div>
      {missing && <Note>검토를 완료하려면 이 판본에 증적을 하나 이상 등록하세요.</Note>}
      <Submit disabled={missing}>과제 저장</Submit>
    </form>
  </Popup>
}

export function Evidence() {
  const { data, open, navigate } = useApp()
  const [q, search] = useState('')
  const [kind, set] = useState<string>('')
  const items = data.reviews.flatMap(r => r.evidence.map(e => ({e, r})))
    .filter(({e, r}) => (!kind || e.kind === kind) && (matches(q,e.id) || reviewMatch(data,{...r,evidence:[]},q))).sort((a,b) => b.e.date.localeCompare(a.e.date))
  return <section className="card">
    <div className="toolbar">
      <Find hint="증적 ID, 서비스, 정책 검색" value={q} change={search}/>
      <Select label="증적 유형" value={kind} onChange={set} options={{'':'모든 유형',...evidenceKinds}}/>
      <More label="과제에서 증적 등록" onClick={() => navigate('tasks')}/>
    </div>
    <div className="scroll"><table className="evidence-table">
      <thead><tr><th>증적 ID</th><th>유형</th><th>관련 정책 · 검토 과제</th><th>서비스</th><th>등록일</th><th/></tr></thead>
      <tbody>{items.map(({e,r}) => {
        const {policy, service} = related(data,r)
        return <tr key={e.id} onClick={() => open({kind:'review',id:r.id})}>
          <td><button className="item-title">{e.id}</button></td><td>{evidenceKinds[e.kind]}</td>
          <td>{policy.event.title} v{r.version}<small>{r.id} · {r.criterion}</small></td>
          <td>{service.name}</td><td>{fmt(e.date)}</td><td><ChevronRight size={16}/></td>
        </tr>
      })}</tbody>
    </table></div>
    {!items.length && <Blank/>}
    <div className="table-footer">현행 판본에 연결된 증적 {items.length}건 · 원문은 수집하지 않습니다.</div>
  </section>
}

type Archive = { revision: number; records: { review: Review; archived_at: string }[] }

function Archived() {
  const { data } = useApp()
  const [items, setItems] = useState<Archive>()
  const [failed, setFailed] = useState(false)
  const [q, search] = useState('')
  const [limit, setLimit] = useState(50)
  useEffect(() => {
    const request = new AbortController()
    fetch('/api/archive', {signal:request.signal}).then(async r => {
      if (!r.ok) throw new Error()
      const archive: Archive = await r.json()
      if (archive.revision !== data.revision) throw new Error()
      setItems(archive)
    }).catch(() => {if (!request.signal.aborted) setFailed(true)})
    return () => request.abort()
  }, [data.revision])
  if (failed) return <Blank>보관 이력을 읽을 수 없습니다. 새로고침 후 다시 시도하세요.</Blank>
  if (!items) return <Blank>보관 내역을 불러오는 중입니다.</Blank>
  const rows = items.records.filter(({review:r}) => matches(q,r.service,r.document,r.id,r.criterion,...r.evidence.map(e => e.id)))
  return <section className="card">
    <div className="toolbar"><Find hint="과제, 서비스, 정책, 증적 ID 검색" value={q} change={search}/></div>
    <div className="scroll"><table className="archives-table">
      <thead><tr><th>보관일</th><th>과제 ID</th><th>서비스 ID</th><th>정책 및 기준</th><th>보관 시점 상태</th><th>증적 ID</th></tr></thead>
      <tbody>{rows.slice(0,limit).map(({review:r,archived_at}) =>
        <tr key={r.id}><td>{fmt(archived_at)}</td><td>{r.id}</td><td>{r.service}</td>
          <td>{r.document} · v{r.version} · {r.criterion}</td><td><Status stage={r.stage}/></td>
          <td>{r.evidence.length ? r.evidence.map(e => <div key={e.id}>{e.id} · {evidenceKinds[e.kind]} · {fmt(e.date)}</div>) : '—'}</td></tr>)}</tbody>
    </table></div>
    {!rows.length && <Blank>조회된 보관 과제가 없습니다.</Blank>}
    <div className="table-footer">총 {rows.length}건 · 현재 과제와 구분하여 보관합니다.
      {limit < rows.length && <button className="btn small" onClick={() => setLimit(limit+50)}>더 보기</button>}</div>
  </section>
}

export function ActivityLog() {
  const [archived, show] = useState(false)
  return <div className="activity">
    <div className="tags">
      <button className="btn small toggle" aria-pressed={!archived} onClick={() => show(false)}>전체 활동</button>
      <button className="btn small toggle" aria-pressed={archived} onClick={() => show(true)}>보관 과제</button>
    </div>
    {archived ? <Archived/> : <Activities/>}
  </div>
}

function Activities() {
  const {data} = useApp()
  const [q, search] = useState('')
  const [kind, set] = useState<string>('')
  const [limit, setLimit] = useState(50)
  const rows = data.activities.filter(a => (!kind || a.kind === kind) && matches(q,a.ref,a.evidence ?? '',a.date))
  return <section className="card">
    <div className="toolbar">
      <Find hint="식별자, 날짜 검색" value={q} change={search}/>
      <Select label="활동 유형" value={kind} onChange={set} options={{'':'모든 활동',...activityLabels}}/>
    </div>
    <div className="scroll"><table className="activities-table"><thead><tr><th>기록일</th><th>활동</th><th>대상 ID</th><th>정책 판본</th><th>상태 또는 증적</th></tr></thead>
      <tbody>{rows.slice(0,limit).map((a,i) => <tr key={i}><td>{fmt(a.date)}</td><td>{activityLabels[a.kind]}</td><td>{a.ref}</td>
        <td>{a.version ? 'v'+a.version : '—'}</td><td>{a.stage ? <Status stage={a.stage}/> : a.evidence ?? '—'}</td></tr>)}</tbody>
    </table></div>
    {!rows.length && <Blank/>}
    <div className="table-footer">총 {rows.length}건 {limit < rows.length && <button className="btn small" onClick={() => setLimit(limit+50)}>더 보기</button>}</div>
  </section>
}

export function ReportForm() {
  const {data, busy, report} = useApp()
  const [service, select] = useState('')
  const rows = data.reviews.filter(r => !service || r.service === service)
  return <form onSubmit={e => {e.preventDefault(); void report(service || undefined)}}>
    <div className="inline muted"><CalendarDays size={16}/>{fmt(dateToday())} 기준</div>
    <label className="field">대상 서비스
      <Select label="대상 서비스" value={service} onChange={select}
        options={{'':'전체 서비스',...Object.fromEntries(data.services.map(s => [s.id,s.name]))}}/></label>
    <div className="box">
      <div className="spread">검토 과제<b>{rows.length}건</b></div>
      <div className="spread">완료한 과제<b>{rows.filter(r => r.stage==='done').length}건</b></div>
      <div className="spread">증적 식별자<b>{rows.flatMap(r => r.evidence).length}건</b></div>
    </div>
    <Note>서비스명과 정책 원문, 자유 입력 내용은 제외합니다. 모든 법적 판정은 미검증으로 표시됩니다.</Note>
    <button className="btn primary" disabled={busy}><FileChartColumn size={17}/>{busy?'보고서를 준비하는 중…':'보고서 보기'}</button>
  </form>
}

export function Reports() {
  const {navigate} = useApp()
  return <div className="report-layout">
    <section className="card"><div className="inline"><FileChartColumn size={22}/><h2>검토 현황 보고서</h2></div><ReportForm/></section>
    <article><h3>보고서 활용 방법</h3>
      <p>현재 판본의 기준별 과제, 담당 부서, 기한, 증적 ID를 한 문서로 정리합니다. 대상 서비스를 선택하고 보고서 보기에서 내용을 확인하세요.</p>
      <p>보고서에서 검토 ID를 확인하면 해당 과제를 검색해 근거를 추적할 수 있습니다.</p>
      <More label="검토 과제 찾기" onClick={() => navigate('tasks')}/>
    </article></div>
}
