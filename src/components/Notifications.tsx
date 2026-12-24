import { useCallback, useEffect, useRef, useState } from 'react'
import type { Workspace } from '../hooks/useWorkspace'
import type { AppNotification, Task } from '../types'
import { TaskModal } from './TaskModal'
import { IconBell, IconClose, IconMonitor } from './icons'

const TOAST_MS = 6000
type Toast = { n: AppNotification; leaving: boolean }

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window

function ago(iso: string) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return '방금'
  if (min < 60) return `${min}분 전`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}시간 전`
  const d = new Date(iso)
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

/** 화면 위 🔔: 나에게 배정된 업무 알림. 대시보드를 열어 둔 동안 새 알림은 PC 알림으로도 띄움 */
export function NotificationBell({ ws }: { ws: Workspace }) {
  const [open, setOpen] = useState(false)
  const [task, setTask] = useState<Task | null>(null)
  const [permission, setPermission] = useState(() => (canNotify() ? Notification.permission : 'denied'))
  const ref = useRef<HTMLDivElement>(null)
  const seen = useRef<Set<string> | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const timers = useRef(new Map<string, number>())

  /** 카드 닫기: 잠깐 사라지는 효과 뒤 목록에서 뺌 */
  const dismiss = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    setToasts((ts) => ts.map((t) => (t.n.id === id ? { ...t, leaving: true } : t)))
    window.setTimeout(() => setToasts((ts) => ts.filter((t) => t.n.id !== id)), 250)
  }, [])
  const startTimer = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id))
    timers.current.set(id, window.setTimeout(() => dismiss(id), TOAST_MS))
  }, [dismiss])
  const pauseTimer = (id: string) => {
    window.clearTimeout(timers.current.get(id))
    timers.current.delete(id)
  }
  useEffect(() => {
    const map = timers.current
    return () => map.forEach((t) => window.clearTimeout(t))
  }, [])
  const list = ws.notifications
  const unread = list.filter((n) => !n.read_at)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  // 새로 들어온 알림만 PC 알림으로 (처음 불러온 것은 띄우지 않음)
  useEffect(() => {
    const ids = new Set(list.map((n) => n.id))
    if (seen.current) {
      const fresh = list.filter((n) => !n.read_at && !seen.current!.has(n.id))
      if (fresh.length) {
        // 창 오른쪽 아래 카드 (최대 3개, 새 것이 아래)
        setToasts((ts) => [...ts.filter((t) => !fresh.some((f) => f.id === t.n.id)), ...fresh.slice(0, 3).reverse().map((n) => ({ n, leaving: false }))].slice(-3))
        fresh.slice(0, 3).forEach((n) => startTimer(n.id))
      }
      if (fresh.length && canNotify() && Notification.permission === 'granted' && document.hidden) {
        for (const n of fresh.slice(0, 3)) {
          const pop = new Notification('새 업무가 배정됐어요', { body: `${n.actor_name}님 · ${n.title}`, tag: n.id })
          pop.onclick = () => window.focus()
        }
      }
    }
    seen.current = ids
  }, [list, startTimer])

  const askPermission = async () => {
    if (!canNotify()) return
    setPermission(await Notification.requestPermission())
  }

  const openToast = (n: AppNotification) => {
    dismiss(n.id)
    openItem(n)
  }

  const openItem = (n: AppNotification) => {
    if (!n.read_at) ws.markNotificationsRead([n.id])
    const t = n.task_id ? ws.tasks.find((x) => x.id === n.task_id) : undefined
    if (t) {
      setTask(t)
      setOpen(false)
    }
  }

  return (
    <div className="bell" ref={ref}>
      <button className="square-btn bell-btn" onClick={() => setOpen((v) => !v)} aria-label={`알림${unread.length ? ` ${unread.length}개 안 읽음` : ''}`} aria-expanded={open} title="알림">
        <IconBell size={20} />
        {unread.length > 0 && <span className="bell-badge">{unread.length > 9 ? '9+' : unread.length}</span>}
      </button>
      {open && (
        <div className="bell-pop" role="dialog" aria-label="알림">
          <div className="bell-head">
            <b>알림</b>
            <span className="spacer" />
            {unread.length > 0 && <button className="link-btn" onClick={() => ws.markNotificationsRead(unread.map((n) => n.id))}>모두 읽음</button>}
          </div>
          {canNotify() && permission === 'default' && (
            <button className="bell-permit" onClick={askPermission}><IconMonitor size={20} /><div>PC 알림 켜기 <span>대시보드를 열어 두면 화면 구석에도 알려 드려요</span></div></button>
          )}
          {list.length === 0 ? (
            <p className="bell-empty muted">아직 알림이 없어요.<br />관리자가 나에게 업무를 배정하면 여기에 표시돼요.</p>
          ) : (
            <ul className="bell-list">
              {list.map((n) => {
                const exists = !!n.task_id && ws.tasks.some((t) => t.id === n.task_id)
                return (
                  <li key={n.id} className={n.read_at ? '' : 'unread'}>
                    <button className="bell-item" onClick={() => openItem(n)} disabled={!exists && !!n.read_at}>
                      <span className="bell-dot" aria-hidden="true" />
                      <span className="bell-text">
                        <span><b>{n.actor_name}</b>님이 업무를 배정했어요</span>
                        <span className="bell-title">{n.title}{!exists && <em> (삭제된 업무)</em>}</span>
                        <span className="bell-time">{ago(n.created_at)}</span>
                      </span>
                    </button>
                    <button className="icon-btn bell-del" onClick={() => ws.deleteNotification(n.id)} aria-label="알림 지우기" title="알림 지우기"><IconClose size={14} /></button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map(({ n, leaving }) => (
            <div key={n.id} className={'notify-toast' + (leaving ? ' leaving' : '')} onMouseEnter={() => pauseTimer(n.id)} onMouseLeave={() => startTimer(n.id)}>
              <button className="notify-toast-body" onClick={() => openToast(n)}>
                <span className="notify-toast-icon"><IconBell size={18} /></span>
                <span className="notify-toast-text">
                  <span><b>{n.actor_name}</b>님이 업무를 배정했어요</span>
                  <span className="notify-toast-title">{n.title}</span>
                </span>
              </button>
              <button className="icon-btn" onClick={() => dismiss(n.id)} aria-label="알림 닫기"><IconClose size={14} /></button>
            </div>
          ))}
        </div>
      )}
      {task && <TaskModal ws={ws} task={task} onClose={() => setTask(null)} />}
    </div>
  )
}
