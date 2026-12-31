import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bell, Building2, CalendarDays, ChevronRight, CircleCheck, CircleHelp, CloudDownload, Database,
  FileChartColumn, Menu, PanelLeft, Plus, Search, ShieldCheck, X,
} from 'lucide-react'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './style.css'
import { Context, pages, Popup, useApp, type AppContext, type Modal, type Page, type Scope } from './ui'
import { dateToday, fmt, isSoon, keys, matches, overdue, policyMatch, related, reviewMatch } from './logic'
import type { Workspace } from './model'
import { Alerts, Dashboard } from './Dashboard'
import { Policies, PolicyPopup, ServicePopup, Services } from './Policies'
import { ActivityLog, Evidence, ReportForm, Reports, ReviewPopup, Tasks } from './Reviews'
import type { Catalog } from './catalog'
import { CatalogView, editionKey } from './CatalogView'
import { ImpactView } from './ImpactView'
import { ImportPopup } from './Import'
import { notices } from './notices'
import { useDesk } from './Profile'
import { Home } from './Home'
import { searchLaw, searchNotice } from './discovery'

const Plans = lazy(() => import('./plans/Plans'))
function SearchBox() {
  const { data, catalog, open, navigate } = useApp()
  const {desk} = useDesk()
  const [q, set] = useState('')
  const announcements = notices(desk.simulation).filter(n=>searchNotice(n,q)).slice(0,8)
  const laws = catalog.editions.filter(e=>searchLaw(e,q)).slice(0,8)
  const policies = data.policies.filter(p => policyMatch(q,p)).slice(0,5)
  const services = data.services.filter(s => matches(q,s.name,s.id)).slice(0,5)
  const rows = data.reviews.filter(r => reviewMatch(data,r,q)).slice(0,7)
  return <Popup title="통합 검색">
    <input data-focus aria-label="검색어" type="search" placeholder="공고, 법령, 정책, 서비스, 과제 또는 증적 ID" value={q} onChange={e => set(e.target.value)}/>
    {announcements.length + laws.length + policies.length + services.length + rows.length === 0 && <p>검색 결과가 없습니다.</p>}
    <div className="results">
      {announcements.map(n=><button key={n.id} onClick={()=>navigate('impact',{focus:n.id})}>
        <small>{n.source?'공개 공고':n.kind==='benefit'?'가상 제도':'가상 공고'}</small>{n.title}</button>)}
      {laws.map(e=><button key={editionKey(e)} onClick={()=>navigate('impact',{focus:editionKey(e)})}>
        <small>{e.record.kind}</small>{e.record.title} · {e.record.number || e.record.serial}</button>)}
      {policies.map(({event:e}) => <button key={e.document_id}
        onClick={() => open({kind:'policy',id:e.document_id})}><small>정책</small>{e.title}</button>)}
      {services.map(s => <button key={s.id} onClick={() => navigate('tasks',{service:s.id})}><small>서비스</small>{s.name}</button>)}
      {rows.map(r => <button key={r.id} onClick={() => open({kind:'review',id:r.id})}>
        <small>{r.id}</small>{related(data,r).service.name} · {related(data,r).policy.event.title}</button>)}
    </div>
  </Popup>
}

