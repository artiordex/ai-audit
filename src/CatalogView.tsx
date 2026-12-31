import { useMemo, useState, type FormEvent } from 'react'
import { BookOpen, CalendarDays, ChevronRight, CircleCheck, ClipboardList, ExternalLink, FileCheck2, Files, Plus, Trash2 } from 'lucide-react'
import { officialLink, type Catalog, type CriteriaPack, type Edition, type PortalRecord } from './catalog'
import type { Criterion, Policy, Tag, Topic, Workspace } from './model'
import { dateToday, fmt, matches, priorities, tags, topics, tagMatch } from './logic'
import { Blank, Find, Note, Popup, Select, useApp } from './ui'
import { formatCheckedDate, sourceReview, validCalendarDate } from './sourceDates'
import { lawEditionStatus } from './lawImpact'
import './catalog.css'

interface Props {
  initial?: string
  catalog: Catalog
  attach: (edition: Edition, pack: CriteriaPack) => Promise<void>
  publish: (edition: Edition, due: string) => Promise<void>
}

const origins = { reference: '공식 출처 검토', kpick: 'Kpick 수집' }
const statusLabels = {
  pending: '기준 등록 대기',
  incomplete: '출처 정보 보완 필요',
  ready: '과제 생성 가능',
  active: '반영됨',
  historical: '이전 판본',
  future: '시행 예정',
  conflict: '판본 관계 확인',
}
type EditionStatus = keyof typeof statusLabels

function reference(record: PortalRecord) {
  return 'law:' + record.kind + ':' + record.serial
}

function hasCompleteMetadata(record: PortalRecord) {
  return validCalendarDate(record.published)&&validCalendarDate(record.effective)&&!!record.number
}

function findPolicy(data: Workspace, record: PortalRecord): Policy | undefined {
  const ref = reference(record)
  const exact=data.policies.find(p=>p.event.content_ref===ref||p.previous.some(e=>e.content_ref===ref))
  if(exact)return exact
  const id=record.law_id.replace(/^0+/,'')
  const family=data.policies.filter(p=>p.event.content_ref.startsWith('law:'+record.kind+':')&&
    (id&&p.event.law_id?id===p.event.law_id.replace(/^0+/,''):p.event.title===record.title))
  return family.length===1?family[0]:undefined
}

export function statusOf(data: Workspace, edition: Edition, catalog: Catalog): EditionStatus {
  const record = edition.record
  const ref = reference(record)
  const policy = findPolicy(data, record)
  const today=dateToday()
  if(!hasCompleteMetadata(record)||sourceReview(record.checked_at,today,record.published).status==='unverified')return 'incomplete'
  if (policy?.event.content_ref === ref) return 'active'
  if (policy && (policy.previous.some(e => e.content_ref === ref)
    || (record.published && record.published < policy.event.published_at)
    || (record.effective && record.effective < policy.effective))) return 'historical'
  const chronology=lawEditionStatus(catalog.editions.filter(other=>other.origin==='reference'&&
    sourceReview(other.record.checked_at,today,other.record.published).status!=='unverified'),edition,today)
  if(chronology==='historical')return 'historical'
  if(chronology==='upcoming')return 'future'
  if(chronology==='ambiguous')return 'conflict'
  if (policy && ((record.published === policy.event.published_at && record.effective === policy.effective)
      || (record.law_id && policy.event.law_id && record.law_id.replace(/^0+/, '') !== policy.event.law_id.replace(/^0+/, '')))) return 'conflict'
  return edition.pack ? 'ready' : 'pending'
}

function StatusBadge({status}: {status: EditionStatus}) {
  return <span className={'catalog-status ' + status}><i/>{statusLabels[status]}</span>
}

export function editionKey(edition: Edition) {
  return reference(edition.record)
}

function matchEdition(query: string, edition: Edition) {
  const {record:r, pack} = edition
  return matches(query, r.title, r.agency, r.number, r.serial, r.law_id, r.kind, r.change,
    pack?.summary ?? '', pack ? topics[pack.topic] : '',
    ...(pack?.criteria ?? []).flatMap(c => [c.id, c.article, c.question, c.action]))
}

function nextDue() {
  const today = dateToday()
  return new Date(Date.parse(today) + 14 * 86400000).toISOString().slice(0, 10)
}

