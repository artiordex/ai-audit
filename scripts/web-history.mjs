import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

// The public index and the version comparison only use the two newest
// registered versions. Preserve source order so card ranking is unchanged.
export function splitProgramArchive(records) {
  const groups=new Map()
  const seen=new Set()
  for(const notice of records){
    const key=notice.id+':'+notice.version
    if(seen.has(key))throw Error('공고 판본 중복')
    seen.add(key)
    const group=groups.get(notice.id)??[]
    group.push(notice)
    groups.set(notice.id,group)
  }
  const current=[],history=[]
  for(const versions of groups.values()){
    versions.sort((a,b)=>b.version-a.version)
    current.push(...versions.slice(0,2))
    history.push(...versions.slice(2))
  }
  return {current,history}
}

// Only the public Vite build uses this plugin. Local audits, Node tooling
// and the workspace continue to read the entire validated archive.
export function webHistory(records) {
  const {current,history}=splitProgramArchive(records)
  const entry=fileURLToPath(new URL('../src/programArchive.ts',import.meta.url))
  return {
    name:'kguard-public-archive',
    enforce:'pre',
    load(id){
      if(id!==entry)return
      let load='async()=>[]'
      if(history.length){
        // Failed module fetches can remain in the document module map. Give
        // each manual retry a fresh key, keeping the content-addressed name
        // and script-only CSP. Never derive the address from account state.
        const source='export default '+JSON.stringify(history)+';\n'
        const digest=createHash('sha256').update(source).digest('base64url')
        const fileName='assets/program-history-'+digest+'.js'
        this.emitFile({type:'asset',fileName,source})
        load='()=>{const path='+JSON.stringify('/'+fileName)+';const n=attempt++;'+
          'const src=n?path+"?retry="+n:path;return import(/* @vite-ignore */src).then(module=>module.default)}'
      }
      return 'export const programRecords='+JSON.stringify(current)+';\n'+
        'export const previousCount='+history.length+';\nlet attempt=0;\nexport const loadPrevious='+load+';'
    },
  }
}
