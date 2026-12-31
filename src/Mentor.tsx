import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, ChevronRight, ExternalLink, Lightbulb, LockKeyhole, RotateCcw, Scale, Sparkles, Telescope, TrendingUp } from 'lucide-react'
import { applicationStages, audiences, awardLabels, personalAudience } from './company'
import { categories, describe, purposes } from './discovery'
import { webPath, publicItem, type Item } from './library'
import { dateToday, fmt } from './logic'
import { articleMatches, createMentorAdvisor, type Advice } from './mentor'
import { chapters, noticePeriod, noticeSource } from './notices'
import { formatCheckedDate, noticePeriodState, noticeSourceReview, sourceReview, sourceReviewMessage } from './sourceDates'
import { memberAdvice, mentorWork, type MentorWork, type PersonalAdvice } from './mentorPersonalization'
import { memberReviewAdvice } from './mentorReview'
import { MentorReviewAnswer } from './MentorReviewAnswer'
import { memberHint } from './memberHint'
import type { useDesk } from './Profile'
import { useApp } from './ui'
import { compactMentorText, mentorArticle, mentorDetailChapter, mentorFollowup, mentorRegionEvidence } from './mentorQuery'
import type { RecruitmentRange } from './mentorDates'
import { updateLabel, withdrawalLabel, withdrawalMessage } from './noticeLabels'
import { workHref } from './workLinks'
import { registeredLaw } from './companyImpact'
import { lawEditionLabels, lawEditionStatus } from './lawImpact'
import type { Edition } from './catalog'
import './mentor-personal.css'

const starters=[
  [Lightbulb,'아이디어 구체화','모두의 창업 아이디어를 어떻게 준비해?'],
  [Telescope,'창업 지원 찾기','예비창업자가 이용할 수 있는 지원을 알려줘'],
  [TrendingUp,'투자 유치','서울 AI 기업의 투자 유치 지원을 알려줘'],
  [Scale,'법령 검토','개인정보 처리방침은 무엇을 점검해?'],
] as const
const labels={eligibility:'대상과 조건',deadline:'일정 확인',current:'공고상 마감일 순',benefit:'지원 내용',prepare:'준비할 일',documents:'제출 서류 확인',application:'신청·접수 방법',outcome:'신청 후 결과·처리 일정',overlap:'중복 수혜·동시 이용 확인',
  law:'조문별 검토',recommend:'추천 자료',unknown:'질문 안내'}
type Reply=Advice & {criteria:ReturnType<typeof articleMatches>;idea:boolean;day:string;articleRef?:string}

const questionAudiences={founder:'예비창업자',personal:'일반 개인',student:'대학생',jobseeker:'구직자·미취업자',worker:'재직자·근로자',household:'개인·가구',selfEmployedPerson:'직업훈련을 희망하는 자영업자',youth:'청년',youthBusiness:'청년 창업기업'}

function recruitmentLabel(range:RecruitmentRange) {
  const span=fmt(range.from)+(range.from===range.until?'':' ~ '+fmt(range.until))
  return span+' '+(range.mode==='deadline'?'공고상 마감일':range.mode==='opening'?'공고상 접수 시작일':'공고상 신청 기간과 겹치는 날짜')+(range.current&&range.mode==='deadline'?' · 오늘 접수 기간 포함':'')
}

