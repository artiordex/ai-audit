import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createWebOrigin } from '../scripts/web-origin.mjs'
import { executablePath } from './chromium.mjs'
import { prepareClone, child, scratch } from './program-fixture.mjs'
import { verifyKeyboardGuest } from './keyboard-browser.mjs'

await mkdir(scratch,{recursive:true})
const directory=await mkdtemp(join(scratch,'keyboard-web-'))
let server,browser
try {
  await prepareClone(directory)
  await child(directory,'scripts/web-build.mjs')
  server=await createWebOrigin({root:join(directory,'dist-web')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:await executablePath()})
  const reports=[]
  for(const viewport of [{width:390,height:850},{width:1280,height:850}]) {
    const context=await browser.newContext({locale:'ko-KR',viewport,acceptDownloads:false,serviceWorkers:'block'})
    const errors=[]
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url())
      if(url.origin===base&&request.method()==='GET'&&!url.pathname.startsWith('/api/'))return route.continue()
      errors.push('unexpected request');return route.abort()
    })
    const page=await context.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror',()=>errors.push('page error'))
    page.on('download',()=>errors.push('unexpected download'))
    reports.push(await verifyKeyboardGuest(page,base,viewport))
    assert.deepEqual(errors,[])
    await context.close()
  }
  console.log(JSON.stringify(reports))
} finally {
  if(browser)await browser.close()
  if(server)await new Promise(resolve=>server.close(resolve))
  await rm(directory,{recursive:true,force:true})
}
