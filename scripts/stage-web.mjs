import { lstat, mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createWebOrigin, readWebManifest, recomputeWebManifest } from './web-origin.mjs'
import { assertContinuity } from './web-continuity.mjs'

async function isDirectory(path) {
  try {
    if (!(await lstat(path)).isDirectory()) throw Error('웹 빌드 경로는 실제 디렉터리여야 합니다.')
    return true
  } catch (error) {
    if (error.code==='ENOENT') return false
    throw error
  }
}

// Only replace output owned by the web builder. Keep unknown files, symlinks,
// and other projects' output untouched even if a build was pointed there.
async function checkOutput(path) {
  if (!await isDirectory(path)) return
  if (!(await readdir(path)).length) return {}
  const {directory,manifest}=await readWebManifest(path)
  const files=new Set(['.web-manifest.json','_headers','404.html','robots.txt','licenses.txt','logo.svg',
    ...manifest.assets.map(asset=>asset.slice(1)), ...manifest.pages.map(page=>page.slice(1)+'index.html')])
  const directories=new Set(['assets'])
  for (const file of files) {
    for (let parent=dirname(file);parent!=='.';parent=dirname(parent)) directories.add(parent)
  }
  async function inspect(prefix) {
    for (const entry of await readdir(join(directory,prefix),{withFileTypes:true})) {
      const name=prefix+entry.name
      if (entry.isDirectory()&&directories.has(name)) await inspect(name+'/')
      else if (!entry.isFile()||!files.has(name)) throw Error('웹 빌드 경로에 별도 파일이 있어 교체를 중지했습니다.')
    }
  }
  await inspect('')
  return {directory,manifest}
}

// Render into an isolated directory, then exercise the real origin's file,
// compression and member-shell checks without ever opening a listening socket.
export async function stageWeb(render,{project=process.cwd(),move=rename,beforePublish}={}) {
  const out=resolve(project,'dist-web')
  const scratch=resolve(project,'.local')
  await mkdir(scratch,{recursive:true,mode:0o700})
  await isDirectory(scratch)
  const lock=join(scratch,'web-build')
  try { await mkdir(lock,{mode:0o700}) }
  catch (error) {
    if(error.code==='EEXIST')throw Error('진행 중이거나 중단된 웹 빌드가 있습니다. .local/web-build 상태를 확인하세요.')
    throw error
  }
  const next=join(lock,'next')
  const previous=join(lock,'previous')
  let keepPrevious=false
  try {
    await mkdir(next)
    await render(next)
    const candidate=await checkOutput(next)
    const memberHandler=async()=>{}
    memberHandler.social='demo kakao naver google'
    await createWebOrigin({root:next,memberHandler})
    const replacing=await checkOutput(out)
    if(replacing?.manifest){
      const previous=replacing.manifest
      if(previous.ledger||previous.catalog&&candidate.manifest.ledger){
        const verified=await recomputeWebManifest(replacing.directory,previous)
        if(verified.release!==previous.release)throw Error('기존 웹 빌드와 공개 판본 이력 검증 실패')
      }
      assertContinuity(previous,candidate.manifest)
    }
    await beforePublish?.()
    if(replacing)await move(out,previous)
    try {
      await move(next,out)
    } catch (error) {
      if(replacing){
        try { await move(previous,out) }
        catch {
          keepPrevious=true
          throw Error('웹 빌드 복원에 실패했습니다. 기존 빌드는 .local/web-build/previous에 보존했습니다.',{cause:error})
        }
      }
      throw error
    }
    if(replacing)await rm(previous,{recursive:true})
  } finally {
    await rm(next,{recursive:true,force:true})
    if(!keepPrevious)await rmdir(lock)
  }
}
