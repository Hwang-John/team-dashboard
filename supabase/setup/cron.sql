-- 30분마다 모든 팀원의 구글 캘린더를 자동 동기화
-- 실행 전: <PROJECT_REF> 와 <CRON_SECRET> 을 실제 값으로 바꾸세요. (CRON_SECRET은 서버 함수 비밀값과 동일)
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<CRON_SECRET>', 'calendar_cron_secret');

select cron.schedule(
  'calendar-sync-every-30min',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/calendar-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'calendar_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
