import { useState } from 'react'
import { ArrowUp, Bookmark, ChevronRight, Search, Sparkles } from 'lucide-react'
import { FooterDialog, type FooterTopic } from './FooterDialog'
import { paths, webPath, type Section } from './library'
import './site-footer.css'

const quickLinks=[
  ['search','지원 찾기',Search],
  ['saved','내 보관함',Bookmark],
  ['mentor','AI 멘토',Sparkles],
] as const
const information=['서비스 소개','자료 기준','기록 보관 안내'] as const

export function BrandShield({small=false}:{small?:boolean}) {
  return <svg viewBox="0 0 36 40" width={small?23:30} height={small?26:34} aria-hidden="true">
    <path d="M18 0 34 6v10q0 15-16 24Q2 31 2 16V6Z" fill="#3f5add"/>
    <path d="m10 19 6 6 11-13" fill="none" stroke="#e1fe79" strokeWidth="4.5" strokeLinejoin="round"/>
  </svg>
}

function topOfPage() {
  document.querySelector<HTMLElement>('.home-top .home-logo')?.focus({preventScroll:true})
  window.scrollTo({top:0,behavior:'instant'})
}

export function SiteFooter({page,accounts,year}:{page:Section;accounts:boolean;year:string}) {
  const [topic,showTopic]=useState<FooterTopic>()
  return <>
    <nav className="site-quick" aria-label="빠른 메뉴">
      {quickLinks.map(([key,label,Icon])=><a key={key} href={webPath(paths[key])}
        aria-current={page===key?'page':undefined} aria-label={label+' 바로가기'} data-label={label}
        onClick={event=>{
          if(page!==key||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
          // Keep current filters and any unfinished mentor question.
          event.preventDefault()
          const main=document.getElementById('main-content')
          main?.focus({preventScroll:true})
          main?.scrollIntoView({block:'start'})
        }}>
        <Icon size={21} aria-hidden="true"/><span>{label}</span>
      </a>)}
    </nav>
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-links">
          <a className="footer-brand" href="/" aria-label="Kguard 첫 화면"><BrandShield small/>Kguard</a>
          <div className="footer-topics">{information.map(name=>
            <button key={name} type="button" aria-haspopup="dialog" onClick={()=>showTopic(name)}>{name}</button>)}</div>
          <button type="button" className="footer-directory" aria-haspopup="dialog" onClick={()=>showTopic('공식 사이트 모음')}>
            공식 사이트 모음 <ChevronRight size={16} aria-hidden="true"/>
          </button>
          <button type="button" className="footer-up" aria-label="맨 위로" onClick={topOfPage}>
            <ArrowUp size={18} aria-hidden="true"/>
          </button>
        </div>
        <div className="footer-end">
          <p>공공기관의 공개 자료를 정리한 민간 서비스입니다. 신청 자격과 일정은 최신 공식 안내에서 확인하세요.{' '}
            <a className="footer-sources" href={webPath(paths.sources)} aria-current={page==='sources'?'page':undefined}>자료 출처</a>
          </p>
          <small>© {year} Kguard</small>
        </div>
      </div>
    </footer>
    {topic&&<FooterDialog topic={topic} accounts={accounts} onClose={()=>showTopic(undefined)}/>}
  </>
}