function Guidance({item,intent,idea,criteria,work,day,region,audience,articleRef,recruitment}:Reply & {item:Item}) {
  const {catalog}=useApp()
  if(item.kind==='law') {
    const r=item.edition.record
    const warning=sourceReviewMessage(sourceReview(r.checked_at,day,r.published))
    const scope=catalog.editions.filter(edition=>registeredLaw(edition,day))
    const status=registeredLaw(item.edition,day)?lawEditionLabels[lawEditionStatus(scope,item.edition,day)]:'출처 정보 확인 필요'
    return <>
      {warning&&<p className="mentor-ended">{warning}. 현재 적용할 판본을 먼저 확인하세요.</p>}
      <p>{status} · {r.number} 기준 시행일은 {fmt(r.effective)}입니다. 적용할 판본과 예외는 원문에서 확인하세요.</p>
      {intent!=='deadline'&&!criteria.length&&<p>이 판본에 등록된 {articleRef?articleRef+' ':''}검토 질문 중 일치하는 항목이 없습니다. 원문에서 해당 조문을 확인하세요.</p>}
      {intent!=='deadline'&&criteria.map(c=><section key={c.id} className="mentor-clause">
        <b>{c.article} · {c.question}</b><p>{c.action}</p>
      </section>)}
      <p className="mentor-note">검토를 돕는 질문입니다. 실제 적용과 준수 여부는 미검증입니다.</p>
    </>
  }
  const {n}=item
  const period=noticePeriodState(n,day)
  const closed=period.state==='past'
  const warning=sourceReviewMessage(noticeSourceReview(n,day))
  const historical=closed||!!warning
  const afterApplication=work?.stage==='awarded'||work?.stage==='applied'
  if(period.state==='cancelled')return <>
    <p className="mentor-ended">{withdrawalLabel(n)} · 등록판 v{n.version}</p>
    <p>{withdrawalMessage(n)}</p>
    <p>수록 당시 안내 · {n.summary}</p>
    {warning&&<p className="mentor-ended">{warning}</p>}
  </>
  const detail=chapters(n)
  const conditions=n.rules.verify??[]
  const detailIntent=['documents','application','outcome','prepare'].includes(intent)?intent as 'documents'|'application'|'outcome'|'prepare':undefined
  const step=detailIntent?mentorDetailChapter(detail,detailIntent):undefined
  const explicitDetail=intent==='documents'||intent==='application'||intent==='outcome'
  const regionMatch=region&&mentorRegionEvidence(n,region)
  return <>
    <p className="mentor-note">등록판 v{n.version}{n.previous&&' · '+updateLabel(n)}</p>
    {warning&&<p className="mentor-ended">{warning}. 수록 당시 안내이므로 최신 조건을 먼저 확인하세요.</p>}
    {closed&&<p className="mentor-ended">{n.kind==='benefit'?'이용 기간 종료':'접수 종료'} · {n.end&&n.end<day?'이 회차는 '+fmt(n.end)+(n.kind==='benefit'?'에 이용 기간이 끝났습니다. ':'에 마감됐습니다. '):''}최신 안내를 확인하세요.</p>}
    {period.state==='upcoming'&&<p className="mentor-ended">{n.kind==='benefit'?'이용 예정':'공고상 모집 예정'} · 실제 시작 여부는 원문에서 확인하세요.</p>}
    {period.state==='undated'&&<p className="mentor-ended">일정 미확인 · 현재 접수 또는 이용 여부를 기관 안내에서 확인하세요.</p>}
    {period.days===0&&!closed&&n.kind!=='policy'&&<p className="mentor-ended">{n.kind==='benefit'?'안내상 오늘 이용 기간 종료입니다. 정확한 종료 시각과 이용 가능 여부를 원문에서 확인하세요.':'공고상 오늘 마감입니다. 정확한 마감 시각과 접수 여부를 원문에서 확인하세요.'}</p>}
    {n.kind==='policy'&&<p className="mentor-note">정책 안내 자료입니다. 개별 사업의 모집 여부는 별도로 확인하세요.</p>}
    {region&&<p className="mentor-note">질문 지역 {region} · {regionMatch==='condition'?'등록된 공고의 지역 조건에 명시되어 있습니다.':regionMatch==='national'?'전국 대상 안내가 있습니다. 세부 지역 조건을 확인하세요.':regionMatch==='target'?'대상 안내에 지역이 표시되어 있습니다. 소재지 또는 거주지 등 세부 기준을 확인하세요.':'관련 지역이 자료에 언급되어 있습니다. 실제 신청 지역 조건은 추가 확인이 필요합니다.'}</p>}
    {audience&&<p className="mentor-note">질문 대상 {questionAudiences[audience]} · {audience==='founder'||audience==='youthBusiness'?'대상 안내 또는 등록된 기업 유형 조건을 대조했습니다.':'등록된 개인 신청 대상 안내를 대조했습니다.'} 개인별 신청 자격과 세부 조건은 원문에서 확인하세요.</p>}
    {idea?<section className="mentor-idea">
      <h3>아이디어를 작은 실험으로 바꿔 보세요</h3>
      <ol>
        <li><b>고객</b> · 가장 먼저 만날 사람을 좁혀 보세요. 예를 들면 점심시간에 혼자 가게를 운영하는 사장님입니다.</li>
        <li><b>문제</b> · 최근에 어떤 일이 반복됐고, 지금은 어떻게 해결하는지 물어보세요.</li>
        <li><b>실험</b> · 주문을 놓치는 게 문제라면 간단한 예약 양식을 써 보고 전후의 누락 건수를 비교해 보세요.</li>
      </ol>
      <p className="mentor-note">Kguard의 연습 예시입니다. 실제 모집에서는 해당 회차의 평가 기준을 확인하세요.</p>
    </section>:<>
      {explicitDetail?<>{step?<><h3>{step[0]}</h3><p>{step[1]}</p></>:<p>{intent==='documents'?'수록한 공개 자료에 필수 제출 서류 목록이 없습니다. 공고 원문에 연결된 첨부 서식과 담당기관에서 확인하세요. 아래 준비 체크는 제출 필수 서류로 확정한 목록이 아닙니다.':
            intent==='application'?'수록한 공개 자료에서 정확한 신청·접수 경로를 확인하지 못했습니다. 공식 공고 원문과 담당기관에서 신청 방법, 제출처와 마감 시각을 확인하세요.':
              '수록한 공개 자료에 결과 발표 또는 처리 일정이 없습니다. 담당기관 공지나 접수 시스템에서 확인하세요. 공고상 마감일과 사용자가 기록한 다음 확인일은 결과 일정과 별개입니다.'}</p>}</>:
        <p>{intent==='deadline'?noticePeriod(n):intent==='eligibility'?'안내된 대상은 '+describe(n).target+'입니다.':
          intent==='benefit'?n.benefit:afterApplication?'회원이 기록한 신청 이후 상태와 기관의 후속 안내를 확인하세요.':
            historical&&step?'수록 당시 준비 안내 · '+step[1]:step?.[1]??n.summary}</p>}
      {intent==='eligibility'&&conditions.length>0?<><h3>신청 전에 대조할 조건</h3>
        <ul>{conditions.map(c=><li key={c}>{c}</li>)}</ul></>:
        intent==='deadline'?(!closed&&<p>{n.kind==='support'?'마감 시각이나 연장 공지가 있는지 공고 원문에서 확인하세요.':n.summary}</p>):
        intent==='benefit'&&detail.length>1?<p>{detail[1][1]}</p>:
          work||intent==='outcome'?null:
          <><h3>{historical?'수록 당시 확인 항목':'준비 체크 · 필수 제출 서류 목록 아님'}</h3><ol>{n.checklist.map(step=><li key={step}>{step}</li>)}</ol></>}
    </>}
    {intent==='outcome'&&n.kind==='support'&&<p className="mentor-note">공고상 접수 기간·마감일 · {noticePeriod(n)}. 결과 발표 또는 처리 일정과 구분해 확인하세요.</p>}
    {intent!=='deadline'&&intent!=='outcome'&&n.kind==='support'&&!closed&&<p>공고상 접수 기간 · {noticePeriod(n)}</p>}
    {intent==='current'&&<p className="mentor-note">{recruitment?recruitmentLabel(recruitment)+' 기준으로 찾았습니다.':'수록한 공고의 날짜를 기준으로 찾았습니다.'} 마감 시각, 정정 여부와 실제 접수 가능 여부를 원문에서 확인하세요.</p>}
    {intent==='eligibility'&&<p className="mentor-note">제시된 조건만으로 신청 자격을 확정할 수 없습니다.</p>}
    {intent==='benefit'&&<p className="mentor-note">수록한 지원 범위입니다. 실제 개인별 지급 금액과 선정 여부는 기관 안내에서 확인하세요.</p>}
    {(intent==='prepare'||intent==='documents'||intent==='application')&&<p className="mentor-note">준비 체크와 실제 필수 제출서류·접수 경로는 다를 수 있습니다. 공식 원문에서 확인하세요.</p>}
    {intent==='outcome'&&<p className="mentor-note">결과 발표 일정과 사용자가 기록한 다음 확인일은 서로 다른 정보입니다.</p>}
  </>
}

