import type { BoardColumn, Task } from '../types'

/** '완료' 섹션에 들어간 뒤 이 기간이 지나면 보드에서 빠지고 아카이브 탭에 표시된다 */
export const ARCHIVE_DAYS = 3

export const isDoneColumn = (c: Pick<BoardColumn, 'name'>) => /완료|done/i.test(c.name)

export function doneColumnIds(columns: BoardColumn[]): Set<string> {
  return new Set(columns.filter(isDoneColumn).map((c) => c.id))
}

export function isArchived(task: Task, doneIds: Set<string>, now = Date.now()): boolean {
  if (!doneIds.has(task.column_id) || !task.completed_at) return false
  return now - new Date(task.completed_at).getTime() >= ARCHIVE_DAYS * 86400_000
}
