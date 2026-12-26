-- =========================================================
-- 메모 댓글 · 이모지 반응
-- - 팀원은 같은 팀 메모에 댓글을 달고 이모지를 남길 수 있다
-- - 작성자·팀·시각은 서버가 기록 (화면에서 보낸 값은 무시)
-- - 댓글 삭제: 작성자 본인 또는 관리자 / 이모지 해제: 본인만
-- - 메모가 지워지면(자동 삭제 포함) 댓글과 이모지도 함께 지워진다
-- =========================================================

create table public.note_comments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  note_id uuid not null references public.notes(id) on delete cascade,
  author_id uuid,
  author_name text not null default '',
  content text not null check (char_length(content) between 1 and 500 and btrim(content) <> ''),
  created_at timestamptz not null default now(),
  constraint note_comments_author_fkey foreign key (team_id, author_id)
    references public.members (team_id, id) on delete set null (author_id)
);
create index note_comments_note_idx on public.note_comments (note_id, created_at);
create index note_comments_team_idx on public.note_comments (team_id);
create index note_comments_author_idx on public.note_comments (team_id, author_id);

create table public.note_reactions (
  note_id uuid not null references public.notes(id) on delete cascade,
  member_id uuid not null,
  emoji text not null check (char_length(emoji) between 1 and 16 and emoji !~ '[[:alpha:][:space:]]'),
  team_id uuid not null references public.teams(id),
  created_at timestamptz not null default now(),
  primary key (note_id, member_id, emoji),
  constraint note_reactions_member_fkey foreign key (team_id, member_id)
    references public.members (team_id, id) on delete cascade
);
create index note_reactions_team_idx on public.note_reactions (team_id);
create index note_reactions_member_idx on public.note_reactions (team_id, member_id);

alter table public.note_comments enable row level security;
alter table public.note_reactions enable row level security;

create policy note_comments_select on public.note_comments for select to authenticated using (private.is_team_member(team_id));
create policy note_comments_insert on public.note_comments for insert to authenticated with check (private.is_team_member(team_id));
create policy note_comments_delete on public.note_comments for delete to authenticated
  using (private.is_team_admin(team_id) or private.is_me(team_id, author_id));

create policy note_reactions_select on public.note_reactions for select to authenticated using (private.is_team_member(team_id));
create policy note_reactions_insert on public.note_reactions for insert to authenticated with check (private.is_team_member(team_id));
create policy note_reactions_delete on public.note_reactions for delete to authenticated using (private.is_me(team_id, member_id));

revoke all on public.note_comments, public.note_reactions from public, anon, authenticated;
grant select, delete on public.note_comments to authenticated;
grant insert (team_id, note_id, content) on public.note_comments to authenticated;
grant select, delete on public.note_reactions to authenticated;
grant insert (team_id, note_id, emoji) on public.note_reactions to authenticated;

-- 댓글: 팀은 메모에서, 작성자는 로그인한 본인으로 서버가 채운다
create function private.note_comments_before_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_team uuid; v_id uuid; v_name text;
begin
  select n.team_id into v_team from public.notes n where n.id = new.note_id;
  if v_team is null then raise exception '메모를 찾을 수 없습니다.'; end if;
  select m.id, m.name into v_id, v_name from public.members m
  where m.team_id = v_team and m.email = private.current_email();
  if v_id is null then
    raise exception '이 팀의 팀원만 댓글을 남길 수 있습니다.' using errcode = '42501';
  end if;
  new.team_id := v_team;
  new.author_id := v_id;
  new.author_name := v_name;
  new.content := btrim(new.content);
  new.created_at := now();
  return new;
end $$;
create trigger note_comments_before_insert before insert on public.note_comments
  for each row execute function private.note_comments_before_insert();

-- 이모지: 팀은 메모에서, 반응한 사람은 로그인한 본인으로. 한 사람이 한 메모에 남길 수 있는 이모지는 12개까지
create function private.note_reactions_before_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_team uuid; v_id uuid;
begin
  select n.team_id into v_team from public.notes n where n.id = new.note_id;
  if v_team is null then raise exception '메모를 찾을 수 없습니다.'; end if;
  select m.id into v_id from public.members m
  where m.team_id = v_team and m.email = private.current_email();
  if v_id is null then
    raise exception '이 팀의 팀원만 이모지를 남길 수 있습니다.' using errcode = '42501';
  end if;
  if (select count(*) from public.note_reactions r where r.note_id = new.note_id and r.member_id = v_id) >= 12 then
    raise exception '한 메모에는 이모지를 12개까지 남길 수 있어요.';
  end if;
  new.team_id := v_team;
  new.member_id := v_id;
  new.created_at := now();
  return new;
end $$;
create trigger note_reactions_before_insert before insert on public.note_reactions
  for each row execute function private.note_reactions_before_insert();

alter publication supabase_realtime add table public.note_comments, public.note_reactions;