function WorkProgress({work}:{work:MentorWork}) {
  const {item,stage,checked,total,pending,next,obligations}=work
  const benefit=item.kind==='benefit'
  const earliest=obligations?.find(obligation=>obligation.due)
  const warning=sourceReviewMessage(work.sourceReview)
  const period=noticePeriodState(item.n,dateToday()).state
  const benefitReview=benefit&&(period==='past'||period==='upcoming'||period==='undated')
  return <section className="mentor-work-progress" aria-label="현재 판본의 준비 기록">
    <h4>{benefit?'제도 확인 기록':stage==='awarded'||stage==='done'?'선정 후 확인 기록':'신청 준비 기록'}</h4>
    <p>{stage?applicationStages[stage]+' · ':''}확인 {checked} / {total}</p>
    {work.missing?.length&&<p><strong>직접 선택한 미준비 서류</strong> · {work.missing.join(', ')}</p>}
    {stage==='applied'?<p>선정 결과와 후속 안내를 확인하세요.</p>:
      stage==='done'||stage==='declined'?<p>이 자료는 관리가 끝났거나 미선정으로 기록되어 있습니다.</p>:
      obligations?.length?<>
        {earliest?.due&&<p><strong>가장 빠른 의무 기한</strong> · {awardLabels[earliest.kind]} {fmt(earliest.due)}</p>}
        <h4>미완료 의무</h4>
        <ul>{obligations.map(obligation=><li key={obligation.kind}>
          {obligation.task} · {obligation.due?<time dateTime={obligation.due}>{fmt(obligation.due)}</time>:'기한 미기록'}
        </li>)}</ul>
      </>:
      warning||benefitReview?<p><strong>먼저 원문 확인</strong> · 최신 조건과 접수 또는 이용 여부를 확인하세요.{pending.length>0&&' 기록한 미확인 항목 '+pending.length+'개'}</p>:
      pending.length?<p><strong>다음 할 일</strong> · {pending[0]}</p>:
      work.missing?.length?<p>선택한 서류의 양식과 제출 방법을 원문에서 확인하세요.</p>:
      <p>기록된 확인 항목을 마쳤습니다. {benefit?(next?'직접 기록한 제도 확인일에 최신 안내를 확인하세요.':'기관의 최신 이용 안내를 확인하세요.'):stage==='awarded'?'협약과 후속 보고 일정을 확인하세요.':'실제 제출 서류와 기관 안내를 확인하세요.'}</p>}
    {next&&<p>{benefit?'기록한 제도 확인일':'기록한 다음 확인일'} · <time dateTime={next}>{fmt(next)}</time>{benefit&&' (직접 기록)'}</p>}
    <a className="mentor-continue" href={workHref(item.href,item.n.version,work.target)}>기록 이어서 확인 <ArrowRight size={15} aria-hidden="true"/></a>
  </section>
}

