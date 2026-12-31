import { ChevronLeft, ChevronRight } from 'lucide-react'
import { pageWindow } from './resultPage'
import { useDiscoveryState } from './useDiscoveryState'
import './result-pagination.css'

export function useResultPage(field:string) {
  return useDiscoveryState(field,1,(value,fallback)=>
    typeof value==='number'&&Number.isSafeInteger(value)&&value>0?value:fallback)
}

export function ResultPagination({label,total,page,onChange,size}:{
  label:string;total:number;page:number;onChange:(page:number)=>void;size?:number
}) {
  const {current,pages,start,end}=pageWindow(page,total,size)
  if(pages<=1)return null
  return <nav className="result-pagination" aria-label={label}>
    <button type="button" className="btn small" disabled={current===1} onClick={()=>onChange(current-1)}>
      <ChevronLeft size={17} aria-hidden="true"/> 이전
    </button>
    <span role="status">{start+1}–{end} / {total}건 <small>({current}/{pages}페이지)</small></span>
    <button type="button" className="btn small" disabled={current===pages} onClick={()=>onChange(current+1)}>
      다음 <ChevronRight size={17} aria-hidden="true"/>
    </button>
  </nav>
}
