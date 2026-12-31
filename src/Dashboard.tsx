import { useState } from 'react'
import { AlarmClock, ArrowUpRight, ChevronRight, ClipboardList, Compass, Files, FolderCheck, type LucideIcon } from 'lucide-react'
import { useDesk } from './Profile'
import { notices, publications } from './notices'
import { activeApplication, applicationKey, companies, screen } from './company'
import type { Review, Stage } from './model'
import { activitySeries, byDue, byRecent, changes, completion, fmt, isSoon, overdue, related, stages } from './logic'
import { Blank, Due, More, Select, useApp } from './ui'

function Metric({ title, value, icon: Icon, tint, detail, click }: {
  title: string; value: number; icon: LucideIcon; tint: string; detail: string; click: () => void
}) {
  return <button className={'metric card ' + tint} onClick={click}>
    <div className="metric-top">{title}<span className="tile"><Icon size={21}/></span></div>
    <div className="metric-value">{value}<small>건</small></div>
    <div className="metric-bottom">{detail}<ArrowUpRight size={15}/></div>
  </button>
}

type Point = [number, number]
// Horizontal tangents at local extrema keep the curve inside the data range.
function curve(points: Point[]) {
  const slopes = points.slice(1).map(([x,y], i) => (y - points[i][1]) / (x - points[i][0]))
  const m = points.map((_, i) => {
    const a = slopes[i - 1] ?? slopes[0], b = slopes[i] ?? slopes.at(-1)!
    return a * b <= 0 ? 0 : 2 * a * b / (a + b)
  })
  return points.reduce((s, [x,y], i) => {
    if (!i) return `M${x},${y}`
    const [px, py] = points[i - 1], t = (x - px) / 3
    return s + ` C${px+t},${py+t*m[i-1]} ${x-t},${y-t*m[i]} ${x},${y}`
  }, '')
}

function Trend() {
  const { data } = useApp()
  const [period, setPeriod] = useState('84')
  const [hover, setHover] = useState<number | null>(null)
  const points = activitySeries(data.activities, Number(period))
  const max = 4 * Math.ceil(Math.max(1, ...points.flatMap(p => [p.review, p.evidence])) / 4)
  const x = (i: number) => i / (points.length - 1) * 100
  const y = (v: number) => (1 - v / max) * 100
  const series = [
    { key: 'review', label: '과제 검토', color: '#506af7' },
    { key: 'evidence', label: '증적 등록', color: '#13b899' },
  ] as const
  return <section className="card trend">
    <div className="panel-head"><h2>검토 활동 추이</h2>
      <Select label="활동 기간" className="compact" value={period}
        onChange={v => {setPeriod(v); setHover(null)}}
        options={{ '84': '최근 12주', '56': '최근 8주', '14': '최근 14일' }}/>
    </div>
    <div className="legend">{series.map(s =>
      <span key={s.key}><i style={{background:s.color}}/>{s.label}</span>)}</div>
    <div className="plot" onPointerLeave={() => setHover(null)}>
      {[0, 1, 2, 3, 4].map(i => <div className="gridline" key={i} style={{top:i*25+'%'}}>
        <span>{max-i*max/4}</span></div>)}
      <svg viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
        {series.map(s => {
          const path = curve(points.map((p,i) => [x(i)*6, y(p[s.key])*1.8]))
          return <g key={s.key}>
            <defs><linearGradient id={s.key} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={s.color} stopOpacity=".17"/>
              <stop offset="1" stopColor={s.color} stopOpacity=".01"/>
            </linearGradient></defs>
            <path d={path+' L600,180 L0,180Z'} fill={`url(#${s.key})`}/>
            <path d={path} vectorEffect="non-scaling-stroke" stroke={s.color} strokeWidth="2.6" strokeLinecap="round" fill="none"/>
          </g>
        })}
      </svg>
      {points.map((p,i) => {
        const label = fmt(p.date).slice(5)
        const active = i === hover
        return <button key={p.date} className={'axis ' + (active ? 'active' : '')} style={{left:x(i)+'%',width:x(1)+'%'}}
          aria-label={`${label} ${period === '14' ? '하루' : '기준 7일간'} 과제 검토 ${p.review}건, 증적 등록 ${p.evidence}건`}
          onFocus={() => setHover(i)} onBlur={() => setHover(null)}
          onPointerEnter={() => setHover(i)} onClick={() => setHover(i)}>
          <span>{label}</span>
          {series.map(s => <i key={s.key} style={{top:y(p[s.key])+'%',borderColor:s.color}}/>)}
          {active && <span className={'tooltip ' + (i > points.length/2 ? 'left' : '')}>
            {label} {period === '14' ? '' : '기준 7일'}<br/>과제 검토　{p.review}건<br/>증적 등록　{p.evidence}건
          </span>}
        </button>
      })}
    </div>
  </section>
}

function Progress({ rows }: {rows: Review[]}) {
  const { navigate } = useApp()
  const parts = [
    { stage: 'done', color: '#516bf7' },
    { stage: 'doing', color: '#24c4a3' },
    { stage: 'todo', color: '#ffb14a' },
  ].map(({stage,color}) => ({stage:stage as Stage, color, count:rows.filter(r => r.stage === stage).length}))
  const pct = (count: number) => count * 100 / Math.max(1, rows.length)
  return <section className="card progress">
    <div className="panel-head"><h2>과제 진행 현황</h2><More onClick={() => navigate('tasks')}/></div>
    <div className="progress-content">
      <div className="ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          {!rows.length && <circle cx="60" cy="60" r="50" stroke="#e1e5ef"/>}
          {parts.map((p,i) => {
            const length = pct(p.count)
            const start = pct(parts.slice(0,i).reduce((a,b) => a+b.count,0))
            return <circle key={p.stage} pathLength="100" cx="60" cy="60" r="50"
              stroke={p.color} strokeDasharray={Math.max(0,length - (length === 100 ? 0 : Math.min(length/3,0.65)))+' 100'}
              strokeDashoffset={-start}/>
          })}
        </svg>
        <div><b>{completion(rows)}<small>%</small></b><span>완료율</span></div>
      </div>
      <div className="breakdown">
        {parts.map(p => <button key={p.stage} onClick={() => navigate('tasks', {filter:p.stage})}>
          <i style={{background:p.color}}/>{stages[p.stage]}<b>{p.count}건</b></button>)}
      </div>
    </div>
  </section>
}

