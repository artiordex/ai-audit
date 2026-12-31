import { lazy, type ComponentType } from 'react'
import './deferred-feature.css'

// A tab can outlive a deployment and request a chunk from the previous build.
// Keep the rest of that document usable. A reload must be a deliberate action
// so it cannot discard a pending edit or cause a loop while a user is offline.
export function deferredFeature<P extends object>(label:string,load:()=>Promise<ComponentType<P>>,inline=false) {
  return lazy(async()=>{
    try {
      return {default:await load()}
    } catch {
      const Heading=inline?'h3':'h1'
      function Unavailable() {
        return <section className="feature-unavailable" role="alert">
          <Heading>{label} 불러오기 실패</Heading>
          <p>인터넷 연결을 확인하고, 편집 중인 내용이 저장되면 이 페이지를 새로고침하세요.</p>
          <button type="button" className="btn" onClick={()=>location.reload()}>페이지 새로고침</button>
        </section>
      }
      return {default:Unavailable}
    }
  })
}
