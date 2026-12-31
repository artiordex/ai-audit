import { useEffect, useRef, useState } from 'react'
import { Archive, History, Save, Trash2 } from 'lucide-react'
import { type useDesk } from './Profile'
import { BACKUP_MAX_BYTES, backupSummary, deskStorageKey, deserializeBackup, serializeBackup, validDesk, type Desk, type DeskScope } from './deskBackup'
import { Popup } from './ui'
import './desk-backup.css'

type ReadyPoint = {status:'ready';raw:string;savedAt:string;desk:Desk}
type Point = ReadyPoint | {status:'empty';raw:null} | {status:'invalid';raw:string} | {status:'unavailable';raw:undefined}
type Operation =
  | {kind:'save';raw:string|null;version:number}
  | {kind:'restore';raw:string;desk:Desk;version:number}
  | {kind:'delete';raw:string}
type Feedback = {message:string;error:boolean}

const changedMessage = '다른 곳에서 복원 지점이 변경되었습니다. 다시 확인해 주세요.'
const activeChangedMessage = '현재 작업 기록이 변경되었습니다. 다시 확인해 주세요.'
const unavailableMessage = '브라우저 저장소를 사용할 수 없습니다. 기존 기록은 유지됩니다.'

function readPoint(key:string, scope:DeskScope):Point {
  let raw:string|null
  try {raw = localStorage.getItem(key)}
  catch {return {status:'unavailable',raw:undefined}}
  if (raw === null) return {status:'empty',raw}
  try {
    if (raw.length > 2*BACKUP_MAX_BYTES+128) return {status:'invalid',raw}
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed.savedAt === 'string' && typeof parsed.backup === 'string' &&
      Object.keys(parsed).length === 2 && Number.isFinite(Date.parse(parsed.savedAt)) &&
      new Date(parsed.savedAt).toISOString() === parsed.savedAt) {
      const result = deserializeBackup(parsed.backup,scope)
      if (result.ok) return {status:'ready',raw,savedAt:parsed.savedAt,desk:result.desk}
    }
  } catch { /* A damaged restore point can be replaced or removed. */ }
  return {status:'invalid',raw}
}

function timeLabel(value:string) {
  return new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(new Date(value))
}