function PersonalAnswer({personal}:{personal:PersonalAdvice}) {
  const next=personal.mode==='next'
  return <section className="mentor-answer mentor-personal-answer" aria-live="polite">
    <h2>{next?'내 신청 준비 기록에서 다음 할 일':'내 조건에 맞는 추천'}</h2>
    {!personal.rows.length?<div className="mentor-empty">
      {next?'현재 이어서 확인할 신청·선정 후 또는 제도 확인 기록을 찾지 못했습니다. 자료 상세에서 확인 항목이나 개인 확인일을 기록해 주세요.':
        '현재 맞춤 설정과 대조해 추천할 자료가 없습니다. 마이페이지에서 설정을 확인하거나 다른 조건으로 질문해 주세요.'}
    </div>:<>
      {personal.rows.map(({work,recommendation})=>{
        const {item}=work
        const source=noticeSource(item.n)
        const warning=sourceReviewMessage(work.sourceReview)
        const period=noticePeriodState(item.n,dateToday())
        return <article className="mentor-personal-item" key={item.id}>
          <p className="mentor-personal-meta">{categories[item.kind]} · {item.agency} · 등록판 v{item.n.version}</p>
          <h3><a href={item.href}>{item.title} <ChevronRight size={18}/></a></h3>
          <p>{item.kind==='benefit'?'공식 이용 일정 · ':work.stage==='awarded'||work.stage==='applied'?'공고 접수 기간 · ':''}{noticePeriod(item.n)}{item.kind==='benefit'&&period.state==='past'&&' · 안내상 이용 기간 종료'}{item.kind==='benefit'&&period.state==='upcoming'&&' · 이용 예정'}</p>
          {warning&&<p className="mentor-personal-warning">{warning} · 수록 당시 안내를 최신 원문과 대조하세요.</p>}
          {recommendation&&<>
            <div className="mentor-personal-why">
              <h4>추천 이유</h4>
              {recommendation.interests.length>0&&<p>관심 분야 · {recommendation.interests.map(p=>purposes[p]).join(', ')}</p>}
              {recommendation.audienceReference&&<p>대상 안내 · {describe(item.n).target}</p>}
              {recommendation.matched.length>0&&<ul>{recommendation.matched.map((r,index)=><li key={index}>{r.label} · {r.detail}</li>)}</ul>}
            </div>
            <div className="mentor-personal-verify">
              <h4>추가 확인</h4>
              {recommendation.unverified.length>0?<ul>{recommendation.unverified.map((r,index)=><li key={index}>{r.detail}</li>)}</ul>:
                <p>세부 신청 자격과 기관의 실제 접수 조건을 확인하세요.</p>}
            </div>
          </>}
          <WorkProgress work={work}/>
          {source&&<div className="mentor-source"><span>{formatCheckedDate(source.checked)} 확인</span>
            <a href={source.url} target="_blank" rel="noopener noreferrer">{source.label} 원문 <ExternalLink size={15}/></a></div>}
        </article>
      })}
      <p className="mentor-note">현재 수록된 공개 자료와 회원이 기록한 상태를 대조합니다. 공고의 실제 신청 자격·마감 시각·선정 여부와 제도의 이용 조건·공식 일정을 해당 기관에서 확인하세요.</p>
    </>}
  </section>
}

