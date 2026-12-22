-- 팀 삭제: 서비스 운영자만. 삭제 즉시 그 팀은 접근·동기화 중단, 30일 동안 복구 가능, 이후 매일 새벽 완전 삭제.
alter table public.teams add column deleted_at timestamptz;

-- 삭제된 팀에는 아무도 소속된 것으로 보지 않는다 (RLS·Realtime이 모두 이 함수를 씀)
create or replace function private.is_team_member(p_team uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m join public.teams t on t.id = m.team_id
    where m.team_id = p_team and m.email = private.current_email() and t.deleted_at is null)
$$;

create or replace function private.is_team_admin(p_team uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m join public.teams t on t.id = m.team_id
    where m.team_id = p_team and m.email = private.current_email() and m.role = 'admin' and t.deleted_at is null)
$$;

-- 삭제된 팀에만 등록된 사람은 새로 가입할 수 없다
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(coalesce(event -> 'user' ->> 'email', ''));
begin
  if exists (
    select 1 from public.members m join public.teams t on t.id = m.team_id
    where m.email = v_email and t.deleted_at is null) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', '초대되지 않은 계정입니다. 관리자에게 팀원 등록을 요청하세요.'));
end $$;

-- 완전 삭제할 때는 마지막 관리자 보호를 적용하지 않는다
create or replace function public.protect_last_admin()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin')
     and not exists (select 1 from public.teams t where t.id = old.team_id and t.deleted_at is not null) then
    if (select count(*) from public.members where team_id = old.team_id and role = 'admin' and id <> old.id) = 0 then
      raise exception '마지막 관리자는 삭제하거나 권한을 낮출 수 없습니다.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- 팀 목록: 운영자에게는 삭제된 팀(복구 대기)도 보인다
create or replace function private.my_context()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'owner', private.is_service_owner(),
    'teams', coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name,
      'member', private.is_team_member(t.id),
      'member_count', (select count(*) from public.members m where m.team_id = t.id),
      'deleted_at', t.deleted_at
    ) order by t.created_at, t.id), '[]'::jsonb))
  from public.teams t
  where private.is_team_member(t.id) or private.is_service_owner()
$$;

create function private.delete_team(p_team uuid, p_confirm text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if not private.is_service_owner() then
    raise exception '팀 삭제는 서비스 운영자만 할 수 있습니다.' using errcode = '42501';
  end if;
  select name into v_name from public.teams where id = p_team and deleted_at is null for update;
  if not found then
    raise exception '이미 삭제되었거나 없는 팀입니다.';
  end if;
  if exists (select 1 from public.members where team_id = p_team and email = private.current_email()) then
    raise exception '내가 속한 팀은 삭제할 수 없습니다.';
  end if;
  if btrim(coalesce(p_confirm, '')) <> v_name then
    raise exception '팀 이름이 일치하지 않습니다.';
  end if;
  update public.teams set deleted_at = now() where id = p_team;
end $$;

create function private.restore_team(p_team uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_service_owner() then
    raise exception '팀 복구는 서비스 운영자만 할 수 있습니다.' using errcode = '42501';
  end if;
  update public.teams set deleted_at = null where id = p_team and deleted_at is not null;
  if not found then
    raise exception '복구할 수 있는 팀이 없습니다. 이미 완전히 삭제되었을 수 있어요.';
  end if;
end $$;

-- 삭제 후 30일이 지난 팀의 모든 데이터 완전 삭제 (구글 연결 정보는 팀원 삭제 시 함께 지워짐)
create function private.purge_deleted_teams()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_ids uuid[];
begin
  select array_agg(id) into v_ids from public.teams where deleted_at < now() - interval '30 days';
  if v_ids is null then return 0; end if;
  delete from public.events where team_id = any (v_ids);
  delete from public.tasks where team_id = any (v_ids);
  delete from public.board_columns where team_id = any (v_ids);
  delete from public.members where team_id = any (v_ids);
  delete from public.teams where id = any (v_ids);
  return cardinality(v_ids);
end $$;

create function public.delete_team(p_team uuid, p_confirm text)
returns void language sql set search_path = ''
as $$ select private.delete_team(p_team, p_confirm) $$;

create function public.restore_team(p_team uuid)
returns void language sql set search_path = ''
as $$ select private.restore_team(p_team) $$;

revoke all on function private.delete_team(uuid, text), private.restore_team(uuid), private.purge_deleted_teams() from public, anon, authenticated;
grant execute on function private.delete_team(uuid, text), private.restore_team(uuid) to authenticated;
revoke all on function public.delete_team(uuid, text), public.restore_team(uuid) from public, anon;
grant execute on function public.delete_team(uuid, text), public.restore_team(uuid) to authenticated;

-- 매일 03:20 (한국 시간) 완전 삭제
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-deleted-teams', '20 18 * * *', 'select private.purge_deleted_teams()');
  end if;
end $$;
