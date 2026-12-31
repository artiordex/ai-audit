import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Use the matching local browser if present. Offline Linux builds may have a newer shell cached.
export async function executablePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH
  if (existsSync(chromium.executablePath()) || process.platform !== 'linux') return undefined
  const dir = join(homedir(),'.cache','ms-playwright')
  const builds = (await readdir(dir).catch(()=>[])).filter(s=>/^chromium_headless_shell-\d+$/.test(s))
  for (const build of builds.sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))) {
    const path = join(dir,build,'chrome-headless-shell-linux64','chrome-headless-shell')
    if (existsSync(path)) return path
  }
}