function Dialogs({modal:m}: {modal: Modal}) {
  const {data} = useApp()
  switch (m.kind) {
    case 'alerts': return <Popup title="기한 알림"><Alerts/></Popup>
    case 'search': return <SearchBox/>
    case 'service': return <ServicePopup service={data.services.find(s => s.id === m.id)}/>
    case 'policy': return <PolicyPopup policy={data.policies.find(p => p.event.document_id === m.id)!}/>
    case 'review': return <ReviewPopup row={data.reviews.find(r => r.id === m.id)!}/>
    case 'import': return <ImportPopup/>
    case 'report': return <Popup title="보고서 보기"><ReportForm/></Popup>
    case 'report-view': return <Popup title="검토 현황 보고서">
      <iframe className="report-preview" title="검토 현황 보고서 내용" sandbox="" referrerPolicy="no-referrer" srcDoc={m.html}/>
    </Popup>
    case 'help': return <Popup title="Kguard 사용 가이드">
      <p>공개 법령 정보와 합성 서비스로 검토를 연습하는 로컬 환경입니다. 개인정보, 사내 정보나 인증 정보는 입력하지 마세요.</p>
      <section><h3>맞춤 정책에서 시작하세요</h3><p>기업을 바꿔가며 지원사업의 조건과 법령별 영향 후보를 비교하세요. 관심 목록과 준비 항목은 기업별로 이 브라우저에 저장됩니다. 공고의 실제 자격과 접수 시각은 원문에서 확인하세요.</p></section>
      <section><h3>1. 서비스를 등록하세요</h3><p>서비스 특성을 선택하면 일치하는 정책 기준에 따라 검토 과제가 만들어집니다.</p></section>
      <section><h3>2. 정책 변경을 반영하세요</h3><p>Kpick 가져오기에서 법령 JSON을 선택하면 허용된 메타데이터만 법령 기준 DB에 저장합니다. 출처와 적용 범위를 확인하고 검토 기준을 등록한 뒤 과제를 생성하세요. 새 판본 반영 시 이전 과제와 증적은 보관됩니다.</p></section>
      <section><h3>3. 과제를 검토하세요</h3><p>담당 부서와 기한을 지정하고 증적 유형을 등록하세요. 검토 완료는 법령 준수 판정과 별개입니다.</p></section>
      <section><h3>4. 보고서를 검토하세요</h3><p>서비스별 검토 식별자와 진행 상황, 연결된 증적을 화면에서 확인할 수 있습니다.</p></section>
    </Popup>
  }
}

const groups: [string, Page[]][] = [
  ['워크스페이스', ['home','overview','impact','catalog','policies','services']],
  ['컴플라이언스', ['tasks','evidence','reports']],
  ['관리', ['history']],
]

function Shell({ page, scope }: { page: Page; scope: Scope }) {
  const { data, navigate, open, catalog, attach, publish } = useApp()
  const [slim, setSlim] = useState(false)
  const [mobile, setMobile] = useState(false)
  const late = data.reviews.filter(overdue).length
  const alerts = late + data.reviews.filter(isSoon).length
  const title = pages[page].name
  useEffect(() => {
    if (page!=='home') document.title = title + ' · Kguard'
    setMobile(false)
  }, [page,title])
  useEffect(() => {
    function key(e:KeyboardEvent) { if (e.key === 'Escape') setMobile(false) }
    window.addEventListener('keydown',key)
    return () => window.removeEventListener('keydown',key)
  }, [])
  if (page==='home' && location.pathname==='/plans')
    return <Suspense fallback={<p className="splash">사업계획서를 여는 중입니다.</p>}><Plans/></Suspense>
  if (page==='home') return <Home/>
  return <div className={'app'+(slim?' slim':'')+(mobile?' mobile-open':'')}>
    {mobile && <button className="backdrop" aria-label="메뉴 닫기" onClick={() => setMobile(false)}/>}
    <aside>
      <div className="brand"><svg viewBox="0 0 52 64" aria-hidden="true">
        <path fill="currentColor" d="M26 1 49 10v17C49 43 39.6 55.3 26 63 12.4 55.3 3 43 3 27V10Z"/>
        <path fill="var(--nav)" d="m15 31 7 7 16-17 5 5-21 22-12-12Z"/>
      </svg><strong>Kguard</strong><button className="icon mobile" aria-label="메뉴 접기" onClick={() => setMobile(false)}><X/></button></div>
      <nav>{groups.map(([group,items]) => <div key={group}>
        <h4>{group}</h4>
        {items.map(key => {
          const {name, icon:Icon} = pages[key]
          return <button key={key} aria-current={page === key ? 'page':undefined} title={name}
            onClick={() => { setMobile(false); navigate(key) }}>
            <Icon/><span>{name}</span>
            {key === 'tasks' && !!late && <small title="기한 초과">{late}</small>}
          </button>
        })}
        {group === '관리' && <button title="Kpick 가져오기" onClick={() => {setMobile(false);open({kind:'import'})}}>
          <CloudDownload/><span>Kpick 가져오기</span></button>}
      </div>)}</nav>
      <div className="side-bottom">
        <button title="사용 가이드" onClick={() => {setMobile(false);open({kind:'help'})}}><CircleHelp/><span>사용 가이드</span></button>
        <div className="workspace"><div><Building2 size={18}/></div><span>샘플 워크스페이스<small>로컬 환경</small></span></div>
      </div>
    </aside>
    <div className="layout">
      <header className="topbar">
        <button className="icon desktop" aria-label="사이드바 전환" onClick={() => setSlim(!slim)}><PanelLeft size={19}/></button>
        <button className="icon mobile" aria-label="메뉴 열기" onClick={() => setMobile(true)}><Menu/></button>
        <span className="separator"/>
        <div className="breadcrumb"><span>워크스페이스</span><ChevronRight size={14}/>{title}</div>
        <button className="global" aria-label="통합 검색" onClick={() => open({kind:'search'})}>
          <Search size={17}/><span>공고, 법령, 과제 검색</span><kbd>Ctrl K</kbd>
        </button>
        <button className="icon bell" aria-label={`기한 알림 ${alerts}건`} onClick={() => open({kind:'alerts'})}><Bell size={20}/>{!!alerts && <i/>}</button>
        <span className="separator"/>
        <button className="demo" onClick={() => open({kind:'help'})}><Database size={14}/>로컬 검토용</button>
      </header>
      <main>
        <div className="page-head"><h1>{title}</h1>
          {page === 'overview' && <span className="today"><CalendarDays size={16}/>{fmt(dateToday())} ({'일월화수목금토'[new Date(dateToday()).getUTCDay()]})</span>}
          {['policies','catalog','impact'].includes(page) ? <button className="btn primary" onClick={() => open({kind:'import'})}><CloudDownload size={17}/>Kpick 가져오기</button>
            : page === 'services' ? <button className="btn primary" onClick={() => open({kind:'service'})}><Plus size={17}/>서비스 등록</button>
            : ['overview','tasks','evidence'].includes(page) && <button className="btn primary" onClick={() => open({kind:'report'})}><FileChartColumn size={16}/>보고서 보기</button>}
        </div>

        {page === 'overview' && <Dashboard/>}
        {page === 'impact' && <ImpactView key={scope.focus} focus={scope.focus}/>}
        {page === 'catalog' && <CatalogView catalog={catalog} initial={scope.edition} attach={attach} publish={publish}/>}
        {page === 'policies' && <Policies/>}
        {page === 'services' && <Services/>}
        {page === 'tasks' && <Tasks key={JSON.stringify(scope)} scope={scope}/>}
        {page === 'evidence' && <Evidence/>}
        {page === 'reports' && <Reports/>}
        {page === 'history' && <ActivityLog/>}
      </main>
    </div>
  </div>
}

