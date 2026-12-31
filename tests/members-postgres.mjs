// Only the local Docker daemon and a new disposable official image instance are used.
// Do not pick up application DB URLs, Docker contexts or credentials from the host.
import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {launchMembers} from '../scripts/web-members.mjs'
import {verifyMemberApi} from './member-api.mjs'
import {verifyMemberBrowser} from './member-browser.mjs'
import {measureMemberTraffic} from './member-traffic.mjs'
import {measureMemberCapacity} from './member-capacity.mjs'
import {capacityOrigin} from './member-capacity-origin.mjs'
import {verifyMemberRestart} from './member-restart.mjs'
import {socialSettings} from '../scripts/social.mjs'
import {verifySocialBrowser} from './social-browser.mjs'
import {checkMembers} from '../scripts/check-members.mjs'
import {testHttpsOrigin,fixtureSocial,localCertificate,verifyMemberHttps} from './member-https.mjs'
import {shortDeadline} from './member-expiry-fixture.mjs'

const image='postgres:16-alpine'
const docker=(args,{input,env,allowFailure=false}={})=>{
  const result=spawnSync('docker',['--host','unix:///var/run/docker.sock',...args],{
    env:{PATH:process.env.PATH,...env},input,encoding:'utf8',timeout:25_000,
  })
  if(result.status!==0){
    if(allowFailure)return null
    throw new Error('로컬 Docker 시험 실패 · '+args[0])
  }
  return result.stdout.trim()
}
const token=()=>randomBytes(24).toString('hex')
const name='kguard-members-test-'+randomBytes(8).toString('hex')
const servers=[]
const abort=new AbortController()
const smoke=process.argv.includes('--session-smoke')
const rehearsal=process.argv.includes('--session-rehearsal')
const sessions=process.argv.includes('--sessions')||smoke||rehearsal
const soak=process.argv.includes('--soak')
const burst=process.argv.includes('--burst')
const rolling=process.argv.includes('--rolling')
const publicProbe=process.argv.includes('--public-probe')
const tls=process.argv.includes('--tls')
const lifetime=process.argv.includes('--lifetime')
const boundary=process.argv.includes('--expiry-boundary')
if(boundary&&(!tls||sessions||lifetime))throw Error('단축 만료 시험은 --tls에서 독립적으로 실행하세요.')
if(lifetime&&(!tls||sessions)||tls&&['--api','--restart','--traffic'].some(x=>process.argv.includes(x)))
  throw new Error('TLS 연동 시험, 8시간 만료 시험, 접속 부하 시험은 따로 실행하세요.')
if(publicProbe&&!sessions)throw new Error('공개 페이지 동시 점검은 회원 연결 시험용입니다.')
if(soak&&(!sessions||smoke||rehearsal)||smoke&&rehearsal)throw new Error('장시간 시험은 --sessions 전용입니다.')
if(burst&&(!sessions||soak))throw new Error('동시 요청 시험은 장시간 시험과 분리된 연결 시험에서만 실행합니다.')
if(rolling&&(!sessions||!tls||!publicProbe||burst||soak||rehearsal||lifetime))
  throw new Error('순차 교체는 독립 계정의 HTTPS 연결과 공개 화면 점검을 함께 실행할 때만 가능합니다.')
const paired=process.argv.includes('--paired')
if(paired&&(!process.send||!tls||!sessions||!publicProbe||rehearsal||
  [burst,rolling,soak,smoke&&!burst&&!rolling].filter(Boolean).length!==1))
  throw Error('준비 병렬화는 전용 시험 실행기로만 사용하세요.')

async function beforeWarmup(signal){
  const timeout=AbortSignal.timeout(15*60_000)
  const cancelled=AbortSignal.any([signal,timeout])
  if(cancelled.aborted||!process.connected)throw Error('시험 준비 대기가 중단됐습니다.')
  const command=once(process,'message',{signal:cancelled})
  process.send('ready')
  const [value]=await command
  if(value!=='measure')throw Error('측정 시작 신호 확인 필요')
}
const credentials=tls&&sessions?await localCertificate():undefined
let container
async function origin(database){
  if(sessions){
    const server=await capacityOrigin(database,credentials,{rolling})
    servers.push(server)
    return 'http://127.0.0.1:'+server.originPort
  }
  const server=await launchMembers({database,...(tls?
    {httpsOrigin:testHttpsOrigin,social:fixtureSocial()}:{social:socialSettings('demo')})})
  servers.push(server)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}
