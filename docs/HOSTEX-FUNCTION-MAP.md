# Roompio — Hostex 기능 분석 및 구현 상태 (2026-12-11)

## 범위와 출처
로그인된 Hostex 달력 메뉴의 읽기 가능한 텍스트와 공개 공식 도움말/제품 페이지로 기능 및 UX 흐름을 분석했다. 사용자 데이터, 비공개 소스, 세션, 네트워크 요청 또는 비공개 API는 복제·저장하지 않았다. 화면 자체는 독립적으로 구현한다. 이번 작업은 Hostex 전체 내부 화면의 전수 실사나 기능 동등성 검증이 아니다.

- https://hostex.io/help/
- https://hostex.io/ 및 https://hostex.io/pricing/
- https://hostex.io/help/ical/ — iCal은 가용성 표식 위주, 주요 예약 정보/가격/메시지 없음
- https://hostex.io/help/reservation-finances/ — 예상 지급액, 거래 연결, 수입/지출과 지급 상태
- https://hostex.io/help/transactions/ — 월별 거래시점 기준 현금흐름 및 내보내기
- https://hostex.io/help/category/calendar/reservations/ — 수동 생성/변경/취소/객실 이동/환불 등
- https://help.hostex.io/help/direct-booking/ — 직접 예약 흐름
- https://hostex.io/help/availability-syncing-problems/ — 동기화 예외/재시도

## 기능 매트릭스
| 기능군 | Roompio 구현/지원 수준 | 남은 제약 |
|---|---|---|
| 대시보드 | 실제 workspace 숙소/예약/청소 지표 | 채널별 수익 자동 수집 없음 |
| 통합 달력 | 숙소별 가로형 예약/청소, 월/숙소 필터 | iCal 원본 차단일/재고는 별도 확장 |
| 예약 | 수동 등록·취소·중복 차단, iCal 수동 가져오기, 변경 검토 | 객실 이동/예약 상세 수정/고객정보 및 예상 OTA 지급액 상세는 후속 |
| 숙소/채널 | 등록, iCal URL/ICS 가져오기, 연결 상태 | 실제 OTA API 연동/양방향 재고 전송 미연결 |
| 가격 | 내부 일괄 요금/최소박/판매 중지 계획, 가로형 월 달력 | OTA 실제 전송 없음; 내부 판매 중지 계획은 실제 차단이 아님 |
| 작업/자동화 | 체크아웃 청소 생성/배정, 수락·거절·작업·사진·승인, 기본 담당자 규칙 | 공유 DB에서 정기 동기화/알림톡/유료 API 비활성; 다양한 이벤트 rule engine 미완성 |
| 메시지 | 단계별 안내문 저장·편집·복사 | 받은편지함 자동 수집/자동 발송/AI 답변 미연결 |
| 리뷰 | 채널별 수기 기록, 평점 환산, 답변 초안 복사·보관 | OTA 리뷰 자동 수집/게시 미연결 |
| 직접 예약 | 내부 가격/기록된 예약을 확인하는 견적 작성·복사 | 공개 예약 사이트·실시간 가용성·PG 없음 |
| 팀 | 역할, 이메일 인증, 일회용 초대, 권한 회수 | 세분화된 숙소별 운영 매니저 권한 후속 |
| 재무 | 외부 수입·지출 수기 장부, 월별 현금흐름, 등록 숙소의 예약일 비중, CSV, 청소 정산 초안 | 예상 OTA 지급액/입금 매칭, 확정 매출·실제 가동률, 세무/송금/예치금 없음 |
| 설정/요금제 | 공유 무료 파일럿 제한, 역할 | 상용 구독/과금, 사업자 온보딩 후속 |
| 운영 연동 | 보안 RLS, 기존 레거시 접근 차단 | 스마트록/여권/채널 API/이메일·SMS 등 계약 및 별도 개인정보 검토 |

## 비용·보안
- 신규 Supabase 프로젝트 없음. highland-kr/sanda-commerce 내 roompio / roompio_private 분리, 공유 Auth/사용량.
- 이번 확장은 roompio.rate_plans, cash_entries, message_templates, review_log 및 security-invoker views/RPC 추가. 기존 다른 서비스 데이터 변경 없음. 서비스 키 미사용, RLS 및 workspace/role 검증, 일괄 가격 최대 90일/2,000일, 거래 1,000건, 안내문 40개, 리뷰 200개/workspace.
- 외부 현금 거래 수기 기록은 청소 외부 지급 장부와 별도이며 중복 입력 주의. 명시적 무효 기록, CSV 수식 주입 완화. 예약일 비중은 등록 숙소×월 일수 기준이지 실제 OTA 재고 가동률이 아니다.
- 공식 채널 API 자격과 제휴·계약, 결제 및 세무 검토 전 실송금/자동 발송 불가. 예치금·신고 없음. 공개 출시는 공유 인증, 운영 모니터링 및 브라우저 E2E 확인 이후.
