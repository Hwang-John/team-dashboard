-- 업무가 '완료' 섹션(이름에 완료/done 포함)에 들어간 시각을 서버가 기록한다.
-- 완료 후 3일이 지난 업무는 화면에서 보드 대신 '아카이브' 탭에 표시된다.
alter table public.tasks add column if not exists completed_at timestamptz;

-- 기존 완료 업무 (트리거 생성 전에 채움): 마지막 수정 시각을 완료 시각으로 간주
update public.tasks t set completed_at = t.updated_at
from public.board_columns c
where c.id = t.column_id and c.name ~* '(완료|done)' and t.completed_at is null;

create or replace function private.set_task_completed_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_done boolean;
  old_done boolean := false;
begin
  select c.name ~* '(완료|done)' into new_done from public.board_columns c where c.id = new.column_id;
  if tg_op = 'UPDATE' then
    if new.column_id = old.column_id then
      new.completed_at := old.completed_at;  -- 클라이언트가 임의로 바꾸지 못하게 고정
      return new;
    end if;
    select c.name ~* '(완료|done)' into old_done from public.board_columns c where c.id = old.column_id;
  end if;
  if coalesce(new_done, false) then
    new.completed_at := case when coalesce(old_done, false) then old.completed_at else now() end;
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_completed_at on public.tasks;
create trigger tasks_completed_at
  before insert or update on public.tasks
  for each row execute function private.set_task_completed_at();

