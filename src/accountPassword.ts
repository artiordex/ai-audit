export type PasswordChangeResult='changed'|'invalid'|'incorrect'|'limited'|'unconfirmed'|'pending'|'expired'

// Match Rust str::chars rather than UTF-16 code units. Do not trim, normalize
// or silently truncate the value before registration, login or replacement.
export function validPassword(value:string){
  if(value.length<12||value.length>256||/[\uD800-\uDFFF]/u.test(value))return false
  const characters=Array.from(value).length
  return characters>=12&&characters<=128
}
