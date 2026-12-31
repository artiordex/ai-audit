export const accountsEnabled=import.meta.env?.MODE==='web' &&
  document.querySelector('meta[name="kguard-members"]')?.getAttribute('content')==='enabled'

// Only this non-secret marker is visible to the UI. It grants no API access.
export function memberHint(){
  if(!accountsEnabled)return ''
  try{return document.cookie.match(/(?:^|;\s*)kg_member=([0-9a-f]{24})(?:;|$)/)?.[1]??''}
  catch{return ''}
}

// A response to an earlier request can arrive after another tab signs in.
// Only retire the marker that belonged to the rejected request.
export function retireMemberHint(marker:string){
  if(!marker||memberHint()!==marker)return
  try{document.cookie='kg_member=; Path=/; SameSite=Strict; Max-Age=0'+(location.protocol==='https:'?'; Secure':'')}
  catch{/* The server enforces expiry independently. */}
}
