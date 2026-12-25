-- 프로필(사진·연락처)과 팀 로고
-- - members.avatar_url: 프로필 사진 (팀원 모두에게 보임)
-- - member_contacts: 전화번호·주소·연락용 메일 → 본인과 그 팀 관리자만 읽을 수 있음
-- - teams.logo_url: 사이드바 로고 (그 팀 관리자만 변경)
-- - 사진/로고 파일은 Storage(avatars, team-logos) 버킷에 저장

alter table public.members add column avatar_url text check (avatar_url is null or (char_length(avatar_url) <= 500 and avatar_url ~ '^https://'));
alter table public.teams add column logo_url text check (logo_url is null or (char_length(logo_url) <= 500 and logo_url ~ '^https://'));

-- ---------- 연락처 (본인 + 팀 관리자만 조회, 수정은 함수로만) ----------
create table public.member_contacts (
  member_id uuid primary key references public.members(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  phone text not null default '' check (char_length(phone) <= 30),
  address text not null default '' check (char_length(address) <= 200),
  contact_email text not null default '' check (char_length(contact_email) <= 120),
  updated_at timestamptz not null default now()
);
alter table public.member_contacts enable row level security;
revoke all on public.member_contacts from anon, authenticated;
grant select on public.member_contacts to authenticated;
create policy member_contacts_select on public.member_contacts for select to authenticated
  using (
    private.is_team_admin(team_id)
    or exists (select 1 from public.members m where m.id = member_id and m.email = private.current_email())
  );

-- 본인 프로필 수정: 이름·사진·연락처만 바꿀 수 있고 권한(role)·이메일·색은 건드릴 수 없다
create function public.update_my_profile(p_team uuid, p_name text, p_avatar_url text, p_phone text, p_address text, p_contact_email text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  select id into v_id from public.members where team_id = p_team and email = private.current_email();
  if v_id is null then
    raise exception '이 팀의 팀원이 아닙니다.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 50 then
    raise exception '이름은 1~50자로 입력해 주세요.';
  end if;
  if p_avatar_url is not null and p_avatar_url !~ '^https://' then
    raise exception '사진 주소가 올바르지 않습니다.';
  end if;
  update public.members set name = btrim(p_name), avatar_url = p_avatar_url where id = v_id;
  insert into public.member_contacts (member_id, team_id, phone, address, contact_email)
    values (v_id, p_team, btrim(coalesce(p_phone, '')), btrim(coalesce(p_address, '')), btrim(coalesce(p_contact_email, '')))
  on conflict (member_id) do update
    set phone = excluded.phone, address = excluded.address, contact_email = excluded.contact_email, updated_at = now();
end $$;

-- 팀 로고: 그 팀의 관리자만
create function public.set_team_logo(p_team uuid, p_url text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_team_admin(p_team) then
    raise exception '팀 로고는 팀 관리자만 바꿀 수 있습니다.' using errcode = '42501';
  end if;
  if p_url is not null and p_url !~ '^https://' then
    raise exception '로고 주소가 올바르지 않습니다.';
  end if;
  update public.teams set logo_url = p_url where id = p_team;
end $$;

revoke all on function public.update_my_profile(uuid, text, text, text, text, text), public.set_team_logo(uuid, text) from public, anon;
grant execute on function public.update_my_profile(uuid, text, text, text, text, text), public.set_team_logo(uuid, text) to authenticated;

-- 팀 목록에 로고 주소 포함
create or replace function private.my_context()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'owner', private.is_service_owner(),
    'teams', coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'logo_url', t.logo_url,
      'member', private.is_team_member(t.id),
      'member_count', (select count(*) from public.members m where m.team_id = t.id),
      'deleted_at', t.deleted_at
    ) order by t.created_at, t.id), '[]'::jsonb))
  from public.teams t
  where private.is_team_member(t.id) or private.is_service_owner()
$$;

-- ---------- 이미지 저장소 ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true, 1048576, array['image/webp', 'image/png', 'image/jpeg']),
  ('team-logos', 'team-logos', true, 1048576, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

-- avatars/<팀id>/<내 팀원id>/<파일>  → 본인 폴더에만 올리고 지울 수 있음
create function private.can_write_avatar(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$' then
    exists (select 1 from public.members m
            where m.team_id = split_part(p_name, '/', 1)::uuid
              and m.id = split_part(p_name, '/', 2)::uuid
              and m.email = private.current_email())
  else false end
$$;

-- team-logos/<팀id>/<파일>  → 그 팀 관리자만
create function private.can_write_logo(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f-]{36}/[^/]+$' then private.is_team_admin(split_part(p_name, '/', 1)::uuid) else false end
$$;
grant execute on function private.can_write_avatar(text), private.can_write_logo(text) to authenticated;

create policy avatars_insert on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and private.can_write_avatar(name));
create policy avatars_delete on storage.objects for delete to authenticated using (bucket_id = 'avatars' and private.can_write_avatar(name));
create policy logos_insert on storage.objects for insert to authenticated with check (bucket_id = 'team-logos' and private.can_write_logo(name));
create policy logos_delete on storage.objects for delete to authenticated using (bucket_id = 'team-logos' and private.can_write_logo(name));
