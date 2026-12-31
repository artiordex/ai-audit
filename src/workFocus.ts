import type { WorkTarget } from './workLinks'

// Detail links and in-page actions resolve to the same current-edition input.
export function currentWorkTarget(root:HTMLElement,target:WorkTarget) {
  const find=(name:string)=>[...root.querySelectorAll<HTMLElement>(`[data-work-target="${name}"]`)]
    .find(element=>!element.closest('.archived-records'))
  if(target==='documents'||target.startsWith('document-')) {
    const wrapper=find('documents')
    const detail=wrapper?.querySelector<HTMLDetailsElement>('.document-check')
    if(!detail)return undefined
    detail.open=true
    const document=target.startsWith('document-')?target.slice('document-'.length):undefined
    if(document) {
      const row=detail.querySelector<HTMLElement>(`[data-document="${document}"]`)
      if(!row)return undefined
      return row.querySelector<HTMLSelectElement>('select')||detail.querySelector<HTMLElement>('summary')||wrapper
    }
    return detail.querySelector<HTMLSelectElement>('li[data-status="missing"] select')||
      detail.querySelector<HTMLElement>('summary')||wrapper
  }
  const element=find(target)
  return target==='stage'?element?.querySelector<HTMLSelectElement>('select'):element
}
