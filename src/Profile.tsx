import { useEffect, useRef, useState } from 'react'
import { Building2, Check, ChevronDown, Layers3, MapPin, Settings2 } from 'lucide-react'
import { dateToday, keys, tags } from './logic'
import { age, audiences, companies, isProfile, personalAudience, presets, regions, sectors, sizes, type Company, type Profile } from './company'
import { paths, webPath } from './library'
import { deskEditLimit, deskStorageKey, initialDesk, parseStoredDesk, writeDesk, type Desk, type DeskScope } from './deskBackup'
import { Popup, Select, useApp } from './ui'
import { useAccount, type AccountControls } from './useAccount'

const scope: DeskScope = import.meta.env.MODE === 'web' ? 'web' : 'local'
const storageKey = deskStorageKey(scope)
export const flip = (list:string[],key:string)=> list.includes(key) ? list.filter(id=>id!==key) : [...list,key]

type DeskState = {desk:Desk; raw:string|null|undefined; error:boolean; version:number; message?:string}

function loaded(raw:string|null, version:number): DeskState {
  try {return {desk:parseStoredDesk(raw,scope),raw,error:false,version}}
  catch {return {desk:initialDesk(),raw,error:true,version}}
}

function load(version:number): DeskState {
  try {return loaded(localStorage.getItem(storageKey),version)}
  catch {return {desk:initialDesk(),raw:undefined,error:true,version}}
}

// No company names, uploads or free text are persisted. All profiles are fictional.
export function useDesk() {
  const [storage,setStorage] = useState(()=>load(0))
  const current = useRef(storage)
  function update(next:DeskState) {
    current.current = next
    setStorage(next)
  }

  useEffect(()=>{
    function refresh(event: StorageEvent | PageTransitionEvent) {
      if ('key' in event ? event.key !== storageKey && event.key !== null : !event.persisted) return
      const prior = current.current
      const next = load(prior.version+1)
      if (next.raw !== prior.raw || next.error !== prior.error) update(next)
    }
    window.addEventListener('storage',refresh)
    window.addEventListener('pageshow',refresh)
    return ()=>{
      window.removeEventListener('storage',refresh)
      window.removeEventListener('pageshow',refresh)
    }
  },[])

  function commit(desk:Desk, expectedVersion:number, temporaryOnFailure:boolean) {
    const prior = current.current
    if (prior.version !== expectedVersion) {
      if (temporaryOnFailure) update({...prior,message:'다른 곳에서 기록이 변경되었습니다. 다시 확인해 주세요.'})
      return 'conflict'
    }
    const limit = deskEditLimit(desk)
    if (limit) {
      if (temporaryOnFailure) update({...prior,message:limit})
      return 'invalid'
    }
    let result
    try {result = writeDesk(localStorage,scope,prior.raw,desk)}
    catch {result = {status:'unavailable'} as const}
    if (result.status === 'saved') {
      update({desk,raw:result.raw,error:false,version:prior.version+1})
    } else if (result.status === 'conflict') {
      const next = loaded(result.raw,prior.version+1)
      update(temporaryOnFailure ? {...next,message:'다른 곳에서 기록이 변경되었습니다. 다시 확인해 주세요.'} : next)
    } else if (result.status === 'unavailable') {
      // During ordinary edits the original temporary, in-memory workflow
      // remains available. Restoring a backup always requires a stored write.
      update(temporaryOnFailure
        ? {...prior,desk,error:true,version:prior.version+1,message:undefined}
        : {...prior,error:true})
    } else if (temporaryOnFailure) {
      update({...prior,message:'기록 형식 또는 저장 한도를 확인해 주세요.'})
    }
    return result.status
  }

  function restore(desk:Desk, expectedVersion:number) {
    return commit(desk,expectedVersion,false)
  }

  function change(patch:Partial<Desk>) {
    const result = commit({...storage.desk,...patch},storage.version,true)
    return result === 'saved' || result === 'unavailable'
  }
  const remote=useAccount(storage.desk)
  const account=remote.account
  const waiting=account?.status==='loading'||account?.status==='error'||account?.status==='expired'
  return {desk:remote.desk??storage.desk,account,checking:remote.checking,version:storage.version,scope,
    error:!remote.desk&&storage.error,message:remote.desk?remote.editMessage:storage.message,
    change:remote.desk?remote.change:waiting?()=>false:change,restore}
}