function cleanup(){
  if(!container)return
  docker(['stop','--time','5',container])
  container=undefined
}
function interrupt(signal){
  console.error('시험 종료 신호 수신 ·',signal==='SIGINT'?'SIGINT':signal==='SIGTERM'?'SIGTERM':'중단')
  if(sessions||tls){
    // Let worker-owned Rust children finish before dropping the isolated DB.
    abort.abort()
    process.exitCode=130
    return
  }
  cleanup()
  process.exit(130)
}
try{
  docker(['image','inspect','--format','{{.Id}}',image])
  const id=docker(['run','--rm','--pull=never','--detach','--name',name,
    '--publish','127.0.0.1::5432','--tmpfs','/var/lib/postgresql/data:rw,size=512m',
    '--env','POSTGRES_PASSWORD',image],{env:{POSTGRES_PASSWORD:token()}})
  if(!/^[a-f0-9]{64}$/.test(id))throw new Error('시험 컨테이너 식별 실패')
  container=id
  if(paired)process.once('disconnect',interrupt)
  process.once('SIGINT',interrupt)
  process.once('SIGTERM',interrupt)
  let ready=false
  for(let i=0;i<60;i++){
    if(docker(['exec',id,'pg_isready','-h','127.0.0.1','-U','postgres'],{allowFailure:true})!==null){
      ready=true
      break
    }
    await sleep(300)
  }
  if(!ready)throw new Error('PostgreSQL 준비 시간 초과')
  const port=docker(['port',id,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1]
  if(!port)throw new Error('시험 전용 포트 확인 실패')
  const password=token()
  docker(['exec','-i',id,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{
    input:"CREATE ROLE kguard_web LOGIN PASSWORD '"+password+"';\nCREATE DATABASE kguard_accounts_test OWNER kguard_web;\n",
  })
  const database='postgres://kguard_web:'+password+'@127.0.0.1:'+port+'/kguard_accounts_test'
  const started=await Promise.allSettled(Array.from({length:sessions?4:2},()=>origin(database)))
  if(started.some(s=>s.status==='rejected'))throw new Error('계정 서버 초기화 실패')
  const [base,replica]=started.map(s=>s.value)
  for(const {value:url} of started){
    if((await checkMembers(new URL(url).port,fetch,tls?testHttpsOrigin:undefined)).some(row=>!row.ok))throw Error('회원 웹 준비 점검 실패')
  }
  if(sessions){
    await measureMemberCapacity(servers,{smoke,soak,rehearsal,burst,rolling,publicProbe,signal:abort.signal,ca:credentials?.cert,
      beforeWarmup:paired?beforeWarmup:undefined})
  }else if(tls){
    const shorten=boundary?()=>{
      const {sql,expiresAt}=shortDeadline(2)
      const changed=docker(['exec','-i',id,'psql','-X','-q','-t','-A','-v','ON_ERROR_STOP=1',
        '-U','kguard_web','-d','kguard_accounts_test'],{
        input:'WITH shortened AS ('+sql+' RETURNING 1) SELECT count(*) FROM shortened;\n',
      })
      if(changed!=='2')throw Error('임시 시험 계정 만료 설정 확인 필요')
      return expiresAt
    }:undefined
    await verifyMemberHttps(servers,{lifetime,signal:abort.signal,shorten})
  }else if(process.argv.includes('--api')){
    await verifyMemberApi(base,replica)
    console.log('PostgreSQL 16 · 독립 계정 서버 2개 · 세션 관리와 동시 저장 검증 통과')
  }else if(process.argv.includes('--restart')){
    await verifyMemberRestart(database)
  }else{
    await verifyMemberApi(base,replica)
    console.log('PostgreSQL 16 · 독립 계정 서버 2개 · 동시 저장 충돌과 세션 검증 통과')
    await verifyMemberBrowser(base)
    await verifySocialBrowser(replica)
    console.log('PostgreSQL 16 · 브라우저 회원 흐름과 기업 분리 검증 통과')
    await verifyMemberRestart(database)
    if(process.argv.includes('--traffic'))await measureMemberTraffic(base,replica)
  }
}finally{
  await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))))
  cleanup()
  if(paired)process.off('disconnect',interrupt)
  process.off('SIGINT',interrupt)
  process.off('SIGTERM',interrupt)
}
