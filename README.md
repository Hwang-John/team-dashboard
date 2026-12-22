# 팀 업무 대시보드

5명 안팎의 팀을 위한 업무 분장 대시보드입니다. (Trello식 칸반 + 팀 통합 캘린더)

- **업무 보드**: 섹션(진행 전/진행 중/논의 필요/완료…)을 직접 추가·이름변경·색상·순서 변경. 업무 카드를 끌어서 이동. 담당자·우선순위·마감일·설명. 담당자별 필터와 검색.
- **캘린더**: 휴가·업무·회의 일정 직접 등록. 팀원 각자의 **구글 캘린더가 자동으로 합쳐져** 표시(30분마다 + "지금 동기화" 버튼). 업무 마감일도 함께 표시.
- **팀원·현황**: 팀원 추가/권한/색상 관리. 사람별 진행 중 업무량, 섹션별 개수, 마감 지난 업무, 오늘 휴가 여부를 한눈에.
- 여러 명이 동시에 써도 **실시간 반영**.
- **여러 팀**이 같은 주소를 함께 사용. 각 팀은 자기 팀 데이터만 볼 수 있고, 여러 팀에 속한 사람은 팀 이름을 눌러 전환.

## 구조

| 구성 | 사용 기술 | 비용 |
|---|---|---|
| 화면 | React + Vite → GitHub Pages | 무료 |
| 로그인·DB·실시간 | Supabase (Google 로그인, Postgres) | 무료 플랜 |
| 캘린더 동기화 | Supabase Edge Function + Google Calendar API(읽기 전용) | 무료 |

## 계정 구조

- **대시보드 로그인**: 각자 쓰는 구글 계정(개인 gmail 가능). 관리자가 `팀원·현황`에 등록한 이메일만 로그인 가능.
- **캘린더 연동**: goorm.io Workspace가 외부 앱을 차단하므로, 각자 goorm 캘린더를 **로그인 gmail에 '모든 일정 세부정보 보기'로 공유** → 대시보드 `캘린더`에서 회사 이메일 입력 후 `goorm 캘린더 연결`(gmail 계정 선택). 서버는 그 gmail 권한으로 공유된 goorm 캘린더를 읽음. 가져올 캘린더는 **@goorm.io만** 허용(서버 검사), 공유 해제 시 즉시 끊김.

## 팀 구조

| 역할 | 할 수 있는 일 |
|---|---|
| 서비스 운영자 (`private.service_owners`) | 새 팀 만들기, 팀장 지정, 팀 이름 변경, 팀 삭제·복구. 소속되지 않은 팀은 이름과 인원수만 보임 |
| 팀 관리자(팀장) | 자기 팀의 팀원·섹션 관리 |
| 팀원 | 자기 팀의 업무·일정 편집 |

팀 삭제: 팀 관리에서 **삭제** → 팀 이름 입력. 즉시 접근·동기화가 막히고 30일 동안 복구 가능, 이후 매일 새벽 모든 데이터 완전 삭제(`private.purge_deleted_teams`, pg_cron). 내가 속한 팀은 삭제 불가.

새 팀: 왼쪽 위 **팀 이름 → 팀 관리 · 새 팀** (휴대폰은 오른쪽 위 내 계정 버튼) → 팀 이름, 팀장 이름·구글 이메일 입력 → 팀장에게 주소 전달.

## 보안 설계

1. **초대된 사람만 접속**: 등록된 이메일만 데이터 접근 가능(DB 행 단위 보안정책 RLS). Auth Hook으로 미등록 이메일은 가입 자체 차단.
2. **팀 간 분리**: 모든 데이터에 `team_id`가 있고 RLS가 소속 팀만 허용. 다른 팀의 섹션·팀원 연결과 팀 간 데이터 이동도 DB가 차단. (단, Supabase 프로젝트 관리자는 DB에서 모든 데이터를 볼 수 있음)
3. **권한 분리**: 팀원·섹션 구성 변경은 관리자만. 업무·일정은 팀원 모두. 마지막 관리자는 삭제/강등 불가.
4. **구글 토큰 보호**: 캘린더 연결은 서버(Edge Function)가 직접 구글과 주고받아 **토큰이 브라우저를 거치지 않음**. AES-256-GCM 암호화 저장, 암호화 키는 DB Vault에서 생성·보관. 권한은 `calendar.readonly`(읽기 전용).
5. **연결 위조 방지**: 1회용 state + "대시보드에 로그인한 본인"의 확인을 거쳐야 연결 확정. 남이 보낸 링크로 다른 사람 캘린더가 붙지 않음.
6. **개인정보 최소화**: 구글 '비공개' 일정은 "바쁨"으로만 저장. 거절한 일정은 가져오지 않음.
7. **브라우저 보안정책(CSP)**, 검색엔진 노출 차단, 서버 함수 CORS는 배포 주소만 허용, 정기 동기화는 Vault의 비밀키로만 호출 가능.

> `VITE_SUPABASE_ANON_KEY`는 공개용 키입니다. 데이터 보호는 RLS가 담당합니다. **service_role 키는 절대 프론트/깃허브에 넣지 마세요.**

---

## 현재 배포 정보
- 대시보드: https://hwang-john.github.io/team-dashboard/
- Supabase 프로젝트: `team-dashboard` (ref `bjctlidlbtzzpwstofjy`, 서울)
- 30분마다 자동 동기화(pg_cron) 설정 완료

## 남은 설정 (최초 1회)

### Google Cloud (개인 계정, 조직 없음)
1. 새 프로젝트 → **Google Calendar API** 사용 설정
2. OAuth 동의 화면: 사용자 유형 **외부** → 범위 `calendar.readonly` 추가 → **앱 게시(프로덕션)**
   - "테스트" 상태로 두면 캘린더 연결이 7일마다 끊깁니다. 미검수 앱 경고는 팀원이 처음 연결할 때 분홍 상자의 '…(안전하지 않음) 앱으로 이동' 링크로 넘어가면 됩니다(100명까지).
3. OAuth 클라이언트 ID(웹) → 승인된 리디렉션 URI 2개:
   - `https://bjctlidlbtzzpwstofjy.supabase.co/auth/v1/callback` (로그인)
   - `https://bjctlidlbtzzpwstofjy.supabase.co/functions/v1/google-oauth-callback` (캘린더)

### Supabase 대시보드
1. Authentication → Sign In / Providers: **Google 켜기**(위 Client ID/Secret), Email 가입 끄기
2. Authentication → URL Configuration: Site URL / Redirect URL = `https://hwang-john.github.io/team-dashboard/`
3. Authentication → Hooks → **Before User Created** → `public.hook_before_user_created`
4. Edge Functions → Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`

## 로컬 개발
```bash
npm install
npm run dev     # .env 없으면 '데모 모드'(브라우저에만 저장)로 실행
```
`.env.example`을 `.env`로 복사해 값을 넣으면 실제 Supabase에 연결됩니다.

## 사용 팁
- 팀원 추가: **팀원·현황 → + 팀원 추가** (구글 이메일 입력 → 그 사람이 로그인 가능해짐)
- 캘린더 연동: 각 팀원이 ① goorm 캘린더를 로그인 gmail에 공유 ② 대시보드 **캘린더 → 회사 이메일 입력 → goorm 캘린더 연결** 1회 (경고 화면에서 '…(안전하지 않음) 앱으로 이동')
- ‘완료’가 이름에 들어간 섹션은 완료로 취급(업무량·마감 알림에서 제외)
