import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { companies, presets, type Company, type Profile } from './company'
import type { Desk } from './deskBackup'
import { extractRecord, memberDesk, prepareMemberEdit, type MemberRecord } from './memberRecord'
import { accountsEnabled, memberHint, retireMemberHint } from './memberHint'
import { observeCatalog } from './catalogUpdate'
import { validPassword, type PasswordChangeResult } from './accountPassword'
import { changeReceipts, validReceipts } from './alerts'
import { compareMemberChanges, resolveUnconfirmedWrite, sameMemberRecord, type ChangeSummary } from './memberChanges'
import { clearImpactReviewDrafts, hasImpactReviewDrafts, reconcileImpactReviewDrafts,
  setImpactReviewDraftOwner, subscribeImpactReviewDrafts } from './impactReviewDrafts'

type Member={username:string;company:Company;workspaceId:string;revision:number;sessionMarker:string}
export type SessionInfo={otherSessions:number;expiresAt:number;canChangePassword:boolean}
type Status='guest'|'loading'|'saving'|'saved'|'conflict'|'error'|'expired'
export type AccountControls={
  member:Member|null
  status:Status
  message:string
  notice?:string
  authError?:string
  login:(username:string,password:string)=>Promise<boolean>
  register:(username:string,password:string,company:Company)=>Promise<boolean>
  logout:()=>Promise<boolean>
  sessionInfo:()=>Promise<SessionInfo|undefined>
  closeOtherSessions:()=>Promise<number|undefined>
  changePassword:(currentPassword:string,newPassword:string)=>Promise<PasswordChangeResult>
  continueAsGuest:()=>void
  inspectChanges:()=>Promise<ChangeSummary|undefined>
  mergeChanges:(summary:ChangeSummary)=>Promise<boolean>
  reload:()=>Promise<void>
  retry:()=>Promise<void>
  guestProfile?:Profile
  importGuest:(profile?:Profile)=>Promise<boolean>
  readAlerts:string[]
  markAlerts:(keys:string[],read:boolean)=>Promise<boolean>
  draftPending:boolean
  reviewDraftPending:boolean
  setDraftPending:(pending:boolean)=>void
}
type State=Pick<AccountControls,'member'|'status'|'message'|'notice'|'authError'|'readAlerts'>&{desk:Desk|null;editMessage?:string}
const guest:State={member:null,desk:null,status:'guest',message:'',readAlerts:[]}
const expired:State={...guest,status:'expired',message:'회원 기록을 닫았습니다. 다시 로그인하거나 비회원으로 계속해 주세요. 저장 중이던 변경은 다시 확인하세요.'}
const signedIn=()=>Boolean(memberHint())
class AccountError extends Error {
  status:number
  constructor(status:number){super('계정 요청 실패');this.status=status}
}
type AccessPath='check'|'sessions'|'sessions/close-others'
async function send(path:'session'|'login'|'register'|'logout'|'password'|'desk'|AccessPath,body?:unknown):Promise<unknown>{
  const response=await fetch('/member/'+path,{
    method:path==='session'||path==='check'||path==='sessions'?'GET':path==='desk'?'PUT':'POST',
    credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'origin',
    headers:{'X-Kguard-Request':'1',...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15_000),
  })
  if(!response.ok)throw new AccountError(response.status)
  if(path==='session'||path==='check'||path==='desk')observeCatalog(response.headers.get('X-Kguard-Catalog'))
  if(path==='password'&&response.status!==204)throw new AccountError(0)
  return response.status===204?null:response.json()
}
function received(value:unknown,sessionMarker:string){
  if(!value||typeof value!=='object'||!sessionMarker)throw new Error()
  const {username,company,workspaceId,revision,record}=value as Member & {record:MemberRecord|null}
  if(typeof username!=='string'||!/^[a-z][a-z0-9_]{3,23}$/.test(username)||
     typeof workspaceId!=='string'||!/^[0-9a-f]{32}$/.test(workspaceId)||
     typeof company!=='string'||!Object.hasOwn(companies,company)||
     !Number.isSafeInteger(revision)||revision<0||(record===null)!==(revision===0))throw new Error()
  return {member:{username,company,workspaceId,revision,sessionMarker},desk:memberDesk(record,company),readAlerts:record?.readAlerts??[]}
}
function statusCode(error:unknown){return error instanceof AccountError?error.status:0}
function errorLabel(code:number){
  if(code===429)return '요청이 많습니다. 잠시 후 다시 시도하세요.'
  if(code===409)return '이미 사용 중인 아이디입니다.'
  if(code===401)return '아이디와 비밀번호를 확인하세요.'
  if(code===428)return '로그인 확인에 필요한 쿠키를 사용할 수 없습니다. 이 사이트의 쿠키 설정을 확인하세요.'
  if([400,413,422].includes(code))return '입력한 값과 기록 형식을 확인하세요.'
  return '서버와 연결하지 못했습니다. 잠시 후 다시 시도하세요.'
}

