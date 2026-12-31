import { useState } from 'react'
import { ArrowRight, ChevronRight, Layers3, PenLine, Plus } from 'lucide-react'
import type { Policy, Service, Tag, Team } from './model'
import { byRecent, changes, completion, fmt, keys, policyMatch, tagMatch, tags, teams, topics } from './logic'
import { Blank, Find, More, Note, Popup, Select, Submit, useApp } from './ui'

export function Policies() {
  const { data, open } = useApp()
  const [query, search] = useState('')
  const [topic, pick] = useState<string>('')
  const [change, filter] = useState<string>('')
  const policies = data.policies.filter(p => policyMatch(query,p) && (!topic || p.topic === topic)
    && (!change || p.event.change_type === change)).sort(byRecent)
  return <section className="card">
    <div className="toolbar">
      <Find hint="정책명, 발행 기관, 기준 검색" value={query} change={search}/>
      <Select label="정책 분야" options={{'':'전체 분야', ...topics}} value={topic} onChange={pick}/>
      <Select label="변경 유형" options={{'':'전체 유형', ...changes}} value={change} onChange={filter}/>
    </div>
    <div className="scroll"><table className="policies-table">
      <thead><tr><th>유형</th><th>정책명 · 발행 기관</th><th>분야</th><th>판본</th><th>게시일</th><th>시행일</th><th>관련 서비스</th><th/></tr></thead>
      <tbody>{policies.map(({event:e, topic:t, effective}) =>
        <tr key={e.document_id} onClick={() => open({kind:'policy', id:e.document_id})}>
          <td><span className={'badge '+e.change_type}>{changes[e.change_type]}</span></td>
          <td><button className="item-title">{e.title}</button><small>{e.source_id === 'KP-SAMPLE' ? '합성' : e.source_id === 'K-REFERENCE' ? '공식 출처 기반' : 'Kpick 수집'} · {e.organization || '기관 정보 없음'}</small></td>
          <td>{topics[t]}</td><td>v{e.version}</td><td>{fmt(e.published_at)}</td>
          <td>{e.change_type === 'deleted' ? '—' : fmt(effective)}</td>
          <td>{new Set(data.reviews.filter(r => r.document === e.document_id).map(r => r.service)).size}개</td>
          <td><ChevronRight size={16}/></td>
        </tr>)}</tbody>
    </table></div>
    {!policies.length && <Blank/>}
    <div className="table-footer">총 {policies.length}건 · 정책에 대한 법적 판정은 모두 미검증입니다.</div>
  </section>
}

export function PolicyPopup({ policy:p }: {policy: Policy}) {
  const { data, navigate } = useApp()
  const {event:e} = p
  const rows = data.reviews.filter(r => r.document === e.document_id)
  const affected = data.services.filter(s => rows.some(r => r.service === s.id))
  const [base, pick] = useState(String(p.previous.at(-1)?.version ?? ''))
  const old = p.history?.find(h => String(h.version) === base)
  const removed = old?.criteria.filter(c => !p.criteria.some(cur => cur.id === c.id)) ?? []
  return <Popup title="정책 상세 및 영향 분석" large>
    <div className="inline"><span className={'badge '+e.change_type}>{changes[e.change_type]}</span>
      <span className="muted">{topics[p.topic]} · {e.document_type} · {e.document_id} · v{e.version}</span></div>
    <h2 className="name">{e.title}</h2>
    <dl className="meta">
      <dt>발행 기관</dt><dd>{e.organization}</dd><dt>게시일</dt><dd>{fmt(e.published_at)}</dd>
      <dt>출처</dt><dd>{e.source_url}</dd><dt>시행일</dt><dd>{e.change_type === 'deleted' ? '—' : fmt(p.effective)}</dd>
    </dl>
    <p>{p.summary}</p>
    {e.source_id === 'KP-SAMPLE' ? <Note>공인 출처와 실제 적용 여부를 확인하지 않은 합성 정책입니다. 서비스 특성이 일치하는 항목을 검토 후보로 표시합니다.</Note> :
      <Note>{e.source_id === 'K-REFERENCE' ? '공식 출처 기반' : 'Kpick 수집 후 직접 등록'} · {e.promulgation_number} · 판본 일련번호 {e.content_ref.split(':')[2]}<br/>v{e.version}은 내부 반영 순서입니다. 서비스 특성으로 선별한 후보이며 법적 적용 여부는 미검증입니다.</Note>}
    <section>
      <div className="panel-head"><h3>관련 서비스 {affected.length}개</h3>
        {rows.length > 0 && <More label={`검토 과제 ${rows.length}건`} onClick={() => navigate('tasks',{document:e.document_id})}/>}
      </div>
      <div className="tags">{affected.map(s => <button className="btn small" key={s.id}
        onClick={() => navigate('tasks',{document:e.document_id,service:s.id})}>{s.name}<ChevronRight size={14}/></button>)}
        {!affected.length && <span className="muted">현재 판본에 연결된 서비스가 없습니다.</span>}</div>
    </section>
    <section>
      <div className="panel-head"><h3>검토 기준 {p.criteria.length}개</h3>
        {!!p.previous.length && <Select className="compact" label="비교할 판본" value={base} onChange={pick}
          options={Object.fromEntries(p.previous.map(v => [String(v.version),`v${v.version}과 비교`]))}/>}
      </div>
      {old && <div className="before">이전 v{base} · {fmt(old.effective)} 시행<br/>{old.summary}</div>}
      {p.criteria.map(c => {
        const prev = old?.criteria.find(v => v.id === c.id)
        const changed = prev && keys(c).some(k => prev[k] !== c[k])
        return <div className="box criterion" key={c.id}>
          <div className="inline"><b>{c.id}</b>{c.article} · {tags[c.tag]}
            {old && <span className="badge">{!prev ? '신설' : changed ? '변경' : '유지'}</span>}</div>
          <strong>{c.question}</strong><p>{c.action}</p>
          {changed && <div className="muted">이전 {prev.article} · {tags[prev.tag]}<br/>{prev.question} {prev.action}</div>}
        </div>
      })}
      {removed.map(c => <p key={c.id} className="before">삭제 · {c.id} {c.question}</p>)}
    </section>
    <details><summary>수집 및 판본 이력</summary>
      {[...p.previous,e].reverse().map(v => <div key={v.version} className="before">v{v.version} · {fmt(v.collected_at)} 수집 · {v.title}<br/>{v.source_id} · {v.content_ref}</div>)}
    </details>
  </Popup>
}

