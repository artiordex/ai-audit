const timestampFormat=new Intl.DateTimeFormat('ko-KR',{
  timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
})
export function planSavedTime(value:string) {
  return timestampFormat.format(new Date(value))
}
