import {useEffect, useState} from 'react'
import {dateToday} from './logic'

// Keep the whole page on the same Korean calendar day, including visitors.
// Focus and visibility events catch suspended tabs without network polling.
export function useKoreanDay(){
  const [day,update]=useState(dateToday)
  useEffect(()=>{
    let timer:number|undefined
    const refresh=()=>{
      window.clearTimeout(timer)
      const today=dateToday()
      update(today)
      // The next Korean midnight falls at 15:00 UTC on today's Korean date.
      const remaining=Date.parse(today+'T15:00:00Z')-Date.now()
      timer=window.setTimeout(refresh,Math.max(50,Math.min(remaining+20,60_000)))
    }
    refresh()
    window.addEventListener('pageshow',refresh)
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{
      window.clearTimeout(timer)
      window.removeEventListener('pageshow',refresh)
      window.removeEventListener('focus',refresh)
      document.removeEventListener('visibilitychange',refresh)
    }
  },[])
  return day
}
