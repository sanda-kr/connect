# Connect 숙소 운영 도구 보관 기록

기록일: 2026-12-07 (Asia/Seoul)

사용자가 사용하지 않는 숙소용 Connect를 보관하기로 결정했다. 이 저장소는 플랫폼별 iCal 예약 통합, 체크아웃 기준 청소 일정, 직원 배정·완료 보고를 관리하는 내부 도구다. 공동구매 사업 산다 커넥트와는 별도 서비스다. 결정과 플랫폼 조치는 [SANDA Ops · OPS-23](https://github.com/sanda-kr/sanda-ops/blob/main/docs/tasks/OPS-23-connect-archive-correction.md)에 기록한다.

## 대상과 확인 기준

| 항목 | 값 |
|---|---|
| 저장소 / 기본 브랜치 | `sanda-kr/connect` / `main` |
| 보관 직전 소스 | `709b1772e7ca12ba916f254831776fa8a4b879d3` |
| Vercel 팀 | `sanda-krs-projects` / `team_15bQI17snwmUdXiHHAP8gLAZ` |
| Vercel 프로젝트 | `connect` / `prj_XWLR80xOZTBj3uDqzY6fO5lrlLDq` |
| 유지한 production 배포 | `dpl_8dpfph4v1jD9h1GHzXw55UVP6M1E` |
| 운영 URL | <https://connect-fawn-five.vercel.app/> |

README의 숙소·청소 설명, [`src/app/api/ical/[propertyId]/route.ts`](../src/app/api/ical/[propertyId]/route.ts)의 예약 캘린더 출력, [`src/app/api/cron/sync/route.ts`](../src/app/api/cron/sync/route.ts)의 동기화·배정 처리를 대조해 대상을 확인했다.

## 적용한 보관 상태

- **Vercel production 일시 중지 확인:** 운영 URL의 익명 요청이 HTTP `503`, `x-vercel-error: DEPLOYMENT_PAUSED`와 같은 오류 본문을 반환했다. 운영 접속이 중지된 상태다.
- **Cron 정의 소스 반영 완료:** `vercel.json`의 `crons` 정의를 제거한 커밋 `3116442abe526127f67d33e0f8ada17b8164d06d`가 `main`에 반영됐다.
- **Cron 플랫폼 반영 미확인:** 위 커밋의 자동 production 배포 `dpl_EjiQJcG5a3ofPxU3FHCjWFsSffXy`는 `BLOCKED` 상태다. 조회된 배포 이벤트는 `[]`여서 차단의 상세 원인을 확인하지 못했다. 새 배포가 적용되지 않아 플랫폼의 Cron 등록 제거도 확인되지 않았다. 프로젝트는 pause를 유지하며 기존 production은 `503 DEPLOYMENT_PAUSED`를 반환한다. 프로젝트의 `crons.enabled` 플래그는 변경하지 않았다. 공식 절차상 소스의 Cron 정의 제거는 재배포 후 적용된다. [Vercel Cron 관리 문서](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#cron-jobs-maintenance)
- **소스와 데이터 보존:** 앱 함수, 환경 변수, Supabase 데이터베이스·스토리지와 기존 배포를 삭제하거나 초기화하지 않았다. 변경은 README, 이 보관 기록, `vercel.json`의 Cron 등록 제거에 한정한다. 원래 Cron 정의는 Git 이력과 아래 복원 예제에 보존한다.
- **GitHub 저장소 상태:** 확인 시 `archived=false`였다. Vercel 운영 중지와 GitHub 저장소의 읽기 전용 Archive 플래그는 별개이며, 이 기록은 GitHub Archive 처리를 완료했다는 뜻이 아니다.

플랫폼별 사용량이나 요금이 모두 중단됐다는 의미는 아니다. 이 작업에서는 운영 배포의 중지 응답을 확인했으며, 별도 데이터 서비스의 상태·요금이나 데이터 복구 가능성을 검증하지 않았다.

## 보관 전 자동 동기화 설정과 복원 예제

보관 전 [`vercel.json`](../vercel.json)은 `/api/cron/sync`를 `0 19 * * *`로 호출하도록 정의했다. Vercel Cron 기준 시간대는 UTC이므로 매일 19시 UTC, 한국시간 다음 날 04시 예약이다. 실제 실행 시각은 이용 중인 플랜과 로그로 확인한다. [Vercel Cron 시간대 문서](https://vercel.com/docs/schedules/cron-jobs)

자동 동기화를 재개할 때만 다음 `crons` 항목을 당시의 `vercel.json`에 병합하고 배포한다. 이후 다른 설정이 추가됐을 수 있으므로 파일 전체를 이 예제로 덮어쓰지 않는다.

```json
{
  "crons": [
    {
      "path": "/api/cron/sync",
      "schedule": "0 19 * * *"
    }
  ]
}
```

이 경로는 `CRON_SECRET`의 Bearer 인증을 검사한 뒤 `syncAllFeeds` → `expireOverdueOffers` → `startPendingAssignments`를 실행한다. 다시 실행하면 예약·청소 배정 데이터를 처리하므로, 재개 시 현재 예약과 직원 상태를 먼저 확인한다. 비밀값은 이 문서에 기록하지 않는다.

## 운영 재개 절차

1. OPS-23에 재개 결정과 담당자를 기록하고, 위 팀·프로젝트·저장소를 대조한다. 보관 이후 변경된 커밋을 확인하며 `main`을 보관 직전 SHA로 되돌리지 않는다.
2. 기존 Supabase 프로젝트와 데이터, 로그인 권한, 필요한 production 환경 변수의 연결 상태를 확인한다. 기존 서비스를 재개하는 과정에서 초기 설치용 스키마를 다시 실행하거나 데이터베이스를 새로 만들지 않는다.
3. 프로젝트 pause를 유지한 채 현재 운영 배포, Cron 목록과 활성 상태를 OPS-23과 대조한다. 기존 production에는 보관 전 Cron 설정이 남아 있을 수 있다. 소스에서 정의를 제거했더라도 기존 배포를 단순히 Resume하면 자동 동기화가 다시 실행될 수 있으므로, 소스 커밋만으로 플랫폼 반영을 판단하지 않는다.
4. 기존 Cron이 등록돼 있고 실행을 원하지 않으면 먼저 플랫폼에서 Cron을 비활성화하고 그 상태를 확인한다. Cron 정의를 제거한 정정 배포가 성공하고 운영 반영·등록 제거를 확인한 뒤 **Settings → General → Resume Project**로 재개한다. 현재 플랫폼 상태상 정정 배포 전에 서비스 재개가 필요한 경우에는 Cron 비활성화를 먼저 확인한 상태에서 재개·정정 배포 순서를 결정하고, 배포 후 등록 제거를 확인한다. `BLOCKED`의 원인을 pause로 단정하거나, Resume만으로 정정 배포가 적용됐다고 간주하지 않는다. [Vercel 재개 절차](https://vercel.com/docs/projects/managing-projects#resuming-a-project)
5. 운영 URL의 `DEPLOYMENT_PAUSED` 응답이 해제됐는지 확인한다. 기존 계정으로 로그인·역할별 접근·예약 달력·청소 기록을 확인한 뒤, 필요한 동기화를 실행하고 예약·배정 결과를 확인한다.
6. 자동 동기화가 필요하면 위 `crons` 정의를 복원해 production으로 배포한다. **Observability → Schedules → Cron Jobs**에서 `/api/cron/sync`의 등록·활성 상태와 다음 실행 로그를 확인한다. 별도로 Disable Cron Jobs가 설정돼 있으면 명시적으로 해제한다. 그 설정은 배포 승격·롤백에도 유지되므로, 서비스 재개만으로 Cron도 재개됐다고 간주하지 않는다. [Vercel Cron 관리 문서](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)
7. 재개한 배포·확인 시각·Cron 상태를 이 문서와 OPS-23에 기록한다. 공개 홍보나 검색 노출이 필요해진 경우에는 내부 숙소 관리 도구의 공개 범위를 별도로 정한다.

## 변경과 검증 범위

보관 조치는 README, 이 문서, `vercel.json`에 한정하며, 이번 결과 정정은 이 문서만 변경한다. 앱 기능 실행, 동기화 요청, DB 마이그레이션, 데이터 수정은 수행하지 않았다. 로컬에서는 패키지 설치와 빌드 없이 문서 링크·JSON 파싱·Cron 복원 예제·diff를 검증했다. 원격 소스 반영과 기존 production의 중지 응답은 확인했으나, 자동 배포가 `BLOCKED`여서 Cron 등록 제거는 확인하지 못했다. 확인한 결과와 미확인 범위는 OPS-23에도 기록한다.
