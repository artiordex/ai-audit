import type { ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { portals } from './publicPortals'
import { Popup } from './ui'

export type FooterTopic='서비스 소개'|'자료 기준'|'기록 보관 안내'|'공식 사이트 모음'

export function FooterDialog({topic,accounts,onClose}:{topic:FooterTopic;accounts:boolean;onClose:()=>void}) {
  let content:ReactNode
  if(topic==='서비스 소개')content=<>
    <h3>공개 지원사업을 찾고 준비를 정리해요</h3>
    <p>창업·정부지원사업 공고와 제도·정책 자료를 살펴보고, 기업 조건과 일정, 준비 항목을 한곳에서 정리할 수 있어요.</p>
    <p>조건 비교는 참고용입니다. 실제 신청이나 선정 결과를 확인하거나 대신 신청하지 않으니, 신청 자격과 마감은 해당 기관의 안내에서 확인해 주세요.</p>
  </>
  else if(topic==='자료 기준')content=<>
    <h3>공개 안내와 판본을 구분해 보여드려요</h3>
    <p>기관이 공개한 자료는 확인일과 등록 판본을 표시하고, 정정·취소·철회 내용도 이전 기록과 구분해 살펴볼 수 있어요. 가상 연습 자료는 ‘가상’으로 표시하며, 게시일을 확인할 수 없는 안내는 따로 표기합니다.</p>
    <p>수록 정보는 검토를 돕기 위한 자료입니다. 현재 자격, 마감 시각, 제출 서류와 이용 조건은 원문 링크가 제공될 때 해당 기관의 안내에서 확인해 주세요.</p>
  </>
  else if(topic==='기록 보관 안내')content=<>
    <h3>비회원 기록은 이 브라우저에 저장돼요</h3>
    <p>관심 자료, 체크 항목과 신청 기록은 사용 중인 브라우저에 보관됩니다. 다른 기기나 브라우저로 자동 이동하지 않아요.</p>
    {accounts?<>
      <h3>회원 기록은 계정에, 사업계획서 초안은 이 브라우저에 저장돼요</h3>
      <p>로그인 뒤의 관심 자료와 신청 기록은 회원 계정에 저장됩니다. 비회원 기록은 ‘비회원 기록 복사’로 한 번 가져올 수 있고, 원래 브라우저 기록은 그대로 남아요.</p>
    </>:<p>이 화면에서는 회원 계정 저장을 사용할 수 없습니다. 기록을 계속 보려면 같은 브라우저를 이용해 주세요.</p>}
    <h3>필요한 기록만 골라 정리할 수 있어요</h3>
    <p>보관함의 ‘신청 기록 정리’에서는 선택한 판본의 신청 기록만 삭제합니다. 관심 표시와 체크 항목, 사업계획서 초안, 다른 판본 기록은 유지돼요. 복원 지점과 초안은 각 화면의 삭제 기능에서 따로 정리할 수 있습니다.</p>
    <p>브라우저의 사이트 데이터를 지우면 비회원 기록과 복원 지점, 사업계획서 초안도 사라질 수 있어요.</p>
  </>
  else content=<>
    <h3>공식 안내를 직접 확인해 보세요</h3>
    <p>아래 기관 사이트는 링크를 눌렀을 때만 새 탭에서 열려요. Kguard가 내용을 자동으로 불러오지는 않습니다.</p>
    <div className="footer-portals">
      {Object.values(portals).map(({label,href})=><a key={href} href={href} target="_blank"
        rel="noopener noreferrer" referrerPolicy="no-referrer">
        <span>{label}</span><ArrowUpRight size={16} aria-hidden="true"/>
      </a>)}
    </div>
  </>

  return <Popup title={topic} onClose={onClose}><div className="footer-info">{content}</div></Popup>
}
