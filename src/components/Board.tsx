import { useMemo, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { doneColumnIds, isArchived } from '../lib/archive'
import { WorkloadPanel } from './WorkloadPanel'
import { CSS } from '@dnd-kit/utilities'
import type { Workspace } from '../hooks/useWorkspace'
import type { BoardColumn, Member, Task } from '../types'
import { PRIORITY_LABEL } from '../types'
import { Avatar, ColorPicker, Field, Modal } from './ui'
import { TaskModal } from './TaskModal'

const COL = 'col:'
type Containers = Record<string, string[]>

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

function TaskCard({ task, member, done, onOpen, overlay }: { task: Task; member?: Member; done?: boolean; onOpen?: () => void; overlay?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, data: { type: 'task' } })
  const due = done ? null : dueLabel(task.due_date)
  return (
    <div
      ref={overlay ? undefined : setNodeRef}
      style={overlay ? undefined : { transform: CSS.Transform.toString(transform), transition }}
      className={'card' + (isDragging && !overlay ? ' ghost' : '') + (overlay ? ' overlay' : '') + (done ? ' done' : '')}
      onClick={onOpen}
      {...(overlay ? {} : attributes)}
      {...(overlay ? {} : listeners)}
    >
      <div className="card-title">{task.title}</div>
      <div className="card-meta">
        {task.priority !== 'normal' && <span className={`badge p-${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span>}
        {due && <span className={`due ${due.cls}`}>📅 {due.text}</span>}
        {task.description && <span className="muted" title="설명 있음">≡</span>}
        <span className="spacer" />
        <Avatar member={member} size={22} />
      </div>
    </div>
  )
}

function ColumnView({
  column, taskIds, taskMap, memberMap, isAdmin, isLast, onOpenTask, onAddTask, onEditColumn,
}: {
  column: BoardColumn
  taskIds: string[]
  taskMap: Map<string, Task>
  memberMap: Map<string, Member>
  isAdmin: boolean
  isLast: boolean
  onOpenTask: (t: Task) => void
  onAddTask: (columnId: string, title: string) => void
  onEditColumn: (c: BoardColumn) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: COL + column.id,
    data: { type: 'column' },
    disabled: !isAdmin,
  })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const submit = () => {
    const v = title.trim()
    if (v) onAddTask(column.id, v)
    setTitle('')
  }
  return (
    <section ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={'column' + (isDragging ? ' ghost' : '')}>
      <header className="column-head" {...attributes} {...listeners} style={{ cursor: isAdmin ? 'grab' : 'default' }}>
        <span className="dot" style={{ background: column.color }} />
        <h3>{column.name}</h3>
        <span className="count">{taskIds.length}</span>
        <span className="spacer" />
        {isAdmin && (
          <button className="icon-btn" onPointerDown={(e) => e.stopPropagation()} onClick={() => onEditColumn(column)} aria-label="섹션 설정">⋯</button>
        )}
      </header>
      <SortableContext items={taskIds} strategy={verticalListSortingStrategy}>
        <div className="column-body">
          {taskIds.map((id) => {
            const t = taskMap.get(id)
            return t ? <TaskCard key={id} task={t} member={t.assignee_id ? memberMap.get(t.assignee_id) : undefined} done={isLast} onOpen={() => onOpenTask(t)} /> : null
          })}
          {taskIds.length === 0 && <div className="empty-drop">여기로 끌어다 놓기</div>}
        </div>
      </SortableContext>
      {adding ? (
        <div className="quick-add">
          <input
            autoFocus
            value={title}
            maxLength={200}
            placeholder="업무 제목 입력 후 Enter"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
              if (e.key === 'Escape') setAdding(false)
            }}
            onBlur={() => {
              submit()
              setAdding(false)
            }}
          />
        </div>
      ) : (
        <button className="add-task" onClick={() => setAdding(true)}>+ 업무 추가</button>
      )}
    </section>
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
  const [openTask, setOpenTask] = useState<Task | 'new' | null>(null)
  const [newTaskColumn, setNewTaskColumn] = useState<string | undefined>()
  const [editColumn, setEditColumn] = useState<BoardColumn | 'new' | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [dragContainers, setDragContainers] = useState<Containers | null>(null)

  const memberMap = useMemo(() => new Map(ws.members.map((m) => [m.id, m])), [ws.members])
  const taskMap = useMemo(() => new Map(ws.tasks.map((t) => [t.id, t])), [ws.tasks])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const doneIds = doneColumnIds(ws.columns)
    const now = Date.now()
    const list = ws.tasks.filter((t) => {
      if (isArchived(t, doneIds, now)) return false // 완료 후 3일 지난 업무는 아카이브 탭으로
      if (assignee === 'none' && t.assignee_id) return false
      if (assignee !== 'all' && assignee !== 'none' && t.assignee_id !== assignee) return false
      if (q && !t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false
      return true
    })
    // 마감일 가까운 순(지난 것 포함)으로 위에 표시, 마감일 없는 업무는 아래. 같은 날짜끼리는 끌어놓은 순서 유지
    return [...list].sort((x, y) => {
      if (x.due_date !== y.due_date) {
        if (!x.due_date) return 1
        if (!y.due_date) return -1
        return x.due_date < y.due_date ? -1 : 1
      }
      return x.position - y.position
    })
  }, [ws.tasks, ws.columns, assignee, query])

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
  const collision: CollisionDetection = (args) => {
    if (args.active.data.current?.type === 'column') {
      return closestCorners({ ...args, droppableContainers: args.droppableContainers.filter((d) => String(d.id).startsWith(COL)) })
    }
    return closestCorners(args)
  }

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id))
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

  const addTask = (columnId: string, title: string) => {
    const items = baseContainers[columnId] ?? []
    const lastPos = items.length ? taskMap.get(items[items.length - 1])?.position : undefined
    ws.saveTask({
      column_id: columnId,
      title,
      position: between(lastPos, undefined),
      assignee_id: assignee !== 'all' && assignee !== 'none' ? assignee : null,
    })
  }

  const activeTask = activeId && !activeId.startsWith(COL) ? taskMap.get(activeId) : undefined

  return (
    <div className="board-wrap">
      <div className="toolbar">
        <div className="chips">
          <button className={'chip' + (assignee === 'all' ? ' on' : '')} onClick={() => setAssignee('all')}>전체</button>
          <button className={'chip' + (assignee === me.id ? ' on' : '')} onClick={() => setAssignee(me.id)}>내 업무</button>
          {ws.members.filter((m) => m.id !== me.id).map((m) => (
            <button key={m.id} className={'chip' + (assignee === m.id ? ' on' : '')} onClick={() => setAssignee(m.id)}>
              <span className="dot" style={{ background: m.color }} /> {m.name}
            </button>
          ))}
          <button className={'chip' + (assignee === 'none' ? ' on' : '')} onClick={() => setAssignee('none')}>미배정</button>
        </div>
        <span className="spacer" />
        <input className="search" placeholder="업무 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn primary" onClick={() => { setNewTaskColumn(ws.columns[0]?.id); setOpenTask('new') }} disabled={!ws.columns.length}>+ 새 업무</button>
      </div>

      <div className="board-split">
      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setActiveId(null); setDragContainers(null) }}>
        <div className="board">
          <SortableContext items={columnIds} strategy={horizontalListSortingStrategy}>
            {ws.columns.map((col) => (
              <ColumnView
                key={col.id}
                column={col}
                taskIds={containers[col.id] ?? []}
                taskMap={taskMap}
                memberMap={memberMap}
                isAdmin={isAdmin}
                isLast={/완료|done/i.test(col.name)}
                onOpenTask={setOpenTask}
                onAddTask={addTask}
                onEditColumn={setEditColumn}
              />
            ))}
          </SortableContext>
          {isAdmin && (
            <button className="add-column" onClick={() => setEditColumn('new')}>+ 섹션 추가</button>
          )}
        </div>
        <DragOverlay>
          {activeTask ? <TaskCard task={activeTask} member={activeTask.assignee_id ? memberMap.get(activeTask.assignee_id) : undefined} overlay /> : null}
        </DragOverlay>
      </DndContext>
      <WorkloadPanel ws={ws} onPick={(id) => setAssignee((cur) => (cur === id ? 'all' : id))} />
      </div>

      {openTask && (
        <TaskModal ws={ws} task={openTask === 'new' ? null : openTask} defaultColumn={newTaskColumn} onClose={() => setOpenTask(null)} />
      )}
      {editColumn && <ColumnModal ws={ws} column={editColumn} onClose={() => setEditColumn(null)} />}
    </div>
  )
}
