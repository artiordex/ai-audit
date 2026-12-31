import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const api = spawn('cargo', ['run', '--offline', '--locked', '--manifest-path', 'server/Cargo.toml'],
  { stdio: 'inherit', env: { ...process.env, KGUARD_PORT: '4178' } })
let web
let closing = false
async function stop(code) {
  if (closing) return
  closing = true
  api.kill()
  await web?.close()
  process.exitCode = code
}
api.on('exit', code => stop(code ?? 1))
api.on('error', () => stop(1))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0))
try {
  while (!closing) {
    const ready = await fetch('http://127.0.0.1:4178/api/workspace').then(r => r.ok, () => false)
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 350))
  }
  if (!closing) {
    web = await createServer()
    await web.listen()
    web.printUrls()
  }
} catch (err) {
  console.error(err.message)
  await stop(1)
}
