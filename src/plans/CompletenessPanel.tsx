import { ArrowRight, CircleCheck, ClipboardList } from 'lucide-react'
import { assessPlan, reviewCounts, type ReviewCheck, type ReviewState, type ReviewTarget } from './completeness'
import type { Guide } from './guide'
import type { Plan } from './psst'

const labels:Record<ReviewState,string>={recorded:'기록·산술 확인',missing:'누락',review:'추가 검토',pending:'확인 대기'}
type Props={plan:Plan;guide?:Guide;jump?:(target:ReviewTarget)=>void}

function Finding({finding,jump}:{finding:ReviewCheck;jump?:Props['jump']}) {
  const content=<>
    <span className={'review-state '+finding.state}>{labels[finding.state]}</span>
    <span><strong>{finding.label}</strong><small>{finding.detail}</small></span>
    {jump&&<ArrowRight size={14} aria-hidden="true"/>}
  </>
  return <li data-review-check={finding.id} data-review-state={finding.state}>
    {jump?<button type="button" onClick={()=>jump(finding.target)}>{content}</button>:<div>{content}</div>}
  </li>
}

export function CompletenessPanel({plan,guide,jump}:Props) {
  const {groups,counts,next}=assessPlan(plan,guide)
  return <section className="plan-panel plan-completeness" aria-label="사업계획서 완성도 분석">
    <div className="completeness-heading">
      <span><ClipboardList size={22} aria-hidden="true"/></span>
      <div><h2>사업계획서 완성도 분석</h2><p>입력 여부와 계산 일관성을 확인하고 보완할 항목을 찾습니다.</p></div>
    </div>
    <div className="completeness-total">
      <div role="status" aria-live="polite">
        <strong>{counts.recorded} / {counts.total}</strong><span> 핵심 점검 항목 기록·산술 확인</span>
        <p>누락 {counts.missing} · 추가 검토 {counts.review} · 확인 대기 {counts.pending}</p>
      </div>
      <progress aria-label="핵심 점검 항목 진행도" value={counts.recorded} max={counts.total}/>
    </div>
    {next&&jump&&<div className="completeness-next">
      <div><small>다음 보완 항목</small><strong>{next.label}</strong><p>{next.detail}</p></div>
      <button type="button" className="btn small primary" data-review-next onClick={()=>jump(next.target)}>
        보완하러 가기 <ArrowRight size={14} aria-hidden="true"/>
      </button>
    </div>}
    {!guide&&jump&&<p className="completeness-caption">작성 설정을 마치면 보완 항목에서 해당 입력칸을 바로 열 수 있습니다.</p>}
    {!next&&<div className="completeness-done"><CircleCheck size={16}/>표시된 점검 항목의 기록과 계산이 모두 확인되었습니다. 원문과 증빙의 내용은 직접 검토해 주세요.</div>}
    <div className="completeness-grid">
      {groups.map(group=>{
        const count=reviewCounts(group.checks)
        const remaining=group.checks.filter(finding=>finding.state!=='recorded')
        return <section className="completeness-group" key={group.id} data-review-group={group.id}>
          <div><h3>{group.label}</h3><strong data-review-count>{count.recorded}/{count.total}</strong></div>
          <progress aria-label={group.id==='psst'?'핵심 질문 답변 수':group.label+' 진행도'} value={count.recorded} max={count.total}/>
          <p>{remaining.length===0?'기록·산술 확인':[
            count.missing?'누락 '+count.missing:'',
            count.review?'추가 검토 '+count.review:'',
            count.pending?'확인 대기 '+count.pending:'',
          ].filter(Boolean).join(' · ')}</p>
          {(remaining.length>0||group.note)&&<details>
            <summary>{remaining.length?'보완 항목 '+remaining.length+'개':'검토 안내'}</summary>
            {group.note&&<p>{group.note}</p>}
            {!!remaining.length&&<ul>{remaining.map(finding=><Finding key={finding.id} finding={finding} jump={jump}/>)}</ul>}
          </details>}
        </section>
      })}
    </div>
    <p className="completeness-caption">기록 수는 입력한 문장이나 증빙의 사실 확인을 포함하지 않습니다. 공고 원문과 증빙, 실제 신청 자격과 제출 요건은 제공 기관의 안내에서 확인하세요.</p>
  </section>
}
