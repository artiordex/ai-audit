// Eight-hour wall-clock test, intentionally separate from the quick test suite.
// Private disposable database, synthetic accounts and bounded, sequential reads.
// No session data, response contents, account details or secrets are logged.
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {launchMembers} from '../scripts/web-members.mjs'
import {verifyMemberLifetime} from './member-lifetime-checks.mjs'
import {shortenSQLiteFixture} from './member-expiry-fixture.mjs'

const boundary=process.argv[2]==='--expiry-boundary'
if(process.argv.length!==(boundary?3:2))throw Error('회원 만료 시험 옵션을 확인하세요.')
const dir=await mkdtemp(join(tmpdir(),'kguard-lifetime-'))
const database='sqlite://'+join(dir,'lifetime.sqlite')+'?mode=rwc'
let server
const abort=new AbortController()
const stop=()=>abort.abort()
process.once('SIGTERM',stop)
process.once('SIGINT',stop)
try{
  server=await launchMembers({database})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  await verifyMemberLifetime({origin,send:(path,init)=>fetch(origin+path,init),signal:abort.signal,
    shorten:boundary?()=>shortenSQLiteFixture(join(dir,'lifetime.sqlite'),2):undefined})
}catch{
  process.exitCode=1
}finally{
  if(server)await new Promise(resolve=>server.close(resolve))
  await rm(dir,{recursive:true,force:true})
}