function Answer({reply,ask}:{reply:Reply;ask:(q:string)=>void}) {
  const {catalog}=useApp()
  if(reply.day!==dateToday()&&!reply.blocked&&!reply.review)return <div className="mentor-answer mentor-empty" role="status">
    한국 날짜가 바뀌었습니다. 최신 일정과 신청 조건을 확인하려면 다시 질문해 주세요.
  </div>
  if(reply.review) return <MentorReviewAnswer review={reply.review}/>
  if(reply.personal) return <PersonalAnswer personal={reply.personal}/>
  const [item,...related]=reply.suggestions
  if(reply.intent==='overlap')return <section className="mentor-answer mentor-response" aria-live="polite">
    <div className="answer-tag"><Sparkles size={17}/>중복 수혜·동시 이용 확인</div>
    <h2>각 원문에서 중복·제외 조건을 확인하세요</h2>
    <p>등록 자료만으로 중복 수혜나 동시 이용 자격을 판단하지 않습니다. 각 원문의 중복 지원·수혜 이력·동시 수행·신청 제한과 협약 조건을 비교하고 담당기관에 확인하세요.</p>
    {item?<ul className="mentor-overlap-sources">{reply.suggestions.map(record=>{
      const source=record.kind==='law'?undefined:noticeSource(record.n)
      let status:string
      if(record.kind==='law')status=sourceReviewMessage(sourceReview(record.edition.record.checked_at,reply.day,record.edition.record.published))??'판본 확인'
      else {
        const period=noticePeriodState(record.n,reply.day)
        status=period.state==='cancelled'?withdrawalLabel(record.n):period.state==='past'?
          record.kind==='benefit'?'이용 기간 종료':'접수 종료':
          sourceReviewMessage(noticeSourceReview(record.n,reply.day))??'등록판 v'+record.n.version
      }
      return <li key={record.id}><a href={record.href}>{record.title}</a> · {status}
        {source&&<span> · <a href={source.url} target="_blank" rel="noopener noreferrer">{source.label} 원문</a></span>}</li>
    })}</ul>:<p>두 사업 또는 제도의 정확한 공고명을 함께 적어 주세요.</p>}
    {item&&reply.suggestions.length===1&&<p>두 번째 사업 또는 제도의 정확한 이름을 알려 주면 두 원문을 함께 확인할 수 있습니다.</p>}
    <p className="mentor-note">원문에 명시된 조건과 기관의 답변을 기준으로 확인해야 합니다.</p>
  </section>
  const clarification=reply.clarification&&{
    estimate:'선정 여부와 실제 지급 금액은 기관의 검토 결과에서 확인해야 합니다. 공고명을 함께 질문하면 등록된 지원 내용과 확인할 조건을 안내합니다.',
    mixed:'지원 자료와 법령 검토가 한 질문에 함께 들어 있습니다. 필요한 지원과 검토할 법령을 각각 질문해 주세요.',
    'multiple-laws':'검토할 법령이 둘 이상 포함되어 있습니다. 법령명과 궁금한 조문을 각각 질문해 주세요.',
    edition:'요청하신 연도의 일치하는 등록 판본·조문을 찾지 못했습니다. 해당 시점에 적용할 판본은 공식 원문에서 확인하세요.',
    topic:'검토할 법령명이나 사업명, 조문 또는 필요한 지원을 구체적으로 적어 주세요.',
    region:'질문에 여러 지역이 포함되어 있습니다. 지금 찾을 지역 하나를 알려 주세요.',
    audience:'질문에 여러 신청 대상이 포함되어 있습니다. 지금 찾을 신청 대상 하나를 알려 주세요.',
    date:'신청 가능한 기간 또는 마감일까지 확인하실 날짜를 하나씩 알려 주세요. 예: 다음 주 마감 공고, 다음 달 신청 가능한 지원사업.',
    constraints:'질문에 적은 지역 또는 지원 대상의 조건과 일치하는 근거를 등록 자료에서 찾지 못했습니다. 지역과 대상별 최신 공식 안내를 확인하세요.',
    updated:'질문에 연결된 등록 판본이 변경되었습니다. 현재 자료를 기준으로 다시 질문해 주세요.',
    overlap:'중복 수혜 또는 동시 이용 여부는 등록 자료만으로 자격을 확정하지 않습니다. 확인할 두 공고나 제도의 이름을 함께 적어 주세요.',
    detail:'확인할 항목이 여러 개 섞여 있습니다. 제출 서류, 접수 경로, 신청 후 결과·처리 일정, 접수 마감 중 하나를 골라 질문해 주세요.',
  }[reply.clarification]
  if(!item) return <div className="mentor-answer mentor-empty" role="status">
    {reply.blocked?'민감한 정보로 보이는 내용이 있어 질문을 처리하지 않았습니다. 개인 정보나 인증 정보를 빼고 질문해 주세요.':
    clarification??(reply.intent==='current'?'수록한 자료 중 '+(reply.recruitment?recruitmentLabel(reply.recruitment):'요청한 기간')+(reply.region||reply.audience?'과 지역·대상 조건':'')+'에 해당하는 모집 공고가 없습니다. 새로운 공고는 공식 사이트에서 확인하세요.':
    '이 질문과 일치하는 자료를 찾지 못했습니다. 아래 예시처럼 사업명이나 지역, 창업 단계, 필요한 지원을 함께 적어 보세요.')}
  </div>
  const withdrawn=item.kind!=='law'&&noticePeriodState(item.n,reply.day).state==='cancelled'
  const source=item.kind==='law'?{label:'국가법령정보센터',url:item.edition.record.url,checked:item.edition.record.checked_at}:noticeSource(item.n)
  const follow=item.kind==='law'?['시행일은?','무엇을 점검해?']:
    item.kind==='policy'?['지원 대상은?','어디서 신청해?','결과 일정은?']:['지원 대상은?','혜택은?','언제까지야?','필요 서류는?','어디서 접수해?','결과 일정은?']
  return <div className="mentor-answer" aria-live="polite">
    <section className="mentor-response">
      <div className="answer-tag"><Sparkles size={17}/>{withdrawn?'등록 기록':reply.recruitment?.mode==='opening'?'공고상 접수 시작일 순':labels[reply.intent]} · {categories[item.kind]}</div>
      <h2><a href={item.href}>{item.title} <ChevronRight size={20}/></a></h2>
      <Guidance {...reply} item={item}/>
      {reply.work&&<WorkProgress work={reply.work}/>}
      {source&&<div className="mentor-source"><span>{formatCheckedDate(source.checked)} 확인</span>
        <a href={source.url} target="_blank" rel="noopener noreferrer">{source.label} 원문 <ExternalLink size={15}/></a></div>}
    </section>
    {!withdrawn&&<div className="mentor-follow">{follow.map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}</div>}
    {!!related.length&&<section className="read-more"><h2>함께 확인할 자료</h2>
      {related.map(other=><a key={other.id} href={other.href}><span>
        {relatedStatus(other,reply.day,catalog.editions)}</span>
        {other.title}{reply.intent==='current'&&other.kind==='support'&&other.n.start&&reply.recruitment?.mode==='opening'&&' · '+fmt(other.n.start)+' 접수 시작'}{reply.intent==='current'&&other.kind==='support'&&other.n.end&&' · '+fmt(other.n.end)+' 마감'}<ArrowRight size={16}/></a>)}
    </section>}
  </div>
}

