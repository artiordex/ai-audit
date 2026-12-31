import { ArrowRight, ChevronRight, ExternalLink, Scale } from 'lucide-react'
import { impactFollowups, impactReviewStages } from './impactReview'
import { paths, webPath } from './library'
import { fmt } from './logic'
import type { MentorReviewAdvice, MentorReviewRow } from './mentorReview'
import { formatCheckedDate } from './sourceDates'
import { SourceReviewBadge } from './SourceReviewBadge'
import './mentor-review.css'

const headings={
  next:'내 정책·법령 검토 기록',deadline:'내 검토 기한과 후속 일정',
  basis:'검토 근거 다시 확인',law:'검토할 법령 후보',
}

export function MentorReviewAnswer({review}:{review:MentorReviewAdvice}) {
  const {mode,access,rows}=review
  const groups=new Map<string,MentorReviewRow[]>()
  for(const row of rows){
    const group=groups.get(row.href)??[]
    group.push(row)
    groups.set(row.href,group)
  }
  return <section className="mentor-answer mentor-review-answer" aria-live="polite">
    <h2><Scale size={20} aria-hidden="true"/>{headings[mode]}</h2>
    {access==='required'?<div className="mentor-empty">
      회원 기업의 기록을 참고하려면 멘토에서 ‘내 검토 기록 참조’를 켜 주세요. 실제 적용할 법령과 의무는 원문 및 적용 조건을 별도로 확인해야 합니다.
      <a href={webPath(paths.law)}>공개 법령·규정 확인 <ArrowRight size={15}/></a>
    </div>:!rows.length?<div className="mentor-empty">
      {mode==='deadline'?'현재 진행 중인 검토 기록에서 직접 지정한 기한이나 후속 확인일을 찾지 못했습니다.':
        mode==='law'?'현재 진행 중인 기록에서 등록된 법령 검토 후보를 찾지 못했습니다.':
          '현재 판본과 기업 조건에 해당하는 진행 중 검토 기록이 없습니다.'}
      마이페이지에서 후보와 검토 기록을 확인해 주세요.
    </div>:<>
      {[...groups.values()].map(group=>{
        const first=group[0]
        return <article className="mentor-review-item" key={first.href}>
          <div className="mentor-review-meta"><span>{first.kind==='law'?'법령·규정':'정책 안내'}</span>
            <span>{first.source.edition}</span></div>
          <h3><a href={first.href}>{first.title} <ChevronRight size={17}/></a></h3>
          <p className="mentor-review-date">{first.source.dateLabel} {fmt(first.source.date)}</p>
          <SourceReviewBadge review={first.source.review}/>
          <ul className="mentor-review-tasks">
            {group.map(row=><li className="mentor-review-task" data-stage={row.record.stage} data-kind={row.kind} key={row.key}>
              <div><b>{row.followupOnly?'본 검토 기록 완료 · 후속 확인':impactReviewStages[row.record.stage]}</b>
                {row.source.criterion&&<span>{row.source.criterion}</span>}</div>
              {row.retained&&<p>직접 지정해 둔 정책 검토</p>}
              <p>{row.followupOnly?'기록한 검토 항목 · ':''}{row.task}</p>
              {!row.followupOnly&&row.record.due&&<p>직접 지정한 검토 기한 · <time dateTime={row.record.due}>{fmt(row.record.due)}</time></p>}
              {row.record.followup!=='none'&&<p>후속 확인 · {impactFollowups[row.record.followup]}{row.record.next&&
                <> · <time dateTime={row.record.next}>{fmt(row.record.next)}</time></>}</p>}
              {!row.record.next&&(row.followupOnly||!row.record.due)&&<p>{row.followupOnly?'후속 확인일은 아직 기록하지 않았습니다.':'검토 일정은 아직 기록하지 않았습니다.'}</p>}
            </li>)}
          </ul>
          <div className="mentor-source"><span>{formatCheckedDate(first.source.checked)} 확인</span>
            <a href={first.source.url} target="_blank" rel="noopener noreferrer">{first.source.label} 원문 <ExternalLink size={15}/></a></div>
        </article>
      })}
      <p className="mentor-note">현재 등록 판본과 기업 범위에 해당하는 직접 기록만 참고했습니다. 실제 적용 대상·법적 의무·준수 여부는 미검증입니다.</p>
    </>}
    <a className="mentor-review-manage" href={webPath(paths.mypage)+'#impact-reviews'}>
      마이페이지 검토 기록 관리 <ArrowRight size={16}/>
    </a>
  </section>
}
