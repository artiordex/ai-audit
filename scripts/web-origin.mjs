import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib'
import { assetCache, pageCache, webHeaders } from './web-policy.mjs'
import { assertContinuity, validDisclosureLedger, validLedger, validLawLedger } from './web-continuity.mjs'

const MiB = 1024 * 1024
const maxManifestBytes = 4 * MiB
const maxFileBytes = 16 * MiB
const maxTotalBytes = 128 * MiB
const mediaTypes = new Map(Object.entries({
  '.html':'text/html; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.txt':'text/plain; charset=utf-8',
  '.json':'application/json; charset=utf-8',
  '.svg':'image/svg+xml',
  '.woff':'font/woff',
  '.woff2':'font/woff2',
  '.png':'image/png',
  '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg',
  '.webp':'image/webp',
  '.avif':'image/avif',
  '.ico':'image/x-icon',
}))
const compressBrotli = promisify(brotliCompress)
const compressGzip = promisify(gzip)
const reservedSections = new Set(['api','member','internal','assets','data','src','server','scripts','tests','healthz','readyz'])

function validPage(path) {
  return typeof path === 'string' && !reservedSections.has(path.split('/')[1]) &&
    (path === '/' || /^\/(?:[a-z0-9-]+\/)+$/.test(path))
}

function validAsset(path) {
  return typeof path === 'string' && /^\/assets\/[a-zA-Z0-9][a-zA-Z0-9_.-]*-[a-zA-Z0-9_-]{8,}\.[a-z0-9]+$/.test(path) &&
    mediaTypes.has(extname(path)) && extname(path) !== '.html'
}

function validManifest(manifest) {
  if (!manifest || ![1,2,3,4].includes(manifest.version) || !Array.isArray(manifest.pages) || !Array.isArray(manifest.assets)) return false
  if (manifest.version >= 2 && (typeof manifest.release !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(manifest.release))) return false
  if (manifest.version === 1 && Object.hasOwn(manifest,'release')) return false
  if (Object.hasOwn(manifest,'catalog') && (manifest.version<2 || typeof manifest.catalog!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(manifest.catalog))) return false
  if(manifest.version>=3){
    if(!manifest.catalog||!validLedger(manifest.ledger)||!validLawLedger(manifest.lawLedger))return false
  }else if(Object.hasOwn(manifest,'ledger')||Object.hasOwn(manifest,'lawLedger'))return false
  if(manifest.version===4?!validDisclosureLedger(manifest.disclosureLedger):Object.hasOwn(manifest,'disclosureLedger'))return false
  if (!manifest.pages.includes('/') || manifest.pages.length + manifest.assets.length > 50_000) return false
  if (!manifest.pages.every(validPage) || !manifest.assets.every(validAsset)) return false
  if (new Set(manifest.pages).size !== manifest.pages.length || new Set(manifest.assets).size !== manifest.assets.length) return false
  if (!manifest.headers || typeof manifest.headers !== 'object' || Array.isArray(manifest.headers)) return false
  return Object.keys(manifest.headers).length === Object.keys(webHeaders).length &&
    Object.entries(webHeaders).every(([name, value]) => Object.hasOwn(manifest.headers, name) && manifest.headers[name] === value)
}

// The request target is never used as a filesystem path. All build artifacts are validated
// and loaded before opening the listener, and the manifest itself cannot be served.
async function loadFile(root, path, maxBytes) {
  const full = resolve(root, path)
  if (!full.startsWith(root + sep) || await realpath(full) !== full) throw new Error('Invalid build file path')
  const file = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > maxBytes) throw new Error('Invalid build file size or type')
    // Bound allocation even if a build is replaced while the original process is starting.
    const buffer = Buffer.allocUnsafe(info.size + 1)
    let offset = 0
    while (offset < buffer.length) {
      const {bytesRead} = await file.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset !== info.size) throw new Error('Build file changed during startup')
    return buffer.subarray(0, info.size)
  } finally {
    await file.close()
  }
}

function representation(body, encoding = 'identity') {
  return { body, encoding, etag:'"' + createHash('sha256').update(body).digest('base64url') + '"' }
}

async function representations(path, body) {
  const variants = new Map([['identity',representation(body)]])
  if (!/\.(html|js|css|txt|json|svg)$/.test(path) || body.length < 128) return variants
  const [br, gz] = await Promise.all([
    compressBrotli(body, {params:{[zlibConstants.BROTLI_PARAM_QUALITY]:5}}),
    compressGzip(body, {level:6}),
  ])
  if (br.length < body.length) variants.set('br', representation(br, 'br'))
  if (gz.length < body.length) variants.set('gzip', representation(gz, 'gzip'))
  return variants
}