function route() {
  const key = location.hash.slice(1)
  return keys(pages).find(p => p===key) ?? 'home'
}

async function request(path:string, body?: unknown) {
  const result = await fetch('/api/'+path,body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {})
  if (!result.ok) {
    const info = await result.json().catch(() => ({}))
    throw new Error(info.error || '요청을 처리할 수 없습니다.')
  }
  return result
}
function App() {
  const [catalog, setCatalog] = useState<Catalog>()
  const [data, setData] = useState<Workspace>()
  const [page,setPage] = useState<Page>(route)
  const [scope,setScope] = useState<Scope>({})
  const [modal, setModal] = useState<Modal | null>(null)
  const [error, setError] = useState('')
  const [toast, tell] = useState('')
  const [busy, working] = useState(false)
  const reportRequest = useRef(0)
  function open(next: Modal | null) {
    reportRequest.current += 1
    setError('')
    setModal(next)
  }
  useEffect(() => {
    Promise.all([request('workspace').then(r => r.json()),request('catalog').then(r => r.json())])
      .then(([ws,db]) => { setData(ws); setCatalog(db) }).catch(() => setError('로컬 API에 연결할 수 없습니다. 서버 실행 상태를 확인하세요.'))
    function back() {setPage(route()); setScope({}); open(null)}
    function hotkey(e: KeyboardEvent) {
      if (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (!document.querySelector('dialog')) open({kind:'search'})
      }
    }
    window.addEventListener('popstate',back)
    window.addEventListener('keydown',hotkey)
    return () => {window.removeEventListener('popstate',back); window.removeEventListener('keydown',hotkey)}
  }, [])
  useEffect(() => {
    const id = setTimeout(() => tell(''), 3000)
    return () => clearTimeout(id)
  },[toast])
  // Automatic refresh is restricted to the read-only discovery view. Don't advance
  // an optimistic revision while a reviewer has an import or edition dialog open.
  useEffect(() => {
    if (!catalog || location.pathname==='/plans' || !['home','impact'].includes(page) || modal || busy) return
    let active = true, pending = false
    async function refresh() {
      if (!active || pending || document.hidden || document.querySelector('dialog')) return
      pending = true
      try {
        const next: Catalog = await (await request('catalog')).json()
        if (active && next.revision > catalog!.revision && !document.querySelector('dialog')) {
          const count = next.editions.length - catalog!.editions.length
          setCatalog(next)
          tell(count > 0 ? '새 법령 판본 '+count+'건을 감지했습니다.' : '법령 기준이 갱신되었습니다.')
        }
      } catch {
        if (active) tell('법령 DB 연결을 확인하세요. 마지막 목록을 표시합니다.')
      } finally {pending = false}
    }
    void refresh()
    const timer = window.setInterval(refresh,5000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{active=false; clearInterval(timer); document.removeEventListener('visibilitychange',refresh)}
  },[page,catalog,modal,busy])
  if (!data || !catalog) return <div className="splash"><ShieldCheck size={40}/>{error || 'Kguard 불러오는 중…'}
    {error && <button className="btn" onClick={() => location.reload()}>다시 연결</button>}</div>

  const navigate: AppContext['navigate'] = (p, filter = {}) => {
    open(null)
    if (p !== page) window.history.pushState({}, '', '/#'+p)
    setPage(p)
    setScope(filter)
    window.scrollTo(0,0)
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    working(true)
    setError('')
    try { await fn() }
    catch (err) { setError(err instanceof Error && !(err instanceof TypeError) ? err.message : '서버와 통신할 수 없습니다.') }
    finally { working(false) }
  }
  const save: AppContext['save'] = (action, success, next) => run(async () => {
    const result = await request('action',{revision:data.revision,action})
    setData(await result.json())
    if (next !== undefined) open(next)
    if (next === null) tell(success)
  })
  const report: AppContext['report'] = service => run(async () => {
    const requestId = ++reportRequest.current
    try {
      const result = await request('report',{revision:data.revision,service})
      const html = await result.text()
      if (!result.headers.get('content-type')?.toLowerCase().startsWith('text/html') || !html.includes('<head>')) {
        throw new Error('보고서 형식을 확인할 수 없습니다.')
      }
      // The report contains only the server's validated projection. Keep its
      // styles in a sandboxed document and deny all network resources.
      const isolated = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">')
      if (reportRequest.current === requestId) open({kind:'report-view',html:isolated})
    } catch (err) {
      if (reportRequest.current === requestId) throw err
    }
  })
  const ingest: AppContext['ingest'] = records => run(async () => {
    const next: Catalog = await (await request('catalog',{type:'ingest',revision:catalog.revision,records})).json()
    const added = next.editions.length - catalog.editions.length
    setCatalog(next)
    navigate('catalog')
    tell(added ? `새 법령 판본 ${added}건을 등록했습니다.` : '기존 판본과 대조했습니다. 신규 판본은 없습니다.')
  })
  const attach: AppContext['attach'] = async ({record:{kind,serial}},pack) => {
    const response = await request('catalog',{type:'attach',revision:catalog.revision,kind,serial,pack})
    setCatalog(await response.json())
  }
  const publish: AppContext['publish'] = async ({record:{kind,serial}},due) => {
    const result = await request('catalog/publish',{revision:data.revision,catalog_revision:catalog.revision,kind,serial,due})
    const next: Workspace = await result.json()
    setData(next)
    const doc = next.policies.find(p => p.event.content_ref === `law:${kind}:${serial}`)!.event.document_id
    navigate('tasks',{document:doc})
    tell(`해당 판본의 과제 ${next.reviews.filter(r => r.document === doc).length}건을 반영했습니다.`)
  }
  return <Context.Provider value={{ data, catalog, ingest, attach, publish, busy, error, open, navigate, save, report }}>
    <Shell page={page} scope={scope}/>
    {modal && <Dialogs key={modal.kind==='report-view' ? modal.kind : JSON.stringify(modal)} modal={modal}/>}
    {error && !modal && <div role="alert" className="toast error">{error}<button onClick={() => setError('')} aria-label="닫기"><X size={18}/></button></div>}
    {toast && !modal && <div role="status" className="toast"><CircleCheck size={18}/>{toast}</div>}
  </Context.Provider>
}

createRoot(document.getElementById('root')!).render(<App/>)
