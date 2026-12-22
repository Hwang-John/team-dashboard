import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { appUrl } from '../lib/supabase'
import type { Team } from '../types'
import { Field, Modal } from './ui'
import { useShell } from './shell'
import { IconPlus, IconSettings } from './icons'

/** 서비스 운영자 전용: 새 팀 만들기 + 팀 이름 변경 */
export function TeamsModal({ teams, onChanged, onClose }: { teams: Team[]; onChanged: () => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState('')
  const [leader, setLeader] = useState('')
  const [email, setEmail] = useState('')
  const [names, setNames] = useState<Record<string, string>>({})
  const [deleting, setDeleting] = useState<string | null>(null)
  const [confirmName, setConfirmName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      await onChanged()
      setMsg({ ok: true, text: done })
      return true
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : '요청에 실패했습니다.' })
      return false
    } finally {
      setBusy(false)
    }
  }
  const create = async () => {
    const ok = await act(
      () => api.createTeam(name.trim(), leader.trim(), email.trim().toLowerCase()),
      `‘${name.trim()}’ 팀을 만들었어요. ${leader.trim()} 님에게 ${appUrl()} 주소를 보내고 ${email.trim().toLowerCase()} 계정으로 로그인하라고 알려 주세요.`,
    )
    if (ok) {
      setName('')
      setLeader('')
      setEmail('')
    }
  }
  const rename = async (t: Team) => {
    const next = (names[t.id] ?? '').trim()
    if (await act(() => api.renameTeam(t.id, next), `팀 이름을 ‘${next}’(으)로 바꿨어요.`)) setNames(({ [t.id]: _done, ...rest }) => rest)
  }

  const remove = async (t: Team) => {
    if (await act(() => api.deleteTeam(t.id, confirmName), `‘${t.name}’ 팀을 삭제했어요. ${purgeDate(new Date().toISOString())}까지는 복구할 수 있어요.`)) {
      setDeleting(null)
      setConfirmName('')
    }
  }
  const restore = (t: Team) => act(() => api.restoreTeam(t.id), `‘${t.name}’ 팀을 복구했어요.`)
  const sorted = [...teams].sort((a, b) => Number(!!a.deleted_at) - Number(!!b.deleted_at))

  return (
    <Modal title="팀 관리" onClose={onClose}>
      {msg && <p className={'hint' + (msg.ok ? '' : ' error')} role="status">{msg.text}</p>}
      <ul className="team-list">
        {sorted.map((t) => {
          const value = names[t.id] ?? t.name
          if (t.deleted_at) {
            return (
              <li key={t.id} className="team-deleted">
                <span className="team-deleted-name">{t.name}</span>
                <span className="muted small">삭제됨 · {purgeDate(t.deleted_at)} 완전 삭제</span>
                <button className="btn small" disabled={busy} onClick={() => restore(t)}>복구</button>
              </li>
            )
          }
          return (
            <li key={t.id}>
              <input value={value} maxLength={40} aria-label={`${t.name} 팀 이름`} onChange={(e) => setNames({ ...names, [t.id]: e.target.value })} />
              {value.trim() && value.trim() !== t.name ? (
                <button className="btn small" disabled={busy} onClick={() => rename(t)}>이름 저장</button>
              ) : (
                <span className="muted small">{t.member_count}명{!t.member && ' · 소속 아님'}</span>
              )}
              {!t.member && deleting !== t.id && (
                <button className="btn small danger-text" disabled={busy} onClick={() => { setDeleting(t.id); setConfirmName(''); setMsg(null) }}>삭제</button>
              )}
              {deleting === t.id && (
                <div className="team-confirm" role="group" aria-label={`${t.name} 팀 삭제 확인`}>
                  <p className="hint error">
                    삭제하면 이 팀 사람들은 바로 들어올 수 없고 캘린더 동기화도 멈춰요. 30일 동안은 여기서 복구할 수 있고, 그 뒤에는 업무·일정·팀원 정보가 모두 지워져요.
                  </p>
                  <input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={t.name} aria-label="확인을 위해 팀 이름 입력" autoFocus />
                  <div className="team-confirm-actions">
                    <button className="btn small" onClick={() => setDeleting(null)}>취소</button>
                    <button className="btn small danger" disabled={busy || confirmName.trim() !== t.name} onClick={() => remove(t)}>팀 삭제</button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <h3 className="team-new-title">새 팀 만들기</h3>
      <Field label="팀 이름">
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="예: 마케팅팀" />
      </Field>
      <div className="grid2">
        <Field label="팀장 이름">
          <input value={leader} maxLength={50} onChange={(e) => setLeader(e.target.value)} placeholder="홍길동" />
        </Field>
        <Field label="팀장 로그인용 구글 이메일">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" />
        </Field>
      </div>
      <p className="hint">팀장이 그 팀의 관리자가 되어 팀원과 섹션을 직접 관리해요. 소속되지 않은 팀의 업무와 일정은 이 화면에서 볼 수 없어요.</p>
      <button className="btn primary" onClick={create} disabled={busy || !name.trim() || !leader.trim() || !emailOk}>
        <IconPlus size={16} /> 팀 만들기
      </button>
    </Modal>
  )
}

/** 완전 삭제 예정일 (삭제 후 30일) */
function purgeDate(deletedAt: string) {
  const d = new Date(new Date(deletedAt).getTime() + 30 * 86400_000)
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

/** 현재 팀 이름 + (여러 팀 소속이면) 팀 전환 + (운영자면) 팀 관리 */
export function TeamSwitcher() {
  const { team, teams, owner, switchTeam, openTeams } = useShell()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  const mine = teams.filter((t) => t.member)
  if (mine.length < 2 && !owner) return <div className="team-name">{team.name}</div>
  return (
    <div className="team-switch" ref={ref}>
      <button className="team-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={`현재 팀 ${team.name}, 팀 메뉴 열기`}>
        <span>{team.name}</span> <i aria-hidden="true">▾</i>
      </button>
      {open && (
        <div className="team-pop">
          {mine.map((t) => (
            <button key={t.id} className={'me-pop-item' + (t.id === team.id ? ' on' : '')} aria-current={t.id === team.id || undefined} onClick={() => { setOpen(false); switchTeam(t.id) }}>
              {t.name}
            </button>
          ))}
          {owner && <button className="me-pop-item team-manage" onClick={() => { setOpen(false); openTeams() }}><IconSettings size={16} /> 팀 관리 · 새 팀</button>}
        </div>
      )}
    </div>
  )
}
