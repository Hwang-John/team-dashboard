-- =========================================================
-- 업무 배정 알림
-- - 팀 관리자(팀장)가 다른 팀원을 담당자로 정하면(새 업무 또는 담당자 변경) 그 팀원에게 알림
-- - 알림은 서버 트리거만 만들 수 있고, 각자 자기 알림만 보고 읽음 처리·삭제할 수 있다
-- - 30일 지난 알림은 매일 정리
-- =========================================================

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  member_id uuid not null,
  kind text not null default 'task_assigned' check (kind in ('task_assigned')),
  task_id uuid references public.tasks(id) on delete cascade,
  actor_name text not null default '',
  title text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_member_fkey foreign key (team_id, member_id)
    references public.members (team_id, id) on delete cascade
);

create index notifications_member_idx on public.notifications (member_id, created_at desc);
create index notifications_created_idx on public.notifications (created_at);

-- 알림 받는 본인인지 (삭제된 팀이면 거짓)
create function private.is_notification_owner(p_team uuid, p_member uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m join public.teams t on t.id = m.team_id
    where m.id = p_member and m.team_id = p_team and t.deleted_at is null
      and m.email = private.current_email()
  )
$$;

alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (private.is_notification_owner(team_id, member_id));
create policy notifications_update on public.notifications for update to authenticated using (private.is_notification_owner(team_id, member_id)) with check (private.is_notification_owner(team_id, member_id));
create policy notifications_delete on public.notifications for delete to authenticated using (private.is_notification_owner(team_id, member_id));

-- 화면에서는 읽음 표시만 바꿀 수 있고, 직접 만들 수는 없음
revoke all on public.notifications from public, anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- 관리자가 다른 사람을 담당자로 정하면 알림 생성
create function private.notify_task_assigned()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_actor_id uuid; v_actor_name text; v_role text;
begin
  if new.assignee_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then return new; end if;

  select m.id, m.name, m.role into v_actor_id, v_actor_name, v_role
  from public.members m
  where m.team_id = new.team_id and m.email = private.current_email();

  if v_actor_id is null or v_role <> 'admin' or v_actor_id = new.assignee_id then return new; end if;

  insert into public.notifications (team_id, member_id, kind, task_id, actor_name, title)
  values (new.team_id, new.assignee_id, 'task_assigned', new.id, v_actor_name, left(new.title, 200));
  return new;
end $$;

create trigger tasks_notify_assigned after insert or update of assignee_id on public.tasks
  for each row execute function private.notify_task_assigned();

create function private.purge_old_notifications()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  delete from public.notifications where created_at < now() - interval '30 days';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 팀 완전 삭제에 알림도 포함
create or replace function private.purge_deleted_teams()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_ids uuid[];
begin
  select array_agg(id) into v_ids from public.teams where deleted_at < now() - interval '30 days';
  if v_ids is null then return 0; end if;
  delete from public.notifications where team_id = any (v_ids);
  delete from public.notes where team_id = any (v_ids);
  delete from public.events where team_id = any (v_ids);
  delete from public.tasks where team_id = any (v_ids);
  delete from public.board_columns where team_id = any (v_ids);
  delete from public.members where team_id = any (v_ids);
  delete from public.teams where id = any (v_ids);
  return cardinality(v_ids);
end $$;

revoke all on function private.notify_task_assigned(), private.purge_old_notifications(), private.purge_deleted_teams() from public, anon, authenticated;
revoke all on function private.is_notification_owner(uuid, uuid) from public, anon;
grant execute on function private.is_notification_owner(uuid, uuid) to authenticated;

alter publication supabase_realtime add table public.notifications;

-- 매일 03:40 (한국 시간) 30일 지난 알림 정리
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-old-notifications', '40 18 * * *', 'select private.purge_old_notifications()');
  end if;
end $$;
