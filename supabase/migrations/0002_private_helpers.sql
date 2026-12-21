-- 권한 판별 함수를 API에 노출되지 않는 private 스키마로 이동 (Supabase 보안 점검 권고 반영)
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

alter function public.current_member_id() set schema private;
alter function public.is_member() set schema private;
alter function public.is_admin() set schema private;

create or replace function private.is_member()
returns boolean language sql stable security definer set search_path = ''
as $$ select private.current_member_id() is not null $$;

create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.members m where m.id = private.current_member_id() and m.role = 'admin')
$$;
