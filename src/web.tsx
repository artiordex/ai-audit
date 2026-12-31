import { createRoot } from 'react-dom/client'
// Load only the Pretendard glyph ranges required by the visible visitor page.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './style.css'
import { Home } from './Home'
import { Context, type AppContext } from './ui'
import type { Edition } from './catalog'
import editions from '../data/official.json'

// This entry point has no workspace client. The five opt-in examples are
// synthetic service characteristics for the browser's eligibility checks.
const unavailable = ():never => { throw new Error('공개 웹에서 사용할 수 없는 기능입니다.') }
const visitor:AppContext = {
  catalog: {revision:1, editions:editions as Edition[]},
  data: {
    revision:1, policies:[], reviews:[], activities:[],
    services:[
      {id:'SVC-001',name:'AI 고객상담 챗봇',team:'product',tags:['generative','personal','cloud']},
      {id:'SVC-002',name:'채용 추천 시스템',team:'legal',tags:['decision','personal']},
      {id:'SVC-003',name:'문서 검색',team:'engineering',tags:['generative','cloud']},
      {id:'SVC-004',name:'공공 민원 도우미',team:'operations',tags:['generative','decision','personal','cloud','public']},
      {id:'SVC-005',name:'계약서 요약 서비스',team:'product',tags:['generative','personal']},
    ],
  },
  busy:false, error:'',
  ingest:unavailable, attach:unavailable, publish:unavailable,
  open:unavailable, navigate:unavailable, save:unavailable, report:unavailable,
}
createRoot(document.getElementById('root')!).render(<Context.Provider value={visitor}><Home/></Context.Provider>)
