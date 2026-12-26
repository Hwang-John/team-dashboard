import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import type { Workspace } from '../hooks/useWorkspace'
import type { Member, Note, NoteComment, NoteReaction } from '../types'
import { NOTE_TTL_DAYS } from '../types'
import { Avatar } from './ui'
import { EMOJIS } from '../lib/emoji'
import { IconChevronDown, IconChevronUp, IconEdit, IconPin, IconTrash } from './icons'

// 서식 편집기·보기는 따로 불러옴 (불러오는 동안은 글자 그대로 표시)
const MarkdownEditor = lazy(() => import('./Markdown').then((m) => ({ default: m.MarkdownEditor })))
const MarkdownView = lazy(() => import('./Markdown').then((m) => ({ default: m.MarkdownView })))
const NOTE_MAX = 2000

const DAY = 86400_000
const COLLAPSE_KEY = 'td-notes-collapsed'

const fmt = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const expiresAt = (n: Note) => new Date(n.clock_at).getTime() + NOTE_TTL_DAYS * DAY

function leftLabel(n: Note, now: number) {
  const at = expiresAt(n)
  if (at - now < 3600_000) return '곧 자동 삭제'
  return `${fmt(new Date(at).toISOString())} 자동 삭제`
}

/** 이모지 반응 줄: 칩을 누르면 나도 남기고/해제, '+'로 이모지 고르기 */
function Reactions({ ws, note, me, reactions, nameOf }: { ws: Workspace; note: Note; me: Member; reactions: NoteReaction[]; nameOf: (id: string) => string }) {
  const [picking, setPicking] = useState(false)
  const groups = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const r of reactions) m.set(r.emoji, [...(m.get(r.emoji) ?? []), r.member_id])
    return [...m.entries()]
  }, [reactions])
  const toggle = (emoji: string) => {
    const on = !reactions.some((r) => r.emoji === emoji && r.member_id === me.id)
    void ws.toggleReaction(note.id, me.id, emoji, on)
  }
  return (
    <div className="rx-wrap">
      <div className="rx-row">
        {groups.map(([emoji, ids]) => {
          const mine = ids.includes(me.id)
          return (
            <button key={emoji} type="button" className={'rx' + (mine ? ' on' : '')} aria-pressed={mine} onClick={() => toggle(emoji)} title={ids.map(nameOf).join(', ') + (mine ? ' · 눌러서 해제' : '')} aria-label={`${emoji} ${ids.length}명${mine ? ', 내가 남김 (누르면 해제)' : ''}`}>
              <span className="rx-e">{emoji}</span>
              <span className="rx-n">{ids.length}</span>
            </button>
          )
        })}
        <button type="button" className={'rx rx-add' + (picking ? ' on' : '')} onClick={() => setPicking((v) => !v)} aria-expanded={picking} aria-label="이모지 남기기" title="이모지 남기기">☺+</button>
      </div>
      {picking && (
        <div className="rx-picker" role="group" aria-label="이모지 선택">
          {EMOJIS.map(({ e, name }) => {
            const mine = reactions.some((r) => r.emoji === e && r.member_id === me.id)
            return (
              <button key={e} type="button" className={mine ? 'on' : ''} title={name + (mine ? ' (내가 남김 · 눌러서 해제)' : '')} aria-label={name} aria-pressed={mine} onClick={() => { toggle(e); setPicking(false) }}>{e}</button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 댓글: 목록 + 입력. 삭제는 작성자 본인과 관리자만 */
function Comments({ ws, note, me, comments, memberMap }: { ws: Workspace; note: Note; me: Member; comments: NoteComment[]; memberMap: Map<string, Member> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    const v = text.trim()
    if (!v || busy) return
    setBusy(true)
    if (await ws.addComment(note.id, v)) setText('')
    setBusy(false)
  }
  return (
    <div className="cm-wrap">
      {comments.length > 0 && (
        <ul className="cm-list">
          {comments.map((c) => {
            const m = c.author_id ? memberMap.get(c.author_id) : undefined
            const who = m ?? ({ name: c.author_name || '?', color: '#94a3b8' } as Member)
            const canDelete = c.author_id === me.id || me.role === 'admin'
            return (
              <li key={c.id} className="cm">
                <Avatar member={who} size={20} />
                <div className="cm-main">
                  <div className="cm-meta"><b>{c.author_name || '알 수 없음'}</b><span>{fmt(c.created_at)}</span></div>
                  <p className="cm-text">{c.content}</p>
                </div>
                {canDelete && (
                  <button className="icon-btn danger-hover cm-del" onClick={() => confirm('이 댓글을 삭제할까요?') && ws.deleteComment(c.id)} aria-label="댓글 삭제" title={c.author_id === me.id ? '내 댓글 삭제' : '댓글 삭제 (관리자)'}>
                    <IconTrash size={14} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <form className="cm-form" onSubmit={(e) => { e.preventDefault(); void send() }}>
        <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="댓글 남기기" aria-label="댓글 입력" enterKeyHint="send" />
        <button className="btn primary" type="submit" disabled={!text.trim() || busy}>등록</button>
      </form>
    </div>
  )
}

function NoteItem({ ws, note, me, member, now, comments, reactions, memberMap }: { ws: Workspace; note: Note; me: Member; member?: Member; now: number; comments: NoteComment[]; reactions: NoteReaction[]; memberMap: Map<string, Member> }) {
  const [editing, setEditing] = useState(false)
  const [showComments, setShowComments] = useState(false)
  const nameOf = (id: string) => memberMap.get(id)?.name ?? '알 수 없음'
  const [text, setText] = useState(note.content)
  const [busy, setBusy] = useState(false)
  const mine = note.author_id === me.id
  const author = member ?? ({ name: note.author_name || '?', color: '#94a3b8' } as Member)

  const save = async () => {
    const v = text.trim()
    if (!v) return
    if (v === note.content) return setEditing(false)
    setBusy(true)
    if (await ws.editNote(note.id, v)) setEditing(false)
    setBusy(false)
  }
  const remove = async () => {
    if (!confirm(`${note.author_name}님의 메모를 삭제할까요?\n삭제하면 되돌릴 수 없어요.`)) return
    await ws.deleteNote(note.id)
  }

  return (
    <li className={'note' + (note.pinned ? ' pinned' : '')}>
      <div className="note-head">
        <Avatar member={author} size={24} />
        <div className="note-who">
          <b>{note.author_name || '알 수 없음'}{!member && note.author_name ? <span className="muted"> (나간 팀원)</span> : null}</b>
          <span>
            {fmt(note.created_at)}
            {note.edited_at && <> · 수정 {fmt(note.edited_at)}</>}
          </span>
        </div>
        {note.pinned && <span className="tag">고정</span>}
      </div>
      {editing ? (
        <div className="note-edit">
          <Suspense fallback={<div className="md-box md-loading small">불러오는 중…</div>}>
            <MarkdownEditor value={text} onChange={setText} maxLength={NOTE_MAX} compact autoFocus onSubmit={save} onCancel={() => { setText(note.content); setEditing(false) }} />
          </Suspense>
          <div className="note-edit-actions">
            <span className="hint">저장하면 자동 삭제가 {NOTE_TTL_DAYS}일 뒤로 다시 늘어나요</span>
            <button className="btn" onClick={() => { setText(note.content); setEditing(false) }}>취소</button>
            <button className="btn primary" onClick={save} disabled={!text.trim() || text.length > NOTE_MAX || busy}>저장</button>
          </div>
        </div>
      ) : (
        <div className="note-body">
          <Suspense fallback={<p className="note-plain">{note.content}</p>}>
            <MarkdownView text={note.content} />
          </Suspense>
        </div>
      )}
      {!editing && <Reactions ws={ws} note={note} me={me} reactions={reactions} nameOf={nameOf} />}
      {!editing && showComments && <Comments ws={ws} note={note} me={me} comments={comments} memberMap={memberMap} />}
      {!editing && (
        <div className="note-foot">
          <button type="button" className={'cm-toggle' + (showComments ? ' on' : '')} onClick={() => setShowComments((v) => !v)} aria-expanded={showComments}>💬 댓글{comments.length > 0 ? ` ${comments.length}` : ''}</button>
          <span className="note-left">{note.pinned ? '고정됨' : leftLabel(note, now)}</span>
          <button className={'icon-btn' + (note.pinned ? ' on' : '')} onClick={() => ws.pinNote(note.id, !note.pinned)} aria-pressed={note.pinned} aria-label={note.pinned ? '고정 해제' : '상단 고정'} title={note.pinned ? '고정 해제' : '상단 고정'}>
            <IconPin size={16} />
          </button>
          {mine && (
            <button className="icon-btn" onClick={() => { setText(note.content); setEditing(true) }} aria-label="수정" title="수정 (작성자만)">
              <IconEdit size={16} />
            </button>
          )}
          <button className="icon-btn danger-hover" onClick={remove} aria-label="삭제" title="삭제">
            <IconTrash size={16} />
          </button>
        </div>
      )}
    </li>
  )
}

/** '팀 공유사항' 게시판. 데스크톱은 왼쪽 메뉴 아래(sidebar), 휴대폰은 보드 위(board) */
export function NotesPanel({ ws, me, placement }: { ws: Workspace; me: Member; placement: 'sidebar' | 'board' }) {
  const key = COLLAPSE_KEY + '-' + placement
  const [collapsed, setCollapsed] = useState(() => {
    const v = localStorage.getItem(key)
    return v === null ? placement === 'board' : v === '1'
  })
  const toggle = () => {
    localStorage.setItem(key, collapsed ? '0' : '1')
    setCollapsed(!collapsed)
  }
  const [draft, setDraft] = useState('')
  const [composerKey, setComposerKey] = useState(0)
  const [posting, setPosting] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(t)
  }, [])

  const memberMap = useMemo(() => new Map(ws.members.map((m) => [m.id, m])), [ws.members])
  // 기한이 지난 메모는 서버가 지우기 전이라도 바로 숨김
  const notes = useMemo(
    () =>
      ws.notes
        .filter((n) => n.pinned || expiresAt(n) > now)
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
          const ka = a.pinned ? a.pinned_at ?? a.created_at : a.created_at
          const kb = b.pinned ? b.pinned_at ?? b.created_at : b.created_at
          return kb.localeCompare(ka)
        }),
    [ws.notes, now],
  )
  const pinnedCount = notes.filter((n) => n.pinned).length
  const commentsBy = useMemo(() => {
    const m = new Map<string, NoteComment[]>()
    for (const c of ws.noteComments) m.set(c.note_id, [...(m.get(c.note_id) ?? []), c])
    return m
  }, [ws.noteComments])
  const reactionsBy = useMemo(() => {
    const m = new Map<string, NoteReaction[]>()
    for (const r of ws.noteReactions) m.set(r.note_id, [...(m.get(r.note_id) ?? []), r])
    return m
  }, [ws.noteReactions])

  const post = async () => {
    const v = draft.trim()
    if (!v || posting) return
    setPosting(true)
    if (await ws.addNote(v)) {
      setDraft('')
      setComposerKey((k) => k + 1) // 입력칸 비우기
    }
    setPosting(false)
  }

  return (
    <section className={'notes-panel at-' + placement + (collapsed ? ' collapsed' : '')} aria-label="팀 공유사항">
      <div className="notes-head">
        <IconPin size={16} />
        <h3>팀 공유사항</h3>
        <span className="count">{notes.length}</span>
        {collapsed && pinnedCount > 0 && <span className="muted small">고정 {pinnedCount}</span>}
        <span className="spacer" />
        <button className="icon-btn" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? '펼치기' : '접기'} title={collapsed ? '펼치기' : '접기'}>
          {collapsed ? <IconChevronDown size={16} /> : <IconChevronUp size={16} />}
        </button>
      </div>
      {!collapsed && (
        <>
          <div className="notes-compose">
            <Suspense fallback={<div className="md-box md-loading small">불러오는 중…</div>}>
              <MarkdownEditor key={composerKey} value="" onChange={setDraft} maxLength={NOTE_MAX} compact placeholder="팀에 공유할 내용 (Ctrl+Enter 등록)" onSubmit={post} />
            </Suspense>
            <div className="notes-compose-foot">
              <span className="hint">고정 안 하면 {NOTE_TTL_DAYS}일 뒤 삭제</span>
              <button className="btn primary" onClick={post} disabled={!draft.trim() || draft.length > NOTE_MAX || posting}>{posting ? '등록 중…' : '등록'}</button>
            </div>
          </div>
          {notes.length === 0 ? (
            <p className="notes-empty muted">아직 공유된 내용이 없어요.</p>
          ) : (
            <ul className="notes-list">
              {notes.map((n) => (
                <NoteItem key={n.id + (n.edited_at ?? '')} ws={ws} note={n} me={me} member={n.author_id ? memberMap.get(n.author_id) : undefined} now={now} comments={commentsBy.get(n.id) ?? []} reactions={reactionsBy.get(n.id) ?? []} memberMap={memberMap} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