export function ProfileFields({draft,setDraft}:{draft:Profile;setDraft:(profile:Profile)=>void}) {
  const audience=draft.preferences?.audience
  if(personalAudience(audience))return null
  return <div className="form-grid">
    <label className="field">소재지<Select label="소재지" options={regions} value={draft.region}
      onChange={region=>setDraft({...draft,region})}/></label>
    <label className="field">업종<Select label="업종" options={sectors} value={draft.sector}
      onChange={sector=>setDraft({...draft,sector})}/></label>
    {audience!=='founder'&&<>
      <label className="field">기업 유형{audience?
        <Select label="기업 유형" options={{unknown:sizes.unknown,small:sizes.small,other:sizes.other}}
          value={draft.size==='planned'?'unknown':draft.size} onChange={size=>setDraft({...draft,size})}/>:
        <Select label="기업 유형" options={sizes} value={draft.size}
          onChange={size=>setDraft({...draft,size,founded:size==='planned'?'':draft.founded})}/>}</label>
      <label className="field">창업일<input type="date" disabled={draft.size==='planned'} min="1800-01-01" max={dateToday()}
        value={draft.founded} onChange={e=>setDraft({...draft,founded:e.target.value})}/></label>
    </>}
  </div>
}

export function ProfileBar({desk,change,account}:{desk:Desk;change:(patch:Partial<Desk>)=>boolean|void;account?:AccountControls}) {
  const {data} = useApp()
  const {company,profiles} = desk
  const profile = profiles[company]
  const [draft,setDraft] = useState<Profile>()
  const years = age(profile.founded,dateToday())
  const count = data.services.filter(s=>profile.services.includes(s.id)).length
  const close = ()=>setDraft(undefined)
  if(account?.member&&profile.preferences&&personalAudience(profile.preferences.audience))return <div className="profile-bar card">
    <strong>{audiences[profile.preferences.audience]}</strong>
    <span className="profile-facts">기업 조건은 미확인으로 표시합니다.</span>
    <a className="btn small" href={webPath(paths.mypage)}>맞춤 설정</a>
  </div>
  return <>
    <div className="profile-bar card">
      <span className="profile-icon"><Building2 size={22}/></span>
      <div className="profile-choice">
        <small>{account?.member?'회원 기업':'가상 기업'}</small>
        {account?.member?<strong>{companies[company]}</strong>:<div><select aria-label="기업 전환" value={company} onChange={e=>change({company:e.target.value as Company})}>
          {keys(companies).map(id=><option key={id} value={id}>{companies[id]}</option>)}
        </select><ChevronDown size={16}/></div>}
      </div>
      <div className="profile-facts">
        <span><MapPin size={15}/>{regions[profile.region]}</span>
        <span>{sectors[profile.sector]}</span>
        <span>{sizes[profile.size]}</span>
        {profile.size!=='planned' && <span>{years===null?'업력 미확인':'업력 '+years+'년'}</span>}
        <span><Layers3 size={15}/>서비스 {count}개</span>
      </div>
      <button className="btn small" onClick={()=>setDraft(profile)}><Settings2 size={15}/>기업 설정</button>
    </div>
    {draft && <Popup title={companies[company]+' 설정'} onClose={close}>
      <p>가상 기업의 조건을 선택하세요. 기업별 관심 목록과 준비 상황은 {account?.member?'로그인한 계정의 기업 공간':'이 브라우저'}에 저장됩니다.</p>
      <ProfileFields draft={draft} setDraft={setDraft}/>
      <section className="scope-checks"><h3>영향 분석 대상 서비스</h3>
        <p className="muted">현재 기업의 분석 범위만 바뀝니다. 기존 과제는 유지됩니다.</p>
        {data.services.map(s=><label key={s.id}><input type="checkbox" checked={draft.services.includes(s.id)}
          onChange={()=>setDraft({...draft,services:flip(draft.services,s.id)})}/>
          <span>{s.name}<small>{s.tags.map(k=>tags[k]).join(' · ')}</small></span></label>)}
      </section>
      {!isProfile(draft) && <span className="error">창업일과 선택한 서비스 정보를 확인하세요.</span>}
      <div className="actions">
        <button className="more" style={{marginRight:'auto'}} onClick={()=>setDraft(profile.preferences
          ? withAudience(presets[company],profile.preferences):presets[company])}>기본값 복원</button>
        <button className="btn" onClick={close}>취소</button>
        <button className="btn primary" disabled={!isProfile(draft)} onClick={()=>{
          if (change({profiles:{...profiles,[company]:draft}})!==false) close()
        }}><Check size={16}/>조건 적용</button>
      </div>
    </Popup>}
  </>
}

export function withAudience(profile:Profile,preferences:NonNullable<Profile['preferences']>):Profile {
  const next={...profile,preferences}
  if(preferences.audience==='founder')return {...next,size:'planned',founded:''}
  if(!personalAudience(preferences.audience)&&next.size==='planned')return {...next,size:'unknown'}
  return next
}
