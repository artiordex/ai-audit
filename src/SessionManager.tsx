import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Monitor } from 'lucide-react'
import { Popup } from './ui'
import type { AccountControls, SessionInfo } from './useAccount'
import { validPassword, type PasswordChangeResult } from './accountPassword'
import './session-manager.css'

const localTime=new Intl.DateTimeFormat('ko-KR',{
  timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',hourCycle:'h23',
})
type Step='closed'|'query'|'show'|'confirm'|'saving'|'failed'|'done'|'password'
const passwordMessages:Record<Exclude<PasswordChangeResult,'changed'>,string>={
  invalid:'현재 비밀번호와 새 비밀번호의 입력 형식을 확인하세요.',
  incorrect:'현재 비밀번호를 확인하세요.',
  limited:'변경 요청이 많습니다. 잠시 후 다시 시도하세요.',
  unconfirmed:'비밀번호 변경 결과를 확인하지 못했습니다. 로그인 상태를 다시 확인하세요.',
  pending:'저장하지 않은 변경을 먼저 저장한 뒤 다시 시도하세요.',
  expired:'로그인 세션이 만료되었습니다. 다시 로그인해 주세요.',
}

export function SessionManager({account}:{account:AccountControls}){
  const [step,setStep]=useState<Step>('closed')
  const [info,setInfo]=useState<SessionInfo>()
  const [count,setCount]=useState(0)
  const [changingPassword,setChangingPassword]=useState(false)
  const [passwordError,setPasswordError]=useState('')
  const request=useRef(0)
  const back=useRef<HTMLButtonElement>(null)
  const cancel=useRef<HTMLButtonElement>(null)
  const passwordPending=useRef(false)
  const passwordForm=useRef<HTMLFormElement>(null)
  const passwordInput=useRef<HTMLInputElement>(null)
  const passwordButton=useRef<HTMLButtonElement>(null)
  const passwordCancel=useRef<HTMLButtonElement>(null)
  const returnToPasswordButton=useRef(false)
  const pending=step==='saving'||changingPassword
  const passwordLocked=account.status!=='saved'||account.draftPending||account.reviewDraftPending
  useLayoutEffect(()=>{
    if(step==='confirm')cancel.current?.focus()
    if(step==='done'||step==='failed')back.current?.focus()
    if(step==='show'&&returnToPasswordButton.current){
      returnToPasswordButton.current=false
      if(passwordButton.current?.disabled)back.current?.focus()
      else passwordButton.current?.focus()
    }
  },[step])
  useLayoutEffect(()=>{
    if(step!=='password'||changingPassword)return
    if(passwordLocked){passwordForm.current?.reset();passwordCancel.current?.focus()}
    else passwordInput.current?.focus()
  },[step,passwordLocked,changingPassword])
  function close(){
    if(pending||passwordPending.current)return
    request.current++
    passwordForm.current?.reset()
    setPasswordError('')
    setStep('closed')
    setInfo(undefined)
  }
  async function show(){
    const id=++request.current
    setStep('query')
    const result=await account.sessionInfo()
    if(request.current!==id)return
    setInfo(result)
    setStep(result?'show':'failed')
  }
  async function terminate(){
    if(step!=='confirm'||!info?.otherSessions)return
    const id=++request.current
    setStep('saving')
    const closed=await account.closeOtherSessions()
    if(request.current!==id)return
    if(closed===undefined){setInfo(undefined);setStep('failed');return}
    setInfo({...info,otherSessions:0})
    setCount(closed)
    setStep('done')
  }
  function startPassword(){
    if(info?.canChangePassword!==true||passwordLocked||passwordPending.current)return
    setPasswordError('')
    setStep('password')
  }
  function cancelPassword(){
    if(passwordPending.current)return
    passwordForm.current?.reset()
    setPasswordError('')
    returnToPasswordButton.current=true
    setStep('show')
  }
  async function submitPassword(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(changingPassword||passwordPending.current||step!=='password'||info?.canChangePassword!==true)return
    const form=event.currentTarget
    if(passwordLocked){form.reset();return}
    const values=new FormData(form)
    const current=String(values.get('currentPassword')??'')
    const next=String(values.get('newPassword')??'')
    const confirmation=String(values.get('confirmPassword')??'')
    form.reset()
    let problem=''
    if(!validPassword(current)||!validPassword(next))problem='비밀번호는 각각 12~128자로 입력해 주세요.'
    else if(current===next)problem='현재 비밀번호와 다른 새 비밀번호를 입력해 주세요.'
    else if(next!==confirmation)problem='새 비밀번호와 확인 값이 일치해야 합니다.'
    if(problem){setPasswordError(problem);passwordInput.current?.focus();return}
    passwordPending.current=true
    setChangingPassword(true)
    setPasswordError('')
    const id=++request.current
    let result:PasswordChangeResult
    try {result=await account.changePassword(current,next)}
    catch {result='unconfirmed'}
    finally {form.reset();passwordPending.current=false}
    if(request.current!==id)return
    setChangingPassword(false)
    if(result==='changed'){
      setInfo(undefined)
      setStep('closed')
    }else setPasswordError(passwordMessages[result])
  }
  return <>
    <button type="button" className="btn" onClick={()=>void show()} aria-haspopup="dialog">
      <Monitor size={16} aria-hidden="true"/>로그인 관리
    </button>
    {step!=='closed'&&<Popup title={step==='password'?'비밀번호 변경':'로그인 관리'} onClose={close}>
      <div className="my-sessions">
        {step==='password'?<form ref={passwordForm} className="session-password-form" noValidate aria-busy={changingPassword}
          onSubmit={event=>void submitPassword(event)}>
          <p className="session-question">비밀번호를 변경하면 현재 기기를 포함한 모든 로그인이 종료됩니다. 계정에 저장한 기록과 기기에 저장한 초안은 유지됩니다. 다른 탭이나 기기의 미저장 변경은 사라질 수 있습니다.</p>
          <fieldset disabled={changingPassword||passwordLocked}>
            <label className="field">현재 비밀번호
              <input ref={passwordInput} type="password" name="currentPassword" autoComplete="current-password" required aria-describedby="session-password-help"/>
            </label>
            <label className="field">새 비밀번호
              <input type="password" name="newPassword" autoComplete="new-password" required aria-describedby="session-password-help"/>
            </label>
            <label className="field">새 비밀번호 확인
              <input type="password" name="confirmPassword" autoComplete="new-password" required aria-describedby="session-password-help"/>
            </label>
            <small id="session-password-help">현재 비밀번호와 다른 12~128자의 새 비밀번호를 사용하세요.</small>
          </fieldset>
          {changingPassword&&<p role="status">비밀번호 변경 요청을 처리하고 있습니다.</p>}
          {!changingPassword&&passwordLocked&&<p className="session-question" role="status">계정과 이 기기에 남은 변경 사항을 먼저 저장한 뒤 비밀번호를 변경해 주세요.</p>}
          {passwordError&&<p className="error" role="alert">{passwordError}</p>}
          <div className="session-buttons">
            <button ref={passwordCancel} className="btn" type="button" disabled={changingPassword} onClick={cancelPassword}>취소</button>
            <button className="btn primary" type="submit" disabled={changingPassword||passwordLocked}>변경하고 모두 로그아웃</button>
          </div>
        </form>:<>
        {step==='query'?<p role="status">로그인 상태를 확인하고 있습니다.</p>:
          step==='failed'?<p role="alert">로그인 상태를 확인하지 못했습니다. 연결을 확인한 뒤 다시 조회하세요.</p>:
          info&&<>
            <dl>
              <div><dt>현재 로그인 만료</dt><dd>{localTime.format(new Date(info.expiresAt*1000))} (한국 시간)</dd></div>
              <div><dt>이 계정의 다른 로그인</dt><dd>{info.otherSessions}건</dd></div>
            </dl>
            <p>같은 브라우저에서 연 여러 탭은 하나로 셉니다. 다른 로그인을 종료해도 현재 브라우저는 계속 사용할 수 있습니다.</p>
            {step==='confirm'&&<p className="session-question">다른 로그인을 모두 종료할까요? 다른 브라우저는 다시 로그인해야 합니다. 이미 열려 있는 화면과 기기에 저장한 초안은 원격으로 지워지지 않습니다.</p>}
            {step==='saving'&&<p role="status">다른 로그인을 종료하고 있습니다.</p>}
            {step==='done'&&<p role="status">{count?'다른 로그인 '+count+'건을 종료했습니다.':'종료할 다른 로그인이 없습니다.'}</p>}
            {step==='show'&&info.canChangePassword===true&&passwordLocked&&<p className="session-question" role="status">계정과 이 기기에 남은 변경 사항을 먼저 저장한 뒤 비밀번호를 변경해 주세요.</p>}
          </>}
        <div className="session-buttons">
          {step==='confirm'?<>
            <button className="btn" ref={cancel} onClick={()=>setStep('show')}>취소</button>
            <button className="btn primary" onClick={()=>void terminate()}>모두 종료하기</button>
          </>:<>
            <button className="btn" ref={back} disabled={pending} onClick={close} data-focus>확인</button>
            {step!=='query'&&!pending&&<button className="btn" onClick={()=>void show()}>다시 조회</button>}
            {step==='show'&&!!info?.otherSessions&&<button className="btn primary" onClick={()=>setStep('confirm')}>다른 로그인 종료</button>}
            {step==='show'&&info?.canChangePassword===true&&<button ref={passwordButton} className="btn" type="button" disabled={passwordLocked} onClick={startPassword}>비밀번호 변경</button>}
          </>}
        </div>
        </>}
      </div>
    </Popup>}
  </>
}
