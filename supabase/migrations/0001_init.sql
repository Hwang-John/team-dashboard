-- =========================================================
-- 팀 업무 대시보드 초기 스키마 + 보안 정책(RLS)
-- 원칙: "팀원 목록(members)에 등록된 이메일로 로그인한 사람만" 데이터를 볼 수 있다.
--       구조 변경(팀원·섹션 관리)은 관리자(admin)만 가능하다.
-- =========================================================

-- ---------- 테이블 ----------
create table public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 50),
  email text unique check (email is null or (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  role text not null default 'member' check (role in ('admin', 'member')),
  color text not null default '#4f46e5' check (color ~ '^#[0-9a-fA-F]{6}$'),
  calendar_connected boolean not null default false,
  calendar_synced_at timestamptz,
  calendar_error text,
  created_at timestamptz not null default now()
);

create table public.board_columns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 30),
  color text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  column_id uuid not null references public.board_columns(id) on delete restrict,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  assignee_id uuid references public.members(id) on delete set null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  due_date date,
  position double precision not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_column_idx on public.tasks (column_id, position);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.members(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  description text not null default '' check (char_length(description) <= 5000),
  start_at timestamptz not null,
  end_at timestamptz not null,
  all_day boolean not null default false,
  category text not null default 'work' check (category in ('vacation', 'work', 'meeting', 'other')),
  source text not null default 'manual' check (source in ('manual', 'google')),
  external_id text,
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  check (end_at >= start_at),
  unique (member_id, source, external_id)
);
create index events_range_idx on public.events (start_at, end_at);

-- 구글 갱신 토큰(암호화 저장). 브라우저에서는 절대 접근 불가, 서버 함수(service role)만 사용.
create table public.google_credentials (
  member_id uuid primary key references public.members(id) on delete cascade,
  google_email text not null,
  refresh_token_enc text not null,
  updated_at timestamptz not null default now()
);

-- ---------- 권한 판별 함수 ----------
create or replace function public.current_member_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select m.id from public.members m
  where m.email is not null
    and m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1
$$;

create or replace function public.is_member()
returns boolean
language sql stable security definer set search_path = ''
as $$ select public.current_member_id() is not null $$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.id = public.current_member_id() and m.role = 'admin'
  )
$$;

revoke all on function public.current_member_id() from public, anon;
revoke all on function public.is_member() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.current_member_id() to authenticated;
grant execute on function public.is_member() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- ---------- 트리거 ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;

create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();
create trigger events_touch before update on public.events
  for each row execute function public.touch_updated_at();

-- 마지막 관리자는 삭제/강등할 수 없게 (잠금 사고 방지)
create or replace function public.protect_last_admin()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    if (select count(*) from public.members where role = 'admin' and id <> old.id) = 0 then
      raise exception '마지막 관리자는 삭제하거나 권한을 낮출 수 없습니다.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger members_protect_admin before update or delete on public.members
  for each row execute function public.protect_last_admin();

-- 클라이언트가 calendar_* 상태값을 조작하지 못하게 (서버 함수만 변경)
create or replace function public.guard_member_calendar_fields()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.calendar_connected = old.calendar_connected;
    new.calendar_synced_at = old.calendar_synced_at;
    new.calendar_error = old.calendar_error;
  end if;
  return new;
end $$;

create trigger members_guard_calendar before update on public.members
  for each row execute function public.guard_member_calendar_fields();

-- ---------- RLS ----------
alter table public.members enable row level security;
alter table public.board_columns enable row level security;
alter table public.tasks enable row level security;
alter table public.events enable row level security;
alter table public.google_credentials enable row level security;

-- 익명 사용자는 아무것도 못 하게 권한 자체를 회수
revoke all on all tables in schema public from anon;
-- 토큰 테이블은 로그인 사용자도 접근 불가 (정책도 없음)
revoke all on public.google_credentials from anon, authenticated;

-- members: 팀원은 조회, 관리자만 추가/수정/삭제
create policy members_select on public.members for select to authenticated using (public.is_member());
create policy members_insert on public.members for insert to authenticated with check (public.is_admin());
create policy members_update on public.members for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy members_delete on public.members for delete to authenticated using (public.is_admin());

-- board_columns: 팀원은 조회, 관리자만 섹션 구성 변경
create policy columns_select on public.board_columns for select to authenticated using (public.is_member());
create policy columns_insert on public.board_columns for insert to authenticated with check (public.is_admin());
create policy columns_update on public.board_columns for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy columns_delete on public.board_columns for delete to authenticated using (public.is_admin());

-- tasks: 팀원 누구나 업무 추가/수정/이동/삭제
create policy tasks_select on public.tasks for select to authenticated using (public.is_member());
create policy tasks_insert on public.tasks for insert to authenticated with check (public.is_member());
create policy tasks_update on public.tasks for update to authenticated using (public.is_member()) with check (public.is_member());
create policy tasks_delete on public.tasks for delete to authenticated using (public.is_member());

-- events: 조회는 팀원 누구나, 직접 입력한 일정만 수정 가능 (구글 동기화 일정은 읽기 전용)
create policy events_select on public.events for select to authenticated using (public.is_member());
create policy events_insert on public.events for insert to authenticated
  with check (public.is_member() and source = 'manual' and external_id is null);
create policy events_update on public.events for update to authenticated
  using (public.is_member() and source = 'manual')
  with check (public.is_member() and source = 'manual' and external_id is null);
create policy events_delete on public.events for delete to authenticated
  using (public.is_member() and source = 'manual');

-- ---------- 초대되지 않은 이메일은 가입 자체를 차단 (Auth Hook) ----------
-- Supabase 대시보드 > Authentication > Hooks > "Before User Created" 에 이 함수를 연결하세요.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(coalesce(event -> 'user' ->> 'email', ''));
begin
  if exists (select 1 from public.members where email = v_email) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', '초대되지 않은 계정입니다. 관리자에게 팀원 등록을 요청하세요.'));
end $$;

revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;

-- ---------- 실시간 반영 ----------
alter publication supabase_realtime add table public.members, public.board_columns, public.tasks, public.events;

-- ---------- 기본 섹션 ----------
insert into public.board_columns (name, color, position) values
  ('진행 전', '#64748b', 1000),
  ('진행 중', '#2563eb', 2000),
  ('논의 필요', '#d97706', 3000),
  ('완료', '#16a34a', 4000);
