// =============================================================================
// 파일명: calendar.ts
// 경로: src/plans/calendar.ts
// 목적: 공고 조건과 마감일을 비교하고 작성 기록과 일정을 로컬에서 관리함
// 작성자: AI전략팀
// 작성일: 2026-12-20
// 수정일: 2026-12-26
// =============================================================================

import { validCalendarDate, type Notice } from '../company.ts'
import { dateToday, daysLeft } from '../logic.ts'
import { noticeSource } from '../notices.ts'

export const planSource = (n: Notice) =>
  n.local ? (n.local.url ? { url: n.local.url, checked: n.local.checked } : undefined) : noticeSource(n)

export const checks = ['대상·제외 조건과 기준일', '중복 수혜와 자부담 조건', '제출 양식과 마감 시각']
export function nextPlanDayDelay(now=Date.now()) {
  const day=86_400_000
  const shifted=now+9*3_600_000
  return Math.max(1,(Math.floor(shifted/day)+1)*day-shifted)
}
export function statusLabel(n: Notice, today = dateToday()) {
  if (n.status === 'cancelled' || n.local?.status === 'cancelled') return '취소'
  if (n.local?.status === 'closed') return '마감'
  if(n.start&&!validCalendarDate(n.start)||n.end&&!validCalendarDate(n.end)||n.start&&n.end&&n.start>n.end)
    return '기한 확인'
  if(n.end&&n.end<today)return '마감'
  if (n.start && n.start > today) return '접수 예정'
  if(!n.end)return '기한 확인'
  const d=daysLeft(n.end,today)
  return d===0?'D-Day':`D-${d}`
}
export function canSchedule(n: Notice) {
  return !!n.end && !['마감', '취소','기한 확인'].includes(statusLabel(n))
}

export function download(filename: string, text: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }))
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export function calendar(n: Notice) {
  if (!n.end || !canSchedule(n) || (!n.source && !n.local)) return
  const escapeCal = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\r\n?|\n/g, '\\n')
      .replace(/[;,]/g, (c) => '\\' + c)
  const next = new Date(Date.parse(n.end) + 86400000).toISOString().slice(0, 10)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kguard//Deadlines//KO',
    'BEGIN:VEVENT',
    'UID:' + n.id + '-v' + n.version + '@kguard.local',
    'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z',
    'DTSTART;VALUE=DATE:' + n.end.replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + next.replaceAll('-', ''),
    'SUMMARY:' + escapeCal('마감 확인 · ' + n.title),
    'DESCRIPTION:' + escapeCal('접수 시각과 정정 공고 확인\n' + (planSource(n)?.url ?? '')),
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    'DESCRIPTION:마감 시각 확인',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  const enc = new TextEncoder()
  // iCalendar의 한 줄은 UTF-8 기준 75바이트까지이며 한글 코드 포인트 단위로 접음
  function fold(line: string) {
    let out = '',
      length = 0
    for (const c of line) {
      const size = enc.encode(c).length
      if (length + size > 75) {
        out += '\r\n '
        length = 1
      }
      out += c
      length += size
    }
    return out
  }
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function saveCalendar(n: Notice) {
  const text = calendar(n)
  if (text) download('Kguard-' + n.end + '.ics', text, 'text/calendar')
}
