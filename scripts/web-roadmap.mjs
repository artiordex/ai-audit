// Estimates are planning weights, never elapsed time or a billing record.
// Each work item has a single accountable role and a verifiable exit condition.
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const work=[
  ['P0','제품','웹 제공 범위와 제품 경계',4,'없음','구현','방문자 메뉴와 업무 관리 진입점을 분리하고 입찰·수주는 제외한다.','src/web.tsx · src/Home.tsx · src/SiteFooter.tsx'],
  ['P0','배포','정적 웹 빌드와 직접 주소',6,'01','구현','공개 자료별 주소에서 바로 열기와 새로고침이 가능하고 내부 API 호출이 없다.','scripts/web-build.mjs · tests/web.mjs'],
  ['P0','자료','자료 분류와 출처 검사',5,'01','구현','누락·중복 주소 및 잘못된 모집일은 빌드에서 거부한다. 공개 목록과 Kpick 수신 범위를 구분하고 원문 출처별 검색 결과와 집계를 대조한다.','scripts/web-catalog.mjs · scripts/kpick-sources.mjs · tests/source-directory-browser.mjs'],
  ['P0','탐색','기업별 조건 비교',6,'03','구현','지원 유형과 동일 기업 조건으로 2~3개를 비교하고 불일치와 미확인을 구분한다. 기업분석에서는 결산 연월과 연결·별도 기준별로 DART 근거를 대조한다.','tests/compare.test.mjs · tests/company-analysis-browser.mjs'],
  ['P0','일정','마감과 선정 후 의무',5,'03','구현','신청 단계와 판본에 따라 마감·확인일을 구분하고 웹 달력에서 일별로 확인한다.','tests/agenda.test.mjs · tests/web.mjs'],
  ['P0','저장','브라우저 복원 지점',4,'01','구현','같은 브라우저에서 복원 전 기록 수를 비교하고 손상된 기록을 거부한다.','tests/deskBackup.test.mjs · tests/web.mjs'],
  ['P0','멘토','근거 중심의 질문 응답',5,'03','구현','종료 공고와 새 정책을 구별하고 법률과 시행령의 동일 번호를 따로 찾는다.','tests/mentor.test.mjs'],
  ['P0','검증','웹 시연과 탐색 검증',5,'02,04,05,06,07','구현','기능별 직접 주소와 브라우저 안에서 끊김 없이 완료하는 사용자 흐름을 검증한다.','tests/web.mjs'],
  ['P0','운영','공개 도메인과 배포 환경',5,'08','외부 환경 필요','대상 도메인에서 HTTPS와 직접 링크, 캐시 갱신과 이전 버전 복구를 검증한다.','호스팅 제공자 및 도메인 결정 후 검증'],
  ['P0','제품','운영 주체와 등록 정보 확인',4,'08','정보 필요','운영 주체·문의처·가격·배포 주소와 채널별 요구 항목을 확인하고 제출 기록을 남긴다.','운영자 확인 및 공개 제출 승인 필요'],
  ['P0','자료','공개 전 자료 재검수',5,'03','운영 검토 필요','수록 자료의 정정·취소와 변경 링크, 출처 이용 조건을 재검토하고 확인일을 갱신한다.','연동기관 및 검토 범위 확정 후 진행'],
  ['P1','자료','Kpick 지원사업·제도·정책 갱신',6,'03,11','일부 검증','정정·연장·취소·철회·재게시를 구별하고 이전 판본의 신청·검토 기록을 보존한다. 공시 이력 변경 시 적용을 차단한다.','tests/program-history-web.mjs · tests/disclosures-web.mjs · tests/web-disclosure-ledger.test.mjs · 실제 수집 일정과 인계 경로 확인 필요'],
  ['P1','검증','접근성과 기기 검증',6,'08','일부 검증','키보드 탐색과 화면 낭독, iOS Safari·Android Chrome·데스크톱 브라우저에서 동일 과업을 마친다.','tests/keyboard-browser.mjs · tests/footer-browser.mjs · Chromium 키보드 검증, 실기기·화면 낭독 점검 필요'],
  ['P1','멘토','미응답·오추천 회귀 평가',5,'07','구현','합성 질문으로 추천 순위와 조문 일치, 범위 밖 질문 보류, 종료·철회된 자료 제외와 후속 질문을 확인한다.','tests/web-mentor.mjs · tests/mentor-quality.test.mjs · tests/mentor-quality-web.mjs'],
  ['P1','운영','변경 감지와 재배포',6,'09,12','일부 검증','변경 감지부터 검토·배포·되돌리기까지 시험하고 날짜가 지난 공고의 노출을 확인한다.','tests/web-staging.test.mjs · tests/web-reload.test.mjs · 외부 호스팅과 CDN 시험 필요'],
  ['P1','검증','복구와 호환성 시나리오',5,'06,13','일부 검증','이전 기록 호환, 다중 탭 충돌, 달력의 월 전환과 브라우저별 복원을 확인한다.','tests/member-changes-browser.mjs · tests/review-edit-browser.mjs · tests/plan-continuity-browser.mjs · Chromium 외 확인 필요'],
  ['P1','제품','사용자 시범 운영과 개선',8,'09,10,11,13,14,15,16','후속','예비창업·초기 기업·성장 기업의 탐색부터 후속 일정 관리까지 시범 과업에서 발견한 결함을 재검증한다.','시범 운영 대상과 평가 범위 필요'],
]

let offset=0
export const roadmap=work.map(([priority,owner,task,days,depends,status,acceptance,evidence],index)=>{
  const first=offset+1
  offset+=days
  return {id:String(index+1).padStart(2,'0'),window:first+'~'+offset,priority,owner,task,days,depends,status,acceptance,evidence}
})
if(offset!==90)throw new Error('90인일 산정 확인 필요')

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log('Kguard 웹 과제',roadmap.length,'개 · 계획 기준',offset,'인일')
  console.log('인일은 계획용 추정치입니다. 외부 검증과 실제 투입량은 별도로 관리합니다.')
  for(const row of roadmap){
    console.log([row.id,row.priority,row.owner,row.task,row.days+'인일',row.status].join(' · '))
    console.log('  '+row.acceptance+' '+row.evidence)
  }
}