export function CatalogView({ catalog, attach, publish, initial }: Props) {
  const {data} = useApp()
  const [query, search] = useState('')
  const [origin, setOrigin] = useState('')
  const [filter, setFilter] = useState('')
  const [selected, select] = useState<string | undefined>(initial)
  const rows = useMemo(() => catalog.editions.map(edition => ({edition, status: statusOf(data,edition,catalog)}))
    .sort((a,b) => Number(b.edition.origin === 'reference') - Number(a.edition.origin === 'reference')
      || b.edition.record.effective.localeCompare(a.edition.record.effective)
      || b.edition.record.published.localeCompare(a.edition.record.published)
      || a.edition.record.title.localeCompare(b.edition.record.title, 'ko')), [catalog,data])
  const visible = rows.filter(({edition:e,status}) => (!origin || origin === e.origin)
    && (!filter || filter === status) && matchEdition(query,e))
  const current = rows.find(({edition}) => editionKey(edition) === selected)
  const counts = [
    { title:'보관 판본', value:rows.length, unit:'건', icon:Files, tone:'blue', detail:'법령 · 행정규칙', filter:'' },
    { title:'등록 기준', value:rows.reduce((sum,r)=>sum+(r.edition.pack?.criteria.length ?? 0),0), unit:'개', icon:FileCheck2, tone:'green', detail:rows.filter(r=>r.edition.pack).length+'개 판본의 검토 기준', filter:null },
    { title:'과제 생성 대기', value:rows.filter(r => r.status === 'ready').length, unit:'건', icon:ClipboardList, tone:'orange', detail:'워크스페이스 반영 가능', filter:'ready' },
  ]
  return <div className="catalog">
    <div className="catalog-summary">
      {counts.map(({title,value,unit,icon:Icon,tone,detail,filter:f}) => {
        const content = <>
          <span className="catalog-summary-title">{title}</span>
          <span className="catalog-summary-value">{value}<small>{unit}</small></span>
          <span className="muted">{detail}</span>
          <span className={'catalog-summary-icon ' + tone}><Icon size={20}/></span>
        </>
        return f === null ? <div key={title} className="card catalog-summary-item">{content}</div>
          : <button key={title} className="card catalog-summary-item" onClick={() => {search('');setOrigin('');setFilter(f)}}>{content}</button>
      })}
    </div>
    <section className="card catalog-records">
      <div className="catalog-records-head">
        <div className="catalog-title"><BookOpen size={19}/><div><h2>법령 및 행정규칙</h2><p>판본별 출처, 시행일, 검토 기준을 관리합니다.</p></div></div>
        <span className="catalog-record-count">등록 {catalog.editions.length}건</span>
      </div>
      <div className="toolbar">
        <Find hint="법령명, 공포번호, 조문, 일련번호 검색" value={query} change={search}/>
        <Select label="자료 출처" options={{'':'전체 출처',...origins}} value={origin} onChange={setOrigin}/>
        <Select label="기준 상태" options={{'':'전체 상태',...statusLabels}} value={filter} onChange={setFilter}/>
      </div>
      <div className="scroll">
        <table className="catalog-table">
          <thead><tr><th>법령 · 판본</th><th>시행일</th><th>등록 출처</th><th>기준</th><th>반영 상태</th><th/></tr></thead>
          <tbody>{visible.map(({edition:e,status}) => {
            const r = e.record
            return <tr key={editionKey(e)} onClick={() => select(editionKey(e))}>
              <td className="catalog-law-cell">
                <button type="button" className="item-title">{r.title}</button>
                <small>{r.kind} · {r.number || '공포번호 미확인'} · {r.serial}{r.change && ' · ' + r.change}</small>
              </td>
              <td className="catalog-date-cell">{r.effective ? fmt(r.effective) : '미확인'}<small>공포 {r.published ? fmt(r.published) : '미확인'}</small></td>
              <td className="catalog-origin-cell"><span className={'catalog-origin '+e.origin}>{origins[e.origin]}</span></td>
              <td className="catalog-count-cell">{e.pack?.criteria.length ?? 0}개</td>
              <td><StatusBadge status={status}/></td>
              <td><ChevronRight size={16}/></td>
            </tr>
          })}</tbody>
        </table>
      </div>
      {!visible.length && <Blank>{catalog.editions.length ? '검색 조건에 맞는 판본이 없습니다.' : '등록된 판본이 없습니다. Kpick에서 수집한 법령 메타데이터를 가져오세요.'}</Blank>}
      <div className="table-footer"><span>총 {visible.length}건 · 모든 서비스의 법령 적용 및 준수 여부는 미검증 상태입니다.</span></div>
    </section>
    {current && <EditionPopup key={editionKey(current.edition)} {...current} attach={attach} publish={publish} close={() => select(undefined)}/>}
  </div>
}

