// The listener stays on 127.0.0.1. Only the configured HTTPS origin can
// supply a callback or be compared to the browser's Origin. No request
// header is used to construct a public URL, and no DNS lookup is needed.
export function memberProxy(value,social) {
  if(value===undefined)return null
  const invalid=()=>{throw Error('Invalid member HTTPS origin')}
  if(social?.mode==='demo'||typeof value!=='string'||!value.startsWith('https://'))invalid()
  const host=value.slice(8)
  if(host.length>253||!host.includes('.')||!/[a-z]$/.test(host)||
    host.split('.').some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))invalid()
  let parsed
  try{parsed=new URL(value)}catch{invalid()}
  if(parsed.origin!==value||parsed.host!==host)invalid()
  return Object.freeze({origin:value,host})
}

// The TLS proxy must replace these values, not append user-supplied ones.
// A direct development listener and a proxy listener are distinct modes.
export function acceptsMemberOrigin(headers,port,proxy) {
  if(headers.host!=='127.0.0.1:'+port||headers.forwarded!==undefined)return false
  if(!proxy)return headers['x-forwarded-host']===undefined&&headers['x-forwarded-proto']===undefined
  return headers['x-forwarded-host']===proxy.host&&headers['x-forwarded-proto']==='https'
}

export function memberCookies(cookies,proxy) {
  return proxy?cookies.map(cookie=>cookie+'; Secure'):cookies
}
