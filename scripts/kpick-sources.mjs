// Inventory of the receiving application only. Never inspect a live crawler,
// user files, accounts or a remote source to infer collection status.
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {items} from './web-catalog.mjs'
import {parsePortal} from '../src/portal.ts'
import {disclosureSummary} from '../src/disclosureSummary.ts'
import {sourceSummary} from '../src/sourceDirectory.ts'
import {receivers} from '../src/sourceRegistry.ts'
import {dateToday} from '../src/logic.ts'
import {categories} from '../src/discovery.ts'
import {portals} from '../src/publicPortals.ts'
import programs from '../data/kpick-programs.json' with {type:'json'}
import laws from '../data/kpick-law-snapshot.json' with {type:'json'}
import privacy from '../data/kpick-privacy-snapshot.json' with {type:'json'}
import dart from '../data/dart-annual.json' with {type:'json'}

export function sourceInventory(){
  const today=dateToday()
  const sources=sourceSummary(items,today).map(({name,host,total,byKind,latestChecked,needsReview})=>({
    name,host,total,byCategory:Object.fromEntries(Object.entries(byKind).map(([kind,n])=>[categories[kind],n])),
    latestChecked,needsReview,
  }))
  if(sources.reduce((n,row)=>n+row.total,0)!==items.length)throw Error('공개 자료 출처 분류 확인 필요')
  const snapshots=[laws,privacy].map(parsePortal)
  if(snapshots.some(result=>result.rejected.length))throw Error('법령 수집본 확인 필요')
  return {
    schedule:'미확인',
    receivers:receivers.map(row=>({...row})),
    lawSnapshotRows:snapshots.reduce((n,snapshot)=>n+snapshot.records.length,0),
    programArchiveRows:programs.length,
    web:{total:items.length,sources},
    company:{source:dart.source,host:new URL(portals.dart.href).hostname,...disclosureSummary(today)},
    footerLinks:Object.values(portals).map(({label,href})=>({name:label,host:new URL(href).hostname})),
  }
}

function displaySources(info){
  const text=['Kguard의 Kpick 자료 수신 범위 · 수집기 실행 여부 '+info.schedule]
  for(const {name,host,use} of info.receivers)text.push('- '+name+' ('+host+') · '+use)
  text.push('법령 예시 수집본 '+info.lawSnapshotRows+'행 · 별도 공고 인계 보관 파일 '+info.programArchiveRows+'행')
  const {source,host,checked,companies,reports,statements}=info.company
  text.push('','기업분석 · 공시 인계 검토 후 수동 반영 · 자동 반영 없음',
    '- '+source+' ('+host+') · '+checked+' 확인 · '+companies+'개사 · 사업보고서 '+reports+'건 · 연결·별도 '+statements+'행',
    '','웹에 등록된 공고·제도·정책·법령 '+info.web.total+'건 · 인계 실적과 별도 집계')
  for(const {name,host,total,byCategory,latestChecked,needsReview} of info.web.sources)
    text.push('- '+name+' ('+host+') '+total+'건 · '+Object.entries(byCategory).map(([key,n])=>key+' '+n).join(', ')+
      ' · 최근 원문 확인 '+(latestChecked??'미확인')+' · 재확인 필요 '+needsReview+'건')
  text.push('','푸터 공식 사이트 링크 '+info.footerLinks.length+'곳 · 링크만으로 수집 여부를 판단할 수 없음',
    info.footerLinks.map(row=>row.name).join(' · '))
  return text.join('\n')
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length===1&&args[0]!=='--json'){
    console.error('npm run kpick:sources 또는 npm run --silent kpick:sources -- --json')
    process.exitCode=1
  }else{
    const info=sourceInventory()
    console.log(args.length?JSON.stringify(info):displaySources(info))
  }
}