function Metadata({edition}: {edition: Edition}) {
  const {record:r}=edition
  const href = officialLink(r)
  return <>
    <div className="inline">
      <span className={'catalog-origin ' + edition.origin}>{origins[edition.origin]}</span>
      <span className="muted">{r.kind} · 일련번호 {r.serial}</span>
    </div>
    <h2 className="name">{r.title}</h2>
    <div className="catalog-metadata">
      <div className="catalog-metadata-dates">
        <div><CalendarDays size={16}/><span>공포일</span><b>{fmt(r.published) || '미확인'}</b></div>
        <div><CalendarDays size={16}/><span>시행일</span><b>{fmt(r.effective) || '미확인'}</b></div>
      </div>
      <dl>
        <dt>소관 기관</dt><dd>{r.agency || '미확인'}</dd>
        <dt>공포·발령번호</dt><dd>{r.number || '미확인'}</dd>
        <dt>제정·개정 구분</dt><dd>{r.change || '미확인'}</dd>
        <dt>{edition.origin === 'reference' ? '출처 확인일' : '수집 확인일'}</dt><dd>{formatCheckedDate(r.checked_at)}</dd>
        <dt>법령 ID</dt><dd>{r.law_id || '미확인'}</dd>
      </dl>
      {href && <a className="catalog-source-link" href={href} target="_blank" rel="noopener noreferrer">
        국가법령정보센터 원문 열기 <ExternalLink size={14}/>
      </a>}
    </div>
  </>
}

function Impact({edition, criteria, status}: {edition: Edition; criteria: Criterion[]; status: EditionStatus}) {
  const {data,navigate} = useApp()
  const policy = findPolicy(data,edition.record)
  const current = status === 'active'
  const oldRows = policy && status !== 'historical' ? data.reviews.filter(r=>r.document===policy.event.document_id) : []
  const rows = data.services.map(service=>({
    service,
    count: current ? oldRows.filter(r=>r.service===service.id).length
      : criteria.filter(c=>tagMatch(service,c.tag)).length,
    archived:current ? 0 : oldRows.filter(r=>r.service===service.id).length,
  })).filter(row => row.count || row.archived)
  return <section className="catalog-impact">
    <div className="panel-head">
      <h3>{current ? '연결된 검토 과제' : '과제 생성 미리보기'}</h3>
      {current && policy && <button className="more" onClick={() => navigate('tasks',{document:policy.event.document_id})}>과제 목록 보기 <ChevronRight size={15}/></button>}
    </div>
    <div className="catalog-impact-metrics">
      <div><small>관련 서비스</small><b>{rows.length}<small>개</small></b></div>
      <div><small>{current ? '현재 과제' : '신규 검토 후보'}</small><b>{rows.reduce((n,r)=>n+r.count,0)}<small>건</small></b></div>
      {!current && <div><small>보관할 과제</small><b>{rows.reduce((n,r)=>n+r.archived,0)}<small>건</small></b></div>}
    </div>
    {rows.length ? <ul className="catalog-impact-list">
      {rows.map(({service,count,archived}) => <li key={service.id}>
        <span>{service.name}</span><span className="muted">{count}건{archived ? ' · 보관 ' + archived + '건' : ''}</span>
      </li>)}
    </ul> : <p className="muted">현재 서비스 특성에 일치하는 검토 기준이 없습니다.</p>}
    <p className="muted">서비스 특성으로 검토 후보를 생성합니다. 실제 법적 적용 여부는 담당자가 확인해야 합니다.</p>
  </section>
}

function makeCriterion(criteria: Criterion[] = []): Criterion {
  let index=1
  while(criteria.some(c=>c.id === 'CHK-' + String(index).padStart(2,'0'))) index++
  return {id:'CHK-'+String(index).padStart(2,'0'),article:'',tag:'generative',question:'',action:'',priority:'medium'}
}

