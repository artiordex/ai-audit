import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { parsePortal } from '../src/portal.ts'

const maxBytes = 24_000_000
const requestTimeout = 15_000

export class TransferError extends Error {
  constructor(message, deferred = false) {
    super(message)
    this.deferred = deferred
  }
}

export function snapshot(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
}

export async function readExport(path, expected) {
  try {
    // Reject symlinks and avoid blocking on a FIFO replacing a delivery.
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const before = await file.stat({ bigint: true })
      if (!before.isFile() || before.nlink !== 1n || before.size < 1n || before.size > BigInt(maxBytes)) throw new Error()
      if (expected && snapshot(before) !== expected) throw new Error()
      const bytes = Buffer.alloc(Number(before.size))
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) throw new Error()
        offset += bytesRead
      }
      if (snapshot(await file.stat({ bigint: true })) !== snapshot(before)) throw new Error()
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } finally {
      await file.close()
    }
  } catch {
    throw new TransferError('24MB 이하의 완성된 UTF-8 JSON 파일을 확인하세요.')
  }
}

export function localPort(value = process.env.KGUARD_PORT || '4178') {
  if (!/^\d{1,5}$/.test(String(value)) || +value < 1 || +value > 65535) {
    throw new TransferError('Kguard 로컬 서버 포트를 확인하세요.')
  }
  return Number(value)
}

export async function transfer(raw, port, signal) {
  let parsed
  try {
    parsed = parsePortal(raw)
  } catch {
    throw new TransferError('Kpick 법령 JSON의 입력 형식을 확인하세요.')
  }
  const { records, rejected, warnings } = parsed
  if (rejected.length) {
    throw new TransferError(`반려 ${rejected.length}건 · 첫 오류 ${rejected[0].row}행 · ${rejected[0].reason}`)
  }
  if (!records.length) throw new TransferError('등록 가능한 법령이 없습니다.')
  const endpoint = 'http://127.0.0.1:' + localPort(port) + '/api/catalog'
  async function local(body) {
    let response
    try {
      const timeout = AbortSignal.timeout(requestTimeout)
      response = await fetch(endpoint, {
        redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      })
    } catch {
      throw new TransferError('Kguard 로컬 서버 연결을 확인하세요.', true)
    }
    if (response.status === 409) return null
    if (!response.ok) {
      throw new TransferError('Kguard 법령 DB가 요청을 반려했습니다. 메타데이터와 DB 한도를 확인하세요.', response.status >= 500)
    }
    try {
      const catalog = await response.json()
      if (!Number.isSafeInteger(catalog.revision) || !Array.isArray(catalog.editions)) throw new Error()
      return catalog
    } catch {
      throw new TransferError('Kguard 로컬 서버 응답을 확인하세요.', true)
    }
  }
  // A concurrent edit may advance the revision during delivery. Refresh once,
  // then leave the file available for another run if the conflict persists.
  for (let attempt = 0; attempt < 2; attempt++) {
    const previous = await local()
    const result = previous && await local({ revision: previous.revision, type: 'ingest', records })
    if (result) {
      return {
        received: records.length, added: result.editions.length - previous.editions.length,
        warnings, revision: result.revision, total: result.editions.length,
      }
    }
  }
  throw new TransferError('법령 DB가 변경되었습니다. 기존 판본을 확인하세요.', true)
}
