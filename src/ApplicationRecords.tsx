import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { applicationStages, awardKeys, awardLabels, companies, documentLabels } from './company'
import { applicationLimit } from './deskBackup'
import type { Item } from './library'
import { fmt } from './logic'
import type { useDesk } from './Profile'
import { cleanupRows, removeApplicationRecord, type CleanupRow } from './recordCleanup'
import { pageWindow } from './resultPage'
import { ResultPagination } from './ResultPagination'
import { Popup } from './ui'
import './record-cleanup.css'

type Props={store:ReturnType<typeof useDesk>;items:Item[]}
type Receipt={key:string;revision:number}

const editions={current:'현재 판본',previous:'이전 판본',unknown:'자료 정보 없음'}
const version=(row:CleanupRow)=>editions[row.edition]+' · v'+row.version
const stage=(row:CleanupRow)=>row.kind==='benefit'?'제도 확인일':applicationStages[row.application.stage]

function ConfirmRecord({row}:{row:CleanupRow}){
  const app=row.application
  const docs=Object.entries(app.documents??{}).map(([key,value])=>
    documentLabels[key as keyof typeof documentLabels]+' '+(value==='ready'?'준비':'미준비'))
  return <>
    <h3>이 판본의 기록을 지울까요?</h3>
    <div className="cleanup-preview" id="cleanup-selected">
      <span>{version(row)}</span>
      <strong>{row.title}</strong>
      <p>{stage(row)}{app.next&&' · '+(row.kind==='benefit'?'':'다음 확인일 ')+fmt(app.next)}</p>
      {awardKeys.map(key=>app.due?.[key]&&<p key={key}>{awardLabels[key]} · {fmt(app.due[key])}</p>)}
      {docs.length>0&&<p>서류 상태 · {docs.join(', ')}</p>}
    </div>
    <p>관심 표시와 체크 항목, 사업계획서 초안, 다른 판본의 기록은 유지됩니다.</p>
    <p id="cleanup-warning">삭제하면 이 창에서 되돌릴 수 없습니다. 기관에 제출한 신청은 그대로 유지됩니다.</p>
  </>
}

function CleanupDialog({store,items,close,finish}:Props&{close:()=>void;finish:(value:Receipt)=>void}){
  const {desk,account}=store
  const revision=account?.member?.revision??store.version
  const rows=useMemo(()=>cleanupRows(desk,items),[desk,items])
  const [query,search]=useState('')
  const [page,setPage]=useState(1)
  const [selection,select]=useState<{row:CleanupRow;revision:number}>()
  const [lastKey,setLastKey]=useState<string>()
  const [problem,setProblem]=useState('')
  const back=useRef<HTMLButtonElement>(null)
  const previous=useRef<HTMLButtonElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const normalize=(value:string)=>value.toLowerCase().replace(/\s/g,'')
  const term=normalize(query)
  const filtered=term?rows.filter(row=>normalize([row.title,row.id,version(row),stage(row)].join(' ')).includes(term)):rows
  const {start,end}=pageWindow(page,filtered.length,8)
  const busy=store.error||store.checking||!!account&&account.status!==(account.member?'saved':'guest')
  const stale=!!selection&&selection.revision!==revision
  useLayoutEffect(()=>{
    if(selection)back.current?.focus()
    else (previous.current??input.current)?.focus()
  },[selection])

  function remove(){
    if(!selection||stale||busy)return
    const patch=removeApplicationRecord(desk,selection.row)
    // Guest edits normally permit temporary state. Removal requires a
    // confirmed browser write, including the guest snapshot comparison.
    if(!patch||(account?.member?!store.change(patch):store.restore({...desk,...patch},selection.revision)!=='saved')){
      setProblem('삭제하지 못했습니다. 저장 상태와 최신 기록을 확인해 주세요.')
      return
    }
    finish({key:selection.row.key,revision})
  }
  return <Popup title="신청 기록 정리" onClose={close}>
    <div className="cleanup-dialog">
      {selection?<div className="cleanup-confirm">
        <ConfirmRecord row={selection.row}/>
        {(stale||problem||busy)&&<p role="alert">{stale?'다른 곳에서 기록이 바뀌었습니다. 돌아가서 다시 선택해 주세요.':
          problem||'저장 상태를 먼저 확인해 주세요.'}</p>}
        <div className="cleanup-actions">
          <button className="btn" type="button" ref={back} onClick={()=>{setProblem('');select(undefined)}}>돌아가기</button>
          <button className="btn" type="button" aria-describedby="cleanup-selected cleanup-warning"
            disabled={stale||busy} onClick={remove}>이 기록만 삭제</button>
        </div>
      </div>:<>
        <p>{account?.member?'내 계정':companies[desk.company]+' · 이 브라우저'}에 저장한 기록 {rows.length}건 중 정리할 판본을 선택하세요.</p>
        <input ref={input} type="search" aria-label="신청 기록 찾기" maxLength={80} placeholder="자료명, 판본, 신청 상태로 찾기"
          value={query} onChange={e=>{search(e.target.value);setPage(1)}}/>
        {filtered.length===0?<p role="status">{term?'일치하는 기록이 없습니다.':'정리할 기록이 없습니다.'}</p>:
          <ul>{filtered.slice(start,end).map(row=><li key={row.key}>
            <button type="button" ref={lastKey===row.key?previous:undefined}
              aria-label={row.title+' v'+row.version+' 정리'}
              onClick={()=>{setLastKey(row.key);select({row,revision})}}>
              <span><small>{version(row)} · {stage(row)}{row.application.next&&' · '+fmt(row.application.next)}</small>
                <strong>{row.title}</strong></span>
              <ChevronRight size={17} aria-hidden="true"/>
            </button>
          </li>)}</ul>}
        <ResultPagination label="신청 기록 페이지" total={filtered.length} page={page} size={8}
          onChange={value=>{setPage(value);input.current?.focus()}}/>
      </>}
    </div>
  </Popup>
}