export function useAccount(guestDesk:Desk){
  const [state,set]=useState<State>(()=>accountsEnabled&&signedIn()?{...guest,status:'loading'}:guest)
  const [draftPending,setDraftPending]=useState(false)
  const reviewDraftPending=useSyncExternalStore(subscribeImpactReviewDrafts,hasImpactReviewDrafts)
  const current=useRef(state)
  const epoch=useRef(0)
  const dirty=useRef(false)
  const saving=useRef<Promise<boolean>|null>(null)
  const channel=useRef<BroadcastChannel|null>(null)
  const observed=useRef(memberHint())
  const changingIdentity=useRef(false)
  const verifiedAt=useRef(0)
  const checkingAccess=useRef(false)
  const probeInterval=useRef(0)
  const acknowledged=useRef<MemberRecord|undefined>(undefined)
  const unconfirmed=useRef<MemberRecord|undefined>(undefined)
  const proposal=useRef<{summary:ChangeSummary;merged?:MemberRecord;remote:ReturnType<typeof received>}|undefined>(undefined)
  function publish(next:State){
    current.current=next
    // change() publishes the optimistic record before starting the write.
    // Only an acknowledged snapshot can finish a submitted review.
    if(!dirty.current&&next.member&&next.desk&&next.status==='saved')
      reconcileImpactReviewDrafts(next.desk.impactReviews??{},'saved')
    set(next)
  }
  function noteAccess(){
    verifiedAt.current=Date.now()
    // Spread checks for tabs opened together. No account record is transferred.
    probeInterval.current=120_000+Math.floor(Math.random()*30_000)
  }
  function reset(next:State){
    epoch.current++
    proposal.current=undefined
    unconfirmed.current=undefined
    acknowledged.current=next.member&&next.desk?extractRecord(next.desk,next.member.company,next.readAlerts):undefined
    if(next.member?.sessionMarker!==current.current.member?.sessionMarker)setDraftPending(false)
    setImpactReviewDraftOwner(next.member&&{
      sessionMarker:next.member.sessionMarker,workspaceId:next.member.workspaceId,company:next.member.company,
    })
    if(next.member)noteAccess()
    dirty.current=false
    saving.current=null
    publish(next)
  }
  function expire(marker:string){
    if(memberHint()!==marker){syncSession();return}
    retireMemberHint(marker)
    observed.current=memberHint()
    reset(expired)
  }
  // The hint is for invalidation only. A changed hint must be accompanied by
  // a fresh authenticated server snapshot before any member data is rendered.
  function syncSession(force=false,announced=false){
    if(changingIdentity.current)return
    const marker=memberHint()
    if(marker===observed.current&&(!force||dirty.current))return
    const previous=observed.current
    observed.current=marker
    const wasDirty=dirty.current||hasImpactReviewDrafts()
    if(!marker){
      if(previous&&!announced)reset(expired)
      else reset({...guest,message:wasDirty?'다른 탭에서 로그아웃했습니다. 저장 중이던 변경을 확인하세요.':''})
      return
    }
    reset({...guest,status:'loading'})
    void reload()
  }
  function matches(member:Member){
    if(member.sessionMarker===memberHint())return true
    syncSession()
    return false
  }
  async function access(path:AccessPath){
    const member=current.current.member
    const id=epoch.current
    if(!member||changingIdentity.current||!matches(member))return
    if(path!=='check'&&(member.sessionMarker!==state.member?.sessionMarker||member.workspaceId!==state.member.workspaceId))return
    const stillCurrent=()=>id===epoch.current&&matches(member)
    try {
      const result=await send(path,path==='sessions/close-others'?{workspaceId:member.workspaceId}:undefined)
      if(!stillCurrent())return
      noteAccess()
      return result
    } catch(error) {
      // A network failure is not proof that a person signed out. Keep
      // unsaved edits intact and let the next explicit check recover.
      if(stillCurrent()&&[401,403].includes(statusCode(error)))expire(member.sessionMarker)
    }
  }
  async function sessionInfo():Promise<SessionInfo|undefined>{
    const info=await access('sessions') as SessionInfo|undefined
    if(info&&Number.isSafeInteger(info.otherSessions)&&info.otherSessions>=0&&
       Number.isSafeInteger(info.expiresAt)&&info.expiresAt>0&&info.expiresAt<=8640000000000)
      return {...info,canChangePassword:info.canChangePassword===true}
  }
  async function closeOtherSessions():Promise<number|undefined>{
    const result=await access('sessions/close-others') as {closedSessions:number}|undefined
    if(result&&Number.isSafeInteger(result.closedSessions)&&result.closedSessions>=0)return result.closedSessions
  }
  async function changePassword(currentPassword:string,newPassword:string):Promise<PasswordChangeResult>{
    const previous=current.current
    const member=previous.member
    if(!member||member.sessionMarker!==state.member?.sessionMarker||
      member.workspaceId!==state.member.workspaceId||!matches(member))return 'expired'
    if(changingIdentity.current||previous.status!=='saved'||dirty.current||saving.current||
      draftPending||hasImpactReviewDrafts())return 'pending'
    if(currentPassword===newPassword||!validPassword(currentPassword)||!validPassword(newPassword))return 'invalid'
    const id=++epoch.current
    changingIdentity.current=true
    publish({...previous,status:'loading'})
    let code=0
    let ended=false
    try{
      const reply=await send('password',{workspaceId:member.workspaceId,currentPassword,newPassword})
      if(reply===null)code=204
    }catch(error){
      code=statusCode(error)
      // A lost reply is ambiguous. Probe the session once, never repeat a
      // credential update automatically or hold the inputs for later replay.
      if((!code||code>=500)&&memberHint()===member.sessionMarker){
        try{await send('check')}catch(check){ended=[401,403].includes(statusCode(check))}
      }
    }finally{changingIdentity.current=false}
    if(id!==epoch.current)return 'expired'
    const marker=memberHint()
    if(marker&&marker!==member.sessionMarker){syncSession();return 'expired'}
    if(code===204||ended||!marker){
      retireMemberHint(member.sessionMarker)
      observed.current=''
      reset({...guest,notice:code===204?'비밀번호를 변경하고 모든 로그인을 종료했습니다. 새 비밀번호로 로그인하세요.':
        '로그인이 종료되었습니다. 변경 결과를 확인할 수 없어 다시 로그인해야 합니다.'})
      channel.current?.postMessage('identity')
      return code===204?'changed':'unconfirmed'
    }
    if(code===401||code===403){expire(member.sessionMarker);return 'expired'}
    publish(previous)
    return code===422?'incorrect':code===429?'limited':code===400||code===409?'invalid':'unconfirmed'
  }
  async function reload(){
    const marker=memberHint()
    if(!marker||marker!==observed.current){syncSession();return}
    const id=++epoch.current
    const previous=current.current
    publish({...previous,status:'loading',message:''})
    try{
      const next=received(await send('session'),marker)
      if(epoch.current===id&&matches(next.member))reset({...next,status:'saved',message:''})
    }catch(error){
      if(epoch.current!==id)return
      if(memberHint()!==marker)syncSession()
      else if(statusCode(error)===401)expire(marker)
      else publish({...previous,status:'error',message:errorLabel(statusCode(error))})
    }
  }
  async function authenticate(username:string,password:string,company?:Company){
    if(current.current.member||current.current.status==='loading')return false
    if(memberHint()!==observed.current){syncSession();return false}
    const previous=current.current
    const id=++epoch.current
    changingIdentity.current=true
    publish({...guest,status:'loading'})
    try{
      const result=await send(company?'register':'login',{username,password,company})
      if(epoch.current!==id)return false
      const marker=memberHint()
      if(!marker)throw new AccountError(428)
      const issued=received(result,marker)
      // Another tab can finish authenticating between the response and the
      // cookie read. Confirm which workspace the browser now actually owns.
      const next=received(await send('session'),marker)
      if(epoch.current!==id)return false
      if(memberHint()!==marker||next.member.workspaceId!==issued.member.workspaceId)throw new AccountError(428)
      observed.current=marker
      reset({...next,status:'saved',message:''})
      channel.current?.postMessage('identity')
      return true
    }catch(error){
      if(epoch.current===id)publish({...previous,authError:errorLabel(statusCode(error))})
      return false
    }finally{
      changingIdentity.current=false
      if(epoch.current===id)syncSession()
    }
  }
  async function logout(){
    const previous=current.current
    if(!previous.member||saving.current||changingIdentity.current||!matches(previous.member))return false
    const id=++epoch.current
    changingIdentity.current=true
    publish({...previous,status:'loading'})
    try{
      await send('logout',{workspaceId:previous.member.workspaceId})
    }catch(error){
      if(epoch.current!==id)return false
      if(memberHint()!==previous.member.sessionMarker){changingIdentity.current=false;syncSession();return false}
      if(![401,403].includes(statusCode(error))){
        publish({...previous,message:'로그아웃에 실패했습니다. 연결을 확인하고 다시 시도하세요.'})
        return false
      }
      retireMemberHint(previous.member.sessionMarker)
    }finally{
      changingIdentity.current=false
    }
    if(epoch.current!==id)return false
    if(memberHint()&&memberHint()!==previous.member.sessionMarker){syncSession();return false}
    observed.current=''
    reset(guest)
    channel.current?.postMessage('identity')
    return true
  }
  // Serialize writes. A second edit made while a write is in flight is applied
  // with the acknowledged revision; it never overwrites a different tab silently.
  function flush():Promise<boolean>{
    if(saving.current)return saving.current
    const id=epoch.current
    async function drain(){
      while(dirty.current&&epoch.current===id){
        const {member,desk,readAlerts}=current.current
        if(!member||!desk||!matches(member))return false
        publish({...current.current,status:'saving',message:''})
        let sent=false
        try{
          const record=extractRecord(desk,member.company,readAlerts)
          // Only reached on an explicit retry after a missing acknowledgement.
          // Do not replay a committed edit or carry it over to a new session.
          if(unconfirmed.current){
            const remote=received(await send('session'),member.sessionMarker)
            if(epoch.current!==id||!matches(member))return false
            if(!acknowledged.current||remote.member.workspaceId!==member.workspaceId||
              remote.member.company!==member.company||remote.member.username!==member.username)throw new Error()
            const saved=extractRecord(remote.desk,member.company,remote.readAlerts)
            const action=resolveUnconfirmedWrite(member.revision,remote.member.revision,
              acknowledged.current,unconfirmed.current,record,saved)
            if(action==='invalid')throw new Error()
            if(action==='compare')throw new AccountError(409)
            noteAccess()
            unconfirmed.current=undefined
            if(action!=='retry'){
              acknowledged.current=saved
              dirty.current=action==='continue'||current.current.desk!==desk
              publish({...current.current,member:remote.member,status:dirty.current?'saving':'saved'})
              continue
            }
          }
          unconfirmed.current=record
          sent=true
          const result=received(await send('desk',{workspaceId:member.workspaceId,revision:member.revision,record}),member.sessionMarker)
          if(epoch.current!==id||!matches(member))return false
          if(result.member.workspaceId!==member.workspaceId||result.member.company!==member.company||
            result.member.username!==member.username||result.member.revision!==member.revision+1||
            !sameMemberRecord(record,extractRecord(result.desk,member.company,result.readAlerts)))throw new Error()
          unconfirmed.current=undefined
          acknowledged.current=record
          noteAccess()
          dirty.current=current.current.desk!==desk
          publish({...current.current,member:result.member,status:dirty.current?'saving':'saved'})
        }catch(error){
          if(epoch.current!==id||!matches(member))return false
          const code=statusCode(error)
          if(code===401||code===403)expire(member.sessionMarker)
          else if(code===409){
            unconfirmed.current=undefined
            publish({...current.current,status:'conflict',message:'다른 곳에서 먼저 저장했습니다. 최신 기록을 불러와 변경 내용을 확인하세요.'})
          }else{
            if(sent&&[400,413,422,429].includes(code))unconfirmed.current=undefined
            publish({...current.current,status:'error',message:unconfirmed.current?
              '저장 결과를 확인하지 못했습니다. 연결을 확인한 뒤 저장 다시 시도를 누르면 서버 기록을 먼저 확인합니다.':
              '변경이 서버에 저장되지 않았습니다. '+errorLabel(code)})
          }
          return false
        }
      }
      return true
    }
    saving.current=drain().finally(()=>{if(epoch.current===id)saving.current=null})
    return saving.current
  }

  // Compare on request. A preview is bound to this tab's acknowledged
  // snapshot, session and the exact revision that will be used for the CAS.
  async function inspectChanges():Promise<ChangeSummary|undefined>{
    const {member,desk,readAlerts,status}=current.current
    const base=acknowledged.current
    if(status!=='conflict'||!member||!desk||!base||!matches(member))return
    const id=epoch.current
    proposal.current=undefined
    try{
      const remote=received(await send('session'),member.sessionMarker)
      if(id!==epoch.current||!matches(member))return
      if(remote.member.workspaceId!==member.workspaceId||remote.member.company!==member.company||
        remote.member.revision<=member.revision)throw new Error()
      const local=extractRecord(desk,member.company,readAlerts)
      const server=extractRecord(remote.desk,member.company,remote.readAlerts)
      const comparison=compareMemberChanges(member.company,base,local,server,remote.member.revision)
      proposal.current={...comparison,remote}
      return comparison.summary
    }catch(error){
      if(id!==epoch.current||!matches(member))return
      if([401,403].includes(statusCode(error)))expire(member.sessionMarker)
      else publish({...current.current,message:'두 기록을 비교하지 못했습니다. 연결을 확인하고 다시 시도하세요.'})
    }
  }
  async function mergeChanges(summary:ChangeSummary){
    const plan=proposal.current
    const previous=current.current
    const member=previous.member
    if(!plan||plan.summary!==summary||previous.status!=='conflict'||!member||!matches(member)||
      member.sessionMarker!==plan.remote.member.sessionMarker||member.workspaceId!==plan.remote.member.workspaceId)return false
    if(summary.outcome==='already-saved'){
      await reload()
      return current.current.status==='saved'
    }
    if(summary.outcome!=='merge'||!plan.merged)return false
    const id=++epoch.current
    const revision=plan.remote.member.revision
    proposal.current=undefined
    // Detail pages keep the conflict dialog mounted through the second CAS.
    publish({...previous,status:'saving',message:'합친 변경을 저장하고 있습니다.'})
    try{
      const next=received(await send('desk',{workspaceId:member.workspaceId,revision,record:plan.merged}),member.sessionMarker)
      if(id!==epoch.current||!matches(member))return false
      if(next.member.workspaceId!==member.workspaceId||next.member.company!==member.company||
        next.member.username!==member.username||next.member.revision!==revision+1||
        !sameMemberRecord(plan.merged,extractRecord(next.desk,member.company,next.readAlerts)))throw new Error()
      reset({...next,status:'saved',message:'두 곳의 변경을 합쳐 저장했습니다.'})
      return true
    }catch(error){
      if(id!==epoch.current||!matches(member))return false
      const code=statusCode(error)
      if(code===401||code===403)expire(member.sessionMarker)
      else publish({...previous,message:code===409?'비교 후 다른 곳에서 변경했습니다. 두 기록을 다시 비교하세요.':
        '합친 결과를 확인하지 못했습니다. 변경 비교를 다시 열어 저장 상태를 확인하세요.'})
      return false
    }
  }
  function change(patch:Partial<Desk>,readAlerts=current.current.readAlerts){
    const {member,desk,status}=current.current
    if(!member||!desk||!['saved','saving'].includes(status)||member.workspaceId!==state.member?.workspaceId||
        member.sessionMarker!==state.member?.sessionMarker||!matches(member))return false
    // An edit queued behind a pending write uses its acknowledged revision.
    const revision=saving.current?member.revision+1:member.revision
    const edit=prepareMemberEdit(desk,patch,member.company,readAlerts,revision)
    if(!edit.ok){
      publish({...current.current,editMessage:edit.message})
      return false
    }
    dirty.current=true
    publish({...current.current,desk:edit.desk,readAlerts,editMessage:undefined})
    void flush()
    return true
  }
  async function markAlerts(keys:string[],read:boolean) {
    if(!keys.length||!validReceipts(keys,current.current.member?.company))return false
    return change({},changeReceipts(current.current.readAlerts,keys,read))&&await flush()
  }
  async function importGuest(profile?:Profile){
    const {member,status}=current.current
    if(!member||member.revision!==0||status!=='saved'||member.workspaceId!==state.member?.workspaceId)return false
    const record=extractRecord(guestDesk,member.company)
    if(profile)record.profile=profile
    const desk=memberDesk(record,member.company)
    return change(desk)&&await flush()
  }
  useEffect(()=>{
    if(!accountsEnabled)return
    function inspect(event?:Event){
      syncSession()
      if(!current.current.member||changingIdentity.current||checkingAccess.current||document.hidden||!navigator.onLine)return
      const elapsed=Date.now()-verifiedAt.current
      const interval=event?.type==='focus'||event?.type==='visibilitychange'?30_000:probeInterval.current
      if(event?.type!=='online'&&elapsed>=0&&elapsed<interval)return
      checkingAccess.current=true
      noteAccess()
      void access('check').finally(()=>{checkingAccess.current=false})
    }
    function pageShown(event:PageTransitionEvent){if(event.persisted)syncSession(true)}
    function leave(event:BeforeUnloadEvent){
      if(dirty.current||hasImpactReviewDrafts()){event.preventDefault();event.returnValue=true}
    }
    function navigate(event:MouseEvent){
      if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return
      const a=event.target instanceof Element?event.target.closest('a'):null
      if(!dirty.current||!a||a.target==='_blank'||a.origin!==location.origin)return
      event.preventDefault()
      if(saving.current)void saving.current.then(ok=>{if(ok&&!dirty.current)location.assign(a.href)})
    }
    try{
      if(typeof BroadcastChannel!=='undefined'){
        channel.current=new BroadcastChannel('kguard.members.v1')
        channel.current.onmessage=e=>{if(e.data==='identity')syncSession(false,true)}
        if(signedIn()&&['#kg-social-joined','#kg-social-signed'].includes(location.hash))channel.current.postMessage('identity')
      }
    }catch{channel.current=null}
    if(signedIn())void reload()
    const timer=window.setInterval(inspect,5000)
    window.addEventListener('focus',inspect)
    window.addEventListener('online',inspect)
    document.addEventListener('visibilitychange',inspect)
    window.cookieStore?.addEventListener('change',inspect)
    window.addEventListener('pageshow',pageShown)
    window.addEventListener('pagehide',clearImpactReviewDrafts)
    window.addEventListener('beforeunload',leave)
    document.addEventListener('click',navigate,true)
    return ()=>{
      epoch.current++
      window.clearInterval(timer)
      window.removeEventListener('focus',inspect)
      window.removeEventListener('online',inspect)
      document.removeEventListener('visibilitychange',inspect)
      window.cookieStore?.removeEventListener('change',inspect)
      channel.current?.close()
      window.removeEventListener('pageshow',pageShown)
      window.removeEventListener('pagehide',clearImpactReviewDrafts)
      setImpactReviewDraftOwner(null)
      window.removeEventListener('beforeunload',leave)
      document.removeEventListener('click',navigate,true)
    }
  },[])
  const company=state.member?.revision===0?state.member.company:undefined
  const guestProfile=company&&(
    guestDesk.saved.some(id=>id.startsWith(company+':'))||
    guestDesk.steps.some(id=>id.startsWith(company+':'))||
    Object.keys(guestDesk.applications).some(id=>id.startsWith(company+':'))||
    JSON.stringify(guestDesk.profiles[company])!==JSON.stringify(presets[company])
  )?guestDesk.profiles[company]:undefined
  const account:AccountControls|undefined=accountsEnabled?{
    member:state.member,status:state.status,message:state.message,notice:state.notice,authError:state.authError,login:authenticate,register:authenticate,
    continueAsGuest:()=>{if(current.current.status==='expired'&&!signedIn())reset(guest)},
    logout,sessionInfo,closeOtherSessions,changePassword,reload,retry:async()=>{if(dirty.current)await flush();else await reload()},importGuest,guestProfile,
    readAlerts:state.readAlerts,markAlerts,draftPending,reviewDraftPending,setDraftPending,inspectChanges,mergeChanges,
  }:undefined
  const checking=accountsEnabled&&!state.member&&signedIn()&&['loading','error'].includes(state.status)
  return {account,desk:state.desk,editMessage:state.editMessage,change,checking}
}