function selectRepresentation(variants, header) {
  if (!header) return variants.get('identity')
  const qualities = new Map()
  for (const value of header.split(',')) {
    const [coding, ...params] = value.trim().toLowerCase().split(';')
    const weight = params.map(param => param.trim()).find(param => /^q\s*=/.test(param))
    const amount = weight === undefined ? '1' : weight.split('=')[1].trim()
    const quality = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(amount) ? Number(amount) : 0
    const key = coding.trim()
    qualities.set(key, Math.max(qualities.get(key) ?? 0, quality))
  }
  let selected
  let highest = 0
  for (const coding of ['br','gzip','identity']) {
    if (!variants.has(coding)) continue
    const quality = qualities.get(coding) ?? (coding === 'identity'
      ? qualities.get('*') === 0 ? 0 : 1
      : qualities.get('*') ?? 0)
    if (quality > highest) {
      selected = variants.get(coding)
      highest = quality
    }
  }
  return selected
}

function matchesETag(header, etag) {
  return typeof header === 'string' && header.split(',').some(value => {
    const tag = value.trim()
    return tag === '*' || tag.replace(/^W\//, '') === etag
  })
}

function sendText(request, response, status, headers, message = '') {
  const body = Buffer.from(message)
  response.writeHead(status, {
    ...headers,
    'Cache-Control':'no-store',
    'Content-Type':'text/plain; charset=utf-8',
    'Content-Length':body.length,
  })
  response.end(request.method === 'HEAD' ? undefined : body)
}

function sendFile(request, response, resource, status, headers) {
  response.setHeader('Vary', 'Accept-Encoding')
  const variant = selectRepresentation(resource.variants, request.headers['accept-encoding'])
  if (!variant) return sendText(request, response, 406, headers, 'Not Acceptable\n')

  const responseHeaders = {
    ...headers,
    'Cache-Control':status === 404 ? 'no-store' : resource.cache,
    'Content-Type':resource.type,
    'ETag':variant.etag,
  }
  if (variant.encoding !== 'identity') responseHeaders['Content-Encoding'] = variant.encoding
  if (status === 200 && matchesETag(request.headers['if-none-match'], variant.etag)) {
    response.writeHead(304, responseHeaders)
    return response.end()
  }
  response.writeHead(status, {...responseHeaders, 'Content-Length':variant.body.length})
  response.end(request.method === 'HEAD' ? undefined : variant.body)
}

export async function readWebManifest(root) {
  const rootPath = resolve(root)
  if (!(await lstat(rootPath)).isDirectory()) throw new Error('Invalid web build directory')
  const directory = await realpath(rootPath)
  const raw = await loadFile(directory, '.web-manifest.json', maxManifestBytes)
  let manifest
  try {
    manifest = JSON.parse(raw.toString('utf8'))
  } catch {
    throw new Error('Invalid web manifest')
  }
  if (!validManifest(manifest)) throw new Error('Invalid web manifest')
  return {directory,manifest}
}

function *webFiles(manifest) {
  for (const url of manifest.pages) yield [url,url.slice(1)+'index.html',pageCache]
  for (const url of manifest.assets) yield [url,url.slice(1),assetCache]
  for (const url of ['/robots.txt','/licenses.txt','/logo.svg']) yield [url,url.slice(1),pageCache]
  yield ['/404.html','404.html','no-store']
}

// Detect a partial copy or files from different builds. This identifies public
// bytes, not the publisher. The runtime account flags never enter the digest.
function releaseHash({catalog,ledger,lawLedger,disclosureLedger}) {
  const hash=createHash('sha256')
  if(catalog)hash.update('catalog\0'+catalog+'\0')
  if(ledger)hash.update('ledger\0'+JSON.stringify(ledger)+'\0')
  if(lawLedger)hash.update('laws\0'+JSON.stringify(lawLedger)+'\0')
  if(disclosureLedger)hash.update('disclosures\0'+JSON.stringify(disclosureLedger)+'\0')
  return {
    add(path,body) {
      hash.update(path+'\0'+body.length+'\0').update(body)
    },
    finish:()=>hash.digest('base64url'),
  }
}

export async function webManifest(root,pages,assets,catalog,ledger,lawLedger=ledger?[]:undefined,disclosureLedger) {
  const manifest={version:1,headers:webHeaders,pages,assets}
  if(!validManifest(manifest)||catalog!==undefined&&(typeof catalog!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(catalog)))throw Error('Invalid web manifest')
  if(ledger!==undefined?(!catalog||!validLedger(ledger)||!validLawLedger(lawLedger)):lawLedger!==undefined)
    throw Error('Invalid public edition history')
  if(disclosureLedger!==undefined&&(!ledger||!validDisclosureLedger(disclosureLedger)))
    throw Error('Invalid public edition history')
  const directory=await realpath(root)
  const hash=releaseHash({catalog,ledger,lawLedger,disclosureLedger})
  let remaining=maxTotalBytes
  for(const [,path] of webFiles(manifest)){
    const body=await loadFile(directory,path,Math.min(maxFileBytes,remaining))
    hash.add(path,body)
    remaining-=body.length
  }
  return {...manifest,version:disclosureLedger?4:ledger?3:2,release:hash.finish(),...(catalog?{catalog}:{}),
    ...(ledger?{ledger,lawLedger}:{}),...(disclosureLedger?{disclosureLedger}:{})}
}

export function recomputeWebManifest(directory,{pages,assets,catalog,ledger,lawLedger,disclosureLedger}){
  return webManifest(directory,pages,assets,catalog,ledger,lawLedger,disclosureLedger)
}

async function loadRelease(root,memberHandler) {
  const {directory,manifest}=await readWebManifest(root)
  const hash=releaseHash(manifest)
  const headers={...manifest.headers}
  const social=memberHandler?.social
  if(social&&!/^(?:demo|live)(?: (?:kakao|naver|google)){1,3}$/.test(social))throw Error('Invalid social providers')
  if(memberHandler){
    headers['Content-Security-Policy']=headers['Content-Security-Policy'].replace("connect-src 'none'","connect-src 'self'")
    if(manifest.catalog)headers['X-Kguard-Catalog']=manifest.catalog
  }

  const resources = new Map()
  const redirects = new Map()
  let totalBytes = 0
  async function addResource(url, path, cache) {
    let body = await loadFile(directory, path, Math.min(maxFileBytes, maxTotalBytes - totalBytes))
    hash.add(path,body)
    // The feature flag is identical for every visitor. No member data enters the HTML cache.
    if(memberHandler && path.endsWith('index.html')){
      const source=body.toString('utf8')
      if(!source.includes("connect-src 'none'") || !source.includes('</head>'))throw new Error('Invalid member shell')
      body=Buffer.from(source.replace("connect-src 'none'","connect-src 'self'")
        .replace('</head>','<meta name="kguard-members" content="enabled">'+
          (manifest.catalog?'<meta name="kguard-catalog" content="'+manifest.catalog+'">':'')+
          (social?'<meta name="kguard-social" content="'+social+'">':'')+'</head>'))
    }
    totalBytes += body.length
    const variants = await representations(path, body)
    for (const variant of variants.values()) {
      if (variant.encoding !== 'identity') totalBytes += variant.body.length
    }
    if (totalBytes > maxTotalBytes) throw new Error('Web build exceeds memory budget')
    resources.set(url, {type:mediaTypes.get(extname(path)), cache, variants})
  }
  for (const file of webFiles(manifest)) await addResource(...file)
  const release=hash.finish()
  if(manifest.version>=2){
    if(release!==manifest.release)throw Error('Web build does not match its manifest')
    headers['X-Kguard-Release']=release
  }
  for (const path of manifest.pages) {
    if (path !== '/') redirects.set(path.slice(0, -1), path)
    redirects.set(path+'index.html',path)
  }
  return {headers,resources,redirects,manifest,totalBytes}
}

export async function createWebOrigin({root = 'dist-web',memberHandler,assetClock=()=>performance.now()} = {}) {
  let active=await loadRelease(root,memberHandler)
  let retained=new Map(),expiry,loading,closed=false
  function oldAsset(path){
    const item=retained.get(path)
    if(!item)return
    if(item.until>assetClock())return item.resource
    retained.delete(path)
  }
  function prune(){
    clearTimeout(expiry)
    const now=assetClock()
    let first=Infinity
    for(const [path,item] of retained){
      if(item.until<=now)retained.delete(path)
      else first=Math.min(first,item.until)
    }
    if(!closed&&Number.isFinite(first))expiry=setTimeout(prune,Math.max(1,Math.ceil(first-now))).unref()
  }
  const server = createServer({
    keepAliveTimeout:65_000,
    headersTimeout:15_000,
    requestTimeout:30_000,
    connectionsCheckingInterval:1_000,
    maxHeaderSize:16 * 1024,
  }, (request, response) => {
    const {headers,resources,redirects}=active
    if(memberHandler && request.url?.startsWith('/member/')){
      // Capture the catalog for this request before a possible hot reload.
      // No additional poll or member identifier is needed for an open tab.
      if(active.manifest.catalog&&['/member/session','/member/check','/member/desk'].includes(request.url)){
        response.setHeader('X-Kguard-Catalog',active.manifest.catalog)
      }
      memberHandler(request,response).catch(()=>{
        if(!response.headersSent)sendText(request,response,503,headers,'Service Unavailable\n')
        else response.destroy()
      })
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return sendText(request, response, 405, {...headers, Allow:'GET, HEAD'}, 'Method Not Allowed\n')
    }
    const target = request.url ?? ''
    if (!target.startsWith('/') || !/^[\x21-\x7e]+$/.test(target)) {
      return sendText(request, response, 400, headers, 'Bad Request\n')
    }
    const queryIndex = target.indexOf('?')
    const path = queryIndex < 0 ? target : target.slice(0, queryIndex)
    if (path === '/readyz' && memberHandler?.ready) {
      const send=ok=>sendText(request,response,ok?200:503,headers,ok?'ok\n':'unavailable\n')
      Promise.resolve().then(memberHandler.ready).then(send,()=>send(false))
      return
    }
    if (path === '/healthz' || path === '/readyz') return sendText(request, response, 200, headers, 'ok\n')
    const redirect = redirects.get(path)
    if (redirect) {
      const query = queryIndex < 0 ? '' : target.slice(queryIndex)
      response.writeHead(308, {...headers, 'Cache-Control':'no-store', Location:redirect + query, 'Content-Length':0})
      return response.end()
    }
    const resource = resources.get(path)??oldAsset(path)
    if (!resource || path === '/404.html') return sendFile(request, response, resources.get('/404.html'), 404, headers)
    return sendFile(request, response, resource, 200, headers)
  })
  // Bound stalled response writes as well as the time spent reading headers and bodies.
  server.timeout = 30_000
  // Keep immutable assets for the lifetime of the cached HTML that refers to
  // them, even if several releases follow within minutes. No old routes,
  // redirects or member responses are retained.
  async function reload(){
    if(closed)throw Error('Web origin is closed')
    const next=await loadRelease(root,memberHandler)
    if(!next.manifest.release)throw Error('Web reload requires a verified build')
    if(closed)throw Error('Web origin is closed')
    if(next.manifest.release===active.manifest.release)return false
    assertContinuity(active.manifest,next.manifest)
    for(const path of next.manifest.assets){
      const before=active.resources.get(path)??oldAsset(path)
      if(before&&before.variants.get('identity').etag!==next.resources.get(path).variants.get('identity').etag)
        throw Error('Immutable asset changed without a new name')
    }
    const previous=new Map()
    let bytes=next.totalBytes
    const now=assetClock()
    function retain(path,resource,until){
      if(next.resources.has(path)||until<=now)return
      for(const variant of resource.variants.values())bytes+=variant.body.length
      if(bytes>maxTotalBytes||previous.size>=50_000)throw Error('Web reload exceeds memory budget')
      previous.set(path,{resource,until})
    }
    for(const [path,item] of retained)retain(path,item.resource,item.until)
    // The shared HTML cache can reuse a document for 60s plus 300s on error.
    for(const path of active.manifest.assets)retain(path,active.resources.get(path),now+360_000)
    retained=previous
    active=next
    prune()
    return true
  }
  server.reloadWeb=()=>loading??=reload().finally(()=>{loading=undefined})
  server.once('close',()=>{
    closed=true
    clearTimeout(expiry)
    retained.clear()
  })
  return server
}

export async function startWebOrigin({memberHandler} = {}) {
  const rawPort = process.env.KGUARD_WEB_PORT ?? '4180'
  if (!/^\d{1,5}$/.test(rawPort) || Number(rawPort) > 65535) throw new Error('Invalid KGUARD_WEB_PORT')
  const server = await createWebOrigin({memberHandler})
  const listening = once(server, 'listening')
  server.listen(Number(rawPort), '127.0.0.1')
  await listening
  let closing = false
  function stop() {
    if (closing) return
    closing = true
    const deadline = setTimeout(() => server.closeAllConnections(), 15_000)
    deadline.unref()
    server.close(error => {
      clearTimeout(deadline)
      if (error) process.exitCode = 1
    })
  }
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, stop)
  function refresh(){
    if(closing)return
    server.reloadWeb().then(changed=>{
      console.log(changed?'웹 빌드 적용 완료':'현재 웹 빌드 유지')
    },()=>console.error('웹 빌드 적용 실패 · 기존 화면 유지'))
  }
  process.on('SIGHUP',refresh)
  server.once('close', () => {
    process.removeListener('SIGHUP',refresh)
    for (const signal of ['SIGINT','SIGTERM']) process.removeListener(signal, stop)
  })
  server.on('error', () => {
    console.error('Kguard web origin error')
    process.exitCode = 1
  })
  console.log('Kguard http://127.0.0.1:' + server.address().port + '/')
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startWebOrigin().catch(() => {
    console.error('Kguard web origin could not start')
    process.exitCode = 1
  })
}
