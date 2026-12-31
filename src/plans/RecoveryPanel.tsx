import { useState } from 'react'
import { Archive, History, RotateCcw, Trash2 } from 'lucide-react'
import { compareWebPlans, type PlanDifference } from './recoveryCompare'
import type { Plan } from './psst'
import { hasPlanWork, planPointLimit, sameWebPlan, type PlanPoint, type PlanRecoveryAction, type WebPlanRecord } from './webStore'
import { planSavedTime } from './planTime'
const changeLabels={added:'추가',changed:'수정',removed:'삭제'}
type Confirmation={action:PlanRecoveryAction;record:WebPlanRecord}
type Props={
  record:WebPlanRecord
  plan:Plan
  disabled:boolean
  deleteDisabled:boolean
  readOnly:boolean
  message:string
  recovering:boolean
  perform:(action:PlanRecoveryAction,expected:WebPlanRecord)=>void
}

function Changes({changes}:{changes:PlanDifference[]}) {
  const count=(type:PlanDifference['type'])=>changes.filter(change=>change.type===type).length
  return <div className="recovery-comparison" aria-label="변경 항목 비교" role="region">
    <div className="recovery-diff-total">
      <strong>변경 {changes.length}개</strong>
      <span>추가 {count('added')} · 수정 {count('changed')} · 삭제 {count('removed')}</span>
    </div>
    {changes.length?<ul>{changes.map(change=><li key={change.key} data-plan-change={change.key} data-change-type={change.type}>
      <details>
        <summary><span className={'recovery-change '+change.type}>{changeLabels[change.type]}</span><span>{change.section} · {change.name}</span></summary>
        <div className="recovery-values">
          <div><b>저장 시점</b><p>{change.stored||'미입력'}</p></div>
          <div><b>현재 초안</b><p>{change.current||'미입력'}</p></div>
        </div>
      </details>
    </li>)}</ul>:<p>현재 초안과 선택한 저장 시점의 내용이 같습니다.</p>}
  </div>
}

export function RecoveryPanel({record,plan,disabled,deleteDisabled,readOnly,message,recovering,perform}:Props) {
  const [selection,select]=useState<number>()
  const [confirmation,setConfirmation]=useState<Confirmation>()
  const points:PlanPoint[]=[...(record.priorRestore?[record.priorRestore]:[]),...record.points]
  const chosen=points.find(point=>point.id===selection)
  const changes=chosen?compareWebPlans(chosen.plan,plan):[]
  const canChange=!disabled&&!readOnly&&!recovering
  const canDelete=!deleteDisabled&&!readOnly&&!recovering
  const ready=canChange&&hasPlanWork(plan)
  const duplicate=record.points.some(point=>sameWebPlan(point.plan,plan))
  const pending=confirmation?.record===record?confirmation.action:undefined
  const canConfirm=pending?.kind==='delete-point'?canDelete:canChange
  function ask(action:PlanRecoveryAction){
    if(action.kind==='delete-point'?canDelete:canChange)setConfirmation({action,record})
  }
  function confirm(){
    if(!canConfirm||!confirmation||confirmation.record!==record)return
    perform(confirmation.action,confirmation.record)
    setConfirmation(undefined)
  }
  return <section className="plan-panel plan-recovery" aria-label="초안 저장 및 복원">
    <div className="plan-row recovery-heading">
      <div><span><History size={18} aria-hidden="true"/>초안 저장 및 복원</span>
        <small>수동 복원 지점 {record.points.length}/{planPointLimit}개</small></div>
      <div className="web-plan-actions">
        {!readOnly&&<>
          <button type="button" className="btn small" disabled={!ready||duplicate||record.points.length>=planPointLimit}
            onClick={()=>perform({kind:'checkpoint'},record)}><Archive size={15}/>복원 지점 저장</button>
          <button type="button" className="btn small" disabled={!ready} onClick={()=>ask({kind:'restart'})}
            ><RotateCcw size={15}/>초안 다시 시작</button>
        </>}
      </div>
    </div>
    <p className="recovery-explanation">{readOnly?'이 판본에서 저장된 작성 시점과 표시 중인 초안의 차이를 확인할 수 있습니다.':
      '중요한 작성 시점을 저장해 두면 변경 항목을 비교하고 되돌릴 수 있습니다. 복원하거나 다시 시작하기 직전의 초안은 가장 최근 내용 한 개를 보관합니다.'}</p>
    {!readOnly&&record.points.length>=planPointLimit&&<p className="recovery-explanation">새 복원 지점을 만들려면 기존 지점 하나를 삭제해 주세요.</p>}
    {!readOnly&&duplicate&&record.points.length<planPointLimit&&<p className="recovery-explanation">현재 내용과 같은 수동 복원 지점이 저장되어 있습니다.</p>}
    {message&&<p className="recovery-message" role="status">{message}</p>}
    {!points.length&&<p className="recovery-empty">저장된 복원 지점이 없습니다.</p>}
    {!!points.length&&<ul className="recovery-points" aria-label="복원 지점 목록">
      {points.map(point=>{
        const prior=point.id===record.priorRestore?.id
        const name=prior?'복원·재작성 직전 초안':'복원 지점 '+point.id
        return <li key={point.id}>
          <button type="button" className="recovery-point" data-point-id={point.id} aria-pressed={chosen?.id===point.id}
            aria-label={name+' 비교'} onClick={()=>{select(point.id);setConfirmation(undefined)}}>
            <span><strong>{name}</strong><small><time dateTime={point.savedAt}>{planSavedTime(point.savedAt)}</time></small></span>
            <span>비교</span>
          </button>
        </li>
      })}
    </ul>}
    {chosen&&<>
      <Changes changes={changes}/>
      {!readOnly&&<div className="web-plan-actions recovery-actions">
        <button type="button" className="btn primary" disabled={!canChange||!changes.length}
          onClick={()=>ask({kind:'restore',id:chosen.id})}>이 시점으로 되돌리기</button>
        <button type="button" className="btn" disabled={!canDelete}
          onClick={()=>ask({kind:'delete-point',id:chosen.id})}><Trash2 size={15}/>선택한 복원 지점 삭제</button>
      </div>}
    </>}
    {pending&&<div className="web-plan-confirm" role="group" aria-label="복원 작업 확인">
      <p>{pending.kind==='restart'?
        '현재 초안과 원문 확인 표시를 비우고 처음부터 작성합니다. 지금 내용은 직전 복원 기록의 새 내용으로 보관됩니다.':
        pending.kind==='delete-point'?
          '선택한 복원 지점만 삭제합니다. 현재 초안과 다른 복원 지점은 유지됩니다.':
          '선택한 저장 시점의 전체 초안과 원문 확인 표시로 변경됩니다. 지금 내용은 직전 복원 기록의 새 내용으로 보관됩니다.'}</p>
      {pending.kind!=='delete-point'&&record.priorRestore&&<p>기존 직전 기록은 이번 작업 직전의 초안으로 교체됩니다.</p>}
      <div className="web-plan-actions">
        <button type="button" className="btn small" onClick={()=>setConfirmation(undefined)}>취소</button>
        <button type="button" className="btn small primary" disabled={!canConfirm} onClick={confirm}>
          {pending.kind==='restart'?'다시 작성 확인':pending.kind==='delete-point'?'복원 지점 삭제 확인':'되돌리기 확인'}
        </button>
      </div>
    </div>}
  </section>
}