function acceptableText(value:string, max:number) {
  return value.trim() === value && value.length > 0 && Array.from(value).length <= max
    && !/[\p{Cc}\p{Cf}<>@\\`]/u.test(value) && !/https?:|sk-|bearer /i.test(value) && !value.includes('://')
    && !/(?:oc|api[-_]?key|service[-_]?key|token)=/i.test(value.replace(/\s+/g,''))
}

function validatePack(pack: CriteriaPack): string {
  if (!acceptableText(pack.summary,400)) return '검토 요약을 1~400자로 입력하세요.'
  const used = new Set<string>()
  for(const c of pack.criteria) {
    if (!/^[A-Z]{2,6}-\d{2,4}$/.test(c.id) || used.has(c.id)) return '기준마다 AIT-01 형식의 고유 ID를 입력하세요.'
    used.add(c.id)
    if (!acceptableText(c.article,80) || !acceptableText(c.question,180) || !acceptableText(c.action,180))
      return '각 기준의 조문, 검토 질문, 개선 방안을 입력하세요.'
  }
  return ''
}

function CriteriaEditor({edition,status,attach,onError,setBusy,busy}: {
  edition: Edition
  status: EditionStatus
  attach: Props['attach']
  onError: (message:string)=>void
  setBusy: (value:boolean)=>void
  busy: boolean
}) {
  const [topic,setTopic] = useState<Topic>('ai')
  const [summary,setSummary] = useState('')
  const [criteria,setCriteria] = useState<Criterion[]>([makeCriterion()])
  const [confirmed,confirm] = useState(false)
  const [attempted,setAttempted] = useState(false)
  const pack={topic,summary:summary.trim(),criteria:criteria.map(c=>({
    ...c,id:c.id.trim(),article:c.article.trim(),question:c.question.trim(),action:c.action.trim()
  }))}
  const validation = validatePack(pack)

  function patch(index: number,update: Partial<Criterion>) {
    setCriteria(current=>current.map((c,i)=>i===index?{...c,...update}:c))
    confirm(false)
  }
  async function submit(ev:FormEvent) {
    ev.preventDefault()
    setAttempted(true)
    if (validation || !confirmed || busy) return
    setBusy(true)
    onError('')
    try {await attach(edition,pack)}
    catch (err) {onError(err instanceof Error ? err.message : '검토 기준을 등록하지 못했습니다.')}
    finally {setBusy(false)}
  }
  return <form className="catalog-editor" onSubmit={submit}>
    <div className="panel-head"><h3>검토 기준 작성</h3><span className="muted">{criteria.length}/12개</span></div>
    <Note>공식 원문에서 조문과 적용 조건을 확인한 뒤 검토 질문을 작성하세요. 등록한 기준은 이 판본의 이력으로 보존됩니다.</Note>
    <label className="field">정책 분야
      <Select label="법령 기준 분야" value={topic} onChange={v=>{setTopic(v);confirm(false)}} options={topics}/>
    </label>
    <label className="field">검토 요약
      <textarea maxLength={400} required rows={3} value={summary} placeholder="검토 대상, 적용 조건 및 확인 사항을 요약하세요."
        onChange={e=>{setSummary(e.target.value);confirm(false)}}/>
    </label>
    {criteria.map((c,i)=><div className="box catalog-editor-criterion" key={i}>
      <div className="panel-head"><strong>기준 {i+1}</strong><button className="btn small" type="button"
        aria-label={`기준 ${i+1} 삭제`} disabled={busy || criteria.length === 1}
        onClick={()=>{setCriteria(rows=>rows.filter((_,j)=>i!==j));confirm(false)}}><Trash2 size={15}/> 삭제</button></div>
      <div className="form-grid">
        <label className="field">기준 ID<input required value={c.id} maxLength={11} onChange={e=>patch(i,{id:e.target.value})}/></label>
        <label className="field">근거 조문<input required value={c.article} maxLength={80} placeholder="제31조제1항" onChange={e=>patch(i,{article:e.target.value})}/></label>
        <label className="field">서비스 특성
          <Select label={`기준 ${i+1} 서비스 특성`} value={c.tag} options={tags} onChange={(tag:Tag)=>patch(i,{tag})}/>
        </label>
        <label className="field">우선순위
          <Select label={`기준 ${i+1} 우선순위`} value={c.priority} options={priorities} onChange={priority=>patch(i,{priority})}/>
        </label>
      </div>
      <label className="field">검토 질문<textarea maxLength={180} required rows={2} value={c.question}
        placeholder="이 조문을 기준으로 확인할 내용" onChange={e=>patch(i,{question:e.target.value})}/></label>
      <label className="field">개선 방안<textarea maxLength={180} required rows={2} value={c.action}
        placeholder="검토 절차와 필요한 증적" onChange={e=>patch(i,{action:e.target.value})}/></label>
    </div>)}
    <button type="button" className="btn catalog-add" disabled={busy||criteria.length>=12}
      onClick={()=>{setCriteria(rows=>[...rows,makeCriterion(rows)]);confirm(false)}}><Plus size={17}/>기준 추가</button>
    {!['historical','conflict'].includes(status) && <Impact edition={edition} criteria={criteria} status={status}/>}
    <label className="catalog-consent">
      <input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
      <span>공식 원문과 이 판본의 공포번호·시행일을 대조하고 각 조문의 검토 기준을 확인했습니다.</span>
    </label>
    {attempted && validation && <p role="alert" className="error">{validation}</p>}
    <div className="actions"><button type="submit" className="btn primary" disabled={busy||!confirmed||Boolean(validation)}><CircleCheck size={17}/>검토 기준 등록</button></div>
  </form>
}

function EditionPopup({edition,status,attach,publish,close}: {
  edition: Edition;status: EditionStatus;attach: Props['attach'];publish: Props['publish'];close:()=>void
}) {
  const {busy:appBusy}=useApp()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [due,setDue] = useState(nextDue)
  const processing=busy||appBusy
  async function submit(ev:FormEvent) {
    ev.preventDefault()
    if(processing || !due || status !== 'ready') return
    setBusy(true)
    setError('')
    try {await publish(edition,due)}
    catch(err) {setError(err instanceof Error ? err.message : '검토 과제를 생성하지 못했습니다.')}
    finally {setBusy(false)}
  }
  return <Popup title="법령 기준 및 영향 분석" large onClose={()=>{if(!processing)close()}}>
    <Metadata edition={edition}/>
    <Note>{edition.origin === 'reference' ? '공식 출처를 확인해 등록한 판본과 검토 기준입니다.' : 'Kpick에서 가져온 공공 법령 메타데이터입니다. 원문과 판본의 정합성을 직접 확인해야 합니다.'}
      {' '}서비스별 적용 여부와 법적 준수 여부는 미검증입니다.</Note>
    {edition.pack ? <>
      <section className="catalog-criteria">
        <div className="panel-head"><h3>검토 기준 {edition.pack.criteria.length}개</h3><span className="tag">{topics[edition.pack.topic]}</span></div>
        <p>{edition.pack.summary}</p>
        {edition.pack.criteria.map(c=><div className="box criterion" key={c.id}>
          <div className="inline"><b>{c.id}</b><span>{c.article} · {tags[c.tag]}</span><span className="tag">우선 {priorities[c.priority]}</span></div>
          <strong>{c.question}</strong><p>{c.action}</p>
        </div>)}
      </section>
      {!['historical','conflict'].includes(status) && <Impact edition={edition} criteria={edition.pack.criteria} status={status}/>}
    </> : edition.origin === 'kpick' && hasCompleteMetadata(edition.record) && <CriteriaEditor edition={edition} status={status} attach={attach} onError={setError} busy={processing} setBusy={setBusy}/>}
    {status === 'future' && <Note>이 판본의 공포일은 {fmt(edition.record.published)}, 시행일은 {fmt(edition.record.effective)}입니다. 두 날짜가 모두 지난 뒤 검토 과제를 생성할 수 있습니다.</Note>}
    {status === 'conflict' && <Note>기존 판본과의 순서 또는 법령 식별번호를 확인해야 합니다. 검토 과제 생성은 보류합니다.</Note>}
    {!hasCompleteMetadata(edition.record) && <Note>공포번호, 공포일, 시행일이 있어야 검토 기준을 등록할 수 있습니다. 해당 메타데이터가 포함된 Kpick 자료를 다시 가져오세요.</Note>}
    {status === 'historical' && <Note>이전 판본의 기준과 검토 이력은 보존됩니다. 더 늦은 현행 검토 판본이 확인되어 이 판본으로 과제를 생성할 수 없습니다.</Note>}
    {status === 'ready' && <form className="catalog-publish" onSubmit={submit}>
      <div className="field"><label htmlFor="catalog-due">업무 기한</label>
        <input id="catalog-due" type="date" value={due} required onChange={e=>setDue(e.target.value)}/><small className="muted">검토 과제의 내부 업무 기한을 설정합니다. 법령 시행일은 출처 정보로 보존됩니다.</small>
      </div>
      <div className="actions"><button type="button" className="btn" disabled={processing} onClick={close}>닫기</button>
        <button type="submit" className="btn primary" disabled={processing||!due}><ClipboardList size={17}/>검토 과제 생성</button></div>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
  </Popup>
}