export function DeskBackup({store}:{store:ReturnType<typeof useDesk>}) {
  const key = deskStorageKey(store.scope)+'.restore-point'
  const [point,setPoint] = useState(()=>readPoint(key,store.scope))
  const [confirmation,setConfirmation] = useState<Operation>()
  const [feedback,setFeedback] = useState<Feedback>()
  const [actionError,setActionError] = useState('')
  const [busy,setBusy] = useState(false)
  const running = useRef(false)
  const latest = useRef(store)
  latest.current = store

  useEffect(()=>{
    const refresh = (event?:StorageEvent|PageTransitionEvent) => {
      if (!event || ('key' in event ? event.key === key || event.key === null : event.persisted)) setPoint(readPoint(key,store.scope))
    }
    refresh()
    window.addEventListener('storage',refresh)
    window.addEventListener('pageshow',refresh)
    return ()=>{
      window.removeEventListener('storage',refresh)
      window.removeEventListener('pageshow',refresh)
    }
  },[key,store.scope])

  function close() {
    if (running.current) return
    setConfirmation(undefined)
    setActionError('')
  }

  function confirm(operation:Operation) {
    setConfirmation(operation)
    setActionError('')
    setFeedback(undefined)
  }

  async function execute(operation:Operation) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setActionError('')
    setFeedback(undefined)
    function update():Feedback {
      // Check the actual stored value inside the lock rather than relying on
      // storage events, which may not have reached this tab yet.
      if (localStorage.getItem(key) !== operation.raw) return {message:changedMessage,error:true}
      const current = latest.current
      if ('version' in operation && current.version !== operation.version) return {message:activeChangedMessage,error:true}
      if (operation.kind === 'delete') {
        localStorage.removeItem(key)
        return {message:'복원 지점을 삭제했습니다.',error:false}
      }
      if (operation.kind === 'save') {
        if (!validDesk(current.desk,current.scope)) return {message:'작업 기록 형식을 확인해 주세요.',error:true}
        let backup:string
        try {backup = serializeBackup(current.desk,current.scope)}
        catch {return {message:'복원 지점의 저장 한도를 확인해 주세요.',error:true}}
        localStorage.setItem(key,JSON.stringify({savedAt:new Date().toISOString(),backup}))
        return {message:operation.raw === null?'복원 지점을 저장했습니다.':'복원 지점을 교체했습니다.',error:false}
      }
      const result = current.restore(operation.desk,operation.version)
      if (result === 'saved') return {message:'복원 지점의 기록을 복원했습니다.',error:false}
      if (result === 'conflict') return {message:activeChangedMessage,error:true}
      if (result === 'unavailable') return {message:unavailableMessage,error:true}
      return {message:'복원 지점의 기록 형식을 확인해 주세요.',error:true}
    }
    try {
      // Serialize mutations from other tabs where Web Locks is available.
      // The optimistic value check also protects stale tabs on older browsers.
      const result = navigator.locks
        ? await navigator.locks.request(key,{ifAvailable:true},lock=>lock?update():{message:changedMessage,error:true})
        : update()
      if (result.error && confirmation) setActionError(result.message)
      else {
        setConfirmation(undefined)
        setFeedback(result)
      }
    } catch {
      if (confirmation) setActionError(unavailableMessage)
      else setFeedback({message:unavailableMessage,error:true})
    } finally {
      setPoint(readPoint(key,store.scope))
      running.current = false
      setBusy(false)
    }
  }

  function save() {
    if (point.raw === undefined) {
      setFeedback({message:unavailableMessage,error:true})
      setPoint(readPoint(key,store.scope))
      return
    }
    const operation:Operation = {kind:'save',raw:point.raw,version:store.version}
    if (point.raw !== null) confirm(operation)
    else void execute(operation)
  }

  const before = backupSummary(store.desk)
  const after = confirmation?.kind === 'restore' && backupSummary(confirmation.desk)
  const pointChanged = !!confirmation && point.raw !== confirmation.raw
  const activeChanged = !!confirmation && 'version' in confirmation && store.version !== confirmation.version
  const changed = pointChanged || activeChanged
  const title = confirmation?.kind === 'save'?'복원 지점 변경':confirmation?.kind === 'delete'?'복원 지점 삭제':'작업 기록 복원'
  const confirmLabel = confirmation?.kind === 'save'?'복원 지점 교체':confirmation?.kind === 'delete'?'지점 삭제':'기록 복원'

  return <section className="desk-backup card" aria-label="작업 기록 복원 지점">
    <div className="desk-backup-intro">
      <span className="desk-backup-icon"><Archive size={19}/></span>
      <div><h3>복원 지점</h3><p>기업 설정과 관심 자료, 신청 준비 기록을 이 브라우저에 보관하세요.</p>
        <p className="desk-backup-point" role="status">{point.status === 'ready'
          ? <>최근 저장 <time dateTime={point.savedAt}>{timeLabel(point.savedAt)}</time></>
          : point.status === 'invalid'?'저장된 복원 지점 형식을 확인해 주세요.'
            : point.status === 'unavailable'?'브라우저 저장소를 확인해 주세요.':'저장된 복원 지점이 없습니다.'}</p>
      </div>
    </div>
    <div className="desk-backup-actions">
      <button type="button" className="btn" disabled={busy} onClick={save}><Save size={16}/>복원 지점 저장</button>
      <button type="button" className="btn" disabled={busy||point.status!=='ready'} onClick={()=>{
        if (point.status==='ready') confirm({kind:'restore',raw:point.raw,desk:point.desk,version:store.version})
      }}><History size={16}/>복원 지점 확인</button>
      <button type="button" className="btn" disabled={busy||typeof point.raw!=='string'} onClick={()=>{
        if (typeof point.raw==='string') confirm({kind:'delete',raw:point.raw})
      }}><Trash2 size={16}/>복원 지점 삭제</button>
    </div>
    {feedback&&<p className={'desk-backup-status'+(feedback.error?' error':'')} role={feedback.error?'alert':'status'}>{feedback.message}</p>}
    {confirmation&&<Popup title={title} onClose={close}>
      {confirmation.kind === 'restore'&&after&&<>
        <p>저장된 세 기업의 설정과 기록을 복원합니다. 현재 작업 기록 전체가 아래 기록으로 교체됩니다.</p>
        <table className="desk-backup-summary" aria-label="복원 전후 작업 기록 수">
          <thead><tr><th scope="col">항목</th><th scope="col">현재</th><th scope="col">복원 지점</th></tr></thead>
          <tbody>{([
            ['companies','기업 설정'],['saved','관심 자료'],['applications','신청 상태'],
            ['schedules','기록한 일정'],['steps','완료한 체크 항목'],
          ] as const).map(([key,label])=><tr key={key}>
            <th scope="row">{label}</th><td>{before[key]}건</td><td><b>{after[key]}건</b></td>
          </tr>)}</tbody>
        </table>
      </>}
      {confirmation.kind === 'save'&&<p>기존 복원 지점을 현재 작업 기록으로 교체할까요? 교체 후 이전 복원 지점은 삭제됩니다.</p>}
      {confirmation.kind === 'delete'&&<p>저장된 복원 지점을 삭제할까요? 현재 작업 기록은 유지됩니다.</p>}
      {(actionError||changed)&&<p role="alert" className="error">
        {actionError||(pointChanged?changedMessage:activeChangedMessage)}
      </p>}
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={close}>취소</button>
        <button type="button" className="btn primary" disabled={busy||changed} onClick={()=>void execute(confirmation)}>{confirmLabel}</button>
      </div>
    </Popup>}
  </section>
}
