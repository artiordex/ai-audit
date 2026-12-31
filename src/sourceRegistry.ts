// Only public catalog sources are filter options. An institution that issues
// a notice may differ from the portal that published the reviewed reference.
export const sourceNames={
  bizinfo:'기업마당',gov:'정부24',mss:'중소벤처기업부',law:'국가법령정보센터',kstartup:'K-Startup',
} as const
export type SourceKey=keyof typeof sourceNames
export const sourceHosts:Record<SourceKey,string>={
  bizinfo:'www.bizinfo.go.kr',gov:'www.gov.kr',mss:'www.mss.go.kr',law:'www.law.go.kr',kstartup:'www.k-startup.go.kr',
}

const hostKeys=new Map((Object.keys(sourceNames) as SourceKey[]).map(key=>[sourceHosts[key],key]))
export function registeredSource(host:string) {
  return hostKeys.get(host.startsWith('www.')?host:'www.'+host)
}

// Receiving a file, listing a public item and linking to an external portal
// have separate lifecycles. This list does not claim any recent deliveries.
function receiver(key:SourceKey,use:string) {
  return {name:sourceNames[key],host:sourceHosts[key],use}
}
export const receivers=[
  receiver('law','법령·행정규칙 판본'),
  receiver('bizinfo','지원사업·지원제도·정책 검토 및 반영, 로컬 사업계획서 공고'),
  receiver('kstartup','로컬 사업계획서 공고'),
  {name:'IRIS',host:'www.iris.go.kr',use:'로컬 사업계획서 연구개발 공고'},
] as const
