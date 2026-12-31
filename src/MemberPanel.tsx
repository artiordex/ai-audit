import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, UserRound } from 'lucide-react'
import { companies, type Company } from './company'
import { webPath } from './library'
import type { AccountControls } from './useAccount'
import { validPassword } from './accountPassword'
import { Popup } from './ui'
import { SocialLogin } from './SocialLogin'
import { changeGroups, type ChangeSummary } from './memberChanges'
import { openImpactReviewDraftPage } from './impactReviewDraftNavigation'
import './member.css'

type Dialog = 'login' | 'register' | 'reload' | 'import' | 'logout' | 'compare'

const stateLabels: Record<AccountControls['status'], string> = {
  guest: '브라우저에 기록 중',
  loading: '계정 확인 중',
  saving: '서버에 기록 저장 중',
  saved: '서버 저장 완료',
  conflict: '다른 곳에서 기록이 변경되었습니다',
  error: '서버 연결 또는 저장을 확인해 주세요',
  expired: '로그인 세션이 만료되었습니다',
}
const dialogTitles: Record<Dialog, string> = {
  login: '로그인',
  register: '회원가입',
  reload: '최신 기록 불러오기',
  import: '비회원 기록 복사',
  logout: '로그아웃',
  compare: '변경 비교',
}

function ChangePreview({summary}:{summary:ChangeSummary}){
  const descriptions={
    merge:'서로 다른 항목을 바꿨습니다. 합쳐 저장하면 양쪽의 변경을 모두 반영합니다.',
    'already-saved':'이 화면의 변경은 이미 서버에 반영됐습니다. 최신 기록을 확인하세요.',
    overlap:'같은 항목을 서로 다르게 바꿨습니다. 신청 단계와 준비 목록은 판본별로 한 묶음입니다. 이 화면에서 변경을 확인한 뒤 최신 기록을 불러오세요.',
    limit:'합치면 저장 한도를 넘습니다. 이 화면의 변경을 확인한 뒤 최신 기록을 불러오세요.',
    profile:'맞춤 설정과 관련 업무 기록이 각각 변경됐습니다. 최신 설정에서 신청 조건과 검토 대상을 다시 확인하세요.',
  }
  return <div className="member-comparison">
    <p>마지막으로 저장을 확인한 뒤 바뀐 항목 수입니다.</p>
    <table aria-label="두 곳의 변경 항목 수">
      <thead><tr><th scope="col">항목</th><th scope="col">이 화면</th><th scope="col">서버</th><th scope="col">충돌</th></tr></thead>
      <tbody>{summary.groups.map(row=><tr key={row.group}>
        <th scope="row">{changeGroups[row.group]}</th><td>{row.local}</td><td>{row.remote}</td>
        <td className={row.overlap?'error':''}>{row.overlap}</td>
      </tr>)}</tbody>
    </table>
    <p role="status">{descriptions[summary.outcome]}</p>
  </div>
}

