import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { assetCache, pageCache, webHeaders } from '../scripts/web-policy.mjs'

const jsPath = '/assets/app-Abcd1234.js'
const fontPath = '/assets/font-Efgh5678.woff2'
const script = Buffer.from('export const example = "synthetic public test";\n'.repeat(128))
const font = Buffer.from([0,31,127,255])
const page = Buffer.from('<!doctype html><title>Kguard local test</title>\n'.repeat(32))
const missing = Buffer.from('<!doctype html><title>Test resource unavailable</title>')
const manifest = {
  version:1,
  headers:webHeaders,
  pages:['/','/support/','/support/test/'],
  assets:[jsPath,fontPath],
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kguard-origin-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  await Promise.all([mkdir(join(root,'support','test'),{recursive:true}),mkdir(join(root,'assets'))])
  async function installManifest(value) {
    await writeFile(join(root,'.web-manifest.json'), JSON.stringify(value))
  }
  await Promise.all([
    installManifest(manifest),
    ...['index.html','support/index.html','support/test/index.html'].map(file => writeFile(join(root,file),page)),
    writeFile(join(root,'404.html'),missing),
    writeFile(join(root,'robots.txt'),'User-agent: *\n'),
    writeFile(join(root,'licenses.txt'),'Synthetic public license\n'),
    writeFile(join(root,'logo.svg'),'<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    writeFile(join(root,jsPath),script),
    writeFile(join(root,fontPath),font),
    writeFile(join(root,'assets','private-Abcd1234.js'),'fixture excluded by manifest'),
  ])
  return {root,installManifest}
}

async function serve(t, root, memberHandler) {
  const server = await createWebOrigin({root,memberHandler})
  assert.equal(server.listening,false)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })
  const port = server.address().port
  return function request(path, {method='GET',headers={}}={}) {
    return new Promise((resolve,reject) => {
      const outgoing = httpRequest({host:'127.0.0.1',port,path,method,headers,agent:false}, response => {
        const chunks = []
        response.on('data',chunk => chunks.push(chunk))
        response.once('end',() => {
          resolve({status:response.statusCode,headers:response.headers,body:Buffer.concat(chunks)})
        })
        response.once('error',reject)
      })
      outgoing.setTimeout(3_000, () => outgoing.destroy(new Error('Loopback request timed out')))
      outgoing.once('error',reject)
      outgoing.end()
    })
  }
}

function verifySecurity(headers) {
  for (const [name,value] of Object.entries(webHeaders)) assert.equal(headers[name.toLowerCase()],value)
  assert.equal(headers['set-cookie'],undefined)
}

test('an account outage only changes readiness, never the public catalog or process health',async t=>{
  const {root}=await fixture(t)
  for(const path of ['index.html','support/index.html','support/test/index.html'])
    await writeFile(join(root,path),"<head><meta content=\"connect-src 'none'\"></head>")
  const handler=async(_req,res)=>{res.writeHead(503);res.end()}
  handler.ready=async()=>{throw Error('synthetic private failure')}
  const request=await serve(t,root,handler)
  const result=await request('/readyz')
  assert.equal(result.status,503)
  assert.equal(result.headers['cache-control'],'no-store')
  assert.equal(result.body.toString(),'unavailable\n')
  assert.equal((await request('/member/session')).status,503)
  assert.equal((await request('/healthz')).status,200)
  assert.equal((await request('/support/')).status,200)
  handler.ready=()=>true
  assert.equal((await request('/readyz')).status,200)
})

