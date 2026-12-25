import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import type { Workspace } from '../hooks/useWorkspace'
import type { Contact, Member, Role } from '../types'
import { PALETTE } from '../types'
import { Avatar, ColorPicker, Field, Modal } from './ui'
import { PageHeader } from './shell'
import { IconPlus } from './icons'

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

/** 팀원 프로필 보기: 사진·기본 정보는 모두에게, 연락처(전화·주소·메일)는 본인과 관리자에게만 보인다 */
function MemberProfile({ member, canSeeContact, canEdit, onEdit, onClose }: { member: Member; canSeeContact: boolean; canEdit: boolean; onEdit: () => void; onClose: () => void }) {
  const [contact, setContact] = useState<Contact | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!canSeeContact) return
    let alive = true
    api.myContact(member.id).then((c) => alive && setContact(c)).catch((e) => alive && setError(e instanceof Error ? e.message : '연락처를 불러오지 못했어요.'))
    return () => { alive = false }
  }, [member.id, canSeeContact])
  const row = (label: string, value?: string | null, href?: string) => (
    <div className="pf-row"><span className="pf-label">{label}</span><span className="pf-value">{value ? (href ? <a href={href}>{value}</a> : value) : <i className="muted">등록 안 됨</i>}</span></div>
  )
  return (
    <Modal
      title="팀원 프로필"
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          {canEdit && <button className="btn" onClick={onEdit}>권한·정보 수정</button>}
          <button className="btn primary" onClick={onClose}>닫기</button>
        </>
      }
    >
      <div className="pf-head">
        <Avatar member={member} size={84} />
        <div>
          <div className="pf-name">{member.name}</div>
          <div className="pf-tags">{member.role === 'admin' ? <span className="tag">관리자</span> : <span className="tag soft">팀원</span>}</div>
        </div>
      </div>
      <div className="pf-list">
        {row('로그인 이메일', member.email, member.email ? `mailto:${member.email}` : undefined)}
        {canSeeContact && (
          <>
            {row('연락용 이메일', contact?.contact_email, contact?.contact_email ? `mailto:${contact.contact_email}` : undefined)}
            {row('전화번호', contact?.phone, contact?.phone ? `tel:${contact.phone.replace(/[^0-9+]/g, '')}` : undefined)}
            {row('주소', contact?.address)}
          </>
        )}
      </div>
      {error && <p className="hint error" role="alert">{error}</p>}
      {!canSeeContact && <p className="hint">전화번호·주소는 본인과 팀 관리자만 볼 수 있어요.</p>}
    </Modal>
  )
}

export function Members({ ws, me }: { ws: Workspace; me: Member }) {
  const isAdmin = me.role === 'admin'
  const [editing, setEditing] = useState<Member | 'new' | null>(null)
  const [viewing, setViewing] = useState<Member | null>(null)

  const doneIds = useMemo(() => new Set(ws.columns.filter((c) => /완료|done/i.test(c.name)).map((c) => c.id)), [ws.columns])
  // 내 컴퓨터 기준 날짜 (toISOString은 세계 표준시라 한국 0~9시에 어제 날짜가 됨)
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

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
      <PageHeader
        title="팀원 · 현황"
        sub="누가 얼마나 맡고 있는지 한눈에 보고 업무를 나눠 보세요."
        actions={isAdmin && <button className="btn primary" style={{ minHeight: 40 }} onClick={() => setEditing('new')}><IconPlus size={16} /> <span className="only-desktop">팀원 </span>추가</button>}
      />

      {/* 휴대폰: 표 대신 카드 목록 */}
      <ul className="m-list only-mobile">
        {ws.members.map((m) => {
          const s = stats.get(m.id)
          return (
            <li key={m.id} className="m-card">
              <div className="row clickable" role="button" tabIndex={0} onClick={() => setViewing(m)} onKeyDown={(e) => e.key === 'Enter' && setViewing(m)}>
                <Avatar member={m} size={36} />
                <div className="spacer" style={{ minWidth: 0 }}>
                  <div className="who"><span className="name">{m.name} {m.role === 'admin' && <span className="tag">관리자</span>} {m.id === me.id && <span className="tag soft">나</span>} {onVacationToday.has(m.id) && <span className="tag vac">오늘 휴가</span>}</span></div>
                  <div className="muted small" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.email ?? '이메일 없음 (로그인 불가)'}</div>
                </div>
                {isAdmin && <button className="btn small" style={{ minHeight: 36 }} onClick={(e) => { e.stopPropagation(); setEditing(m) }}>수정</button>}
              </div>
              <div className="load">
                <div className="load-bar"><span style={{ width: `${((s?.open ?? 0) / maxOpen) * 100}%`, background: m.color }} /></div>
                <b>진행 {s?.open ?? 0}</b>
              </div>
              <div className="m-stats">
                {ws.columns.map((c) => <span key={c.id}><i className="dot" style={{ background: c.color }} />{c.name} <b>{s?.perColumn[c.id] ?? 0}</b></span>)}
                {!!s?.overdue && <span className="danger">마감 지남 <b>{s.overdue}</b></span>}
                <span className={'status ' + (m.calendar_connected ? 'ok' : m.calendar_error ? 'err' : 'off')}>{m.calendar_connected ? '● 캘린더 연결' : m.calendar_error ? '● 캘린더 오류' : '○ 캘린더 미연결'}</span>
              </div>
            </li>
          )
        })}
        {unassigned && (
          <li className="m-card">
            <div className="row"><Avatar size={36} /><b className="spacer">미배정</b><b>진행 {unassigned.open}</b></div>
          </li>
        )}
      </ul>

      <div className="table-wrap only-desktop">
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
                <tr key={m.id} className="clickable-row" onClick={() => setViewing(m)}>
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
                    <td><button className="btn small" onClick={(e) => { e.stopPropagation(); setEditing(m) }}>수정</button></td>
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
      <p className="hint">팀원을 누르면 프로필을 볼 수 있어요. ‘완료’라는 이름이 들어간 섹션의 업무는 진행 중 업무량에서 빠집니다. 구글 캘린더 연결은 각 팀원이 본인 계정으로 로그인해 ‘캘린더’ 탭에서 직접 합니다.</p>

      {viewing && <MemberProfile member={ws.members.find((x) => x.id === viewing.id) ?? viewing} canSeeContact={isAdmin || viewing.id === me.id} canEdit={isAdmin} onEdit={() => { setEditing(viewing); setViewing(null) }} onClose={() => setViewing(null)} />}
      {editing && <MemberModal ws={ws} member={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