function Discovery() {
  const { data, catalog, navigate } = useApp()
  const {desk} = useDesk()
  const follow = notices(desk.simulation).flatMap(n=>{
    const app = desk.applications[applicationKey(desk.company,n)]
    return app?.next && activeApplication(app.stage) ? [{n,day:app.next}] : []
  }).sort((a,b)=>a.day.localeCompare(b.day))[0]
  const open = publications.filter(n=>{
    const result = screen(n,desk.profiles[desk.company],data.services)
    const stage = desk.applications[applicationKey(desk.company,n)]?.stage
    return result.timing==='open' && result.verdict!=='miss' && (!stage || stage==='watch' || stage==='preparing')
  }).sort((a,b)=>a.end!.localeCompare(b.end!))
  return <button className="discover card" onClick={()=>navigate('impact',{focus:follow?.n.id ?? open[0]?.id})}>
    <span className="tile"><Compass size={21}/></span>
    <span className="discover-name"><b>{companies[desk.company]} 맞춤 정책</b>
      <small>모집 검토 후보 {open.length}건 · 정부 정책 {publications.filter(n=>n.kind==='policy').length}건 · 법령 {catalog.editions.length}개 판본</small>
    </span>
    {follow ? <span className="discover-next"><span className="due">{fmt(follow.day)} 확인</span>{!follow.n.source && '가상 · '}{follow.n.title}</span>
      : open.length>0 && <span className="discover-next"><span className="due">{fmt(open[0].end!)} 마감</span>{open[0].title}</span>}
    <ChevronRight size={18}/>
  </button>
}

export function Dashboard() {
  const { data, open, navigate } = useApp()
  const { reviews, policies, services } = data
  const count = (s: Stage) => reviews.filter(r => r.stage === s).length
  const due = reviews.filter(r => r.stage !== 'done').sort(byDue)
  const allEvidence = reviews.flatMap(r => r.evidence)
  return <div className="dashboard">
    <Discovery/>
    <div className="metrics">
      <Metric title="관리 정책" tint="blue" icon={Files} value={policies.filter(p => p.event.change_type !== 'deleted').length}
        detail={`등록 서비스 ${services.length}개`} click={() => navigate('policies')}/>
      <Metric title="전체 검토 과제" tint="purple" icon={ClipboardList} value={reviews.length}
        detail={`진행 중 ${count('doing')}건`} click={() => navigate('tasks')}/>
      <Metric title="등록 증적" tint="green" icon={FolderCheck} value={allEvidence.length}
        detail={`증적 보유 과제 ${reviews.filter(r => r.evidence.length).length}건`} click={() => navigate('evidence')}/>
      <Metric title="기한 임박" tint="orange" icon={AlarmClock} value={reviews.filter(isSoon).length}
        detail="오늘부터 7일 이내" click={() => navigate('tasks', {filter:'soon'})}/>
    </div>
    <div className="dash-row"><Trend/><Progress rows={reviews}/></div>
    <div className="dash-row">
      <section className="card updates">
        <div className="panel-head"><h2>최근 정책 변경</h2><More onClick={() => navigate('policies')}/></div>
        {[...policies].sort(byRecent).slice(0,5).map(({event:e}) =>
          <button className="update-row" key={e.document_id} onClick={() => open({kind:'policy',id:e.document_id})}>
            <span className={'badge ' + e.change_type}>{changes[e.change_type]}</span>
            <strong>{e.title}</strong><time>{fmt(e.published_at)}</time><ChevronRight size={16}/>
          </button>)}
      </section>
      <section className="card urgent">
        <div className="panel-head"><h2>우선 검토 과제</h2><More onClick={() => navigate('tasks')}/></div>
        {!due.length && <Blank>열린 검토 과제가 없습니다.</Blank>}
        {due.slice(0,4).map(r => <TaskLine key={r.id} row={r}/>)}
      </section>
    </div>
  </div>
}

export function TaskLine({ row }: { row: Review }) {
  const { data, open } = useApp()
  const { policy, service } = related(data, row)
  return <button className="task-line" onClick={() => open({kind:'review', id:row.id})}>
    <span><strong>{policy.event.title}</strong><small>{service.name} · {row.criterion}</small></span>
    <Due item={row}/>
  </button>
}

export function Alerts() {
  const {data, navigate} = useApp()
  const items = data.reviews.filter(r => overdue(r) || isSoon(r)).sort(byDue)
  return <>{(['late', 'soon'] as const).map(filter => {
    const list = items.filter(filter === 'late' ? overdue : isSoon)
    return <section key={filter}><div className="panel-head">
      <h3>{filter === 'late' ? '기한 초과' : '7일 이내 마감'} · {list.length}건</h3>
      <More onClick={() => navigate('tasks',{filter})}/></div>
      {list.slice(0,5).map(r => <TaskLine row={r} key={r.id}/>)}
    </section>
  })}</>
}
