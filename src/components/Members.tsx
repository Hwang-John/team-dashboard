import { useMemo, useState } from 'react'
import type { Workspace } from '../hooks/useWorkspace'
import type { Member, Role } from '../types'
import { PALETTE } from '../types'
import { Avatar, ColorPicker, Field, Modal } from './ui'

function MemberModal({ ws, member, onClose }: { ws: Workspace; member: Member | null; onClose: () => void }) {
  const [name, setName] = useState(member?.name ?? '')
  const [email, setEmail] = useState(member?.email ?? '')
  const [role, setRole] = useState<Role>(member?.role ?? 'member')
  const [color, setColor] = useState(member?.color ?? PALETTE[ws.members.length % PALETTE.length])
  const emailOk = !email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())

  const save = async () => {
    if (!name.trim() || !emailOk) return
    const ok = await ws.saveMember({ name: name.trim(), email: email.trim().toLowerCase() || null, role, color }, member?.id)
    if (ok) onClose()
  }
  const remove = async () => {
    if (!member || !confirm(`'${member.name}' 님을 팀에서 삭제할까요?\n담당 업무는 '미배정'이 되고, 대시보드 접속 권한이 사라집니다.`)) return
    if (await ws.deleteMember(member.id)) onClose()
  }
  return (
    <Modal
      title={member ? '팀원 정보 수정' : '팀원 추가'}
      onClose={onClose}
      footer={
        <>
          {member && <button className="btn danger-text" onClick={remove}>삭제</button>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>취소</button>
          <button className="btn primary" onClick={save} disabled={!name.trim() || !emailOk}>저장</button>
        </>
      }
    >
      <Field label="이름">
        <input value={name} maxLength={50} autoFocus onChange={(e) => setName(e.target.value)} placeholder="홍길동" />
      </Field>
      <Field label="로그인용 구글 이메일 (개인 gmail 가능)">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" />
      </Field>
      {!emailOk && <p className="hint error">이메일 형식을 확인해 주세요.</p>}
      <p className="hint">여기 등록된 이메일의 구글 계정만 대시보드에 로그인할 수 있어요. 이메일을 비워 두면 담당자 지정용으로만 쓰입니다. 캘린더는 본인이 로그인 후 ‘캘린더’ 탭에서 goorm.io 계정으로 따로 연결해요.</p>
      <Field label="권한">
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="member">팀원 — 업무·일정 편집</option>
          <option value="admin">관리자 — 팀원·섹션 관리까지</option>
        </select>
      </Field>
      <Field label="표시 색상">
        <ColorPicker value={color} onChange={setColor} />
      </Field>
    </Modal>
  )
}

export function Members({ ws, me }: { ws: Workspace; me: Member }) {
  const isAdmin = me.role === 'admin'
  const [editing, setEditing] = useState<Member | 'new' | null>(null)

  const doneIds = useMemo(() => new Set(ws.columns.filter((c) => /완료|done/i.test(c.name)).map((c) => c.id)), [ws.columns])
  const today = new Date().toISOString().slice(0, 10)

  const stats = useMemo(() => {
    const byMember = new Map<string | null, { open: number; overdue: number; perColumn: Record<string, number> }>()
    for (const t of ws.tasks) {
      const s = byMember.get(t.assignee_id) ?? { open: 0, overdue: 0, perColumn: {} }
      s.perColumn[t.column_id] = (s.perColumn[t.column_id] ?? 0) + 1
      if (!doneIds.has(t.column_id)) {
        s.open++
        if (t.due_date && t.due_date < today) s.overdue++
      }
      byMember.set(t.assignee_id, s)
    }
    return byMember
  }, [ws.tasks, doneIds, today])

  const onVacationToday = useMemo(() => {
    const now = Date.now()
    return new Set(
      ws.events.filter((e) => e.category === 'vacation' && new Date(e.start_at).getTime() <= now && new Date(e.end_at).getTime() > now).map((e) => e.member_id),
    )
  }, [ws.events])

  const maxOpen = Math.max(1, ...ws.members.map((m) => stats.get(m.id)?.open ?? 0))
  const unassigned = stats.get(null)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>팀원 · 업무 현황</h2>
          <p className="muted">누가 얼마나 맡고 있는지 한눈에 보고 업무를 나눠 보세요.</p>
        </div>
        <span className="spacer" />
        {isAdmin && <button className="btn primary" onClick={() => setEditing('new')}>+ 팀원 추가</button>}
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>팀원</th>
              <th>진행 중인 업무량</th>
              {ws.columns.map((c) => (
                <th key={c.id} className="num"><span className="dot" style={{ background: c.color }} /> {c.name}</th>
              ))}
              <th className="num">마감 지남</th>
              <th>구글 캘린더</th>
              {isAdmin && <th />}
            </tr>
          </thead>
          <tbody>
            {ws.members.map((m) => {
              const s = stats.get(m.id)
              return (
                <tr key={m.id}>
                  <td>
                    <div className="who">
                      <Avatar member={m} size={30} />
                      <div>
                        <div className="name">
                          {m.name} {m.role === 'admin' && <span className="tag">관리자</span>} {m.id === me.id && <span className="tag soft">나</span>}
                          {onVacationToday.has(m.id) && <span className="tag vac">오늘 휴가</span>}
                        </div>
                        <div className="muted small">{m.email ?? '이메일 없음 (로그인 불가)'}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="load">
                      <div className="load-bar"><span style={{ width: `${((s?.open ?? 0) / maxOpen) * 100}%`, background: m.color }} /></div>
                      <b>{s?.open ?? 0}</b>
                    </div>
                  </td>
                  {ws.columns.map((c) => <td key={c.id} className="num">{s?.perColumn[c.id] ?? 0}</td>)}
                  <td className={'num' + (s?.overdue ? ' danger' : '')}>{s?.overdue ?? 0}</td>
                  <td>
                    {m.calendar_connected ? (
                      <span className="status ok" title={m.calendar_synced_at ? `마지막 동기화 ${new Date(m.calendar_synced_at).toLocaleString('ko-KR')}` : ''}>
                        ● 연결됨{m.calendar_email && <span className="muted small"> ({m.calendar_email})</span>}
                      </span>
                    ) : m.calendar_error ? (
                      <span className="status err" title={m.calendar_error}>● 오류</span>
                    ) : (
                      <span className="status off">○ 미연결</span>
                    )}
                  </td>
                  {isAdmin && (
                    <td><button className="btn small" onClick={() => setEditing(m)}>수정</button></td>
                  )}
                </tr>
              )
            })}
            {unassigned && (
              <tr className="muted-row">
                <td><div className="who"><Avatar size={30} /><div className="name">미배정</div></div></td>
                <td><b>{unassigned.open}</b></td>
                {ws.columns.map((c) => <td key={c.id} className="num">{unassigned.perColumn[c.id] ?? 0}</td>)}
                <td className={'num' + (unassigned.overdue ? ' danger' : '')}>{unassigned.overdue}</td>
                <td />
                {isAdmin && <td />}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">‘완료’라는 이름이 들어간 섹션의 업무는 진행 중 업무량에서 빠집니다. 구글 캘린더 연결은 각 팀원이 본인 계정으로 로그인해 ‘캘린더’ 탭에서 직접 합니다.</p>

      {editing && <MemberModal ws={ws} member={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
