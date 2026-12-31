import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, rename, symlink, link, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { watchInbox } from '../scripts/kpick-watch.mjs'
import { parsePortal } from '../src/portal.ts'
import sample from '../data/kpick-portals.json' with { type: 'json' }

async function fixture(t) {
  const projectRoot = await mkdtemp(join(tmpdir(), 'kguard-watch-'))
  t.after(() => rm(projectRoot, { recursive: true, force: true }))
  const inbox = join(projectRoot, '.local', 'kpick-inbox')
  await mkdir(inbox, { recursive: true })
  return { projectRoot, inbox }
}

async function fakeCatalog(t, post) {
  const requests = []
  const state = { revision: 0, editions: [] }
  const server = createServer(async (req, res) => {
    assert.equal(req.url, '/api/catalog')
    if (req.method === 'POST') {
      const parts = []
      for await (const part of req) parts.push(part)
      const body = JSON.parse(Buffer.concat(parts).toString())
      requests.push(body)
      if (post && post(req, res, state, body)) return
      assert.equal(body.revision, state.revision)
      assert.equal(body.type, 'ingest')
      for (const record of body.records) {
        if (!state.editions.some(edition => edition.serial === record.serial)) {
          state.editions.push(record)
          state.revision++
        }
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(state))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  return { port: server.address().port, requests }
}

test('bounded inbox transfers only finished, stable metadata and deduplicates unchanged files per run', async t => {
  const { projectRoot, inbox } = await fixture(t)
  const { port, requests } = await fakeCatalog(t)
  const raw = { records: [{ ...sample.records[0], body: 'DO_NOT_LOG', raw_field: 'DO_NOT_LOG' }], warnings: ['DO_NOT_LOG'] }
  await writeFile(join(inbox, 'delivery.tmp'), JSON.stringify(raw))
  await writeFile(join(inbox, 'partial.json'), '{')
  await mkdir(join(inbox, 'nested.json'))
  await writeFile(join(inbox, 'nested.json', 'hidden.json'), JSON.stringify(raw))
  const outside = join(projectRoot, 'outside.json')
  await writeFile(outside, JSON.stringify(raw))
  await symlink(outside, join(inbox, 'DO_NOT_LOG.json'))
  await link(outside, join(inbox, 'hardlink.json'))
  const outcomes = []
  let ready
  const rejected = new Promise(resolve => { ready = resolve })
  const watch = watchInbox({
    projectRoot, port, seconds: 2, interval: 40,
    onOutcome: outcome => {
      outcomes.push(outcome)
      if (outcomes.filter(item => item.status === 'rejected').length === 4) ready(true)
    },
  })
  assert.equal(await Promise.race([rejected, watch.then(() => false)]), true)
  assert.equal(requests.length, 0)
  await rename(join(inbox, 'delivery.tmp'), join(inbox, 'delivery.json'))
  await writeFile(join(inbox, 'partial.json'), JSON.stringify(raw))
  const summary = await watch
  assert.deepEqual(summary, { processed: 2, received: 2, added: 1, warnings: 2, rejected: 4, deferred: 0 })
  assert.equal(requests.length, 2)
  assert.deepEqual(requests.map(request => request.records), [parsePortal(raw).records, parsePortal(raw).records])
  assert.ok(!JSON.stringify({ outcomes, requests }).includes('DO_NOT_LOG'))
  const again = await watchInbox({ projectRoot, port, seconds: 1, interval: 40, onOutcome: () => {} })
  assert.equal(again.processed, 2)
  assert.equal(again.added, 0)
  assert.equal(requests.length, 4)
})

test('entire rejected export stays out of API, DB revision conflict gets one refresh', async t => {
  const { projectRoot, inbox } = await fixture(t)
  let stale = true
  const { port, requests } = await fakeCatalog(t, (req, res, state) => {
    if (stale) {
      stale = false
      state.revision++
      res.writeHead(409)
      res.end()
      return true
    }
    return false
  })
  await writeFile(join(inbox, 'bad.json'), JSON.stringify([sample.records[0], { ...sample.records[1], url: 'DO_NOT_LOG' }]))
  await writeFile(join(inbox, 'good.json'), JSON.stringify([sample.records[0]]))
  const outcomes = []
  const summary = await watchInbox({ projectRoot, port, seconds: 1, interval: 40, onOutcome: outcome => outcomes.push(outcome) })
  assert.deepEqual(summary, { processed: 1, received: 1, added: 1, warnings: 0, rejected: 1, deferred: 0 })
  assert.equal(requests.length, 2)
  assert.deepEqual(requests.map(request => request.records), Array(2).fill(parsePortal([sample.records[0]]).records))
  assert.deepEqual(requests.map(request => request.revision), [0, 1])
  assert.ok(!JSON.stringify(outcomes).includes('DO_NOT_LOG'))
})

test('fails closed for symlink inbox, symlink local directory or out-of-range duration', async t => {
  const { projectRoot, inbox } = await fixture(t)
  await assert.rejects(watchInbox({ projectRoot, seconds: 0, port: 12345 }), /1~3600/)
  await assert.rejects(watchInbox({ projectRoot, seconds: 3601, port: 12345 }), /1~3600/)
  const outside = join(projectRoot, 'outside')
  await mkdir(outside)
  await rm(inbox, { recursive: true })
  await symlink(outside, inbox, 'dir')
  await assert.rejects(watchInbox({ projectRoot, seconds: 1, port: 12345 }), /디렉터리/)
  await rm(join(projectRoot, '.local'), { recursive: true })
  await symlink(outside, join(projectRoot, '.local'), 'dir')
  await assert.rejects(watchInbox({ projectRoot, seconds: 1, port: 12345 }), /디렉터리/)
})
