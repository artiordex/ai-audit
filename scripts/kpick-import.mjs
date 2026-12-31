// File handoff from Kpick. No crawler code, API keys or URLs from the file are executed.
import { localPort, readExport, transfer, TransferError } from './kpick-transfer.mjs'

async function main() {
  if (process.argv.length !== 3) {
    throw new TransferError('사용법 · npm run kpick:import -- <Kpick 법령 JSON 경로>')
  }
  const port = localPort()
  const raw = await readExport(process.argv[2])
  console.log(JSON.stringify(await transfer(raw, port)))
}

main().catch(err => {
  console.error(err instanceof TransferError ? err.message : 'Kpick 가져오기를 완료하지 못했습니다.')
  process.exitCode = 1
})