function relatedStatus(item:Item,today:string,editions:Edition[]) {
  if(item.kind==='law') {
    if(sourceReview(item.edition.record.checked_at,today,item.edition.record.published).status!=='fresh')return '원문 재확인 필요'
    const status=lawEditionStatus(editions.filter(edition=>registeredLaw(edition,today)),item.edition,today)
    return status==='upcoming'?'시행 예정':status==='historical'?'이전 판본':status==='ambiguous'?'판본 확인':categories.law
  }
  const period=noticePeriodState(item.n,today)
  if(period.state==='cancelled')return withdrawalLabel(item.n)
  if(period.state==='past')return item.kind==='benefit'?'이용 기간 종료':'접수 종료'
  if(noticeSourceReview(item.n,today).status!=='fresh')return '원문 재확인 필요'
  if(period.state==='upcoming')return item.kind==='benefit'?'이용 예정':'모집 예정'
  return categories[item.kind]
}

const personalQuestions=[
  '내 조건에 맞는 지원사업과 지원제도를 추천해줘',
  '내 신청 준비 기록에서 다음 할 일을 알려줘',
]
const reviewQuestions=[
  '내가 해야 할 정책 검토',
  '내 검토 기한을 알려줘',
  '내 검토 근거 다시 확인',
  '우리 기업에 무슨 법이 적용되나요',
]

