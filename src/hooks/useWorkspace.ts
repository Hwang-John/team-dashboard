import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Snapshot } from '../lib/api'
import type { BoardColumn, CalEvent, Member, Note, Task } from '../types'

const EMPTY: Snapshot = { members: [], columns: [], tasks: [], events: [], notes: [], noteComments: [], noteReactions: [], notifications: [] }

/** 한 팀의 데이터. 팀을 바꿀 때는 컴포넌트를 새로 만들어(key) 이전 팀 데이터가 섞이지 않게 한다 */
export function useWorkspace(teamId: string) {
  const [data, setData] = useState<Snapshot>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const errTimer = useRef<number | undefined>(undefined)

  const showError = useCallback((msg: string) => {
    setError(msg)
    window.clearTimeout(errTimer.current)
    errTimer.current = window.setTimeout(() => setError(null), 5000)
  }, [])

  const seq = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++seq.current
    try {
      const next = await api.loadAll(teamId)
      if (mine === seq.current) setData(next) // 늦게 도착한 옛 응답이 최신 화면을 덮어쓰지 않게
    } catch (e) {
      showError(e instanceof Error ? e.message : '데이터를 불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [teamId, showError])

  useEffect(() => {
    reload()
    return api.subscribe(teamId, reload)
  }, [teamId, reload])

  /** 서버 호출을 감싸서 실패 시 메시지를 보여주고 원래 상태로 되돌린다 */
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn()
        return true
      } catch (e) {
        showError(e instanceof Error ? e.message : '요청에 실패했습니다.')
        return false
      } finally {
        await reload()
      }
    },
    [reload, showError],
  )

  const moveTask = useCallback(
    (id: string, column_id: string, position: number) => {
      // 낙관적 업데이트: 화면 먼저 바꾸고 서버에 저장
      setData((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, column_id, position } : t)).sort((a, b) => a.position - b.position) }))
      return run(() => api.update<Task>('tasks', id, { column_id, position }))
    },
    [run],
  )

  const moveColumn = useCallback(
    (id: string, position: number) => {
      setData((d) => ({ ...d, columns: d.columns.map((c) => (c.id === id ? { ...c, position } : c)).sort((a, b) => a.position - b.position) }))
      return run(() => api.update<BoardColumn>('board_columns', id, { position }))
    },
    [run],
  )

  return {
    ...data,
    teamId,
    loading,
    error,
    showError,
    reload,
    run,
    moveTask,
    moveColumn,
    saveTask: (t: Partial<Task>, id?: string) => run(() => (id ? api.update<Task>('tasks', id, t) : api.insert<Task>(teamId, 'tasks', t))),
    deleteTask: (id: string) => run(() => api.remove('tasks', id)),
    saveColumn: (c: Partial<BoardColumn>, id?: string) => run(() => (id ? api.update<BoardColumn>('board_columns', id, c) : api.insert<BoardColumn>(teamId, 'board_columns', c))),
    deleteColumn: (id: string) => run(() => api.remove('board_columns', id)),
    saveMember: (m: Partial<Member>, id?: string) => run(() => (id ? api.update<Member>('members', id, m) : api.insert<Member>(teamId, 'members', m))),
    deleteMember: (id: string) => run(() => api.remove('members', id)),
    saveEvent: (e: Partial<CalEvent>, id?: string) => run(() => (id ? api.update<CalEvent>('events', id, e) : api.insert<CalEvent>(teamId, 'events', e))),
    deleteEvent: (id: string) => run(() => api.remove('events', id)),
    addNote: (content: string) => run(() => api.insert<Note>(teamId, 'notes', { content })),
    editNote: (id: string, content: string) => run(() => api.update<Note>('notes', id, { content })),
    pinNote: (id: string, pinned: boolean) => run(() => api.update<Note>('notes', id, { pinned })),
    deleteNote: (id: string) => run(() => api.remove('notes', id)),
    addComment: (noteId: string, content: string) => run(() => api.insert(teamId, 'note_comments', { note_id: noteId, content })),
    deleteComment: (id: string) => run(() => api.remove('note_comments', id)),
    /** 이모지 남기기/해제. 화면에 먼저 반영하고 서버에 저장 (실패하면 run이 원래대로 되돌린다) */
    toggleReaction: (noteId: string, memberId: string, emoji: string, on: boolean) => {
      setData((d) => ({
        ...d,
        noteReactions: on
          ? [...d.noteReactions, { note_id: noteId, member_id: memberId, emoji }]
          : d.noteReactions.filter((r) => !(r.note_id === noteId && r.member_id === memberId && r.emoji === emoji)),
      }))
      return run(() => api.setReaction(teamId, noteId, memberId, emoji, on))
    },
    markNotificationsRead: (ids: string[]) => run(() => api.markNotificationsRead(ids)),
    deleteNotification: (id: string) => run(() => api.remove('notifications', id)),
  }
}

export type Workspace = ReturnType<typeof useWorkspace>
