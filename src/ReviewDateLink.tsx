import type { MouseEvent, ReactNode } from 'react'
import { navigateToReview } from './reviewNavigation'
import type { ReviewDate } from './reviewSchedule'

export function ReviewDateLink({event,marker,className,children}:{
  event:ReviewDate;marker:string;className:string;children:ReactNode
}) {
  function visit(click:MouseEvent<HTMLAnchorElement>){
    if(click.defaultPrevented||click.button!==0||click.ctrlKey||click.shiftKey||click.altKey||click.metaKey)return
    click.preventDefault()
    navigateToReview(event.href,event.reviewKey,marker)
  }
  return <a className={className} href={event.href} onClick={visit}
    aria-label={[event.title,event.label,event.date,event.task].join(' · ')}>{children}</a>
}
