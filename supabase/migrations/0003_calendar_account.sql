-- 로그인 계정과 캘린더 계정 분리
-- - members.email          : 대시보드 로그인용 구글 계정 (개인 gmail 가능)
-- - members.calendar_email : 캘린더를 가져오는 계정 (예: @goorm.io). 서버만 기록.

alter table public.members add column if not exists calendar_email text;

create or replace function public.guard_member_calendar_fields()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.calendar_connected = old.calendar_connected;
    new.calendar_synced_at = old.calendar_synced_at;
    new.calendar_error = old.calendar_error;
    new.calendar_email = old.calendar_email;
  end if;
  return new;
end $$;

-- 구글 연결 요청 1회용 상태값 (위조·재사용 방지). 서버만 사용.
create table if not exists public.oauth_states (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
alter table public.oauth_states enable row level security;
revoke all on public.oauth_states from anon, authenticated;

-- 서버 비밀값(토큰 암호화 키, 크론 키)은 DB Vault에서 생성·보관. 어디에도 평문 노출 안 됨.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'token_enc_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'base64'), 'token_enc_key');
  end if;
  if not exists (select 1 from vault.secrets where name = 'calendar_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'calendar_cron_secret');
  end if;
end $$;

-- 서버 함수(service_role)만 호출 가능
create or replace function public.get_server_secrets()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_object_agg(name, decrypted_secret)
  from vault.decrypted_secrets
  where name in ('token_enc_key', 'calendar_cron_secret')
$$;
revoke all on function public.get_server_secrets() from public, anon, authenticated;
grant execute on function public.get_server_secrets() to service_role;

-- 동의 완료 후 '대시보드에 로그인한 본인'이 확인해야 최종 연결 (링크 유도 공격 방지)
alter table public.oauth_states
  add column if not exists google_email text,
  add column if not exists refresh_token_enc text,
  add column if not exists completed boolean not null default false;
