-- 30분마다 모든 팀원의 구글 캘린더를 자동 동기화 (이미 적용됨)
-- 비밀키는 0003 마이그레이션이 Vault에 생성한 calendar_cron_secret 사용
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'calendar-sync-every-30min',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := 'https://bjctlidlbtzzpwstofjy.supabase.co/functions/v1/calendar-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'calendar_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
