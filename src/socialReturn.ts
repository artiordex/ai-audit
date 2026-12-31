import { paths } from './library.ts'
import { publications } from './notices.ts'
import { sourceFromSearch } from './searchFilters.ts'
import { readWorkTarget, readWorkVersion, requestedWorkVersion, workHref } from './workLinks.ts'

// Reconstruct the destination from public route identifiers only. In particular,
// location.search may contain user input or third-party tracking parameters.
export function socialReturnPath(pathname:string,search:string) {
  if(pathname==='/search/'){
    const source=search.length<=1024?sourceFromSearch(search):'all'
    return source==='all'?pathname:pathname+'?source='+source
  }
  if(pathname==='/plans/'){
    if(!search||search.length>1024)return pathname
    const params=new URLSearchParams(search)
    const id=params.get('notice')
    const version=readWorkVersion(params.get('v'))
    if(!version||params.getAll('notice').length!==1||params.getAll('v').length!==1||
      !publications.some(n=>n.kind==='support'&&n.id===id))return pathname
    return pathname+'?notice='+id+'&v='+version
  }
  if(!pathname.startsWith('/')||pathname.startsWith('//'))return '/'
  if(Object.values(paths).some(path=>path+'/'===pathname)||/^\/laws\/(?:law|rule)-\d+\/$/.test(pathname))return pathname
  if(!publications.some(n=>paths[n.kind]+'/'+n.id+'/'===pathname))return '/'
  if(!search)return pathname
  if(search.length>1024)return '/saved/'
  const params=new URLSearchParams(search)
  if(!params.has('work')&&!params.has('version')&&!params.has('focus'))return pathname
  const version=requestedWorkVersion(search)
  if(version!==undefined){
    const targets=params.getAll('focus')
    return workHref(pathname,version,targets.length===1?readWorkTarget(targets[0]):undefined)
  }
  if(params.getAll('work').length===1&&params.get('work')==='1'&&!params.has('version')&&!params.has('focus'))
    return pathname+'?work=1'
  // Ambiguous edition links must never silently become current-edition edits.
  return '/saved/'
}