test('origin provides only public build resources with cache policies, compression and validators', async t => {
  const {root} = await fixture(t)
  const request = await serve(t,root)

  await t.test('GET and HEAD use identical metadata and only GET sends a body', async () => {
    const get = await request('/support/test/?work=1')
    assert.equal(get.status,200)
    assert.deepEqual(get.body,page)
    assert.equal(get.headers['content-type'],'text/html; charset=utf-8')
    assert.equal(get.headers['cache-control'],pageCache)
    verifySecurity(get.headers)
    const head = await request('/support/test/',{method:'HEAD'})
    assert.equal(head.status,200)
    assert.equal(head.headers['content-length'],String(page.length))
    assert.equal(head.headers.etag,get.headers.etag)
    assert.equal(head.body.length,0)
  })

  await t.test('strong validators represent each content coding and support weak comparison', async () => {
    const identity = await request(jsPath)
    assert.equal(identity.status,200)
    assert.equal(identity.headers['cache-control'],assetCache)
    assert.equal(identity.headers['content-type'],'text/javascript; charset=utf-8')
    assert.equal(identity.headers['content-encoding'],undefined)
    assert.deepEqual(identity.body,script)
    const br = await request(jsPath,{headers:{'Accept-Encoding':'gzip, br'}})
    assert.equal(br.status,200)
    assert.equal(br.headers['content-encoding'],'br')
    assert.equal(br.headers.vary,'Accept-Encoding')
    assert.ok(br.body.length < script.length)
    assert.deepEqual(brotliDecompressSync(br.body),script)
    assert.notEqual(br.headers.etag,identity.headers.etag)
    const gz = await request(jsPath,{headers:{'Accept-Encoding':'br;q=0, gzip'}})
    assert.equal(gz.headers['content-encoding'],'gzip')
    assert.notEqual(gz.headers.etag,br.headers.etag)
    assert.deepEqual(gunzipSync(gz.body),script)
    const conditional = await request(jsPath,{headers:{
      'Accept-Encoding':'br', 'If-None-Match':'"different", W/'+br.headers.etag,
    }})
    assert.equal(conditional.status,304)
    assert.equal(conditional.body.length,0)
    assert.equal(conditional.headers.etag,br.headers.etag)
    assert.equal(conditional.headers['cache-control'],assetCache)
    assert.equal(conditional.headers.vary,'Accept-Encoding')
    verifySecurity(conditional.headers)
    assert.equal((await request(jsPath,{headers:{'Accept-Encoding':'gzip','If-None-Match':br.headers.etag}})).status,200)
    assert.equal((await request(jsPath,{method:'HEAD',headers:{'If-None-Match':'*'}})).status,304)
    const compressedHead = await request(jsPath,{method:'HEAD',headers:{'Accept-Encoding':'gzip'}})
    assert.equal(compressedHead.headers['content-length'],String(gz.body.length))
    assert.equal(compressedHead.headers['content-encoding'],'gzip')
    assert.equal(compressedHead.body.length,0)
  })

  await t.test('encoding quality respects explicit rejection and leaves WOFF2 untouched', async () => {
    const plain = await request(jsPath,{headers:{'Accept-Encoding':'gzip;q=0.3, br;q=0.6, identity;q=1'}})
    assert.deepEqual(plain.body,script)
    assert.equal(plain.headers['content-encoding'],undefined)
    const wildcard = await request(jsPath,{headers:{'Accept-Encoding':'*;q=1, br;q=0, identity;q=0'}})
    assert.equal(wildcard.headers['content-encoding'],'gzip')
    const excluded = await request(jsPath,{headers:{'Accept-Encoding':'*;q=0'}})
    assert.equal(excluded.status,406)
    assert.equal(excluded.headers['cache-control'],'no-store')
    const fontResponse = await request(fontPath,{headers:{'Accept-Encoding':'br,gzip'}})
    assert.equal(fontResponse.status,200)
    assert.equal(fontResponse.headers['content-type'],'font/woff2')
    assert.equal(fontResponse.headers['content-encoding'],undefined)
    assert.deepEqual(fontResponse.body,font)
  })

  await t.test('navigation redirects retain queries and public static resources follow policy', async () => {
    for (const [path,target] of [
      ['/support','/support/'],
      ['/support?work=1','/support/?work=1'],
      ['/index.html','/'],
      ['/support/test/index.html?item=test','/support/test/?item=test'],
    ]) {
      const response = await request(path)
      assert.equal(response.status,308)
      assert.equal(response.headers.location,target)
      verifySecurity(response.headers)
      assert.equal(response.headers['cache-control'],'no-store')
    }
    for (const path of ['/robots.txt','/licenses.txt','/logo.svg']) {
      const response = await request(path)
      assert.equal(response.status,200)
      assert.equal(response.headers['cache-control'],pageCache)
      verifySecurity(response.headers)
    }
  })

  await t.test('health and readiness are private-cache disabled and methods are bounded', async () => {
    for (const path of ['/healthz','/readyz']) {
      const response = await request(path)
      assert.equal(response.status,200)
      assert.equal(response.body.toString(),'ok\n')
      assert.equal(response.headers['cache-control'],'no-store')
      const head = await request(path,{method:'HEAD'})
      assert.equal(head.status,200)
      assert.equal(head.body.length,0)
      assert.equal(head.headers['content-length'],'3')
    }
    for (const method of ['POST','PUT','DELETE','OPTIONS']) {
      const response = await request('/support/',{method})
      assert.equal(response.status,405)
      assert.equal(response.headers.allow,'GET, HEAD')
      assert.equal(response.headers['cache-control'],'no-store')
    }
  })

  await t.test('missing paths and noncanonical inputs never fall back to an index or internal file', async () => {
    for (const path of [
      '/404.html','/unknown/','/api/workspace','/src/web.tsx','/data/seed.json',
      '/.web-manifest.json','/_headers','/assets/private-Abcd1234.js',
      '/assets/../index.html','/%2e%2e/index.html','/%2f','//support/','/support%2ftest/',
    ]) {
      const response = await request(path)
      assert.equal(response.status,404,path)
      assert.deepEqual(response.body,missing)
      assert.equal(response.headers['cache-control'],'no-store')
      verifySecurity(response.headers)
    }
    const conditionalMissing = await request('/unknown/',{headers:{'If-None-Match':'*'}})
    assert.equal(conditionalMissing.status,404)
  })

  await t.test('server continues to serve validated bytes after a publication path is replaced', async () => {
    await rm(join(root,jsPath))
    await writeFile(join(root,jsPath),'replacement content')
    const response = await request(jsPath)
    assert.deepEqual(response.body,script)
  })
})

test('origin startup rejects invalid manifests, missing artifacts and filesystem indirection', async t => {
  const {root,installManifest} = await fixture(t)
  for (const changes of [
    {version:2},
    {pages:['/support/']},
    {pages:['/','/','/support/']},
    {pages:['/','/api/']},
    {pages:['/','/assets/']},
    {pages:['/','/../']},
    {assets:[jsPath,jsPath]},
    {assets:['/assets/../../private-Abcd1234.js']},
    {assets:['/assets/app.js']},
    {assets:['/assets/page-Abcd1234.html']},
    {headers:{}},
    {headers:{...webHeaders,'Cache-Control':'no-cache'}},
  ]) {
    await installManifest({...manifest,...changes})
    await assert.rejects(createWebOrigin({root}),/Invalid web manifest/)
  }
  await installManifest(manifest)
  await rm(join(root,jsPath))
  await assert.rejects(createWebOrigin({root}))
  await symlink(join(root,'assets','private-Abcd1234.js'),join(root,jsPath))
  await assert.rejects(createWebOrigin({root}),/Invalid build file path/)
  await rm(join(root,jsPath))
  await writeFile(join(root,jsPath),script)
  await rm(join(root,'support'),{recursive:true})
  await symlink(root,join(root,'support'))
  await assert.rejects(createWebOrigin({root}),/Invalid build file path/)
})