export function MemberPanel({ account, placement = 'panel', onRegistered }: {
  account:AccountControls; placement?:'header'|'panel'; onRegistered?:()=>void
}) {
  const [dialog, setDialog] = useState<Dialog>()
  const [dialogWorkspace, setDialogWorkspace] = useState<string>()
  const [company, setCompany] = useState<Company>('early')
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(false)
  const [invalidPassword,setInvalidPassword]=useState(false)
  const [comparison,setComparison]=useState<ChangeSummary>()
  const pending = useRef(false)
  const panel = useRef<HTMLElement>(null)
  const member = account.status === 'expired' ? null : account.member
  const locked = working || account.status === 'loading' || account.status === 'saving'
  const hasUnsavedWork = account.status === 'conflict' || account.status === 'error'
  const isAuth = dialog === 'register' || dialog === 'login'
  const changedWorkspace = !!dialog && !isAuth && dialogWorkspace !== member?.workspaceId
  const importAlreadyUsed = dialog === 'import' && !!member && member.revision !== 0

  useLayoutEffect(() => {
    // Session restoration mounts the account section after the initial fragment navigation.
    if (location.hash === '#account') panel.current?.focus()
  }, [])

  function show(next: Dialog) {
    setFailed(false)
    setInvalidPassword(false)
    setComparison(undefined)
    setDialog(next)
    setDialogWorkspace(member?.workspaceId)
  }

  function compare() {
    show('compare')
    void perform(async()=>{
      const result=await account.inspectChanges()
      setComparison(result)
      return !!result
    })
  }

  function close() {
    if (pending.current||working) return
    setFailed(false)
    setDialog(undefined)
  }

  async function perform(operation: () => Promise<boolean | void>, closeOnSuccess = false) {
    if (pending.current) return
    pending.current = true
    setWorking(true)
    setFailed(false)
    try {
      const result = await operation()
      if (result === false) setFailed(true)
      else if (closeOnSuccess) setDialog(undefined)
    } catch {
      setFailed(true)
    } finally {
      pending.current = false
      setWorking(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked || !isAuth) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const username = String(fields.get('username') ?? '')
    const password = String(fields.get('password') ?? '')
    const passwordField = form.elements.namedItem('password')
    if (passwordField instanceof HTMLInputElement) passwordField.value = ''
    if(!validPassword(password)){
      setInvalidPassword(true)
      setFailed(false)
      if(passwordField instanceof HTMLInputElement)passwordField.focus()
      return
    }
    setInvalidPassword(false)
    void perform(
      async () => {
        if (dialog === 'login') return account.login(username, password)
        const registered = await account.register(username, password, company)
        if (registered) onRegistered?.()
        return registered
      },
      true,
    )
  }

  function reload() {
    if (hasUnsavedWork) show('reload')
    else void perform(account.reload)
  }

  function logout() {
    if (hasUnsavedWork||account.draftPending||account.reviewDraftPending) show('logout')
    else void perform(account.logout)
  }

  const feedback = (isAuth ? account.authError : account.message) || (failed ? '요청을 완료하지 못했습니다. 다시 시도해 주세요.' : '')
  const syncLabel = account.status === 'saved' ? '내 기록 동기화됨' :
    account.status === 'saving' ? '내 기록 저장 중' : account.status === 'loading' ? '계정 확인 중' : '기록 확인 필요'

  const controls = placement === 'header' ? <div className="member-nav" role="group" aria-label="회원 메뉴">
    {member ? <>
      <a href={webPath('/mypage')+(account.reviewDraftPending?'#impact-reviews':'')} aria-label="마이페이지"
        aria-description={account.reviewDraftPending?'미저장 검토 편집안으로 돌아가기':undefined}
        className={'member-account'+(account.reviewDraftPending?' member-account-draft':'')}
        onClick={event=>{if(account.reviewDraftPending)openImpactReviewDraftPage(event,account)}}>
        <UserRound size={18} aria-hidden="true"/>
        <span>마이페이지</span>
        <small role="status">{syncLabel}</small>
        {account.reviewDraftPending&&<strong className="member-review-draft" aria-hidden="true">검토 편집안 미저장</strong>}
      </a>
      <button type="button" disabled={locked} onClick={logout}>로그아웃</button>
    </> : <>
      <button type="button" aria-haspopup="dialog" disabled={locked} onClick={()=>show('login')}>로그인</button>
      <button type="button" aria-haspopup="dialog" className="member-signup" disabled={locked} onClick={()=>show('register')}>회원가입</button>
    </>}
  </div> : <section ref={panel} tabIndex={-1} id="account" className="member-panel card" aria-label="계정 및 기록 동기화">
    <div className="member-intro">
      <span className="member-icon"><UserRound size={21} aria-hidden="true"/></span>
      <div className="member-details">
        <h3>{member ? member.username : '회원 계정'}</h3>
        {member && <p>{companies[member.company]} · 계정에 저장한 기록</p>}
        <p className={'member-state ' + account.status} role="status">{stateLabels[account.status]}</p>
      </div>
    </div>
    <div className="member-actions">
      {member ? <>
        {!hasUnsavedWork && member.revision === 0 && account.guestProfile &&
          <button type="button" className="btn small" disabled={locked} onClick={()=>show('import')}>비회원 기록 복사</button>}
        {account.status === 'error' &&
          <button type="button" className="btn small primary" disabled={locked} onClick={()=>void perform(account.retry)}>저장 다시 시도</button>}
        {account.status==='conflict'&&<button type="button" className="btn small primary" disabled={locked} onClick={compare}>변경 비교</button>}
        <button type="button" className="btn small" disabled={locked} onClick={reload}>최신 기록 불러오기</button>
      </> : account.status === 'error' ?
        <button type="button" className="btn small" disabled={locked} onClick={()=>void perform(account.reload)}>계정 확인 다시 시도</button>
        : account.status==='expired'&&<button type="button" className="btn small" onClick={account.continueAsGuest}>비회원으로 계속</button>}
    </div>
    {!dialog && feedback && <p className={'member-feedback'+(hasUnsavedWork||failed ? ' error' : '')} role={hasUnsavedWork||failed ? 'alert' : 'status'}>{feedback}</p>}
  </section>

  return <>
    {controls}
    {dialog && <Popup title={dialogTitles[dialog]} onClose={close}>
      {isAuth ? <form className="member-form" onSubmit={submit} aria-busy={working}>
        <p className="member-form-note">현재는 시험 운영 중입니다. 실제 계정 정보 대신 합성 계정과 시험용 비밀번호를 사용해 주세요.</p>
        <div className="field">
          <label htmlFor="member-username">아이디</label>
          <input id="member-username" name="username" type="text" autoComplete="username" required minLength={4} maxLength={24}
            pattern="[a-z][a-z0-9_]{3,23}" autoCapitalize="none" spellCheck={false} disabled={working}
            placeholder="예) sample_team" aria-describedby="member-username-help" data-focus/>
          <small id="member-username-help">영문 소문자로 시작하는 소문자, 숫자, 밑줄 4~24자</small>
        </div>
        <div className="field">
          <label htmlFor="member-password">비밀번호</label>
          <input id="member-password" name="password" type="password" autoComplete={dialog === 'register' ? 'new-password' : 'current-password'}
            required disabled={working} onChange={()=>setInvalidPassword(false)} aria-invalid={invalidPassword||undefined}
            aria-describedby={invalidPassword?'member-password-error':'member-password-help'}/>
          <small id="member-password-help">12~128자</small>
          {invalidPassword&&<p id="member-password-error" role="alert" className="error">비밀번호를 12~128자로 입력해 주세요.</p>}
        </div>
        {dialog === 'register' && <div className="field">
          <label htmlFor="member-company">가상 기업</label>
          <div className="select">
            <select id="member-company" value={company} onChange={event=>setCompany(event.target.value as Company)}
              disabled={working} aria-describedby="member-company-help">
              {(Object.keys(companies) as Company[]).map(key=><option key={key} value={key}>{companies[key]}</option>)}
            </select><ChevronDown size={15} aria-hidden="true"/>
          </div>
          <small id="member-company-help">시험용 예시를 선택하세요. 가입 후 개인 또는 기업에 맞게 추천 조건을 설정할 수 있습니다. 기록은 계정별로 분리됩니다.</small>
        </div>}
        {working && <p role="status" className="muted">요청 처리 중입니다.</p>}
        {!working && failed && <p role="alert" className="error">{feedback}</p>}
        <div className="actions member-dialog-actions">
          <button type="button" className="btn" disabled={working} onClick={close}>취소</button>
          <button type="submit" className="btn primary" disabled={locked}>{dialog === 'register' ? '가입하기' : '로그인'}</button>
        </div>
        <SocialLogin register={dialog==='register'} company={company} locked={locked} busy={setWorking}/>
      </form> : <>
        {dialog==='compare'&&comparison&&!failed&&!changedWorkspace&&<ChangePreview summary={comparison}/>}
        {dialog === 'reload' && <p>서버의 최신 기록을 불러옵니다. 현재 화면에서 서버에 저장되지 않은 변경 사항은 사라질 수 있습니다.</p>}
        {dialog === 'import' && <p>현재 브라우저의 {member && companies[member.company]} 비회원 설정과 신청 기록을 회원 계정으로 한 번 복사합니다. 기존 비회원 기록도 브라우저에 남습니다.</p>}
        {dialog === 'logout' && <>
          {account.draftPending&&<p>이 기기에 저장되지 않은 사업계획서 변경이 있습니다. 로그아웃하면 저장되지 않은 내용을 잃을 수 있습니다.</p>}
          {account.reviewDraftPending&&<p>저장하지 않은 정책·법령 검토 변경이 있습니다. 로그아웃하면 이 편집 내용이 사라집니다.</p>}
          {hasUnsavedWork&&<p>계정에 저장되지 않은 기록이 있습니다. 로그아웃하면 현재 변경 사항을 잃을 수 있습니다.</p>}
          <p>로그아웃하시겠어요?</p>
        </>}
        {working && <p role="status" className="muted">요청 처리 중입니다.</p>}
        {!working && (failed || changedWorkspace || importAlreadyUsed) && <p role="alert" className="error">
          {changedWorkspace ? '계정이 변경되었습니다. 창을 닫고 다시 확인해 주세요.' :
            importAlreadyUsed ? '이미 회원 기록을 저장했습니다. 기존 회원 기록을 확인해 주세요.' : feedback}
        </p>}
        <div className="actions member-dialog-actions">
          <button type="button" className="btn" disabled={working} onClick={close} data-focus>취소</button>
          {dialog==='compare'?failed?<button type="button" className="btn primary" disabled={locked||changedWorkspace} onClick={compare}>다시 비교</button>:
            comparison&&['merge','already-saved'].includes(comparison.outcome)&&<button type="button" className="btn primary"
              disabled={locked||changedWorkspace} onClick={()=>void perform(()=>account.mergeChanges(comparison),true)}>
              {comparison.outcome==='merge'?'변경 합쳐 저장':'최신 기록 확인'}
            </button>:<button type="button" className="btn primary" disabled={locked || !member || changedWorkspace || importAlreadyUsed}
            onClick={()=>void perform(
              dialog === 'reload' ? account.reload : dialog === 'import' ? account.importGuest : account.logout,
              true,
            )}>
            {dialog === 'reload' ? '불러오기' : dialog === 'import' ? '복사하기' : '로그아웃'}
          </button>}
        </div>
      </>}
    </Popup>}
  </>
}