export function Services() {
  const { data, open, navigate } = useApp()
  return <div className="services">{data.services.map(s => {
    const rows = data.reviews.filter(r => r.service === s.id)
    return <article key={s.id} className="card service">
      <div className="panel-head"><span className="tile"><Layers3 size={21}/></span>
        <button className="icon" aria-label={s.name+' 수정'} onClick={() => open({kind:'service',id:s.id})}><PenLine size={17}/></button></div>
      <h2>{s.name}</h2><p className="muted">{s.id} · {teams[s.team]}</p>
      <div className="tags">{s.tags.map(t => <span className="tag" key={t}>{tags[t]}</span>)}</div>
      <div className="panel-head"><span>관련 정책 {new Set(rows.map(r => r.document)).size}건</span>
        <strong>검토 완료 {completion(rows)}%</strong></div>
      <progress max={100} value={completion(rows)} aria-label="검토 완료율"/>
      <button className="more" onClick={() => navigate('tasks',{service:s.id})}>검토 과제 {rows.length}건 <ArrowRight size={15}/></button>
    </article>
  })}<button className="card add-service" onClick={() => open({kind:'service'})}><Plus size={22}/>서비스 등록</button></div>
}

export function ServicePopup({ service:s }: {service?: Service}) {
  const { data, save } = useApp()
  const [name, setName] = useState(s?.name ?? '')
  const [team, setTeam] = useState<Team>(s?.team ?? 'product')
  const [chosen, setChosen] = useState<Tag[]>(s?.tags ?? [])
  const count = data.policies.flatMap(p => p.criteria).filter(c => tagMatch({id:s?.id ?? "",name,team,tags:chosen},c.tag)).length
  const changed = s && keys(tags).some(t => chosen.includes(t) !== s.tags.includes(t))
  return <Popup title={s ? '서비스 수정' : '서비스 등록'}>
    <form onSubmit={e => {
      e.preventDefault()
      void save({type:'service',id:s?.id,name:name.trim(),team,tags:chosen},'서비스를 저장했습니다.',null)
    }}>
      <Note>이름은 합성 사례로 입력하세요. 실제 고객 정보나 사내 자료는 입력할 수 없습니다.</Note>
      <label className="field">서비스명<input required data-focus maxLength={60} value={name} placeholder="예) AI 상품 추천 서비스"
        onChange={e => setName(e.target.value)}/></label>
      <label className="field">기본 담당 부서<Select label="기본 담당 부서" value={team} onChange={setTeam} options={teams}/></label>
      <div className="field">서비스 특성
        <div className="tags">{keys(tags).map(t => <button type="button" key={t} aria-pressed={chosen.includes(t)}
          className="btn small toggle" onClick={() => setChosen(chosen.includes(t) ? chosen.filter(k => k!==t) : [...chosen,t])}>{tags[t]}</button>)}</div>
      </div>
      <div className="box">특성과 일치하는 검토 기준 <b>{count}개</b>
        {changed && <p>특성을 변경하면 이 서비스의 기존 과제와 증적은 보관하고 {count}건을 새로 생성합니다.</p>}</div>
      <Submit disabled={!chosen.length || !name.trim()}>서비스 저장</Submit>
    </form>
  </Popup>
}
