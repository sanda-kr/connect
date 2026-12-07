# Connect — 민박 운영 매니저

> **보관 상태 — 2026-12-07 (한국시간)**
>
> 사용하지 않는 숙소 예약·청소 관리용 Connect의 Vercel 운영 배포를 일시 중지했습니다.
> 소스와 기존 데이터는 보존하며, 재개 절차는 [보관 기록](docs/ARCHIVE.md)을 따릅니다.
> 이 결정의 대상은 이 저장소의 숙소용 내부 도구입니다. 공동구매 사업 산다 커넥트는 별도 서비스입니다.
> 결정과 운영 확인: [SANDA Ops · OPS-23](https://github.com/sanda-kr/sanda-ops/blob/main/docs/tasks/OPS-23-connect-archive-correction.md).

외국인 관광 도시민박업(에어비앤비 · 부킹닷컴 · Trip.com · 33m2 · 리브애니웨어) 운영용 내부 툴.

- **통합 달력**: 각 플랫폼의 iCal 주소만 등록하면 예약을 한 달력에서 확인 (플랫폼별 색상)
- **청소 관리**: 체크아웃 날짜마다 청소 일정 자동 생성 → 직원이 폰으로 확인하고 완료 보고 + 사진 업로드
- **역할 구분**: 첫 가입자 = 사장님(owner), 이후 가입자 = 직원(staff). 숙소/iCal 관리는 사장님만 가능

> 메시지(문의) 통합은 2단계 예정. 플랫폼 메시징 API는 공식 채널매니저 파트너에게만 공개되어 있어, 이메일 파싱 + 딥링크 방식으로 추후 추가.

## 처음 세팅 (1회)

아래는 초기 설치 참고 자료입니다. 보관한 기존 서비스를 재개할 때는 [보관 기록](docs/ARCHIVE.md)의 절차를 먼저 확인하세요.

1. **Supabase 프로젝트 생성** — [supabase.com](https://supabase.com) 가입 후 New Project (리전: Northeast Asia (Seoul) 권장)
2. **스키마 실행** — Supabase 대시보드 > SQL Editor에 `supabase/schema.sql` 전체를 붙여넣고 Run
3. **이메일 인증 끄기 (권장)** — Authentication > Sign In / Providers > Email > "Confirm email" 끄기 (내부용 툴이라 바로 로그인되는 게 편함)
4. **환경 변수** — `.env.example`을 `.env.local`로 복사하고 Project Settings > API의 URL과 anon key 입력
5. 실행:

```bash
npm install
npm run dev
```

6. http://localhost:3000 접속 → **가장 먼저 사장님이 가입** (첫 가입자가 owner가 됨) → 직원에게는 가입 페이지 주소만 공유

## 사용 순서

1. 하단 탭 **숙소** → 숙소 추가 → 플랫폼별 iCal 주소 등록
2. **지금 동기화** 버튼 → 예약이 달력에 들어오고 체크아웃마다 청소 일정 자동 생성
3. 직원은 **홈/청소** 탭에서 오늘 할 청소 확인 → 완료 후 사진 올려서 보고
4. 사장님은 **청소 > 완료** 탭에서 사진 보고 확인

## 플랫폼별 iCal 주소 얻는 곳

| 플랫폼 | 위치 |
|---|---|
| 에어비앤비 | 호스트 모드 > 달력 > 가용성(설정) > 캘린더 연동 > **캘린더 내보내기** |
| 부킹닷컴 | Extranet > Rates & Availability > **Sync calendars** > Export calendar |
| Trip.com | 파트너 센터 > 객실/재고 관리의 캘린더 동기화(iCal Export) 메뉴 |
| 33m2 | 호스트 페이지의 캘린더 연동 메뉴 (없으면 고객센터에 iCal 지원 문의) |
| 리브애니웨어 | 호스트 페이지의 캘린더 연동 메뉴 (없으면 고객센터에 iCal 지원 문의) |

플랫폼 메뉴 위치는 개편으로 바뀔 수 있습니다. "iCal", "캘린더 내보내기", "Calendar sync" 키워드로 찾으면 됩니다.

## 알아둘 것

- **동기화**: 운영 중에는 홈/숙소 화면의 🔄 버튼으로 수동 실행할 수 있습니다. 보관을 위해 `vercel.json`의 자동 동기화 Cron 정의를 제거했습니다. 운영 배포 반영 상태와 기존 스케줄(`0 19 * * *`)의 복원 방법은 [보관 기록](docs/ARCHIVE.md)을 확인하세요.
- iCal에는 게스트 이름/연락처가 들어있지 않은 경우가 대부분이라(에어비앤비는 "Reserved"로만 표시) 예약 존재와 날짜만 동기화됩니다.
- "Not available", "CLOSED" 등 플랫폼이 막아둔 날짜 이벤트는 예약이 아니므로 제외됩니다.
- 피드에서 사라진 **미래** 예약은 취소로 간주해 삭제됩니다 (지난 예약과 완료된 청소 기록은 보존).

## 배포

Vercel에 올리는 게 가장 간단합니다: GitHub에 푸시 → Vercel에서 Import → 환경 변수 2개 등록 → 배포된 주소를 직원 폰 홈 화면에 추가해서 사용.
