import { useMemo, useState } from 'react'
import type { Member } from '../types'
import type { Workspace } from '../hooks/useWorkspace'
import { ARCHIVE_DAYS, doneColumnIds, isArchived, isDoneColumn } from '../lib/archive'
import { Avatar } from './ui'

const fmt = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`
}

export function Archive({ ws }: { ws: Workspace; me: Member }) {
  const [query, setQuery] = useState('')
  const memberMap = useMemo(() => new Map(ws.members.map((m) => [m.id, m])), [ws.members])
  const restoreTo = ws.columns.find((c) => !isDoneColumn(c))

  const list = useMemo(() => {
    const doneIds = doneColumnIds(ws.columns)
    const q = query.trim().toLowerCase()
    return ws.tasks
      .filter((t) => isArchived(t, doneIds))
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
      .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  }, [ws.tasks, ws.columns, query])

  const restore = (id: string) => {
    if (!restoreTo) return ws.showError('되돌릴 섹션이 없어요. 업무 보드에 섹션을 먼저 만들어 주세요.')
    const last = ws.tasks.filter((t) => t.column_id === restoreTo.id).reduce((m, t) => Math.max(m, t.position), 0)
    ws.moveTask(id, restoreTo.id, last + 1000)
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>아카이브</h2>
          <p className="muted">‘완료’ 섹션에 옮긴 지 {ARCHIVE_DAYS}일이 지난 업무가 자동으로 여기에 보관돼요.</p>
        </div>
        <span className="spacer" />
        <input className="search" placeholder="아카이브 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>업무</th>
              <th>담당자</th>
              <th>완료일</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => {
              const m = t.assignee_id ? memberMap.get(t.assignee_id) : undefined
              return (
                <tr key={t.id}>
                  <td className="archive-title">
                    <b>{t.title}</b>
                    {t.description && <div className="muted small">{t.description.slice(0, 120)}</div>}
                  </td>
                  <td>
                    <span className="archive-who"><Avatar member={m} size={22} /> {m?.name ?? '담당자 없음'}</span>
                  </td>
                  <td>{t.completed_at ? fmt(t.completed_at) : '-'}</td>
                  <td className="num">
                    <button className="btn small" onClick={() => restore(t.id)} title={restoreTo ? `‘${restoreTo.name}’ 섹션으로 옮겨요` : undefined}>
                      보드로 되돌리기
                    </button>
                  </td>
                </tr>
              )
            })}
            {!list.length && (
              <tr className="muted-row">
                <td colSpan={4}>{query ? '검색 결과가 없어요.' : '아직 보관된 업무가 없어요.'}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
