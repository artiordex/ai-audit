// =============================================================================
// 파일명: seed-export.mjs
// 경로: scripts/seed-export.mjs
// 목적: Kseed를 열던 파일 경로에서 실행할 읽기 전용 이전 화면을 생성함
// 작성자: AI전략팀
// 작성일: 2026-12-26
// 수정일: 2026-12-26
// =============================================================================
import { writeFileSync } from 'node:fs'

const output = process.argv[2]
if (!output || !output.endsWith('.html')) throw new Error('이전 화면의 HTML 출력 경로를 지정하세요')
writeFileSync(
  output,
  `<!doctype html>
<!-- Kguard scripts/seed-export.mjs 생성 결과 · 직접 수정 금지 -->
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<meta name="referrer" content="no-referrer">
<title>기존 초안 이전 · Kguard</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f7fc;color:#172842;font:16px/1.7 system-ui,sans-serif;word-break:keep-all}
main{margin:8vh auto;width:min(94%,620px);background:white;padding:clamp(20px,5vw,46px);border:1px solid #dce4ef;border-radius:20px}
b,a{color:#3452d5}h1{font-size:clamp(24px,4vw,30px);line-height:1.35}p{color:#53647d}
output{display:block;background:#f1f6ff;padding:16px;border-radius:10px}
a,button{display:inline-block;font:inherit;font-weight:650;margin:20px 10px 0 0}
button{border:0;color:white;background:#3655d8;border-radius:9px;padding:10px 16px;cursor:pointer}
button:disabled{background:#758499;cursor:default}small{display:block;margin-top:22px;color:#5b6880}
</style></head>
<body><main>
<b>Kguard · 사업계획서</b>
<h1>Kseed 초안을 Kguard로 옮기세요</h1>
<p>이전에 사용한 브라우저와 프로필에서 이 파일을 열어 주세요. 초안과 이미지는 자동으로 전송되지 않습니다.</p>
<output id="status" role="status"></output>
<button id="save" disabled>Kseed 이전 파일 저장</button>
<a href="http://127.0.0.1:14178/plans" target="_blank" rel="noreferrer">Kguard 열기 ↗</a>
<ol>
<li>이전 파일을 기기에 저장하세요.</li>
<li>로컬 Kguard에서 기업을 선택하고 사업계획서의 ‘Kseed 초안 이전 및 백업’을 여세요.</li>
<li>JSON을 선택하고 가져온 초안과 확인 기록을 대조하세요.</li>
</ol>
<small>내보내기는 기존 기록을 변경하지 않습니다. 파일에는 입력 내용이 포함됩니다. 비공개 자료를 공유하거나 공용 기기에 남기지 마세요.</small>
</main>
<script>
const statusBox=document.getElementById('status')
const button=document.getElementById('save')
function read(){
  const raw=localStorage.getItem('seed-plan-v1')
  if(!raw)return null
  const work=JSON.parse(raw)
  if(!work||!work.profile||!work.plans||!Array.isArray(work.extra))throw Error()
  return work
}
try{
  const work=read()
  if(work){
    statusBox.textContent='공고별 기록 및 자유 초안 '+Object.keys(work.plans).length+'건 · 직접 등록 및 수집한 공고 '+work.extra.length+'건'
    button.disabled=false
  }else statusBox.textContent='이 경로와 브라우저에서는 기존 기록을 찾지 못했습니다. 최초 사용한 파일 위치와 브라우저 프로필을 확인하세요.'
}catch{statusBox.textContent='기존 기록을 열 수 없습니다. 브라우저 저장소 접근 설정을 확인하세요.'}
button.onclick=()=>{
  try{
    const data=read()
    if(!data)throw Error()
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
    a.download='Kseed-transfer.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),2500)
  }catch{statusBox.textContent='내보내지 못했습니다. 기존 기록은 유지됩니다.'}
}
</script></body></html>`,
)
