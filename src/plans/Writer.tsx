// =============================================================================
// 파일명: Writer.tsx
// 경로: src/plans/Writer.tsx
// 목적: 목적별 작성 순서와 증빙·예산 검토를 초안 미리보기와 연결함
// 작성자: AI전략팀
// 작성일: 2026-12-26
// 수정일: 2026-12-27
// =============================================================================
import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { ArrowRight, Download, Printer } from 'lucide-react'
import type { Notice } from '../company'
import { download } from './calendar'
import {
  classic,
  names,
  obstacles,
  purposes,
  readGuide,
  stages,
  writingOrder,
  type Guide,
  type Section,
} from './guide'
import {
  answerCount,
  askKey,
  budget,
  draft,
  ideaOutline,
  markdown,
  pageReview,
  prompts,
  psst,
  reviewIssues,
  tips,
  type Answers,
  type Plan,
} from './psst'
import { budgetKeys, lineKeys, stageNames } from './evidence'
import { financeMarkets, financeYears } from './finance'
import { diagramFields, diagramModel, type DiagramKind } from './diagram'
import { CompletenessPanel } from './CompletenessPanel'
import type { ReviewTarget } from './completeness'
import { useDiscoveryState } from '../useDiscoveryState'
import { initialWriterPosition, restoreWriterPosition, writerPositionAt, type WriterPosition } from './writerPosition'

const memberWeb = import.meta.env.MODE === 'web'

