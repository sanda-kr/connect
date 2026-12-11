# 멀티테넌트 전환 — 설계/검증 계약
상태: SQL 후보 작성, DB 미적용/테스트 미실행. 기존 운영 DB는 그대로 유지.
## 권한
- owner: 자기 workspace 전체, 초대·권한·정산 승인.
- manager: 자기 workspace 숙소/예약/청소, 금융/권한 변경 불가.
- cleaner: 자신의 활성 membership + 작업 제안/수락에 해당하는 업무만. 게스트 상세/채널 비밀/다른 직원 지급액 금지.
- accountant: 자기 workspace 예약/정산 초안 읽기; 지급 승인/송금 불가.
- support: 별도 운영 계정, 고객 동의·감사 로그 및 시간 제한. 기본 고객 데이터 조회 권한 없음.
## 후보 코드
supabase/v2/tenant-schema.sql은 별도 staging용 read-only RLS 기반. 쓰기는 잠겨 있으며 기존 데이터와 호환된다고 주장하지 않는다. workspace마다 복합 FK로 교차 고객 연결 차단; 예약 고유 키와 청소 생성 고유 키, 역할과 배정 기반 조회.
## 다음 구현
- 이메일 확인된 auth.uid 기반 create workspace RPC (한 트랜잭션), owner 생성 제한/쿼터.
- 초대: 암호학적 난수 토큰, 해시 보관, email 바인딩, 1회 사용, 만료·취소, 승인된 역할만 부여. owner 승계 별도 절차, 마지막 owner 삭제 금지.
- 권한 확인과 쓰기를 동일 트랜잭션에서 처리하는 RPC. 동시성 잠금, 작업 상태 전이 검증. 관리자 API는 서버 전용; 유저의 workspace_id/role 입력을 신뢰하지 않음.
- 별도 사진 버킷 private + workspace/task 경로 + 짧은 signed URL. 문서/게스트 데이터 최소 수집, 보존/삭제 정책.
- 예약/작업 동기화: 연결별 큐·outbox·idempotency, 비밀값 별도 저장. iCal URL 외부 fetch는 https/허용 도메인 또는 DNS/IP 검증, 사설/메타데이터 차단, 리다이렉트 재검증, 응답 크기 제한.
- 지급 장부는 별도 immutable double-entry ledger 및 승인/지급/실패/환불 대사 후 오픈. 이 SQL은 초안만 저장할 구조이며 송금/예치금이 아니다.
## 테스트 매트릭스 (staging)
서로 다른 A/B 워크스페이스에 owner/manager/cleaner/accountant + 비회원 생성; Auth JWT로 사용자별 select/insert/update/delete 및 foreign key 직접 요청, 역할 해지, 재초대, 스토리지 접근 검증. A 사용자가 B의 id를 알아도 접근 불가. cleaner는 offered/accepted 작업과 본인 정산 초안만; revoked면 작업 접근 즉시 차단. 모든 직접 쓰기 거부 확인. Postgres security advisor, SQL test, app E2E 실행 전 배포 금지.
