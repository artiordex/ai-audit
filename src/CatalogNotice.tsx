import { useState, useSyncExternalStore } from 'react'
import { canCheckCatalog, checkCatalog, hasCatalogChange, subscribeToCatalog } from './catalogUpdate'
import type { AccountControls } from './useAccount'

function useCatalogChange(){
  return useSyncExternalStore(subscribeToCatalog,hasCatalogChange)
}

export function CatalogCheck(){
  const changed=useCatalogChange()
  const [result,show]=useState<'idle'|'loading'|Awaited<ReturnType<typeof checkCatalog>>>('idle')
  if(!canCheckCatalog)return null
  return <div className="catalog-check">
    <button className="btn small" type="button" disabled={result==='loading'||changed}
      onClick={async()=>{show('loading');show(await checkCatalog())}}>등록 자료 변경 확인</button>
    <p role="status">{changed?'등록 자료가 변경됐습니다. 이용 안내를 닫고 변경된 자료를 확인하세요.':
      result==='loading'?'확인하고 있습니다.':result==='same'?'이 화면과 Kguard에 등록된 자료가 같습니다.':
      result==='unknown'?'변경 여부를 확인하지 못했습니다. 연결을 확인하고 다시 시도하세요.':
      '현재 화면과 Kguard에 등록된 자료를 비교합니다.'}</p>
  </div>
}

export function CatalogNotice({account,temporary,mentor}:{account:AccountControls;temporary:boolean;mentor:boolean}){
  const changed=useCatalogChange()
  if(!changed)return null
  const pending=temporary||account.draftPending||account.reviewDraftPending||
    !['saved','guest','expired'].includes(account.status)
  return <div role="status" className="catalog-update">
    <div>
      <strong>이 탭을 연 뒤 등록 자료가 변경됐습니다.</strong>
      <p>{pending?'저장 상태를 먼저 확인하세요. 편집 중인 내용은 그대로 유지됩니다.':
        mentor?'새로고침하면 이 탭의 멘토 질문과 답변이 사라집니다.':
        '페이지를 새로고침해 신청 조건과 일정을 다시 확인하세요.'}</p>
    </div>
    <button type="button" className="btn small" disabled={pending} onClick={()=>location.reload()}>변경된 자료 보기</button>
  </div>
}
