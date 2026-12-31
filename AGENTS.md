<!--
=============================================================================
파일명: AGENTS.md
경로: AGENTS.md
목적: Kguard의 허가 범위와 증거 처리 원칙을 정의함
작성자: AI전략팀
작성일: 2026-12-20
수정일: 2026-12-25
=============================================================================
-->

# Kguard · ai-audit

## Agent

- Read = [목표](GOAL.md) → 변경 범위 → 관련 시험
- Authorization = 명시적으로 허가된 시스템·대상·범위·기간만 사용함 누락·만료 시 실행을 보류함
- Guard = 무단 외부 요청·탐색·인증 우회 금지 · 로컬 모델도 승인 전 연결 금지
- Criteria = 공인 출처·조문·판본·시행일·대상 적용 여부 확인 전 판정은 미검증임
- Evidence = 합성 입력 우선 · PII·L3·토큰·원문은 보고서와 로그에서 제외함 · 사내·개인 지식 접근 금지
- Handoff = Kdoc 공개 계약으로 마스킹한 증적과 검토 결과만 전달함 앱 간 직접 import 금지
- Boundary = Kspec은 웹 화면 감수 · Model Forge는 오프라인 모델 평가 · Kguard는 시스템 감사 보조
- MCP = 기본 sample · 선택 reuse · knowledge 금지
- OpenAI = 신규 구현의 독자 호출 금지 · Python은 `toolkit.llm.providers.complete_openai_responses` + `toolkit.text.compile_domain_pack` + `toolkit.llm.preflight`, TS/Node는 `@artiordex/toolkit-node` `openai-responses.ts` 경유
- Route = `~/projects/cast/scripts/project_route.py`의 `recommended_effort`를 따름 · L3 `local` 권고보다 Kguard 차단 우선 · 승인 전 로컬 연결 금지
- Effort = 기본 `xhigh` · 결정론 검증은 1회 재시도 · L3 차단과 기존 증적 규칙 우선
