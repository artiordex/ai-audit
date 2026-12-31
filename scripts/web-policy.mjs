// Public pages contain identical HTML for every visitor. Saved work stays in the browser.
export const pageCache='public, max-age=0, s-maxage=60, stale-while-revalidate=30, stale-if-error=300'
export const assetCache='public, max-age=31536000, immutable'
export const policy="default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'; object-src 'none'"
export const webHeaders={
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':policy+"; frame-ancestors 'none'",
}

export function staticHeaders(pages) {
  const common=Object.entries(webHeaders).map(([name,value])=>'  '+name+': '+value)
  const html=pages.flatMap(path=>[path,path+'index.html'])
  const refresh=[...html,'/robots.txt','/licenses.txt','/logo.svg']
  return ['/*', ...common, '/assets/*', '  Cache-Control: '+assetCache,
    ...refresh.flatMap(path=>[path,'  Cache-Control: '+pageCache]),
    '/404.html','  Cache-Control: no-store',''].join('\n')
}
