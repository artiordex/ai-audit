import type { Notice } from './company.ts'

// A withdrawn guidance page says nothing about whether a related benefit
// or an entire government policy has ended.
export function withdrawalLabel(n:Notice){
  return n.kind==='support'?'모집 취소':n.kind==='benefit'?'제도 안내 철회':'정책 안내 철회'
}

export function withdrawalMessage(n:Notice){
  if(n.kind==='support')return '모집이 취소되었습니다. 취소 안내와 후속 절차는 공고 원문에서 확인하세요.'
  return (n.kind==='benefit'?'제도':'정책')+' 안내가 철회된 자료입니다. 현재 운영 여부는 해당 기관의 후속 안내를 확인하세요.'
}

export function updateLabel(n:Notice){
  if(n.status==='cancelled')return withdrawalLabel(n)
  return n.kind==='support'?'공고 정정':n.kind==='benefit'?'제도 안내 변경':'정책 안내 변경'
}