export function Mentor({items,store}:{items:Item[];store:ReturnType<typeof useDesk>}) {
  const records=useMemo(()=>items.filter(publicItem),[items])
  const recordById=useMemo(()=>new Map(records.map(item=>[item.id,item])),[records])
  const adviseRecords=useMemo(()=>createMentorAdvisor(records),[records])
  const {catalog,data}=useApp()
  const {desk,account}=store
  const preferences=desk.profiles[desk.company].preferences
  const initialSession=useRef({marker:memberHint(),workspace:account?.member?.workspaceId??''})
  const invalidated=useRef(false)
  const currentWorkspace=account?.member?.workspaceId??''
  const [sessionInvalid,setSessionInvalid]=useState(false)
  const [personalEnabled,setPersonalEnabled]=useState(true)
  const [reviewEnabled,setReviewEnabled]=useState(false)
  const sameIdentity=initialSession.current.marker===memberHint()&&initialSession.current.workspace===currentWorkspace
  const privateSession=!!account?.member&&!!initialSession.current.marker&&sameIdentity&&!sessionInvalid&&account.status!=='loading'
  const personalAvailable=privateSession&&!!preferences
  const personalized=personalAvailable&&personalEnabled
  const reviewAvailable=privateSession&&account?.status==='saved'&&!personalAudience(preferences?.audience)
  const reviewSelected=reviewAvailable&&reviewEnabled
  const [contextId,setContextId]=useState(()=>new URLSearchParams(location.search).get('item')??undefined)
  const context=contextId?recordById.get(contextId):undefined
  const [input,write]=useState('')
  const [reply,setReply]=useState<Reply>()
  function clearMemory() {
    setContextId(undefined);write('');setReply(undefined);setReviewEnabled(false)
  }
  function invalidateMemory() {
    if(invalidated.current)return
    invalidated.current=true
    setSessionInvalid(true)
    clearMemory()
  }
  useLayoutEffect(()=>{
    function checkMarker(){
      if(initialSession.current.marker===memberHint())return
      invalidateMemory()
    }
    checkMarker()
    const cookies=window.cookieStore
    cookies?.addEventListener('change',checkMarker)
    window.addEventListener('focus',checkMarker)
    window.addEventListener('pageshow',checkMarker)
    document.addEventListener('visibilitychange',checkMarker)
    return ()=>{
      cookies?.removeEventListener('change',checkMarker)
      window.removeEventListener('focus',checkMarker)
      window.removeEventListener('pageshow',checkMarker)
      document.removeEventListener('visibilitychange',checkMarker)
    }
  },[])
  useLayoutEffect(()=>{
    if(currentWorkspace!==initialSession.current.workspace){
      invalidateMemory()
    }else if(currentWorkspace&&account?.status==='loading')clearMemory()
  },[currentWorkspace,account?.status])
  function clear(){
    setContextId(undefined);write('');setReply(undefined)
    history.replaceState(null,'',webPath("/mentor"))
  }
  function ask(q:string,selected=context) {
    if(!q.trim()) return
    const sameMarker=initialSession.current.marker===memberHint()
    if(!sameMarker&&!sessionInvalid) {
      selected=undefined
      invalidateMemory()
    }
    const questionDay=dateToday()
    const advice=adviseRecords(q,selected?.id,questionDay,personalized&&sameMarker?{desk,services:data.services}:undefined,
      reviewSelected&&sameMarker?{desk,services:data.services,editions:catalog.editions}:undefined)
    const first=advice.suggestions[0]
    if(advice.personal||advice.review) setContextId(undefined)
    else if(advice.intent==='overlap'&&advice.suggestions.length) setContextId(advice.suggestions.at(-1)!.id)
    else if(first) setContextId(first.id)
    else if(!advice.blocked)setContextId(undefined)
    write('')
    const text=compactMentorText(q)
    const sameLaw=first?.kind==='law'&&reply?.suggestions[0]?.kind==='law'&&first.id===reply.suggestions[0].id&&sameMentorEdition(first,reply.suggestions[0])
    const contextualLaw=sameLaw&&!!mentorFollowup(text,true)
    const articleRef=first?.kind==='law'?(mentorArticle(text)??(contextualLaw?reply?.articleRef:undefined)):undefined
    const criteria=first?(articleRef?articleMatches(articleRef,first):contextualLaw&&reply?reply.criteria:articleMatches(q,first)):[]
    setReply({...advice,day:questionDay,criteria,articleRef,
      idea:!!first&&/아이디어/.test(q)&&first.id.startsWith('modoo-')&&['prepare','recommend'].includes(advice.intent)})
  }
  function togglePersonal(){
    if(personalEnabled) {
      setReviewEnabled(false)
      setReply(current=>current?.personal||current?.review?undefined:current?{...current,work:undefined}:current)
    }
    setPersonalEnabled(value=>!value)
  }
  function toggleReview(){
    if(initialSession.current.marker!==memberHint()){invalidateMemory();return}
    setReply(current=>current?.review?undefined:current)
    setReviewEnabled(value=>!value)
  }
  const today=dateToday()
  const recentPersonal=useMemo(()=>personalized&&reply?.personalRequest&&reply.day===today?
    memberAdvice(reply.personalRequest,records,{desk,services:data.services},today):undefined,
  [personalized,reply?.personalRequest,reply?.day,today,records,desk,data.services])
  let visibleReply=!sameIdentity&&!sessionInvalid?undefined:reply
  if(visibleReply?.review?.access==='selected') {
    visibleReply=reviewSelected?{...visibleReply,review:memberReviewAdvice(visibleReply.review.mode,records,
      {desk,services:data.services,editions:catalog.editions},dateToday())}:undefined
  }
  if(!personalized)visibleReply=visibleReply?.personal?undefined:visibleReply?.work?{...visibleReply,work:undefined}:visibleReply
  if(visibleReply?.personal&&recentPersonal)visibleReply={...visibleReply,personal:recentPersonal,suggestions:recentPersonal.rows.map(row=>row.work.item)}
  if(visibleReply&&!visibleReply.personal&&!visibleReply.review&&visibleReply.suggestions.length) {
    const previous=visibleReply.suggestions
    const current=previous.map(item=>recordById.get(item.id))
    if(current.some((item,index)=>!item||item.kind!==previous[index].kind||!sameMentorEdition(item,previous[index]))) {
      visibleReply={...visibleReply,suggestions:[],criteria:[],work:undefined,clarification:'updated'}
    } else {
      const suggestions=current as Item[]
      const work=visibleReply.work&&personalized?mentorWork(suggestions[0],desk,today,
        visibleReply.work.stage==='awarded'||visibleReply.work.stage==='applied'):undefined
      visibleReply={...visibleReply,suggestions,work}
    }
  }
  return <section className="mentor-page">
    <div className="mentor-intro">
      <span><Sparkles size={19}/>AI 멘토</span>
      <h1>{context?'이 자료에서 궁금한 점이 있나요?':'창업과 정책, 어디부터 시작할까요?'}</h1>
      <p>질문을 브라우저에서 분류해 공개 자료와 준비할 일을 안내합니다.</p>
    </div>
    <div className="mentor-stage">
      {context&&<div className="mentor-context">
        <a href={context.href}>{context.title} <ChevronRight size={16}/></a>
        <button onClick={clear}><RotateCcw size={15}/>새 질문</button>
      </div>}
      <form onSubmit={e=>{e.preventDefault();ask(input)}}>
        <textarea maxLength={500} rows={2} value={input} aria-label="멘토에게 질문" autoComplete="off" spellCheck={false}
          placeholder={context?'예를 들어, 무엇을 준비해야 해?':'예를 들어, 예비창업자가 받을 수 있는 지원을 알려줘'}
          onChange={e=>write(e.target.value)} onKeyDown={e=>{
            if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask(input)}
          }}/>
        <button aria-label="질문 보내기" disabled={!input.trim()}><ArrowUp size={24}/></button>
      </form>
      <p className="mentor-privacy"><LockKeyhole size={15}/>질문은 저장하거나 외부로 보내지 않습니다. 개인 정보는 입력하지 마세요.</p>
      {personalAvailable&&preferences&&<section className="mentor-personal-controls" aria-label="멘토 맞춤 질문">
        <div className="mentor-personal-head">
          <span>내 맞춤 설정을 멘토에 활용</span>
          <button type="button" role="switch" aria-label="AI 멘토 개인화" aria-checked={personalized} onClick={togglePersonal}>
            <span className="mentor-switch-track" aria-hidden="true"/>{personalized?'켜짐':'꺼짐'}
          </button>
        </div>
        {personalized&&<>
          <p>{audiences[preferences.audience]} · {preferences.interests.length?preferences.interests.map(p=>purposes[p]).join(', '):'모든 관심 분야'}</p>
          <div className="mentor-personal-prompts">
            {personalQuestions.map(q=><button type="button" key={q} onClick={()=>ask(q)}>{q}<ArrowRight size={16} aria-hidden="true"/></button>)}
          </div>
        </>}
      </section>}
      {reviewAvailable&&<section className="mentor-review-controls" aria-label="멘토 기록 참고">
        <div className="mentor-personal-head">
          <span><Scale size={17} aria-hidden="true"/>내 정책·법령 검토 기록 참조</span>
          <button type="button" role="switch" aria-label="내 검토 기록 참조" aria-checked={reviewSelected} onClick={toggleReview}>
            <span className="mentor-switch-track" aria-hidden="true"/>{reviewSelected?'켜짐':'꺼짐'}
          </button>
        </div>
        <p>이 페이지에서 켜는 동안 현재 진행 중인 기업 검토 기록의 기한, 후속 확인과 공개 근거를 안내합니다.</p>
        {reviewSelected&&<div className="mentor-personal-prompts">
          {reviewQuestions.map(question=><button type="button" key={question} onClick={()=>ask(question)}>
            {question}<ArrowRight size={16} aria-hidden="true"/>
          </button>)}
        </div>}
      </section>}
      {visibleReply&&<Answer reply={visibleReply} ask={ask}/>}
      {context&&!visibleReply&&context.kind!=='law'&&noticePeriodState(context.n,today).state==='cancelled'&&<p className="mentor-privacy">{withdrawalMessage(context.n)}</p>}
      {context&&!visibleReply&&(context.kind==='law'||noticePeriodState(context.n,today).state!=='cancelled')&&<div className="mentor-follow">
        {(context.kind==='law'?['시행일은?','무엇을 점검해?']:['지원 대상은?','혜택은?','언제까지야?','무엇을 준비해야 해?'])
          .map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}</div>}
      {!visibleReply?.review&&!visibleReply?.suggestions.length&&!context&&<div className="mentor-prompts">
        {starters.map(([Icon,label,q])=><button key={q} onClick={()=>ask(q)}>
          <span><Icon size={20}/>{label}</span>{q}<ArrowRight size={17}/></button>)}
      </div>}
    </div>
  </section>
}

function sameMentorEdition(current:Item,previous:Item) {
  if(current.kind==='law'||previous.kind==='law')return current.kind==='law'&&previous.kind==='law'&&
    current.edition.record.serial===previous.edition.record.serial&&current.edition.pack===previous.edition.pack
  return current.n.version===previous.n.version&&current.n.status===previous.n.status&&current.n.local?.status===previous.n.local?.status
}
