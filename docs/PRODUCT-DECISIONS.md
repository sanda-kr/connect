# Connect — 한국형 숙박 운영 PMS (2026-12-11)
## 결정
- SANDA Connect 숙박 운영 도구 개발 재개. 공동구매 SANDA Connect와 별개.
- Hostex 로그인 후 확인 가능한 통합 달력/사이드바 메뉴와 공개 OpenAPI, 체크아웃히어로 공개 설명을 기능 참고 자료로 사용. 독립적인 UI/코드 구현. 고객 정보, 타사 소스, 토큰은 저장하지 않음.
- 기존 내부용 Supabase DB는 보존. 기존 정책은 전 고객 공개 SaaS에 부적합. 프로덕션 재개·DB 변경·실결제 금지 상태를 유지한 채 개발/테스트.
- SANDA Ops 정본: https://github.com/sanda-kr/sanda-ops/blob/main/docs/products/connect/ontology.json
## 제품 범위
- 호스트 데스크톱: 워크스페이스 전환 / 대시보드 / 숙소별 가로 예약 캘린더 / 예약 / 청소 / 정산 / 메시지 / 채널 / 리포트 / 설정.
- 모바일 청소: 오늘 업무, 수락/거절, 체크리스트, 사진 증빙, 완료, 지급 상태. 숙소별 초대 및 배정에 따른 접근. 광고/마켓플레이스는 후순위.
- 초기 기능: iCal(읽기 전용), 수동 예약, 청소 일정 자동 생성, 변경 확인, 배정, 완료 증빙, 정산 예정액·명세서(수기 지급 확인부터).
- API 연동: iCal은 요금·메시지·리뷰·재고 쓰기를 지원하지 않음. Hostex OpenAPI 또는 공식 파트너 계약으로 확장, 계약/권한 검증 후 진행. Booking.com 신규 connectivity provider 접수 중단 공개 안내(2026-12-11 조회). 비공개 API, 로그인 자동화 또는 스크래핑으로 대체하지 않음.
- 카카오 알림톡: 비즈메시지 발송사 계약, 채널/템플릿 승인, 수신자 동의·발송 이력, 실패 재시도.
- 정산: 먼저 장부/확정/수기 지급. 원천징수 의무자·소득분류·사업자 증빙·부가세·소액부징수·절사 정책을 세무 검토 후 확정. 예치금/실제 자금 수납·보관·송금은 법률 및 PG/은행 계약 검증 후 별도 기능 플래그. 모든 청소비를 무조건 3.3% 적용하지 않음.
## 릴리스 게이트
1. 별도 staging DB에서 tenant-schema 검증 후 legacy 데이터 매핑, dry-run, 행 수·합계 대조, 롤백/백업.
2. 인증: 확인된 계정, owner 초대/수락, 직원 역할 부여 서버에서 강제. 기존 첫 가입자 owner 방식 폐기.
3. RLS: 사용자 A/B 간 SELECT/INSERT/UPDATE/DELETE, 교차 tenant FK, ID 직접 접근, 스토리지 서명 URL, 초대 재사용, 권한 해지 검증. 작업자는 자신에게 배정된 최소 업무 정보만. 비밀값은 비노출 서버 전용.
4. 자동화: 예약 이벤트 idempotency, 확정 청소 재조정은 승인, 트랜잭션 outbox·재시도·DLQ. iCal SSRF/리다이렉트/사이즈/타임아웃·UID 충돌 검증.
5. 접근성·반응형: 1440/1024/390 너비, 키보드 포커스, 상태 텍스트, 빈/로딩/오류 화면, 스크롤. 샘플과 실데이터 분리. 빌드·E2E 통과.
6. 결제/세무/개인정보: 실제 지급 계약 검토, 개인정보 처리방침 및 보유기간, 위탁 계약, 국외 이전 검토, 수납/환불/정산 대사, 운영 CS.
7. 출시: 사내 계정 파일럿 → 별도 고객 소수 → 검증 후 공개. 현재 preview 소스 및 후보 스키마 단계; main/production은 변경하지 않음.
## 참고
- https://hostex.io/app/calendar (로그인 화면의 메뉴 및 달력 구조만 관찰)
- https://hostex.io/open-api/ , https://hostex.io/help/openapi/
- https://connect.booking.com/
- https://checkouthero.co.kr/
- https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=238925
- https://law.go.kr/LSW/lsSc.do?query=%EC%A0%84%EC%9E%90%EA%B8%88%EC%9C%B5%EA%B1%B0%EB%9E%98%EB%B2%95
