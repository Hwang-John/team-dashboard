import { useMemo, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { doneColumnIds, isArchived, isDoneColumn } from '../lib/archive'
import { WorkloadPanel } from './WorkloadPanel'
import { CSS } from '@dnd-kit/utilities'
import type { Workspace } from '../hooks/useWorkspace'
import type { BoardColumn, Member, Task } from '../types'
import { PRIORITY_LABEL } from '../types'
import { Avatar, ColorPicker, Field, Modal } from './ui'
import { TaskModal } from './TaskModal'
import { NotesPanel } from './Notes'
import { IconChevronDown, IconChevronUp, IconClock, IconHand, IconPlus, IconSearch, IconSparkle, IconTarget, IconText, IconClose, IconMore } from './icons'
import { PageHeader, useShell } from './shell'
import { useIsMobile } from '../hooks/useIsMobile'

const COL = 'col:'
const DOCK = 'dock:'
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토']
const toDateStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
type Containers = Record<string, string[]>
type DueFilter = 'overdue' | 'today' | 'week'
const DUE_LABEL: Record<DueFilter, string> = { overdue: '마감 지난 업무', today: '오늘 마감 업무', week: '이번 주 마감 업무' }

/** 완료되지 않은 업무가 해당 마감 조건에 맞는지 */
function matchesDue(due: string | null, filter: DueFilter): boolean {
  if (!due) return false
  const today = toDateStr(new Date())
  if (filter === 'overdue') return due < today
  if (filter === 'today') return due === today
  return due >= today && due <= toDateStr(new Date(Date.now() + 6 * 86400_000))
}

/** 앞뒤 카드 사이의 정렬값 계산 (DB에는 숫자 position으로 순서를 저장) */
function between(prev?: number, next?: number): number {
  if (prev === undefined && next === undefined) return 1000
  if (prev === undefined) return next! - 1000
  if (next === undefined) return prev + 1000
  return (prev + next) / 2
}

function dueLabel(due: string | null): { text: string; cls: string } | null {
  if (!due) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const d = new Date(due + 'T00:00:00')
  const diff = Math.round((d.getTime() - today.getTime()) / 86400_000)
  const text = `${d.getMonth() + 1}/${d.getDate()}`
  if (diff < 0) return { text: `${text} 지남`, cls: 'overdue' }
  if (diff === 0) return { text: '오늘', cls: 'today' }
  if (diff <= 2) return { text: `D-${diff}`, cls: 'soon' }
  return { text, cls: '' }
}

function TaskCard({ task, member, done, mine, onOpen, overlay }: { task: Task; member?: Member; done?: boolean; mine?: boolean; onOpen?: () => void; overlay?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, data: { type: 'task' } })
  const due = done ? null : dueLabel(task.due_date)
  return (
    <div
      ref={overlay ? undefined : setNodeRef}
      style={overlay ? undefined : { transform: CSS.Transform.toString(transform), transition }}
      className={'card' + (isDragging && !overlay ? ' ghost' : '') + (overlay ? ' overlay' : '') + (done ? ' done' : '') + (mine && !done ? ' mine' : '')}
      onClick={onOpen}
      {...(overlay ? {} : attributes)}
      {...(overlay ? {} : listeners)}
    >
      <div className="card-top">
        {task.priority !== 'normal' && <span className={`badge p-${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span>}
        {due && <span className={`due ${due.cls}`}><IconClock size={12} />{due.text}</span>}
        <span className="spacer" />
        {task.description && <span className="muted" title="설명 있음" aria-label="설명 있음"><IconText size={14} /></span>}
        <Avatar member={member} size={24} />
      </div>
      <div className="card-title">{task.title}</div>
    </div>
  )
}

function ColumnView({
  column, taskIds, taskMap, memberMap, meId, isAdmin, isLast, mobile, onOpenTask, onAddTask, onEditColumn,
}: {
  column: BoardColumn
  taskIds: string[]
  taskMap: Map<string, Task>
  memberMap: Map<string, Member>
  meId: string
  isAdmin: boolean
  isLast: boolean
  mobile?: boolean
  onOpenTask: (t: Task) => void
  onAddTask: (columnId: string) => void
  onEditColumn: (c: BoardColumn) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: COL + column.id,
    data: { type: 'column' },
    disabled: !isAdmin || mobile, // 섹션 순서 변경은 데스크톱에서만
  })
  return (
    <section ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={'column' + (isDragging ? ' ghost' : '') + (mobile ? ' mobile' : '')}>
      {!mobile && (
        <header className="column-head" {...attributes} {...listeners} style={{ cursor: isAdmin ? 'grab' : 'default' }}>
          <span className="dot" style={{ background: column.color }} />
          <h3>{column.name}</h3>
          <span className="count">{taskIds.length}</span>
          <span className="spacer" />
          {isAdmin && (
            <button className="icon-btn" onPointerDown={(e) => e.stopPropagation()} onClick={() => onEditColumn(column)} aria-label="섹션 설정"><IconMore size={18} /></button>
          )}
        </header>
      )}
      <SortableContext items={taskIds} strategy={verticalListSortingStrategy}>
        <div className="column-body">
          {taskIds.map((id) => {
            const t = taskMap.get(id)
            return t ? <TaskCard key={id} task={t} member={t.assignee_id ? memberMap.get(t.assignee_id) : undefined} done={isLast} mine={t.assignee_id === meId} onOpen={() => onOpenTask(t)} /> : null
          })}
          {taskIds.length === 0 && <div className="empty-drop">{mobile ? '이 섹션에 업무가 없어요' : '여기로 끌어다 놓기'}</div>}
        </div>
      </SortableContext>
      <button className="add-task" onClick={() => onAddTask(column.id)}><IconPlus size={14} /> 업무 추가</button>
    </section>
  )
}

/** 모바일: 카드를 길게 눌러 잡으면 화면 아래에 나타나는 '다른 섹션으로 옮기기' 영역 */
function DropZone({ column }: { column: BoardColumn }) {
  const { setNodeRef, isOver } = useDroppable({ id: DOCK + column.id })
  return (
    <div ref={setNodeRef} className={'drop-zone' + (isOver ? ' over' : '')}>
      <span className="dot" style={{ background: column.color }} />
      {column.name}
    </div>
  )
}

function DropDock({ columns }: { columns: BoardColumn[] }) {
  return (
    <div className="drop-dock" role="region" aria-label="섹션 이동">
      <div className="drop-dock-title">여기로 끌어다 놓으면 섹션이 바뀌어요</div>
      <div className="drop-dock-grid">
        {columns.map((c) => <DropZone key={c.id} column={c} />)}
      </div>
    </div>
  )
}

const FOCUS_KEY = 'td-focus-collapsed'

/** 보드 맨 위: 로그인한 사람에게 배정된 진행 중 업무 (마감 가까운 순) */
function MyFocus({ ws, me, today, onOpen, onlyMine, toggleMine, onPickDue }: { ws: Workspace; me: Member; today: string; onOpen: (t: Task) => void; onlyMine: boolean; toggleMine: () => void; onPickDue: (f: DueFilter) => void }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(FOCUS_KEY) === '1')
  const toggle = () => {
    localStorage.setItem(FOCUS_KEY, collapsed ? '0' : '1')
    setCollapsed(!collapsed)
  }
  const doneIds = doneColumnIds(ws.columns)
  const colMap = new Map(ws.columns.map((c) => [c.id, c]))
  const key = (t: Task) => t.due_date ?? '9999-12-31'
  const mine = ws.tasks
    .filter((t) => t.assignee_id === me.id && !doneIds.has(t.column_id))
    .sort((a, b) => (key(a) === key(b) ? a.position - b.position : key(a) < key(b) ? -1 : 1))
  const weekEnd = toDateStr(new Date(Date.now() + 6 * 86400_000))
  const overdue = mine.filter((t) => t.due_date && t.due_date < today).length
  const dueToday = mine.filter((t) => t.due_date === today).length
  const thisWeek = mine.filter((t) => t.due_date && t.due_date >= today && t.due_date <= weekEnd).length
  const hour = new Date().getHours()
  const greet = hour < 11 ? '좋은 아침이에요' : hour < 18 ? '오늘도 화이팅' : '오늘 하루도 수고 많았어요'
  return (
    <section className="focus" aria-label="내 업무">
      <div className="focus-head">
        <div className="focus-hello">
          <span>{greet}, {me.name}님</span>
          <h2>{mine.length ? <>진행할 내 업무 <em>{mine.length}개</em></> : '진행할 내 업무가 없어요'}</h2>
        </div>
        {mine.length > 0 && (
          <div className="focus-stats">
            <button className={'focus-stat' + (overdue ? ' bad' : '')} disabled={!overdue} onClick={() => onPickDue('overdue')}>마감 지남 <b>{overdue}</b></button>
            <button className={'focus-stat' + (dueToday ? ' hot' : '')} disabled={!dueToday} onClick={() => onPickDue('today')}>오늘 마감 <b>{dueToday}</b></button>
            <button className="focus-stat" disabled={!thisWeek} onClick={() => onPickDue('week')}>이번 주 <b>{thisWeek}</b></button>
          </div>
        )}
        <button className={'focus-toggle' + (onlyMine ? ' on' : '')} onClick={toggleMine} aria-pressed={onlyMine}>
          <IconTarget size={14} /> {onlyMine ? '전체 업무 보기' : '보드에 내 업무만'}
        </button>
        <button className="focus-toggle" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? '내 업무 펼치기' : '내 업무 접기'} style={{ marginLeft: 0, padding: '0 9px' }}>
          {collapsed ? <IconChevronDown size={16} /> : <IconChevronUp size={16} />}
        </button>
      </div>
      {!collapsed && (mine.length ? (
        <div className="focus-list">
          {mine.slice(0, 15).map((t) => {
            const col = colMap.get(t.column_id)
            const due = dueLabel(t.due_date)
            return (
              <button key={t.id} className="focus-item" onClick={() => onOpen(t)}>
                <span className="focus-item-top">
                  <i className="col-dot" style={{ background: col?.color }} />
                  {col?.name}
                  {t.priority !== 'normal' && <span className={`badge p-${t.priority}`} style={{ marginLeft: 'auto' }}>{PRIORITY_LABEL[t.priority]}</span>}
                </span>
                <span className="focus-item-title">{t.title}</span>
                {due ? <span className={`due ${due.cls}`}><IconClock size={12} />{due.text}</span> : <span className="due">마감일 없음</span>}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="focus-empty"><IconSparkle size={18} /> 지금은 맡은 업무를 모두 끝냈어요. 새로 배정되면 여기에 가장 먼저 보여요.</div>
      ))}
    </section>
  )
}

function Kpis({ ws, openTasks, today, active, onPickDue, onShowAll, onCalendar }: { ws: Workspace; openTasks: Task[]; today: string; active: DueFilter | null; onPickDue: (f: DueFilter) => void; onShowAll: () => void; onCalendar: () => void }) {
  const memberMap = new Map(ws.members.map((m) => [m.id, m]))
  const overdue = openTasks.filter((t) => t.due_date && t.due_date < today)
  const weekEnd = toDateStr(new Date(Date.now() + 6 * 86400_000))
  const thisWeek = openTasks.filter((t) => t.due_date && t.due_date >= today && t.due_date <= weekEnd)
  const dueToday = thisWeek.filter((t) => t.due_date === today).length
  const overdueBy = new Map<string, number>()
  for (const t of overdue) {
    const n = t.assignee_id ? (memberMap.get(t.assignee_id)?.name ?? '미배정') : '미배정'
    overdueBy.set(n, (overdueBy.get(n) ?? 0) + 1)
  }
  const now = Date.now()
  const away = ws.events.filter((e) => e.category === 'vacation' && e.member_id && new Date(e.start_at).getTime() <= now && new Date(e.end_at).getTime() > now)
  const awayNames = [...new Set(away.map((e) => memberMap.get(e.member_id!)?.name).filter(Boolean))]
  const doneCount = ws.tasks.length - openTasks.length
  return (
    <div className="kpis only-desktop">
      <button className="kpi" onClick={onShowAll} title="전체 업무 보기"><span>진행할 업무</span><b>{openTasks.length}</b><small>완료 {doneCount}개 포함 전체 {ws.tasks.length}개</small></button>
      <button className={'kpi' + (active === 'overdue' ? ' on' : '')} aria-pressed={active === 'overdue'} disabled={!overdue.length} onClick={() => onPickDue('overdue')}><span>마감 지남</span><b className={overdue.length ? 'bad' : ''}>{overdue.length}</b><small>{overdue.length ? [...overdueBy].map(([n, c]) => `${n} ${c}`).join(' · ') : '모두 기한 내예요'}</small></button>
      <button className={'kpi' + (active === 'week' ? ' on' : '')} aria-pressed={active === 'week'} disabled={!thisWeek.length} onClick={() => onPickDue('week')}><span>이번 주 마감</span><b>{thisWeek.length}</b><small>{dueToday ? `오늘 마감 ${dueToday}개` : '오늘 마감 없음'}</small></button>
      <button className="kpi" onClick={onCalendar} title="캘린더 보기"><span>오늘 부재</span><b className="names">{awayNames.length ? awayNames.join(', ') : '없음'}</b><small>{awayNames.length ? '휴가 일정 기준' : '모두 출근해요'}</small></button>
    </div>
  )
}

function Upcoming({ ws, onMore }: { ws: Workspace; onMore: () => void }) {
  const memberMap = new Map(ws.members.map((m) => [m.id, m]))
  const now = Date.now()
  const today = toDateStr(new Date())
  const list = ws.events
    .filter((e) => new Date(e.end_at).getTime() > now)
    .sort((a, b) => a.start_at.localeCompare(b.start_at))
    .slice(0, 5)
  const fmtT = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return (
    <div className="panel">
      <div className="panel-head"><h4 className="spacer">다가오는 일정</h4><button className="link-btn" onClick={onMore}>캘린더 보기</button></div>
      {list.length ? (
        <ul className="agenda-mini">
          {list.map((e) => {
            const s = new Date(e.start_at)
            const m = e.member_id ? memberMap.get(e.member_id) : undefined
            const when = toDateStr(s) <= today ? '오늘' : `${s.getMonth() + 1}/${s.getDate()}`
            const time = e.all_day ? '종일' : `${fmtT(s)} – ${fmtT(new Date(e.end_at))}`
            return (
              <li key={e.id}>
                <span className="when">{when}</span>
                <span className="dot" style={{ background: m?.color ?? '#475569' }} />
                <span className="what"><b>{e.title}</b><span>{time} · {m?.name ?? '팀 전체'}</span></span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="hint">예정된 일정이 없어요.</p>
      )}
    </div>
  )
}

function ColumnModal({ column, onClose, ws }: { column: BoardColumn | 'new'; onClose: () => void; ws: Workspace }) {
  const isNew = column === 'new'
  const [name, setName] = useState(isNew ? '' : column.name)
  const [color, setColor] = useState(isNew ? '#64748b' : column.color)
  const save = async () => {
    if (!name.trim()) return
    const last = ws.columns[ws.columns.length - 1]
    const ok = isNew
      ? await ws.saveColumn({ name: name.trim(), color, position: (last?.position ?? 0) + 1000 })
      : await ws.saveColumn({ name: name.trim(), color }, column.id)
    if (ok) onClose()
  }
  const remove = async () => {
    if (isNew) return
    if (!confirm(`'${column.name}' 섹션을 삭제할까요?`)) return
    if (await ws.deleteColumn(column.id)) onClose()
  }
  return (
    <Modal
      title={isNew ? '섹션 추가' : '섹션 설정'}
      onClose={onClose}
      footer={
        <>
          {!isNew && <button className="btn danger-text" onClick={remove}>삭제</button>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>취소</button>
          <button className="btn primary" onClick={save} disabled={!name.trim()}>저장</button>
        </>
      }
    >
      <Field label="섹션 이름">
        <input value={name} maxLength={30} autoFocus onChange={(e) => setName(e.target.value)} placeholder="예: 검토 대기" />
      </Field>
      <Field label="색상">
        <ColorPicker value={color} onChange={setColor} />
      </Field>
      <p className="hint">섹션 순서는 보드에서 섹션 제목을 끌어서 바꿀 수 있어요. 업무가 남아 있는 섹션은 삭제할 수 없어요.</p>
    </Modal>
  )
}

export function Board({ ws, me }: { ws: Workspace; me: Member }) {
  const isAdmin = me.role === 'admin'
  const [assignee, setAssignee] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [dueFilter, setDueFilter] = useState<DueFilter | null>(null)
  const [openTask, setOpenTask] = useState<Task | 'new' | null>(null)
  const [newTaskColumn, setNewTaskColumn] = useState<string | undefined>()
  const [editColumn, setEditColumn] = useState<BoardColumn | 'new' | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [dragContainers, setDragContainers] = useState<Containers | null>(null)
  const isMobile = useIsMobile()
  const { setTab } = useShell()
  const [mobileCol, setMobileCol] = useState<string | undefined>()
  const [searchOpen, setSearchOpen] = useState(false)
  const [showTip, setShowTip] = useState(() => !localStorage.getItem('td-tip-longpress'))
  const hideTip = () => {
    localStorage.setItem('td-tip-longpress', '1')
    setShowTip(false)
  }

  const memberMap = useMemo(() => new Map(ws.members.map((m) => [m.id, m])), [ws.members])
  const taskMap = useMemo(() => new Map(ws.tasks.map((t) => [t.id, t])), [ws.tasks])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const doneIds = doneColumnIds(ws.columns)
    const now = Date.now()
    const list = ws.tasks.filter((t) => {
      if (isArchived(t, doneIds, now)) return false // 완료 후 3일 지난 업무는 아카이브 탭으로
      if (dueFilter && (doneIds.has(t.column_id) || !matchesDue(t.due_date, dueFilter))) return false
      if (assignee === 'none' && t.assignee_id) return false
      if (assignee !== 'all' && assignee !== 'none' && t.assignee_id !== assignee) return false
      if (q && !t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false
      return true
    })
    // 내 업무를 맨 위로 → 그다음 마감일 가까운 순(지난 것 포함), 마감일 없는 업무는 아래. 같은 날짜끼리는 끌어놓은 순서 유지
    return [...list].sort((x, y) => {
      const xm = x.assignee_id === me.id, ym = y.assignee_id === me.id
      if (xm !== ym) return xm ? -1 : 1
      if (x.due_date !== y.due_date) {
        if (!x.due_date) return 1
        if (!y.due_date) return -1
        return x.due_date < y.due_date ? -1 : 1
      }
      return x.position - y.position
    })
  }, [ws.tasks, ws.columns, assignee, query, me.id, dueFilter])

  const baseContainers = useMemo(() => {
    const c: Containers = Object.fromEntries(ws.columns.map((col) => [col.id, [] as string[]]))
    for (const t of visible) c[t.column_id]?.push(t.id)
    return c
  }, [ws.columns, visible])

  const containers = dragContainers ?? baseContainers
  const columnIds = ws.columns.map((c) => COL + c.id)

  const sensors = useSensors(
    // 마우스: 6px 움직이면 바로 드래그
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // 터치: 0.3초 길게 눌러야 드래그 시작. 그 전에 손가락이 8px 넘게 움직이면 스크롤로 처리
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const findContainer = (id: string): string | undefined => {
    if (id.startsWith(COL)) return id.slice(COL.length)
    return Object.keys(containers).find((k) => containers[k].includes(id))
  }

  // 섹션을 끌 때는 섹션끼리만, 업무 카드를 끌 때는 카드/섹션 모두와 충돌 판정
  // 모바일 드롭 영역(dock:)은 손가락이 그 위에 있을 때만 잡히게 한다
  const collision: CollisionDetection = (args) => {
    if (args.active.data.current?.type === 'column') {
      return closestCorners({ ...args, droppableContainers: args.droppableContainers.filter((d) => String(d.id).startsWith(COL)) })
    }
    const dock = args.droppableContainers.filter((d) => String(d.id).startsWith(DOCK))
    if (dock.length) {
      const hit = pointerWithin({ ...args, droppableContainers: dock })
      if (hit.length) return hit
    }
    return closestCorners({ ...args, droppableContainers: args.droppableContainers.filter((d) => !String(d.id).startsWith(DOCK)) })
  }

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id))
    if (showTip && isMobile) hideTip() // 한 번 해봤으면 안내는 그만
    // 길게 눌러 드래그가 잡혔음을 손끝으로 알림 (지원하는 기기만)
    if (e.activatorEvent instanceof TouchEvent) navigator.vibrate?.(15)
    if (e.active.data.current?.type === 'task') setDragContainers(baseContainers)
  }

  const onDragOver = (e: DragOverEvent) => {
    if (e.active.data.current?.type !== 'task' || !e.over) return
    const activeIdStr = String(e.active.id)
    const overId = String(e.over.id)
    const from = findContainer(activeIdStr)
    const to = findContainer(overId)
    if (!from || !to || from === to) return
    setDragContainers((prev) => {
      const c = prev ?? baseContainers
      const toItems = c[to]
      const overIndex = toItems.indexOf(overId)
      const index = overIndex >= 0 ? overIndex : toItems.length
      return {
        ...c,
        [from]: c[from].filter((id) => id !== activeIdStr),
        [to]: [...toItems.slice(0, index), activeIdStr, ...toItems.slice(index)],
      }
    })
  }

  const onDragEnd = (e: DragEndEvent) => {
    const activeIdStr = String(e.active.id)
    const overId = e.over ? String(e.over.id) : null
    setActiveId(null)

    if (e.active.data.current?.type === 'column') {
      if (overId && overId !== activeIdStr) {
        const oldIndex = columnIds.indexOf(activeIdStr)
        const newIndex = columnIds.indexOf(overId)
        const ordered = arrayMove(ws.columns, oldIndex, newIndex)
        const pos = between(ordered[newIndex - 1]?.position, ordered[newIndex + 1]?.position)
        ws.moveColumn(activeIdStr.slice(COL.length), pos)
      }
      return
    }

    const c = dragContainers ?? baseContainers
    setDragContainers(null)
    if (!overId) return
    if (overId.startsWith(DOCK)) {
      // 모바일: 아래 드롭 영역에 놓으면 그 섹션 맨 아래로 이동
      const target = overId.slice(DOCK.length)
      const last = ws.tasks.filter((t) => t.column_id === target && t.id !== activeIdStr).reduce((m, t) => Math.max(m, t.position), 0)
      ws.moveTask(activeIdStr, target, last + 1000)
      return
    }
    const col = findContainer(activeIdStr)
    if (!col) return
    let items = c[col]
    const oldIndex = items.indexOf(activeIdStr)
    const overIndex = items.indexOf(overId)
    if (overIndex >= 0 && overIndex !== oldIndex) items = arrayMove(items, oldIndex, overIndex)
    const idx = items.indexOf(activeIdStr)
    const prev = items[idx - 1] ? taskMap.get(items[idx - 1])?.position : undefined
    const next = items[idx + 1] ? taskMap.get(items[idx + 1])?.position : undefined
    const task = taskMap.get(activeIdStr)
    if (!task) return
    const position = between(prev, next)
    if (task.column_id !== col || task.position !== position) ws.moveTask(task.id, col, position)
  }

  /** 섹션의 '업무 추가': 그 섹션이 선택된 상세 입력 팝업을 바로 연다 */
  const addTask = (columnId: string) => {
    setNewTaskColumn(columnId)
    setOpenTask('new')
  }

  const activeTask = activeId && !activeId.startsWith(COL) ? taskMap.get(activeId) : undefined
  const doneIds = doneColumnIds(ws.columns)
  const openTasks = ws.tasks.filter((t) => !doneIds.has(t.column_id))
  const now = new Date()
  const today = toDateStr(now)
  const currentCol = ws.columns.find((c) => c.id === mobileCol) ?? ws.columns[0]
  const shownColumns = isMobile ? (currentCol ? [currentCol] : []) : ws.columns
  const newTask = () => {
    setNewTaskColumn(isMobile ? currentCol?.id : ws.columns[0]?.id)
    setOpenTask('new')
  }
  /** 숫자를 눌렀을 때: 그 조건의 업무만 남기고, 휴대폰은 결과가 있는 섹션을 연다 */
  const pickDue = (f: DueFilter, who: string) => {
    if (dueFilter === f && assignee === who) return setDueFilter(null)
    setDueFilter(f)
    setAssignee(who)
    setQuery('')
    const first = ws.columns.find((c) => openTasks.some((t) => t.column_id === c.id && matchesDue(t.due_date, f) && (who === 'all' || t.assignee_id === who)))
    if (first) setMobileCol(first.id)
    setTimeout(() => document.querySelector('.filter-note')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50)
  }
  const showAll = () => {
    setDueFilter(null)
    setAssignee('all')
    setQuery('')
  }
  const searchBox = (
    <label className="search-box">
      <IconSearch size={16} />
      <input placeholder="업무 검색" aria-label="업무 검색" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus={isMobile && searchOpen} />
    </label>
  )

  return (
    <div className="page board-wrap">
      <PageHeader
        title="업무 보드"
        sub={`${now.getMonth() + 1}월 ${now.getDate()}일 ${WEEKDAY[now.getDay()]}요일 · 진행할 업무 ${openTasks.length}개`}
        actions={
          <>
            {!isMobile && searchBox}
            <button className={'square-btn only-mobile' + (searchOpen || query ? ' on' : '')} onClick={() => setSearchOpen((v) => !v)} aria-label="업무 검색" aria-expanded={searchOpen}>
              <IconSearch size={20} />
            </button>
            <button className="btn primary only-desktop" style={{ minHeight: 40 }} onClick={newTask} disabled={!ws.columns.length}><IconPlus size={16} /> 새 업무</button>
          </>
        }
      />
      {isMobile && (searchOpen || query) && searchBox}

      <MyFocus ws={ws} me={me} today={today} onOpen={setOpenTask} onlyMine={assignee === me.id} toggleMine={() => { setDueFilter(null); setAssignee((cur) => (cur === me.id ? 'all' : me.id)) }} onPickDue={(f) => pickDue(f, me.id)} />

      <Kpis ws={ws} openTasks={openTasks} today={today} active={assignee === 'all' ? dueFilter : null} onPickDue={(f) => pickDue(f, 'all')} onShowAll={showAll} onCalendar={() => setTab('calendar')} />

      {dueFilter && (
        <div className="filter-note" role="status">
          <span className="spacer"><b>{assignee === me.id ? '내 ' : ''}{DUE_LABEL[dueFilter]}</b>만 보는 중 · {visible.length}개</span>
          <button className="btn small" onClick={showAll}><IconClose size={14} /> 전체 보기</button>
        </div>
      )}

      <div className="chips scroll">
        <button className={'chip' + (assignee === 'all' ? ' on' : '')} onClick={() => setAssignee('all')}>전체</button>
        <button className={'chip mine' + (assignee === me.id ? ' on' : '')} onClick={() => setAssignee(me.id)}><span className="dot" style={{ background: me.color }} /> 내 업무</button>
        {ws.members.filter((m) => m.id !== me.id).map((m) => (
          <button key={m.id} className={'chip' + (assignee === m.id ? ' on' : '')} onClick={() => setAssignee(m.id)}>
            <span className="dot" style={{ background: m.color }} /> {m.name}
          </button>
        ))}
        <button className={'chip' + (assignee === 'none' ? ' on' : '')} onClick={() => setAssignee('none')}>미배정</button>
      </div>

      {isMobile && (
        <div className="col-tabs" role="tablist" aria-label="섹션">
          {ws.columns.map((c) => (
            <button key={c.id} role="tab" aria-selected={c.id === currentCol?.id} className={'col-tab' + (c.id === currentCol?.id ? ' on' : '')} onClick={() => setMobileCol(c.id)}>
              <span className="dot" style={{ background: c.color }} />
              {c.name}
              <span className="n">{baseContainers[c.id]?.length ?? 0}</span>
            </button>
          ))}
        </div>
      )}
      {isMobile && showTip && (
        <div className="tip">
          <IconHand size={16} />
          <span className="spacer">화면은 그냥 밀어서 스크롤하고, 카드를 <b>꾹 길게 누르면</b> 잡혀서 다른 섹션으로 옮길 수 있어요. 카드를 탭하면 상세에서도 섹션을 바꿀 수 있어요.</span>
          <button className="icon-btn" onClick={hideTip} aria-label="안내 닫기"><IconClose size={16} /></button>
        </div>
      )}

      <div className="board-split">
        {isMobile && <NotesPanel ws={ws} me={me} placement="board" />}
        <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setActiveId(null); setDragContainers(null) }}>
          <div className={isMobile ? 'board-mobile' : 'board'}>
            <SortableContext items={isMobile ? [] : columnIds} strategy={horizontalListSortingStrategy}>
              {shownColumns.map((col) => (
                <ColumnView
                  key={col.id}
                  column={col}
                  taskIds={containers[col.id] ?? []}
                  taskMap={taskMap}
                  memberMap={memberMap}
                  meId={me.id}
                  isAdmin={isAdmin}
                  isLast={isDoneColumn(col)}
                  mobile={isMobile}
                  onOpenTask={setOpenTask}
                  onAddTask={addTask}
                  onEditColumn={setEditColumn}
                />
              ))}
            </SortableContext>
            {isAdmin && !isMobile && (
              <button className="add-column" onClick={() => setEditColumn('new')}>+ 섹션 추가</button>
            )}
          </div>
          {isMobile && activeTask && currentCol && <DropDock columns={ws.columns.filter((c) => c.id !== currentCol.id)} />}
          <DragOverlay>
            {activeTask ? <TaskCard task={activeTask} member={activeTask.assignee_id ? memberMap.get(activeTask.assignee_id) : undefined} overlay /> : null}
          </DragOverlay>
        </DndContext>
        {!isMobile && (
          <div className="board-side">
            <WorkloadPanel ws={ws} onPick={(id) => setAssignee((cur) => (cur === id ? 'all' : id))} />
            <Upcoming ws={ws} onMore={() => setTab('calendar')} />
          </div>
        )}
      </div>

      <button className="fab" onClick={newTask} disabled={!ws.columns.length} aria-label="새 업무"><IconPlus size={24} /></button>

      {openTask && (
        <TaskModal
          ws={ws}
          task={openTask === 'new' ? null : openTask}
          defaultColumn={newTaskColumn}
          defaultAssignee={assignee !== 'all' && assignee !== 'none' ? assignee : undefined}
          onClose={() => setOpenTask(null)}
        />
      )}
      {editColumn && <ColumnModal ws={ws} column={editColumn} onClose={() => setEditColumn(null)} />}
    </div>
  )
}