export function RecordCleanup({store,items}:Props){
  const {desk,account}=store
  const [open,show]=useState(false)
  const [receipt,setReceipt]=useState<Receipt>()
  const status=useRef<HTMLParagraphElement>(null)
  const entry=useRef<HTMLDivElement>(null)
  const keys=Object.keys(desk.applications)
  const count=keys.filter(key=>key.startsWith(desk.company+':')).length
  const otherCompanies=!account?.member&&keys.length>=applicationLimit&&keys.length>count
  const revision=account?.member?.revision??store.version
  const pending=!!receipt&&receipt.revision===revision&&account?.member&&account.status!=='saved'
  const result=receipt&&(pending?
    account.status==='saving'?'변경을 저장하고 있습니다.':'삭제가 확인되지 않았습니다. 저장 상태를 확인해 주세요.':
    (!account||account.status==='guest'||account.status==='saved')&&revision===receipt.revision+1&&
      !Object.hasOwn(desk.applications,receipt.key)?'선택한 판본의 기록 1건을 삭제했습니다.':undefined)
  useLayoutEffect(()=>{if(result&&!count)status.current?.focus()},[result,count])
  useLayoutEffect(()=>{
    const el=entry.current
    if(el&&location.hash==='#application-records'){
      el.scrollIntoView({block:'center'})
      const target=el.querySelector('button')??el
      target.focus({preventScroll:true})
    }
  },[])
  if(!count&&!open&&!result&&!otherCompanies)return null
  return <div ref={entry} className="cleanup-entry" id="application-records" tabIndex={-1}>
    {count>0&&<><span>신청 기록·제도 확인일 {count}건{keys.length>=applicationLimit&&' · 저장 한도 도달'}</span>
      <button className="btn small" type="button" aria-haspopup="dialog"
        onClick={()=>{setReceipt(undefined);show(true)}}>신청 기록 정리</button></>}
    {otherCompanies&&<p>전체 {keys.length}건 중 {keys.length-count}건은 다른 가상 기업의 기록입니다. 위에서 해당 기업을 선택해 확인하세요.</p>}
    {result&&<p ref={status} role="status" tabIndex={-1}>{result}</p>}
    {open&&<CleanupDialog store={store} items={items} close={()=>show(false)}
      finish={value=>{setReceipt(value);show(false)}}/>}
  </div>
}
