// A local delivery window for completed Kpick JSON exports.
import { constants } from 'node:fs'
import { lstat, mkdir, open, opendir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { localPort, readExport, snapshot, transfer, TransferError } from './kpick-transfer.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dirFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY
const descriptorPath = file => '/proc/self/fd/' + file.fd

async function createDirectory(parent, name) {
  const path = join(descriptorPath(parent), name)
  await mkdir(path, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw error
  })
  return open(path, dirFlags)
}

async function openInbox(projectRoot) {
  // Pin each directory to a descriptor on Linux so a replacement symlink in a
  // parent path cannot redirect a later scan or file open outside the inbox.
  try {
    const project = await open(resolve(projectRoot), dirFlags)
    try {
      const local = await createDirectory(project, '.local')
      try {
        return await createDirectory(local, 'kpick-inbox')
      } finally {
        await local.close()
      }
    } finally {
      await project.close()
    }
  } catch {
    throw new TransferError('.local/kpick-inbox의 일반 디렉터리를 확인하세요.')
  }
}

export async function watchInbox({
  projectRoot = root, port = localPort(), seconds, interval = 500,
  onOutcome = outcome => console.log(JSON.stringify(outcome)),
}) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) {
    throw new TransferError('수신 기간을 1~3600초 정수로 지정하세요.')
  }
  localPort(port)
  const inbox = await openInbox(projectRoot)
  const signal = AbortSignal.timeout(seconds * 1000)
  const previous = new Map()
  const summary = { processed: 0, received: 0, added: 0, warnings: 0, rejected: 0, deferred: 0 }
  try {
    const path = descriptorPath(inbox)
    while (!signal.aborted) {
      const seen = new Set()
      const entries = await opendir(path)
      for await (const item of entries) {
        if (signal.aborted) break
        if (!item.name.endsWith('.json')) continue
        const delivery = join(path, item.name)
        const stat = await lstat(delivery, { bigint: true }).catch(() => null)
        if (!stat) continue
        seen.add(item.name)
        const signature = snapshot(stat)
        const prior = previous.get(item.name)
        if (prior?.signature !== signature) {
          previous.set(item.name, { signature, attempted: false })
          continue
        }
        if (prior.attempted) continue
        prior.attempted = true
        if (!stat.isFile() || stat.nlink !== 1n) {
          summary.rejected++
          onOutcome({ status: 'rejected', rejected: 1 })
          continue
        }
        try {
          const raw = await readExport(delivery, signature)
          if (signal.aborted) break
          const result = await transfer(raw, port, signal)
          summary.processed++
          summary.received += result.received
          summary.added += result.added
          summary.warnings += result.warnings
          onOutcome({ status: 'received', ...result })
        } catch (error) {
          if (error instanceof TransferError && error.deferred) {
            summary.deferred++
            onOutcome({ status: 'deferred', deferred: 1 })
          } else {
            summary.rejected++
            onOutcome({ status: 'rejected', rejected: 1 })
          }
        }
      }
      for (const name of previous.keys()) {
        if (!seen.has(name)) previous.delete(name)
      }
      await delay(interval, undefined, { signal }).catch(error => {
        if (!signal.aborted) throw error
      })
    }
    return summary
  } finally {
    await inbox.close()
  }
}

async function main() {
  const [flag, value, ...extra] = process.argv.slice(2)
  if (flag !== '--seconds' || !/^\d+$/.test(value || '') || extra.length) {
    throw new TransferError('사용법 · npm run kpick:watch -- --seconds <1~3600>')
  }
  console.log(JSON.stringify({ status: 'finished', ...await watchInbox({ seconds: Number(value) }) }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error instanceof TransferError ? error.message : 'Kpick 수신을 완료하지 못했습니다.')
    process.exitCode = 1
  })
}
