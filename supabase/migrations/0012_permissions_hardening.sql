-- =========================================================
-- 권한 강화
-- - 업무: 팀원은 '본인이 담당자인 업무'만 만들고·수정하고·옮기고·지울 수 있다. 담당자 배정(남에게 주기, 미배정 만들기)은 관리자만.
-- - 일정: 팀원은 본인 일정만, 관리자는 모두
-- - 메모: 삭제는 작성자 또는 관리자
-- - 작성자(created_by)는 서버가 기록 (화면에서 보낸 값은 무시)
-- - 불필요한 테이블 권한(TRUNCATE/TRIGGER/REFERENCES) 회수, 외래키 인덱스 추가, 오래된 백업 스키마 삭제
-- =========================================================

-- 내(로그인한 사람)가 그 팀의 해당 팀원 본인인가?
create function private.is_me(p_team uuid, p_member uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_member is not null and exists (
    select 1 from public.members m
    where m.id = p_member and m.team_id = p_team and m.email = private.current_email())
$$;
grant execute on function private.is_me(uuid, uuid) to authenticated;

-- ---------- 업무 ----------
drop policy tasks_insert on public.tasks;
drop policy tasks_update on public.tasks;
drop policy tasks_delete on public.tasks;
create policy tasks_insert on public.tasks for insert to authenticated
  with check (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, assignee_id)));
create policy tasks_update on public.tasks for update to authenticated
  using (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, assignee_id)))
  with check (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, assignee_id)));
create policy tasks_delete on public.tasks for delete to authenticated
  using (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, assignee_id)));

-- ---------- 일정 (직접 만든 일정만; 구글 일정은 서버만) ----------
drop policy events_insert on public.events;
drop policy events_update on public.events;
drop policy events_delete on public.events;
create policy events_insert on public.events for insert to authenticated
  with check (source = 'manual' and external_id is null
    and (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, member_id))));
create policy events_update on public.events for update to authenticated
  using (source = 'manual' and (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, member_id))))
  with check (source = 'manual' and external_id is null
    and (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, member_id))));
create policy events_delete on public.events for delete to authenticated
  using (source = 'manual' and (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, member_id))));

-- ---------- 메모 삭제: 작성자 또는 관리자 ----------
drop policy notes_delete on public.notes;
create policy notes_delete on public.notes for delete to authenticated
  using (private.is_team_admin(team_id) or (private.is_team_member(team_id) and private.is_me(team_id, author_id)));

-- ---------- 작성자 기록은 서버가 ----------
create function private.stamp_created_by()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if private.current_email() <> '' then
    new.created_by := (select m.id from public.members m where m.team_id = new.team_id and m.email = private.current_email());
  end if;
  return new;
end $$;
create trigger tasks_stamp_created_by before insert on public.tasks for each row execute function private.stamp_created_by();
create trigger events_stamp_created_by before insert on public.events for each row execute function private.stamp_created_by();

-- ---------- 불필요한 권한 회수 ----------
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;

-- ---------- 외래키 인덱스 ----------
create index if not exists member_contacts_team_idx on public.member_contacts (team_id);
create index if not exists notes_author_idx on public.notes (team_id, author_id);
create index if not exists notifications_member_idx on public.notifications (team_id, member_id);
create index if not exists notifications_task_idx on public.notifications (task_id);
create index if not exists oauth_states_member_idx on public.oauth_states (member_id);
create index if not exists tasks_team_column_idx on public.tasks (team_id, column_id);

-- ---------- 오래된 백업 스키마 삭제 (개인정보 사본 제거) ----------
drop schema if exists backup_20261222 cascade;
drop schema if exists backup_20261222_final cascade;
