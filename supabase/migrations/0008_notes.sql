-- =========================================================
-- 팀 공유사항 게시판 (메모)
-- - 팀원 누구나 작성·고정·삭제, 내용 수정은 작성자만
-- - 작성자 이름과 시각은 서버가 채운다 (화면에서 보낸 값은 무시)
-- - 고정하지 않은 메모는 기준 시각(작성/마지막 수정/고정 해제)부터 5일 뒤 자동 삭제
-- =========================================================

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  author_id uuid,
  author_name text not null default '',
  content text not null check (char_length(content) between 1 and 2000 and btrim(content) <> ''),
  pinned boolean not null default false,
  pinned_at timestamptz,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  -- 자동 삭제 기준 시각: 작성, 내용 수정, 고정 해제 때 새로 시작
  clock_at timestamptz not null default now(),
  -- 작성자가 팀에서 빠져도 메모는 남기고 이름만 보존
  constraint notes_author_fkey foreign key (team_id, author_id)
    references public.members (team_id, id) on delete set null (author_id)
);

create index notes_team_idx on public.notes (team_id, created_at desc);
create index notes_expire_idx on public.notes (clock_at) where not pinned;

alter table public.notes enable row level security;
create policy notes_select on public.notes for select to authenticated using (private.is_team_member(team_id));
create policy notes_insert on public.notes for insert to authenticated with check (private.is_team_member(team_id));
create policy notes_update on public.notes for update to authenticated using (private.is_team_member(team_id)) with check (private.is_team_member(team_id));
create policy notes_delete on public.notes for delete to authenticated using (private.is_team_member(team_id));

-- 화면에서 바꿀 수 있는 칸을 처음부터 제한
revoke all on public.notes from public, anon, authenticated;
grant select, delete on public.notes to authenticated;
grant insert (team_id, content, pinned) on public.notes to authenticated;
grant update (content, pinned) on public.notes to authenticated;

-- 작성: 작성자·시각을 서버가 기록
create function private.notes_before_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_name text;
begin
  select m.id, m.name into v_id, v_name
  from public.members m
  where m.team_id = new.team_id and m.email = private.current_email();
  if v_id is null then
    raise exception '이 팀의 팀원만 메모를 남길 수 있습니다.' using errcode = '42501';
  end if;
  new.author_id := v_id;
  new.author_name := v_name;
  new.content := btrim(new.content);
  new.pinned := coalesce(new.pinned, false);
  new.pinned_at := case when new.pinned then now() end;
  new.created_at := now();
  new.edited_at := null;
  new.clock_at := now();
  return new;
end $$;

-- 수정: 내용은 작성자만, 수정하거나 고정을 풀면 5일 다시 시작
create function private.notes_before_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.id := old.id;
  new.team_id := old.team_id;
  -- 작성자가 팀에서 빠질 때(FK가 비움)만 비울 수 있음
  new.author_id := case when new.author_id is null then null else old.author_id end;
  new.author_name := old.author_name;
  new.created_at := old.created_at;
  new.edited_at := old.edited_at;
  new.clock_at := old.clock_at;
  new.pinned_at := old.pinned_at;
  new.content := btrim(new.content);

  if new.content is distinct from old.content then
    if old.author_id is null or not exists (
      select 1 from public.members m
      where m.id = old.author_id and m.team_id = old.team_id and m.email = private.current_email()
    ) then
      raise exception '메모 내용은 작성자만 수정할 수 있습니다.' using errcode = '42501';
    end if;
    new.edited_at := now();
    new.clock_at := now();
  end if;

  if new.pinned and not old.pinned then
    new.pinned_at := now();
  elsif old.pinned and not new.pinned then
    new.pinned_at := null;
    new.clock_at := now();
  end if;
  return new;
end $$;

create trigger notes_before_insert before insert on public.notes for each row execute function private.notes_before_insert();
create trigger notes_before_update before update on public.notes for each row execute function private.notes_before_update();

-- 기한이 지난 고정 안 된 메모 삭제
create function private.purge_expired_notes()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  delete from public.notes where not pinned and clock_at < now() - interval '5 days';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 팀 완전 삭제에 메모도 포함
create or replace function private.purge_deleted_teams()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_ids uuid[];
begin
  select array_agg(id) into v_ids from public.teams where deleted_at < now() - interval '30 days';
  if v_ids is null then return 0; end if;
  delete from public.notes where team_id = any (v_ids);
  delete from public.events where team_id = any (v_ids);
  delete from public.tasks where team_id = any (v_ids);
  delete from public.board_columns where team_id = any (v_ids);
  delete from public.members where team_id = any (v_ids);
  delete from public.teams where id = any (v_ids);
  return cardinality(v_ids);
end $$;

revoke all on function private.notes_before_insert(), private.notes_before_update(),
  private.purge_expired_notes(), private.purge_deleted_teams() from public, anon, authenticated;

alter publication supabase_realtime add table public.notes;

-- 10분마다 기한 지난 메모 정리 (화면에서는 기한이 지나는 즉시 숨김)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-expired-notes', '*/10 * * * *', 'select private.purge_expired_notes()');
  end if;
end $$;
