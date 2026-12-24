import { Suspense, lazy, useState } from 'react'
import type { Workspace } from '../hooks/useWorkspace'
import type { Priority, Task } from '../types'
import { PRIORITY_LABEL } from '../types'
import { Field, Modal, useGuardedClose } from './ui'
// 편집기는 업무 팝업을 열 때만 불러와 첫 화면을 가볍게 유지
const MarkdownEditor = lazy(() => import('./Markdown').then((m) => ({ default: m.MarkdownEditor })))

export function TaskModal({ ws, task, defaultColumn, defaultAssignee, onClose }: { ws: Workspace; task: Task | null; defaultColumn?: string; defaultAssignee?: string; onClose: () => void }) {
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [columnId, setColumnId] = useState(task?.column_id ?? defaultColumn ?? ws.columns[0]?.id ?? '')
  const [assigneeId, setAssigneeId] = useState(task ? task.assignee_id ?? '' : defaultAssignee ?? '')
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'normal')
  const [due, setDue] = useState(task?.due_date ?? '')
  const [saving, setSaving] = useState(false)

  const close = useGuardedClose([title, description.trim(), columnId, assigneeId, priority, due], onClose)

  const save = async () => {
    if (!title.trim() || !columnId) return
    setSaving(true)
    const patch: Partial<Task> = {
      title: title.trim(),
      description,
      column_id: columnId,
      assignee_id: assigneeId || null,
      priority,
      due_date: due || null,
    }
    if (!task || task.column_id !== columnId) {
      // 새 업무 또는 섹션 이동 시 해당 섹션 맨 아래로
      const maxPos = Math.max(0, ...ws.tasks.filter((t) => t.column_id === columnId && t.id !== task?.id).map((t) => t.position))
      patch.position = maxPos + 1000
    }
    const ok = await ws.saveTask(patch, task?.id)
    setSaving(false)
    if (ok) onClose()
  }

  const remove = async () => {
    if (!task || !confirm('이 업무를 삭제할까요?')) return
    if (await ws.deleteTask(task.id)) onClose()
  }

  return (
    <Modal
      title={task ? '업무 상세' : '새 업무'}
      onClose={close}
      footer={
        <>
          {task && <button className="btn danger-text" onClick={remove}>삭제</button>}
          <span className="spacer" />
          <button className="btn" onClick={close}>취소</button>
          <button className="btn primary" onClick={save} disabled={!title.trim() || saving || description.length > 5000}>{saving ? '저장 중…' : '저장'}</button>
        </>
      }
    >
      <Field label="제목">
        <input value={title} maxLength={200} autoFocus={!task} onChange={(e) => setTitle(e.target.value)} placeholder="무엇을 해야 하나요?" />
      </Field>
      <div className="field" role="group" aria-label="섹션">
        <span>섹션 — 눌러서 바로 옮기기</span>
        <div className="seg-pick">
          {ws.columns.map((c) => (
            <button key={c.id} type="button" className={c.id === columnId ? 'on' : ''} aria-pressed={c.id === columnId} onClick={() => setColumnId(c.id)}>
              <span className="dot" style={{ background: c.color }} />
              {c.name}
            </button>
          ))}
        </div>
      </div>
      <div className="grid2">
        <Field label="담당자">
          <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
            <option value="">미배정</option>
            {ws.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="우선순위">
          <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
        </Field>
        <Field label="마감일">
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      </div>
      <div className="field">
        <span>설명</span>
        <Suspense fallback={<div className="md-box md-loading">편집기를 불러오는 중…</div>}>
          <MarkdownEditor value={description} onChange={setDescription} placeholder="세부 내용, 링크, 메모 등" />
        </Suspense>
      </div>
      {task && <p className="hint">마지막 수정: {new Date(task.updated_at).toLocaleString('ko-KR')}</p>}
    </Modal>
  )
}
