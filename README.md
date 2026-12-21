# 팀 업무 대시보드

5명 안팎의 팀을 위한 업무 분장 대시보드입니다. (Trello식 칸반 + 팀 통합 캘린더)

- **업무 보드**: 섹션(진행 전/진행 중/논의 필요/완료…)을 직접 추가·이름변경·색상·순서 변경. 업무 카드를 끌어서 이동. 담당자·우선순위·마감일·설명. 담당자별 필터와 검색.
- **캘린더**: 휴가·업무·회의 일정 직접 등록. 팀원 각자의 **구글 캘린더가 자동으로 합쳐져** 표시(30분마다 + "지금 동기화" 버튼). 업무 마감일도 함께 표시.
- **팀원·현황**: 팀원 추가/권한/색상 관리. 사람별 진행 중 업무량, 섹션별 개수, 마감 지난 업무, 오늘 휴가 여부를 한눈에.
- 여러 명이 동시에 써도 **실시간 반영**.

## 구조

| 구성 | 사용 기술 | 비용 |
|---|---|---|
| 화면 | React + Vite → GitHub Pages | 무료 |
| 로그인·DB·실시간 | Supabase (Google 로그인, Postgres) | 무료 플랜 |
| 캘린더 동기화 | Supabase Edge Function + Google Calendar API(읽기 전용) | 무료 |

## 보안 설계

1. **초대된 사람만 접속**: 구글 로그인만 허용하고, `팀원` 목록에 등록된 이메일만 데이터 접근 가능(DB 행 단위 보안정책 RLS). Auth Hook으로 미등록 이메일은 가입 자체를 차단.
2. **권한 분리**: 팀원·섹션 구성 변경은 관리자만. 업무·일정은 팀원 모두. 마지막 관리자는 삭제/강등 불가.
3. **구글 토큰 보호**: 캘린더 접근 토큰은 서버에서 **본인 계정인지 검증 후 AES-256-GCM 암호화**해 저장. 브라우저로는 절대 다시 나가지 않음. 권한은 `calendar.readonly`(읽기 전용).
4. **개인정보 최소화**: 구글의 '비공개' 일정은 제목·내용 없이 "바쁨"으로만 저장. 거절한 일정은 가져오지 않음.
5. **브라우저 보안정책(CSP)**: 배포 화면은 자기 Supabase 외 다른 곳으로 통신 불가. 검색엔진 노출 차단.
6. 동기화 서버 함수는 팀원 로그인 토큰 또는 크론 비밀키로만 호출 가능. CORS는 배포 주소만 허용.

> 브라우저에 들어가는 `VITE_SUPABASE_ANON_KEY`는 공개용 키입니다. 데이터 보호는 RLS가 담당하므로 노출돼도 안전합니다. **service_role 키는 절대 프론트/깃허브에 넣지 마세요.**

---

## 설정 순서 (최초 1회)

### 1. Supabase
1. 새 프로젝트 생성 (리전: Seoul `ap-northeast-2`)
2. SQL Editor에서 `supabase/migrations/0001_init.sql` 실행
3. 첫 관리자 등록:
   ```sql
   insert into public.members (name, email, role) values ('내 이름', 'me@goorm.io', 'admin');
   ```
4. Authentication → Hooks → **Before User Created** → Postgres 함수 `public.hook_before_user_created` 연결
5. Authentication → Sign In / Providers: Email 끄기, **Google 켜기** (2번에서 만든 Client ID/Secret 입력)
6. Authentication → URL Configuration: Site URL과 Redirect URL에 배포 주소(`https://<깃허브아이디>.github.io/<레포이름>/`) 추가

### 2. Google Cloud (OAuth)
1. [console.cloud.google.com](https://console.cloud.google.com) → 새 프로젝트
2. API 및 서비스 → 라이브러리 → **Google Calendar API** 사용 설정
3. OAuth 동의 화면 → 사용자 유형 **내부(Internal)** (회사 Google Workspace 계정만 사용 가능, 검수 불필요) → 범위에 `calendar.readonly` 추가
4. 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션)
   - 승인된 리디렉션 URI: `https://<PROJECT_REF>.supabase.co/auth/v1/callback`

### 3. 서버 함수 배포
```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase secrets set GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... \
  TOKEN_ENC_KEY=$(openssl rand -base64 32) CRON_SECRET=$(openssl rand -hex 32) \
  ALLOWED_ORIGINS=https://<깃허브아이디>.github.io
npx supabase functions deploy google-connect calendar-sync
```
그다음 `supabase/setup/cron.sql`의 값을 채워 SQL Editor에서 실행(30분 자동 동기화).

### 4. GitHub Pages
1. 레포 Settings → Pages → Source: **GitHub Actions**
2. Settings → Secrets and variables → Actions → **Variables**에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` 추가
3. main 브랜치에 push 하면 자동 배포

## 로컬 개발
```bash
npm install
npm run dev     # .env 없으면 '데모 모드'(브라우저에만 저장)로 실행
```
`.env.example`을 `.env`로 복사해 값을 넣으면 실제 Supabase에 연결됩니다.

## 사용 팁
- 팀원 추가: **팀원·현황 → + 팀원 추가** (구글 이메일 입력 → 그 사람이 로그인 가능해짐)
- 구글 캘린더 연동: 각 팀원이 로그인 후 **캘린더 → 구글 캘린더 연결** 1회
- ‘완료’가 이름에 들어간 섹션은 완료로 취급(업무량·마감 알림에서 제외)
