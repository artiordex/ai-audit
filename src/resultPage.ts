export const resultPageSize=24

export function pageWindow(page:number,total:number,size=resultPageSize) {
  const pages=Math.max(1,Math.ceil(total/size))
  const current=Math.min(pages,Math.max(1,page))
  const start=(current-1)*size
  return {current,pages,start,end:Math.min(total,start+size)}
}
