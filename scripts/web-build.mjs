import { build } from 'vite'
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertFileSnapshot, readJSONSnapshot, validateProgramArchive } from './kpick-programs.mjs'
import { validatePublicLawEditions } from './web-law-audit.mjs'
import { policy, staticHeaders } from './web-policy.mjs'
import { webManifest } from './web-origin.mjs'
import { webHistory } from './web-history.mjs'
import { stageWeb } from './stage-web.mjs'

// Read the reviewed stores before Node or Vite imports them. Native JSON
// imports accept duplicate keys, which could otherwise change reviewed fields.
const archive=fileURLToPath(new URL('../data/kpick-programs.json',import.meta.url))
const lawPath=fileURLToPath(new URL('../data/official.json',import.meta.url))
const disclosurePath=fileURLToPath(new URL('../data/dart-annual.json',import.meta.url))
const disclosures=await readJSONSnapshot(disclosurePath,2*1024*1024)
const {value,snapshot}=await readJSONSnapshot(archive,8*1024*1024)
const laws=await readJSONSnapshot(lawPath,16*1024*1024)
const programs=validateProgramArchive(value)
validatePublicLawEditions(laws.value)
const {audit,items,pages,catalogVersion,programLedger,publishedLawLedger,publishedDisclosureLedger}=await import('./web-catalog.mjs')
const {sourceKey,sourceSummary}=await import('../src/sourceDirectory.ts')
const report=audit()
const ledger=programLedger()
const lawLedger=publishedLawLedger()
const disclosureLedger=publishedDisclosureLedger()
await stageWeb(async out=>{
  await build({
    mode:'web',envDir:false,publicDir:false,
    build:{outDir:out,emptyOutDir:true,sourcemap:false},
    plugins:[webHistory(programs),{name:'visitor-entry',transformIndexHtml:{order:'pre',handler(html){
      if(!html.includes('/src/main.tsx'))throw new Error('공개 진입점 확인 필요')
      return html.replace('/src/main.tsx','/src/web.tsx')
    }}}],
  })
  const template=await readFile(join(out,'index.html'),'utf8')
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const head='<meta name="referrer" content="no-referrer">\n    <meta http-equiv="Content-Security-Policy" content="'+policy+'">'
  const nav=pages.filter(p=>p.links&&p.href!=='/search').map(p=>'<a href="'+(p.href==='/'?'/':p.href+'/')+'">'+p.title+'</a>').join(' · ')
  // The static search document cannot apply a query filter. Let visitors who
  // have scripts disabled reach the reviewed details directly by source.
  function directoryLinks(){
    const groups=Map.groupBy(items,sourceKey)
    return sourceSummary(items,report.builtOn).map(row=>{
      const links=groups.get(row.key).map(item=>{
        const flag=item.kind!=='law'&&item.n.status==='cancelled'?' (취소·철회)':''
        return '<li><a href="'+item.href+'/">'+escape(item.title)+flag+'</a></li>'
      })
      return '<section><h2>'+escape(row.name)+' · '+row.total+'건</h2><p>최근 원문 확인일 '+
        (row.latestChecked??'미확인')+'</p><ul>'+links.join('')+'</ul></section>'
    }).join('')
  }
  async function render(page){
    const title=escape(page.title)+' · Kguard'
    const description=escape(page.description)
    const meta=[head,'<title>'+title+'</title>','<meta name="description" content="'+description+'">',
      '<meta property="og:locale" content="ko_KR">','<meta property="og:type" content="website">',
      '<meta property="og:title" content="'+title+'">','<meta property="og:description" content="'+description+'">',
      page.noindex?'<meta name="robots" content="noindex">':''].join('\n    ')
    const refs=page.href==='/sources'?directoryLinks():page.source?'<p>'+escape(page.agency)+' · '+escape(page.period)+'</p><a rel="noreferrer" href="'+escape(page.source.url)+'">'+
      escape(page.source.label)+' 원문</a> · '+page.source.checked+' 확인':
      '<ul>'+(page.links??[]).map(i=>'<li><a href="'+i.href+'/">'+escape(i.title)+'</a></li>').join('')+'</ul>'
    const text='<main><h1>'+escape(page.title)+'</h1><p>'+description+'</p>'+refs+'<p>'+nav+'</p></main>'
    const html=template.replace(/<title>.*?<\/title>/,()=>meta).replace('<div id="root"></div>',()=>'<div id="root"></div><noscript>'+text+'</noscript>')
    const directory=join(out,page.href)
    await mkdir(directory,{recursive:true})
    await writeFile(join(directory,'index.html'),html)
  }
  for(const page of pages)await render(page)
  await writeFile(join(out,'404.html'),'<!doctype html><html lang="ko"><meta charset="utf-8"><title>자료를 찾을 수 없습니다 · Kguard</title><h1>자료를 찾을 수 없습니다</h1><a href="/">홈으로</a></html>')
  await writeFile(join(out,'robots.txt'),'User-agent: *\nAllow: /\n')
  const notices=['LICENSE',...['react','react-dom','scheduler','lucide-react'].map(name=>'node_modules/'+name+'/LICENSE'),'node_modules/pretendard/dist/LICENSE.txt']
  const licenses=await Promise.all(notices.map(async file=>'== '+(file.split('/')[1]||'Kguard')+' ==\n'+await readFile(file,'utf8')))
  await writeFile(join(out,'licenses.txt'),licenses.join('\n\n'))
  await copyFile('assets/brand/kguard.svg',join(out,'logo.svg'))
  const urls=pages.map(p=>p.href==='/'?'/':p.href+'/')
  const assets=(await readdir(join(out,'assets'))).sort().map(name=>{
    if(!/^[a-zA-Z0-9_.-]+-[a-zA-Z0-9_-]{8,}\.(js|css|woff2|svg)$/.test(name))throw new Error('공개 정적 파일 형식 확인 필요')
    return '/assets/'+name
  })
  await writeFile(join(out,'_headers'),staticHeaders(urls))
  // The allowlist is written last. The origin cannot start with an incomplete build.
  const manifest=await webManifest(out,urls,assets,catalogVersion(),ledger,lawLedger,disclosureLedger)
  await writeFile(join(out,'.web-manifest.json'),JSON.stringify(manifest)+'\n')
},{beforePublish:()=>Promise.all([assertFileSnapshot(archive,snapshot),assertFileSnapshot(lawPath,laws.snapshot),
  assertFileSnapshot(disclosurePath,disclosures.snapshot)])})
const {editions,criteria,...lawWarnings}=report.lawAudit
console.log('법령 구조 점검',editions,'판본 ·',criteria,'기준 · 검토 참고',Object.values(lawWarnings).reduce((n,v)=>n+v,0),'건')
console.log('공개 웹 빌드 완료',report.pages,'페이지 · 검토 권장',report.review.length,'건')
console.log('지원사업·제도·정책 등록 이력',ledger.length,'판본')
