// A document never changes the catalog it rendered. A late reply from a
// previous replica cannot retract a mismatch once one has been observed.
const valid=/^[A-Za-z0-9_-]{43}$/
const current=typeof document==='undefined'?undefined:
  document.querySelector<HTMLMetaElement>('meta[name="kguard-catalog"]')?.content
export const canCheckCatalog=!!current&&valid.test(current)
const listeners=new Set<()=>void>()
let changed=false

export function subscribeToCatalog(listener:()=>void){
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
}
export function hasCatalogChange(){return changed}

export function observeCatalog(value:string|null){
  if(!canCheckCatalog||!value||!valid.test(value))return 'unknown'
  if(!changed&&value!==current){
    changed=true
    for(const listener of listeners)listener()
  }
  return changed?'changed':'same'
}

export async function checkCatalog(){
  if(!canCheckCatalog||changed)return changed?'changed':'unknown'
  try{
    const response=await fetch('/',{method:'HEAD',mode:'same-origin',redirect:'error',cache:'no-store',
      credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)})
    if(response.status===200)return observeCatalog(response.headers.get('X-Kguard-Catalog'))
  }catch{ /* Display a retry instead of assuming the material is current. */ }
  return 'unknown'
}
