-- goorm.io Workspace가 외부 앱 접근을 막아서, "goorm 캘린더를 로그인 gmail에 공유 → gmail 연결로 읽기" 방식으로 변경
-- members.calendar_email = 가져올 캘린더 ID (예: name@goorm.io)
-- google_credentials.google_email = 실제로 연결한 구글 계정 (보통 로그인 gmail)
alter table public.oauth_states add column if not exists calendar_id text;
