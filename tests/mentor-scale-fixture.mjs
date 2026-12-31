import { validateProgramArchive } from '../scripts/kpick-programs.mjs'

const sharedTitle='합성 규모 멘토 자료'
const needle='분광간섭 센서 미세진동 교정'
const subjects=['광학 부품','가공 공정','재료 시험','생산 자동화','기계 정밀도','환경 설비','의료 장비','전력 제어']

export const mentorScaleCases=[
  {key:'specific',question:needle+' 지원사업 추천해줘',expected:1},
  {key:'broad',question:sharedTitle+' 지원사업 추천해줘',expected:3},
  {key:'missingTopic',question:'심해 산호양식 장기잠수 교육 지원사업 추천해줘',expected:0},
  {key:'missingRegion',question:'제주 '+sharedTitle+' 지원사업 추천해줘',expected:0},
]

export function mentorScaleFixture(count,today) {
  const day=offset=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10)
  const entries=Array.from({length:count},(_,index)=>{
    const digits=String(999999989000000+index)
    const id='kp-'+[...digits].map(digit=>'abcdefghij'[Number(digit)]).join('')
    const specific=index===Math.floor(count/2)
    const subject=specific?needle:subjects[index%subjects.length]
    return {id,kind:'support',title:sharedTitle+' '+subject+' '+String(index+1).padStart(4,'0'),agency:'가상 평가기관 '+(index%20),
      summary:subject+' 연구개발과 합성 시험 준비 안내입니다.',published:day(-3),
      source:{bizinfo:'PBLN_'+digits,checked:day(-1)},
      guide:{target:'서울 중소기업',method:subject+' 연구검증 지원',purposes:['tech'],keywords:[sharedTitle,subject],
        details:[['검증 안내','합성 공개 자료로 실제 준비 절차를 검증합니다.']]},
      start:day(-2),end:day(7),benefit:'합성 연구 검증 지원',rules:{region:'서울',size:'small',verify:['세부 조건 확인']},
      checklist:['연구 계획 확인','공고 원문 조건 확인'],version:1,status:'active',
    }
  })
  const records=validateProgramArchive(entries,{today})
  const needleId=entries[Math.floor(count/2)].id
  return {records,needlePath:'/support/'+needleId+'/'}
}
