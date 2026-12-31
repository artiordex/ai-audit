import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, FileText } from 'lucide-react'
import { documentLabels, type DocumentList } from './company'
import './document-checklist.css'

type DocumentKey=keyof typeof documentLabels
type Props={
  documents?:DocumentList
  onChange?:(documents:DocumentList)=>boolean
}

const types=Object.keys(documentLabels) as DocumentKey[]
const statuses={missing:'미준비',ready:'준비 완료'} as const

export function DocumentChecklist({documents={},onChange}:Props) {
  const [choice,setChoice]=useState<DocumentKey|''>('')
  const checklist=useRef<HTMLDetailsElement>(null)
  const focusAfterEdit=useRef<DocumentKey|'picker'|null>(null)
  const registered=types.filter(key=>documents[key]!==undefined)
  const missing=registered.filter(key=>documents[key]==='missing')
  const ready=registered.filter(key=>documents[key]==='ready')
  const ordered=[...missing,...ready]
  const remaining=types.filter(key=>documents[key]===undefined)
  const editable=!!onChange
  useLayoutEffect(()=>{
    const target=focusAfterEdit.current
    focusAfterEdit.current=null
    if(!target||!editable||!checklist.current?.open)return
    const selector=target==='picker'?'.document-check-add select':'[data-document="'+target+'"] select'
    checklist.current.querySelector<HTMLSelectElement>(selector)?.focus()
  })
  if(!editable&&!registered.length) return null

  function add(button:HTMLButtonElement){
    if(!onChange||!choice||!remaining.includes(choice)) return
    if(!onChange({...documents,[choice]:'missing'}))return
    if(document.activeElement===button)focusAfterEdit.current=remaining.length===1?choice:'picker'
    setChoice('')
  }
  function remove(key:DocumentKey,button:HTMLButtonElement){
    if(!onChange) return
    const draft={...documents}
    delete draft[key]
    if(!onChange(draft)||document.activeElement!==button)return
    const index=ordered.indexOf(key)
    focusAfterEdit.current=ordered[index+1]??ordered[index-1]??'picker'
  }

  return <details ref={checklist} className="document-check" data-mode={editable?'editable':'readonly'}>
    <summary className="document-check-summary">
      <span className="document-check-title"><FileText size={17} aria-hidden="true"/> 제출 서류 점검</span>
      <span className="document-check-count" aria-live="polite">{registered.length
        ? '등록 '+registered.length+'개 · 미준비 '+missing.length+'개'
        : '등록한 서류 없음'}</span>
      <ChevronDown className="document-check-chevron" size={16} aria-hidden="true"/>
    </summary>
    <div className="document-check-body">
      {editable?<p className="document-check-note">공고 원문에서 제출 요구를 직접 확인한 서류를 예시에서 선택하세요. 준비 여부만 기록하며 실제 필수 서류는 기관 안내에 따릅니다.</p>:
        <p className="document-check-note">해당 판본에 기록한 제출 서류 준비 상태입니다. 읽기 전용 기록으로 확인할 수 있습니다.</p>}
      {editable&&remaining.length>0&&<div className="document-check-add">
        <select aria-label="제출 서류 예시 선택" value={choice} onChange={event=>setChoice(event.target.value as DocumentKey|'')}>
          <option value="">서류 예시 선택</option>
          {remaining.map(key=><option key={key} value={key}>{documentLabels[key]}</option>)}
        </select>
        <button type="button" onClick={event=>add(event.currentTarget)} disabled={!choice||!remaining.includes(choice)}>서류 추가</button>
      </div>}
      {registered.length?<ul className="document-check-list" aria-label="등록한 제출 서류">
        {ordered.map(key=><li key={key} data-document={key} data-status={documents[key]}>
          <span className="document-check-name">{documentLabels[key]}</span>
          {editable?<div className="document-check-actions">
            <select aria-label={documentLabels[key]+' 준비 상태'} value={documents[key]}
              onChange={event=>{
                const value=event.target.value
                if(value==='missing'||value==='ready') onChange?.({...documents,[key]:value})
              }}>
              {Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
            <button type="button" aria-label={documentLabels[key]+' 등록 해제'} onClick={event=>remove(key,event.currentTarget)}>해제</button>
          </div>:<span className="document-check-status">{statuses[documents[key]!]}</span>}
        </li>)}
      </ul>:<p className="document-check-note">현재 선택한 서류가 없습니다. 원문에서 요구 서류를 확인한 뒤 필요한 항목을 등록하세요.</p>}
    </div>
  </details>
}
