-- 여러 팀이 한 사이트를 함께 쓰되, 각 팀은 자기 팀 데이터만 볼 수 있게 분리한다.
-- - 새 팀 생성·이름 변경: 서비스 운영자(private.service_owners)만
-- - 팀원·섹션 관리: 그 팀의 관리자만
-- - 운영자라도 소속되지 않은 팀의 업무·일정은 화면/API로 볼 수 없다 (팀 이름과 인원수만)

-- ---------- 팀 ----------
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);
alter table public.teams enable row level security;
revoke all on public.teams from anon, authenticated;
grant select on public.teams to authenticated;
grant update (name) on public.teams to authenticated;

create table private.service_owners (
  email text primary key check (email = lower(email))
);
revoke all on private.service_owners from public, anon, authenticated;
-- 이 시점의 관리자를 서비스 운영자로 지정
insert into private.service_owners (email)
select email from public.members where role = 'admin' and email is not null;

-- ---------- 기존 데이터를 첫 팀으로 이동 ----------
insert into public.teams (name) values ('우리 팀');

alter table public.members add column team_id uuid references public.teams(id);
alter table public.board_columns add column team_id uuid references public.teams(id);
alter table public.tasks add column team_id uuid references public.teams(id);
alter table public.events add column team_id uuid references public.teams(id);

-- 데이터 이동이 '최근 수정'으로 기록되지 않도록 수정시각 트리거를 잠시 끈다
alter table public.tasks disable trigger tasks_touch;
alter table public.events disable trigger events_touch;
update public.members set team_id = (select id from public.teams);
update public.board_columns set team_id = (select id from public.teams);
update public.tasks set team_id = (select id from public.teams);
update public.events set team_id = (select id from public.teams);
alter table public.tasks enable trigger tasks_touch;
alter table public.events enable trigger events_touch;

alter table public.members alter column team_id set not null;
alter table public.board_columns alter column team_id set not null;
alter table public.tasks alter column team_id set not null;
alter table public.events alter column team_id set not null;

-- 한 사람이 여러 팀에 속할 수 있게: 이메일은 팀 안에서만 유일
alter table public.members drop constraint members_email_key;
alter table public.members add constraint members_team_email_key unique (team_id, email);
create index members_email_idx on public.members (email);

-- 다른 팀의 섹션·팀원을 가리킬 수 없도록 (팀, 대상)을 함께 묶는 외래키
alter table public.members add constraint members_team_id_id_key unique (team_id, id);
alter table public.board_columns add constraint board_columns_team_id_id_key unique (team_id, id);

alter table public.tasks drop constraint tasks_column_id_fkey;
alter table public.tasks add constraint tasks_column_id_fkey
  foreign key (team_id, column_id) references public.board_columns (team_id, id) on delete restrict;
alter table public.tasks drop constraint tasks_assignee_id_fkey;
alter table public.tasks add constraint tasks_assignee_id_fkey
  foreign key (team_id, assignee_id) references public.members (team_id, id) on delete set null (assignee_id);
alter table public.events drop constraint events_member_id_fkey;
alter table public.events add constraint events_member_id_fkey
  foreign key (team_id, member_id) references public.members (team_id, id) on delete cascade;

create index tasks_team_idx on public.tasks (team_id, position);
create index tasks_assignee_idx on public.tasks (team_id, assignee_id);
create index events_team_idx on public.events (team_id, start_at);
create index events_member_idx on public.events (team_id, member_id);

-- ---------- 권한 판별 함수 ----------
create function private.current_email()
returns text language sql stable set search_path = ''
as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create function private.is_team_member(p_team uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members m where m.team_id = p_team and m.email = private.current_email()) $$;

create function private.is_team_admin(p_team uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members m where m.team_id = p_team and m.email = private.current_email() and m.role = 'admin') $$;

create function private.is_service_owner()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.service_owners o where o.email = private.current_email()) $$;

-- ---------- RLS: 전부 팀 기준으로 교체 ----------
drop policy members_select on public.members;
drop policy members_insert on public.members;
drop policy members_update on public.members;
drop policy members_delete on public.members;
drop policy columns_select on public.board_columns;
drop policy columns_insert on public.board_columns;
drop policy columns_update on public.board_columns;
drop policy columns_delete on public.board_columns;
drop policy tasks_select on public.tasks;
drop policy tasks_insert on public.tasks;
drop policy tasks_update on public.tasks;
drop policy tasks_delete on public.tasks;
drop policy events_select on public.events;
drop policy events_insert on public.events;
drop policy events_update on public.events;
drop policy events_delete on public.events;
drop function private.is_admin();
drop function private.is_member();
drop function private.current_member_id();

create policy teams_select on public.teams for select to authenticated
  using (private.is_team_member(id) or private.is_service_owner());
create policy teams_update on public.teams for update to authenticated
  using (private.is_service_owner()) with check (private.is_service_owner());

create policy members_select on public.members for select to authenticated using (private.is_team_member(team_id));
create policy members_insert on public.members for insert to authenticated with check (private.is_team_admin(team_id));
create policy members_update on public.members for update to authenticated using (private.is_team_admin(team_id)) with check (private.is_team_admin(team_id));
create policy members_delete on public.members for delete to authenticated using (private.is_team_admin(team_id));

