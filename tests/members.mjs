import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchMembers } from '../scripts/web-members.mjs'
import { verifyMemberApi } from './member-api.mjs'
import { verifyMemberBrowser } from './member-browser.mjs'
import { checkRelease } from '../scripts/check-release.mjs'
import { socialSettings } from '../scripts/social.mjs'
import { verifySocialBrowser } from './social-browser.mjs'
import { verifyMemberRestart } from './member-restart.mjs'
import { shortenSQLiteFixture } from './member-expiry-fixture.mjs'

const dir=await mkdtemp(join(tmpdir(),'kguard-account-test-'))
const database='sqlite://'+join(dir,'test.sqlite')+'?mode=rwc'
let server
try{
  server=await launchMembers({database,social:socialSettings('demo')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const release=await checkRelease({port:server.address().port})
  if(!release.ok)throw Error('회원 웹과 자료·빌드 일치 여부 점검 실패')
  if(process.argv[2]==='--browser-lifetime'){
    const smoke=process.argv[3]==='--smoke'
    const boundary=process.argv[3]==='--expiry-boundary'
    if(process.argv.length!==((smoke||boundary)?4:3))throw Error('브라우저 만료 시험 옵션을 확인하세요.')
    const controller=new AbortController()
    const stop=()=>controller.abort()
    process.once('SIGINT',stop)
    process.once('SIGTERM',stop)
    try{
      await verifyMemberBrowser(base,[],{smoke,signal:controller.signal,
        shorten:boundary?()=>shortenSQLiteFixture(join(dir,'test.sqlite'),1):undefined})
      console.log(smoke?'브라우저 세션 종료 모의 시험 통과':boundary?
        '브라우저 단축 만료 경계·복구 검증 통과':'브라우저 8시간 로그인 만료·복구 검증 통과')
    }catch{
      console.error(controller.signal.aborted?'브라우저 만료 시험 중단':'브라우저 만료 검증 실패')
      process.exitCode=1
    }finally{
      process.off('SIGINT',stop)
      process.off('SIGTERM',stop)
    }
  }else if(process.argv[2]==='--restart'){
    await verifyMemberRestart(database)
  }else if(process.argv[2]==='--api'){
    await verifyMemberApi(base)
    console.log('HTTP 계정 격리·동시 변경·로그인 관리 검증 통과')
  }else if(process.argv[2]==='--only'&&process.argv.length>3){
    await verifyMemberBrowser(base,process.argv.slice(3))
  }else{
    await verifyMemberApi(base)
    console.log('HTTP 계정 격리·동시 변경·로그아웃 검증 통과')
    await verifyMemberBrowser(base)
    await verifySocialBrowser(base)
    console.log('소셜 모의 가입·재로그인·취소·제공자별 분리 검증 통과')
    await verifyMemberRestart(database)
  }
}finally{
  if(server)await new Promise(resolve=>server.close(resolve))
  await rm(dir,{recursive:true,force:true})
}