function Setup({ guide, start, cancel }: { guide?: Guide; start: (g: Guide) => void; cancel: () => void }) {
  const [choices, choose] = useState<Record<string, string>>(guide ?? (memberWeb ? {purpose:'grant'} : {}))
  const ready = readGuide(choices)
  function options(field: keyof Guide, label: string, items: Record<string, string | readonly string[]>) {
    return (
      <fieldset>
        <legend>{label}</legend>
        <div className="plan-choices">
          {Object.entries(items).filter(([value])=>!memberWeb||field!=='purpose'||value==='grant').map(([value, option]) => {
            const [name, hint] = typeof option === 'string' ? [option] : option
            return (
              <label key={value}>
                <input
                  type="radio"
                  name={field}
                  value={value}
                  required
                  checked={choices[field] === value}
                  onChange={() => choose({ ...choices, [field]: value })}
                />
                <span>
                  {name}
                  {hint && <small>{hint}</small>}
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>
    )
  }
  return (
    <form
      className="plan-panel plan-fields"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) start(ready)
      }}
    >
      {options('purpose', '어떤 용도로 쓰나요?', purposes)}
      {options('stage', '현재 사업 단계는 어디에 가깝나요?', stages)}
      {options('focus', '어디서부터 시작할까요?', obstacles)}
      <div className="plan-row">
        <p>
          {ready
            ? writingOrder(ready)
                .slice(0, 2)
                .map((k) => names[k])
                .join(' → ') + ' 순서로 시작합니다.'
            : '세 항목을 선택하면 질문과 작성 순서를 맞춰 드립니다.'}
        </p>
        {guide && (
          <button type="button" className="btn" onClick={cancel}>
            작성으로 돌아가기
          </button>
        )}
        <button className="btn primary" disabled={!ready}>
          맞춤 작성 시작 <ArrowRight size={16} />
        </button>
      </div>
    </form>
  )
}

function Diagram({ a, kind }: { a: Answers; kind: DiagramKind }) {
  if (!diagramFields[kind].groups.some((group) => group.nodes.some((node) => a[node.key]?.trim())))
    return null
  const model = diagramModel(a, kind)
  return (
    <figure className="plan-figure">
      <figcaption>{model.title}</figcaption>
      {model.groups.map((group) => (
        <div key={group.title}>
          {group.nodes.map((node) => (
            <span key={node.label}>
              <b>{node.label}</b>
              {node.value}
            </span>
          ))}
        </div>
      ))}
    </figure>
  )
}

type FieldsProps = {
  a: Answers
  g: Guide
  section: Section
  update: (patch: Answers) => void
  go: (section: Section) => void
}
function Fields({ a, g, section, update, go }: FieldsProps) {
  const [warning, warn] = useState('')
  const gov = g.purpose === 'grant'
  function field(key: string, label: string, hint = '', limit = 3000, rows = 0, numeric = false) {
    const props = {
      'data-answer': key,
      placeholder: hint,
      maxLength: limit,
      value: a[key] || '',
      onChange: (e: { target: { value: string } }) => {
        const value = e.target.value
        if (['grant', 'self', 'limit', 'pages'].includes(key) && !/^\d*$/.test(value))
          return warn('0 이상의 정수를 입력하세요.')
        warn('')
        update({ [key]: value })
      },
    }
    return (
      <label className="field" key={key}>
        {label}
        {rows ? (
          <textarea {...props} rows={rows} />
        ) : (
          <input {...props} inputMode={numeric ? 'numeric' : 'text'} />
        )}
      </label>
    )
  }
  const amount = (key: string, label: string, len = 12) =>
    field(key, label + ' (만 원)', '미입력과 0 구분', len, 0, true)
  const index = classic.indexOf(section)
  const keys = lineKeys(index)
  const focus = prompts(g)
  function diagram(kind: DiagramKind) {
    const schema = diagramFields[kind]
    return (
      <details>
        <summary>{schema.title}</summary>
        <div className="plan-fields">
          {schema.groups
            .flatMap((group) => group.nodes)
            .map((node) => field(node.key, node.question, node.placeholder, 40))}
        </div>
      </details>
    )
  }
  let content: ReactNode
  if (index >= 0)
    content = (
      <>
        {psst[index].items.map(([key, , q, hint]) => field(key, focus[key] || q, hint, 3000, 3))}
        <details className="plan-evidence">
          <summary>평가 기준·증빙·일정</summary>
          <div className="plan-fields">
            {field(keys.criteria, gov ? '공고 요건·가점 메모' : '검토 기준', '평가표 항목명과 조건', 1000)}
            {field(keys.evidence, '증빙 위치', '문서명·출처·쪽수', 1200)}
            {field(keys.schedule, '일정과 산출물', '월별·분기별 계획', 500)}
            <small>원문에서 확인한 내용을 적어 주세요. 점수와 신청 자격은 계산하지 않습니다.</small>
          </div>
        </details>
        {index === 1 ? diagram('build') : index === 2 ? diagram('bm') : null}
      </>
    )
  else if (section === 'budget')
    content = (
      <>
        <div className="plan-pair">
          {amount('grant', gov ? '신청 희망액' : '요청 자금', 8)}
          {amount('self', gov ? '자부담' : '자체 자금', 8)}
        </div>
        <b>{budget(a, gov)}</b>
        {stageNames.map((_, i) => {
          const k = budgetKeys(i)
          return (
            <section key={i} className="plan-fields">
              <h3>예산 행 {i + 1}</h3>
              <div className="plan-pair">
                <label className="field">
                  PSST 단계
                  <select
                    data-answer={k.stage}
                    value={a[k.stage] || ''}
                    onChange={(e) => update({ [k.stage]: e.target.value })}
                  >
                    <option value="">단계 선택</option>
                    {stageNames.map((s, j) => (
                      <option value={j} key={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                {field(k.item, '비목', '인건비', 80)}
                {amount(k.amount, '금액', 10)}
                {field(k.basis, '산출 근거', '2명 × 3개월 × 50만 원', 500)}
              </div>
            </section>
          )
        })}
      </>
    )
  else if (section === 'finance')
    content = (
      <>
        <h3>시장 규모와 산식</h3>
        {financeMarkets.map(({ name, key, formula, source }, i) => (
          <section key={key} className="plan-fields">
            {amount(key, name + ' · ' + ['전체 시장', '유효 시장', '초기 확보 목표'][i])}
            {field(formula, name + ' 산식', '대상 수 × 단가', 500)}
            {field(source, name + ' 출처·기준일', '자료명·문서 위치·기준일', 500)}
          </section>
        ))}
        <h3>고객 단위 수익과 비용</h3>
        <div className="plan-pair">
          {amount('finLtv', '고객 생애 가치 LTV')}
          {amount('finCac', '고객 획득 비용 CAC')}
        </div>
        {field('finLtvBasis', 'LTV 근거', '단위·기간·산식·출처', 700)}
        {field('finCacBasis', 'CAC 근거', '단위·기간·산식·출처', 700)}
        <h3>3개년 재무 전망</h3>
        {financeYears.map(({ name, revenue, cost, basis }) => (
          <section key={name} className="plan-fields">
            <div className="plan-pair">
              {amount(revenue, name + ' 매출')}
              {amount(cost, name + ' 비용')}
            </div>
            {field(basis, name + ' 매출·비용 근거', '산식·가정·자료 출처', 700)}
          </section>
        ))}
        {field('finRisk', '주요 위험', '', 1000, 2)}
        {field('finResponse', '대응 방안', '', 1000, 2)}
      </>
    )
  else
    content = (
      <>
        <button
          className="btn"
          onClick={() => {
            const summary = ideaOutline(a)
            if (!summary) return warn('본문을 먼저 작성하세요.')
            if (!a.summary?.trim() || confirm('기존 요약을 본문에서 가져온 내용으로 바꿀까요?'))
              update({ summary })
          }}
        >
          본문에서 요점 가져오기
        </button>
        {field('summary', '첫 장 핵심 요약', '고객의 문제, 산출물, 차별성, 수익 모델과 검증 목표', 3000, 4)}
        {field(askKey(g), purposes[g.purpose][2], '요청 규모와 근거', 3000, 3)}
        {!memberWeb&&<details>
          <summary>산출물 이미지 · PNG/JPEG 600KB 이하</summary>
          <input
            type="file"
            aria-label="산출물 이미지"
            accept="image/jpeg,image/png"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              if (file.size > 600000 || !['image/jpeg', 'image/png'].includes(file.type))
                return warn('600KB 이하 PNG 또는 JPEG를 선택하세요.')
              const reader = new FileReader()
              reader.onerror = () => warn('그림을 열 수 없습니다.')
              reader.onload = async () => {
                const image = new Image()
                image.src = String(reader.result)
                try {
                  await image.decode()
                } catch {
                  return warn('그림을 열 수 없습니다.')
                }
                warn('')
                update({ photo: image.src })
              }
              reader.readAsDataURL(file)
            }}
          />
          {a.photo && (
            <button className="btn small" onClick={() => update({ photo: '' })}>
              첨부 해제
            </button>
          )}
          {field('caption', '이미지 설명·출처', '시제품 화면, 작성일, 출처', 500, 2)}
        </details>}
        {field('format', '확인한 지정 서식', '공고명, 별첨 번호, 양식 버전과 쪽수 제외 규칙', 3000, 2)}
        <div className="plan-pair">
          {field('limit', '제한 쪽수', '', 4, 0, true)}
          {field('pages', '최종본 쪽수', '', 4, 0, true)}
        </div>
        <p>{pageReview(a)}</p>
        {!memberWeb&&<><h3>항목별 검토</h3>
        {reviewIssues(a, g).map(([key, text]) => (
          <button key={key} className="plan-fix" onClick={() => go(key)}>
            <b>{names[key]}</b> {text}
          </button>
        ))}</>}
      </>
    )
  return (
    <>
      {field('title', '아이템 이름', '무엇을 만들고 있나요?', 120)}
      {warning && (
        <p className="error" role="alert">
          {warning}
        </p>
      )}
      {content}
    </>
  )
}

function DraftPaper({blocks,a,preview}:{blocks:ReturnType<typeof draft>;a:Answers;preview?:Ref<HTMLDivElement>}) {
  return <div className="plan-paper" ref={preview} tabIndex={0} role="region" aria-label="사업계획서 초안 미리보기">
    {blocks.map((block,i)=><section key={i}>
      <h3>{block.heading}</h3>
      {block.lines.map((text,j)=>{
        const parts=/^\*\*(.*?)\*\* (.*)$/s.exec(text)
        return text&&<p key={j}>{parts?<><b>{parts[1]}</b> {parts[2]}</>:text}</p>
      })}
      {!memberWeb&&block.cover&&a.photo&&<figure>
        <img src={a.photo} alt="산출물"/>
        <figcaption>{a.caption}</figcaption>
      </figure>}
      {block.diagram&&<Diagram a={a} kind={block.diagram}/>}
    </section>)}
  </div>
}

export function ReadonlyWriter({n,plan,pending=false}:{n:Notice;plan:Plan;pending?:boolean}) {
  const guide=readGuide(plan.answers)
  if(!guide&&!plan.checks.some(Boolean))return <p className="plan-panel">이 판본에 작성된 초안이 없습니다.</p>
  return <>
    {memberWeb&&<CompletenessPanel plan={plan} guide={guide}/>}
    {guide?<section className="plan-panel plan-preview">
      <div className="plan-row"><h2>{pending?'저장되지 않은 검토용 초안':'저장된 검토용 초안'}</h2>{!memberWeb&&<span>{answerCount(plan)} / 12개 답변</span>}</div>
      <DraftPaper blocks={draft(n,plan,guide)} a={plan.answers}/>
    </section>:<p className="plan-panel">이 판본에 작성된 초안이 없습니다.</p>}
  </>
}

type WriterProps={n?:Notice;plan:Plan;update:(patch:Answers)=>void;restoreFocus?:boolean}
function WebWriter(props:WriterProps&{n:Notice}) {
  const fallback=initialWriterPosition(props.n,readGuide(props.plan.answers))
  const [position,setPosition]=useDiscoveryState('plan-position',fallback,restoreWriterPosition)
  return <WriterBody {...props} position={position} onPosition={setPosition}/>
}
export function Writer(props:WriterProps) {
  return memberWeb&&props.n?<WebWriter {...props} n={props.n}/>:<WriterBody {...props}/>
}

function WriterBody({n,plan,update,position,onPosition,restoreFocus=false}:WriterProps&{
  position?:WriterPosition;onPosition?:(position:WriterPosition)=>void
}) {
  const a = plan.answers
  const guide = readGuide(a)
  const [setup, show] = useState(false)
  const [part, select] = useState(()=>guide&&position?Math.max(0,writingOrder(guide).indexOf(position.section)):0)
  const steps = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const requestedPart=useRef<number|null>(null)
  const setupPanel=useRef<HTMLDivElement>(null)
  const fieldsPanel=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    // Only the footer's previous/next buttons request a heading focus.
    // Direct field jumps and history restoration have their own targets.
    const requested=requestedPart.current
    requestedPart.current=null
    if(requested===part)heading.current?.focus({preventScroll:true})
  },[part])
  function focusInput(input:HTMLElement|undefined|null){
    if(!input)return
    const details=input.closest<HTMLDetailsElement>('details')
    if(details)details.open=true
    input.focus({preventScroll:true})
    input.scrollIntoView({block:'center'})
  }
  function remember(section:Section,field?:string) {
    if(position&&onPosition)onPosition(writerPositionAt(position,section,field))
  }
  useLayoutEffect(()=>{
    const field=position?.field
    if(!restoreFocus||!field||!guide)return
    // An exact history position is only available in the current navigation
    // entry, including browsers without a usable Navigation Timing entry.
    const frame=requestAnimationFrame(()=>focusInput(fieldsPanel.current?.querySelector<HTMLElement>('[data-answer="'+field+'"]')))
    return ()=>cancelAnimationFrame(frame)
  },[])
  function jump(target:ReviewTarget){
    if(target.kind==='source'){
      focusInput(document.querySelector<HTMLElement>('.web-source-checks [data-plan-check="'+target.index+'"]'))
      return
    }
    if(!guide||setup){
      focusInput(setupPanel.current?.querySelector<HTMLElement>('input[name=stage]'))
      return
    }
    const i=writingOrder(guide).indexOf(target.section)
    if(i<0)return
    select(i)
    remember(target.section,target.key)
    requestAnimationFrame(()=>focusInput(fieldsPanel.current?.querySelector<HTMLElement>('[data-answer="'+target.key+'"]')))
  }
  if (!guide || setup)
    return (
      <><div ref={setupPanel}><Setup
        guide={guide}
        cancel={() => show(false)}
        start={(g) => {
          update(g)
          select(0)
          remember(writingOrder(g)[0])
          show(false)
        }}
      /></div>
      {memberWeb&&<CompletenessPanel plan={plan} guide={guide} jump={jump}/>}
      </>
    )
  const order = writingOrder(guide),
    section = order[part]
  const blocks = draft(n, plan, guide)
  const count = answerCount(plan)
  function go(i: number, fix = false) {
    if(!order[i])return
    select(i)
    remember(order[i])
    requestAnimationFrame(() => {
      steps.current?.scrollIntoView({ block: 'start' })
      const evidence = document.querySelector<HTMLDetailsElement>('.plan-evidence')
      if (fix && evidence) evidence.open = true
    })
  }
  function moveTo(i:number) {
    if(!order[i])return
    requestedPart.current=i
    go(i)
  }
  return (
    <>
      <div className="plan-row plan-tools">
        <span>
          {purposes[guide.purpose][0]} · {stages[guide.stage][0]}
        </span>
        <button className="btn small" onClick={() => show(true)}>
          작성 설정
        </button>
        {!memberWeb&&<button className="btn" onClick={() => window.print()}>
          <Printer size={16} />
          인쇄 / PDF
        </button>}
        {!memberWeb&&<button
          className="btn primary"
          onClick={() =>
            download(
              'Kguard-' + guide.purpose + '-' + (n?.id || 'free') + '-v' + (n?.version || 1) + '.md',
              markdown(blocks, a),
              'text/markdown',
            )
          }
        >
          <Download size={16} />
          초안 저장 .md
        </button>}
      </div>
      {memberWeb&&<CompletenessPanel plan={plan} guide={guide} jump={jump}/>}
      <div ref={steps} className="plan-steps">
        {order.map((step, i) => (
          <button key={step} aria-pressed={i === part} onClick={() => go(i)}>
            {names[step]}
          </button>
        ))}
      </div>
      <div className="plan-columns">
        <section className="plan-fields plan-panel" ref={fieldsPanel} onFocusCapture={event=>{
          const field=(event.target as HTMLElement).dataset.answer
          if(field)remember(section,field)
        }}>
          <h2 ref={heading} tabIndex={-1}>
            {part + 1}. {names[section]}
          </h2>
          <Fields
            key={section}
            a={a}
            g={guide}
            section={section}
            update={update}
            go={(target) => go(order.indexOf(target), true)}
          />
          <div className="plan-row">
            <button className="btn" disabled={!part} onClick={() => moveTo(part - 1)}>
              이전
            </button>
            <button
              className="btn primary"
              onClick={() => {
                if (part < order.length - 1) moveTo(part + 1)
                else {
                  preview.current?.scrollTo(0, 0)
                  preview.current?.focus({preventScroll:true})
                  preview.current?.scrollIntoView()
                }
              }}
            >
              {part < order.length - 1 ? '다음 · ' + names[order[part + 1]] : '첫 장 검토'}
              <ArrowRight size={15} />
            </button>
          </div>
        </section>
        <section className="plan-preview plan-panel">
          <div className="plan-row">
            <h2>{guide.purpose === 'grant' ? 'PSST' : purposes[guide.purpose][0]} 초안</h2>
            {!memberWeb&&<span>{count} / 12개 답변</span>}
          </div>
          {!memberWeb&&<progress aria-label="핵심 질문 답변 수" value={count} max={12} />}
          {(!memberWeb||classic.includes(section))&&<p className="plan-tip">{tips(a, guide, section)}</p>}
          <DraftPaper blocks={blocks} a={a} preview={preview}/>
        </section>
      </div>
    </>
  )
}
