// Local PoC readiness only. Do not accept URLs, send account cookies, call
// external publishers, or print document contents, response bodies and IDs.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkMembers } from './check-members.mjs'
import { assetCache, pageCache } from './web-policy.mjs'
import { readWebManifest, recomputeWebManifest } from './web-origin.mjs'
import { assertFileSnapshot, readJSONSnapshot } from './kpick-programs.mjs'

async function inspectCatalog() {
  const files=await Promise.all([['kpick-programs.json',8],['official.json',16],['dart-annual.json',2]].map(async ([name,limit])=>{
    const path=fileURLToPath(new URL('../data/'+name,import.meta.url))
    const {snapshot}=await readJSONSnapshot(path,limit*1024*1024)
    return {path,snapshot}
  }))
  const {audit,pages,catalogVersion,programLedger,publishedLawLedger,publishedDisclosureLedger}=await import('./web-catalog.mjs')
  const report=audit()
  const {editions,criteria,...warnings}=report.lawAudit
  return {
    version:catalogVersion(),ledger:programLedger(),lawLedger:publishedLawLedger(),disclosureLedger:publishedDisclosureLedger(),
    paths:pages.map(p=>p.href==='/'?'/':p.href+'/'),
    counts:report.counts,day:report.builtOn,open:report.open,stale:report.review.length,
    law:{editions,criteria,warnings:Object.values(warnings).reduce((total,n)=>total+n,0)},
    verify:()=>Promise.all(files.map(({path,snapshot})=>assertFileSnapshot(path,snapshot))),
  }
}

// Limit parallel work on the same listener that serves the user. A partial
// switch during the check is reported as a mismatch, never as a success.
async function checkPublic(origin,manifest,request){
  const files=[...manifest.pages,...manifest.assets,'/logo.svg','/licenses.txt','/robots.txt']
  let next=0,passed=0
  async function worker(){
    while(next<files.length){
      const path=files[next++]
      try{
        const reply=await request(origin+path,{
          method:'HEAD',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(3000),
        })
        const cache=path.startsWith('/assets/')?assetCache:pageCache
        if(reply.status===200&&reply.headers.get('x-kguard-release')===manifest.release&&
          (!manifest.catalog||!path.endsWith('/')||reply.headers.get('x-kguard-catalog')===manifest.catalog)&&
          reply.headers.get('cache-control')===cache&&reply.headers.has('etag')&&
          !reply.headers.has('set-cookie')&&Number(reply.headers.get('content-length'))>0)passed++
        await reply.body?.cancel()
      }catch{/* Count failures without recording paths or response details. */}
    }
  }
  await Promise.all(Array.from({length:4},worker))
  return {passed,total:files.length}
}

export async function checkRelease({port=4180,root='dist-web',request=fetch,catalog=inspectCatalog,httpsOrigin}={}){
  if(!/^[1-9]\d{0,4}$/.test(String(port))||Number(port)>65535)throw Error('Invalid port')
  const {manifest,directory}=await readWebManifest(root)
  if(!manifest.release||!manifest.catalog)throw Error('Rebuild required')
  const [publicData,files]=await Promise.all([
    catalog(),recomputeWebManifest(directory,manifest),
  ])
  const paths=new Set(manifest.pages)
  const dataOk=publicData.version===manifest.catalog&&publicData.paths.length===paths.size&&publicData.paths.every(path=>paths.has(path))
  const checks=[
    {name:'공개 자료와 상세 주소',ok:dataOk},
    {name:'지원사업·제도·정책 판본 이력',ok:JSON.stringify(publicData.ledger)===JSON.stringify(manifest.ledger)},
    {name:'법령 판본과 검토 기준 이력',ok:JSON.stringify(publicData.lawLedger)===JSON.stringify(manifest.lawLedger)},
    {name:'빌드 파일 일치',ok:files.release===manifest.release},
  ]
  if(manifest.version>=4)checks.push({
    name:'기업 공시 판본 이력',ok:JSON.stringify(publicData.disclosureLedger)===JSON.stringify(manifest.disclosureLedger),
  })
  const [members,resources]=await Promise.all([
    checkMembers(port,request,httpsOrigin),checkPublic('http://127.0.0.1:'+port,manifest,request),
  ])
  await publicData.verify()
  const latest=await readWebManifest(root)
  checks.push(...members,{name:'실행 중인 웹과 빌드 일치',ok:resources.passed===resources.total&&latest.manifest.release===manifest.release})
  const {counts,day,open,stale,law}=publicData
  return {ok:checks.every(item=>item.ok),checks,resources,pages:paths.size,counts,day,open,stale,law}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const result=await checkRelease({port:process.env.KGUARD_WEB_PORT??4180,httpsOrigin:process.env.KGUARD_HTTPS_ORIGIN})
    const {checks,resources,pages,counts,day,open,stale,law}=result
    for(const {name,ok} of checks)console.log(ok?'정상':'확인 필요',name)
    console.log('공개 페이지',pages,'개 · 전체 응답 확인',resources.passed+'/'+resources.total)
    console.log('등록 자료',day,'기준 · 지원사업',counts.support,'건 중 기간 내 후보',open,'건 · 지원제도',counts.benefit,'건 · 정책',counts.policy,'건')
    console.log('법령',law.editions,'판본 · 검토 기준',law.criteria,'개 · 구조 검토 참고',law.warnings,'건 · 전체 원문 재검토 권장',stale,'건')
    console.log('로컬 시연 환경 점검입니다. 공식 원문 갱신과 외부 배포·소셜 인증은 별도로 확인하세요.')
    if(!result.ok)process.exitCode=1
  }catch{
    console.error('점검을 마치지 못했습니다. 공개 자료, 빌드 결과와 로컬 포트 설정을 확인하세요.')
    process.exitCode=1
  }
}
