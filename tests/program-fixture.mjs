import { execFile } from 'node:child_process'
import { appendFile, cp, mkdir, readdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run=promisify(execFile)
const root=fileURLToPath(new URL('../',import.meta.url))

export async function prepareClone(directory,{seeded}={}) {
  const files=['src','assets','package.json','LICENSE','index.html','vite.config.ts','tsconfig.json']
  for (const name of files) await cp(join(root,name),join(directory,name),{recursive:true})
  if(seeded)await appendFile(join(directory,'src','curated-notices.ts'),
    '\ncuratedPublications.push('+JSON.stringify(seeded)+')\n')
  await mkdir(join(directory,'data'))
  for(const name of ['official.json','dart-annual.json','kpick-law-snapshot.json','kpick-privacy-snapshot.json','kpick-update.json','kpick-new.json']){
    await cp(join(root,'data',name),join(directory,'data',name))
  }
  // Never read or modify the actual program archive. The clone has its own empty archive.
  await writeFile(join(directory,'data','kpick-programs.json'),'[]\n')
  await mkdir(join(directory,'scripts'))
  for (const name of ['kpick-programs.mjs','kpick-preview.mjs','web-build.mjs','web-catalog.mjs','web-law-audit.mjs',
    'web-policy.mjs','web-origin.mjs','web-continuity.mjs','web-history.mjs','stage-web.mjs']) {
    await cp(join(root,'scripts',name),join(directory,'scripts',name))
  }
  // Keep Vite's temporary config and cache directories inside the clone.
  // Only existing dependency packages are shared using individual links.
  const modules=join(directory,'node_modules')
  await mkdir(modules)
  for (const name of await readdir(join(root,'node_modules'))) {
    if (!name.startsWith('.')) await symlink(join(root,'node_modules',name),join(modules,name))
  }
}

export async function child(directory,script,args=[]) {
  const {stdout}=await run(process.execPath,['--experimental-strip-types',script,...args],{
    cwd:directory,maxBuffer:4*1024*1024,timeout:120_000,
    env:{PATH:process.env.PATH??'/usr/bin:/bin',TZ:'Asia/Seoul'},
  })
  return stdout
}

export async function intake(directory,name,records,schemaVersion=1) {
  await writeFile(join(directory,name),JSON.stringify({schemaVersion,reviewed:true,records}))
  return JSON.parse(await child(directory,'scripts/kpick-programs.mjs',[name,'--apply']))
}

export const scratch=join(root,'.local')
