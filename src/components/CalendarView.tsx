import { useMemo, useState } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import timeGridPlugin from '@fullcalendar/timegrid'
import interactionPlugin from '@fullcalendar/interaction'
import koLocale from '@fullcalendar/core/locales/ko'
import type { EventClickArg, EventInput } from '@fullcalendar/core'
import type { DateClickArg } from '@fullcalendar/interaction'
import type { Workspace } from '../hooks/useWorkspace'
import type { CalEvent, EventCategory, Member } from '../types'
import { CATEGORY_LABEL } from '../types'
import { api } from '../lib/api'
import { Field, Modal } from './ui'

const CATEGORY_ICON: Record<EventCategory, string> = { vacation: '🌴', work: '💼', meeting: '👥', other: '📌' }

const pad = (n: number) => String(n).padStart(2, '0')
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

type Draft = { event: CalEvent | null; date: Date }

function EventModal({ ws, me, draft, onClose }: { ws: Workspace; me: Member; draft: Draft; onClose: () => void }) {
  const ev = draft.event
  const readOnly = ev?.source === 'google'
  const atMidnight = draft.date.getHours() === 0 && draft.date.getMinutes() === 0
  const start0 = ev ? new Date(ev.start_at) : new Date(draft.date.getTime() + (atMidnight ? 9 * 3600_000 : 0))
  const end0 = ev ? new Date(ev.end_at) : new Date(start0.getTime() + 3600_000)
  // 종일 일정의 끝 날짜는 '다음날 0시'로 저장되므로 화면에는 하루 빼서 보여준다
  const endDay0 = ev?.all_day ? new Date(end0.getTime() - 86400_000) : end0

  const [title, setTitle] = useState(ev?.title ?? '')
  const [memberId, setMemberId] = useState(ev?.member_id ?? me.id)
  const [category, setCategory] = useState<EventCategory>(ev?.category ?? 'vacation')
  const [allDay, setAllDay] = useState(ev?.all_day ?? true)
  const [startDate, setStartDate] = useState(toDateInput(start0))
  const [endDate, setEndDate] = useState(toDateInput(endDay0))
  const [startTime, setStartTime] = useState(toLocalInput(start0))
  const [endTime, setEndTime] = useState(toLocalInput(end0))
  const [description, setDescription] = useState(ev?.description ?? '')

  const range = (): [Date, Date] | null => {
    if (allDay) {
      const s = new Date(startDate + 'T00:00:00')
      const e = new Date(endDate + 'T00:00:00')
      if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return null
      return [s, new Date(e.getTime() + 86400_000)]
    }
    const s = new Date(startTime)
    const e = new Date(endTime)
    if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return null
    return [s, e]
  }
  const r = range()
  const finalTitle = title.trim() || (category === 'vacation' ? '휴가' : '')

  const save = async () => {
    if (!r || !finalTitle) return
    const ok = await ws.saveEvent(
      { title: finalTitle, member_id: memberId || null, category, all_day: allDay, start_at: r[0].toISOString(), end_at: r[1].toISOString(), description },
      ev?.id,
    )
    if (ok) onClose()
  }
  const remove = async () => {
    if (!ev || !confirm('이 일정을 삭제할까요?')) return
    if (await ws.deleteEvent(ev.id)) onClose()
  }

  return (
    <Modal
      title={readOnly ? '구글 캘린더 일정' : ev ? '일정 수정' : '일정 추가'}
      onClose={onClose}
      footer={
        readOnly ? (
          <>
            <span className="muted small">구글 캘린더에서 가져온 일정은 구글 캘린더에서 수정하세요.</span>
            <span className="spacer" />
            <button className="btn" onClick={onClose}>닫기</button>
          </>
        ) : (
          <>
            {ev && <button className="btn danger-text" onClick={remove}>삭제</button>}
            <span className="spacer" />
            <button className="btn" onClick={onClose}>취소</button>
            <button className="btn primary" onClick={save} disabled={!r || !finalTitle}>저장</button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="plain">
        <div className="grid2">
          <Field label="팀원">
            <select value={memberId ?? ''} onChange={(e) => setMemberId(e.target.value)}>
              <option value="">팀 전체</option>
              {ws.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          <Field label="종류">
            <select value={category} onChange={(e) => setCategory(e.target.value as EventCategory)}>
              {(Object.keys(CATEGORY_LABEL) as EventCategory[]).map((c) => <option key={c} value={c}>{CATEGORY_ICON[c]} {CATEGORY_LABEL[c]}</option>)}
            </select>
          </Field>
        </div>
        <Field label="제목">
          <input value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} placeholder={category === 'vacation' ? '예: 연차, 오전 반차' : '예: 외부 미팅'} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> 종일
        </label>
        {allDay ? (
          <div className="grid2">
            <Field label="시작일"><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
            <Field label="종료일"><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
          </div>
        ) : (
          <div className="grid2">
            <Field label="시작"><input type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></Field>
            <Field label="종료"><input type="datetime-local" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></Field>
          </div>
        )}
        {!r && <p className="hint error">종료가 시작보다 빠를 수 없어요.</p>}
        <Field label="메모">
          <textarea rows={3} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </fieldset>
    </Modal>
  )
}

export function CalendarView({ ws, me }: { ws: Workspace; me: Member }) {
  const [hiddenMembers, setHiddenMembers] = useState<Set<string>>(new Set())
  const [hiddenCats, setHiddenCats] = useState<Set<EventCategory>>(new Set())
  const [showDue, setShowDue] = useState(true)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [syncing, setSyncing] = useState(false)
  const memberMap = useMemo(() => new Map(ws.members.map((m) => [m.id, m])), [ws.members])

  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set)
    if (n.has(v)) n.delete(v)
    else n.add(v)
    return n
  }

  const events: EventInput[] = useMemo(() => {
    const list: EventInput[] = ws.events
      .filter((e) => !(e.member_id && hiddenMembers.has(e.member_id)) && !hiddenCats.has(e.category))
      .map((e) => {
        const m = e.member_id ? memberMap.get(e.member_id) : undefined
        const color = m?.color ?? '#475569'
        return {
          id: e.id,
          title: `${CATEGORY_ICON[e.category]} ${m ? m.name + ' · ' : ''}${e.title}`,
          start: e.start_at,
          end: e.end_at,
          allDay: e.all_day,
          backgroundColor: e.category === 'vacation' ? color : color + '22',
          borderColor: color,
          textColor: e.category === 'vacation' ? '#fff' : '#0f172a',
          classNames: [e.source === 'google' ? 'ev-google' : 'ev-manual', `ev-${e.category}`],
          extendedProps: { kind: 'event' },
        }
      })
    if (showDue) {
      for (const t of ws.tasks) {
        if (!t.due_date || (t.assignee_id && hiddenMembers.has(t.assignee_id))) continue
        const col = ws.columns.find((c) => c.id === t.column_id)
        if (col && /완료|done/i.test(col.name)) continue
        const m = t.assignee_id ? memberMap.get(t.assignee_id) : undefined
        list.push({
          id: 'task:' + t.id,
          title: `⏰ ${t.title}${m ? ' (' + m.name + ')' : ''}`,
          start: t.due_date,
          allDay: true,
          backgroundColor: '#fff',
          borderColor: '#dc2626',
          textColor: '#b91c1c',
          classNames: ['ev-due'],
          extendedProps: { kind: 'task' },
        })
      }
    }
    return list
  }, [ws.events, ws.tasks, ws.columns, hiddenMembers, hiddenCats, showDue, memberMap])

  const onEventClick = (arg: EventClickArg) => {
    if (arg.event.extendedProps.kind === 'task') return
    const ev = ws.events.find((e) => e.id === arg.event.id)
    if (ev) setDraft({ event: ev, date: new Date(ev.start_at) })
  }
  const onDateClick = (arg: DateClickArg) => setDraft({ event: null, date: arg.date })

  const [goormEmail, setGoormEmail] = useState(me.calendar_email ?? localStorage.getItem('td-goorm-email') ?? '')
  const goormOk = /^[^@\s]+@goorm\.io$/i.test(goormEmail.trim())
  const connect = async () => {
    if (!goormOk) return ws.showError('회사 이메일(@goorm.io)을 입력해 주세요.')
    localStorage.setItem('td-goorm-email', goormEmail.trim().toLowerCase())
    try {
      window.location.href = await api.startCalendarConnect(goormEmail.trim().toLowerCase())
    } catch (e) {
      ws.showError(e instanceof Error ? e.message : '연결을 시작하지 못했습니다.')
    }
  }
  const disconnect = async () => {
    if (!confirm('내 구글 캘린더 연결을 해제할까요? 가져온 일정도 대시보드에서 삭제됩니다.')) return
    await ws.run(() => api.disconnectCalendar())
  }
  const syncNow = async () => {
    setSyncing(true)
    await ws.run(() => api.syncCalendars())
    setSyncing(false)
  }

  const lastSync = ws.members.map((m) => m.calendar_synced_at).filter(Boolean).sort().pop()

  return (
    <div className="page calendar-page">
      <aside className="cal-side">
        <div className="panel">
          <h4>내 구글 캘린더</h4>
          {me.calendar_connected ? (
            <>
              <p className="status ok">● 연결됨</p>
              {me.calendar_email && <p className="muted small">{me.calendar_email}</p>}
              {me.calendar_error && <p className="hint error">{me.calendar_error}</p>}
              <button className="btn small" onClick={disconnect}>연결 해제</button>
            </>
          ) : (
            <>
              {me.calendar_error && <p className="hint error">{me.calendar_error}</p>}
              <ol className="steps">
                <li>
                  회사 계정으로{' '}
                  <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noopener noreferrer">구글 캘린더 설정</a> → 내 캘린더 → <b>특정 사용자와 공유</b>에{' '}
                  <b>{me.email}</b> 추가, 권한 <b>‘모든 일정 세부정보 보기’</b>
                </li>
                <li>
                  아래에 회사 이메일 입력
                  <input className="mini-input" type="email" placeholder="name@goorm.io" value={goormEmail} onChange={(e) => setGoormEmail(e.target.value)} />
                </li>
                <li>
                  연결 버튼 → <b>{me.email}</b> 계정 선택 → ‘캘린더 보기’ 체크 후 계속
                </li>
              </ol>
              <button className="btn primary small" onClick={connect} disabled={!goormOk}>goorm 캘린더 연결</button>
              <p className="hint">비공개 일정은 ‘바쁨’으로만 표시돼요. 회사 캘린더에서 공유를 해제하면 언제든 끊을 수 있어요.</p>
            </>
          )}
          <hr />
          <button className="btn small" onClick={syncNow} disabled={syncing}>{syncing ? '동기화 중…' : '↻ 전체 지금 동기화'}</button>
          {lastSync && <p className="muted small">마지막: {new Date(lastSync).toLocaleString('ko-KR')}</p>}
        </div>

        <div className="panel">
          <h4>팀원</h4>
          {ws.members.map((m) => (
            <label key={m.id} className="check">
              <input type="checkbox" checked={!hiddenMembers.has(m.id)} onChange={() => setHiddenMembers((s) => toggle(s, m.id))} />
              <span className="dot" style={{ background: m.color }} /> {m.name}
              {m.calendar_connected && <span className="g-badge" title="구글 캘린더 연결됨">G</span>}
            </label>
          ))}
        </div>

        <div className="panel">
          <h4>표시</h4>
          {(Object.keys(CATEGORY_LABEL) as EventCategory[]).map((c) => (
            <label key={c} className="check">
              <input type="checkbox" checked={!hiddenCats.has(c)} onChange={() => setHiddenCats((s) => toggle(s, c))} />
              {CATEGORY_ICON[c]} {CATEGORY_LABEL[c]}
            </label>
          ))}
          <label className="check">
            <input type="checkbox" checked={showDue} onChange={(e) => setShowDue(e.target.checked)} /> ⏰ 업무 마감일
          </label>
        </div>
        <button className="btn primary" onClick={() => setDraft({ event: null, date: new Date(new Date().setHours(0, 0, 0, 0)) })}>+ 일정 추가</button>
      </aside>

      <div className="cal-main">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          locale={koLocale}
          initialView="dayGridMonth"
          headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay' }}
          height="auto"
          dayMaxEvents={4}
          nowIndicator
          dayCellContent={(arg) => arg.dayNumberText.replace('일', '')}
          events={events}
          eventClick={onEventClick}
          dateClick={onDateClick}
          eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
        />
      </div>

      {draft && <EventModal ws={ws} me={me} draft={draft} onClose={() => setDraft(null)} />}
    </div>
  )
}