create policy columns_select on public.board_columns for select to authenticated using (private.is_team_member(team_id));
create policy columns_insert on public.board_columns for insert to authenticated with check (private.is_team_admin(team_id));
create policy columns_update on public.board_columns for update to authenticated using (private.is_team_admin(team_id)) with check (private.is_team_admin(team_id));
create policy columns_delete on public.board_columns for delete to authenticated using (private.is_team_admin(team_id));

create policy tasks_select on public.tasks for select to authenticated using (private.is_team_member(team_id));
create policy tasks_insert on public.tasks for insert to authenticated with check (private.is_team_member(team_id));
create policy tasks_update on public.tasks for update to authenticated using (private.is_team_member(team_id)) with check (private.is_team_member(team_id));
create policy tasks_delete on public.tasks for delete to authenticated using (private.is_team_member(team_id));

create policy events_select on public.events for select to authenticated using (private.is_team_member(team_id));
create policy events_insert on public.events for insert to authenticated
  with check (private.is_team_member(team_id) and source = 'manual' and external_id is null);
create policy events_update on public.events for update to authenticated
  using (private.is_team_member(team_id) and source = 'manual')
  with check (private.is_team_member(team_id) and source = 'manual' and external_id is null);
create policy events_delete on public.events for delete to authenticated
  using (private.is_team_member(team_id) and source = 'manual');

-- ---------- team_id 자동 채움 / 변경 금지 ----------
-- 값이 비어 오면 섹션·팀원의 팀, 또는 본인이 속한 유일한 팀으로 채운다. (최종 허용 여부는 RLS가 판단)
create function private.fill_team_id()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.team_id is null and tg_table_name = 'tasks' then
    select c.team_id into new.team_id from public.board_columns c where c.id = new.column_id;
  elsif new.team_id is null and tg_table_name = 'events' then
    select m.team_id into new.team_id from public.members m where m.id = new.member_id;
  end if;
  if new.team_id is null then
    select (array_agg(m.team_id))[1] into new.team_id
    from public.members m where m.email = private.current_email()
    having count(*) = 1;
  end if;
  return new;
end $$;

-- 여러 팀에 속한 사람도 데이터를 다른 팀으로 옮길 수 없다
create function private.lock_team_id()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.team_id is distinct from old.team_id then
    raise exception '다른 팀으로 옮길 수 없습니다.';
  end if;
  return new;
end $$;

create trigger members_fill_team before insert on public.members for each row execute function private.fill_team_id();
create trigger columns_fill_team before insert on public.board_columns for each row execute function private.fill_team_id();
create trigger tasks_fill_team before insert on public.tasks for each row execute function private.fill_team_id();
create trigger events_fill_team before insert on public.events for each row execute function private.fill_team_id();
create trigger members_lock_team before update on public.members for each row execute function private.lock_team_id();
create trigger columns_lock_team before update on public.board_columns for each row execute function private.lock_team_id();
create trigger tasks_lock_team before update on public.tasks for each row execute function private.lock_team_id();
create trigger events_lock_team before update on public.events for each row execute function private.lock_team_id();

-- 마지막 관리자 보호를 팀별로
create or replace function public.protect_last_admin()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    if (select count(*) from public.members where team_id = old.team_id and role = 'admin' and id <> old.id) = 0 then
      raise exception '마지막 관리자는 삭제하거나 권한을 낮출 수 없습니다.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------- 화면에서 쓰는 함수 ----------
create function private.my_context()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'owner', private.is_service_owner(),
    'teams', coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name,
      'member', private.is_team_member(t.id),
      'member_count', (select count(*) from public.members m where m.team_id = t.id)
    ) order by t.created_at, t.id), '[]'::jsonb))
  from public.teams t
  where private.is_team_member(t.id) or private.is_service_owner()
$$;

create function private.create_team(p_name text, p_leader_name text, p_leader_email text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_team uuid;
begin
  if not private.is_service_owner() then
    raise exception '새 팀은 서비스 운영자만 만들 수 있습니다.' using errcode = '42501';
  end if;
  insert into public.teams (name) values (btrim(p_name)) returning id into v_team;
  insert into public.members (team_id, name, email, role)
    values (v_team, btrim(p_leader_name), lower(btrim(p_leader_email)), 'admin');
  insert into public.board_columns (team_id, name, color, position) values
    (v_team, '진행 전', '#64748b', 1000),
    (v_team, '진행 중', '#2563eb', 2000),
    (v_team, '논의 필요', '#d97706', 3000),
    (v_team, '완료', '#16a34a', 4000);
  return v_team;
end $$;

-- 팀장 이메일이 없으면 아무도 들어갈 수 없는 팀이 되므로 막는다
create function public.create_team(p_name text, p_leader_name text, p_leader_email text)
returns uuid language plpgsql set search_path = ''
as $$
begin
  if coalesce(btrim(p_leader_email), '') = '' then
    raise exception '팀장 이메일을 입력해 주세요.';
  end if;
  return private.create_team(p_name, p_leader_name, p_leader_email);
end $$;

create function public.my_context()
returns jsonb language sql stable set search_path = ''
as $$ select private.my_context() $$;

revoke all on all functions in schema private from public, anon;
grant execute on function private.current_email(), private.is_team_member(uuid), private.is_team_admin(uuid),
  private.is_service_owner(), private.my_context(), private.create_team(text, text, text) to authenticated;
revoke all on function public.create_team(text, text, text), public.my_context() from public, anon;
grant execute on function public.create_team(text, text, text), public.my_context() to authenticated;
