import { useMemo, useRef, useState } from 'react'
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
import { Avatar, Field, Modal, useGuardedClose } from './ui'
import { TaskModal } from './TaskModal'
import { isDoneColumn } from '../lib/archive'
import { useIsMobile } from '../hooks/useIsMobile'
import { PageHeader } from './shell'
import { IconChevronLeft, IconChevronRight, IconPlus, IconSettings, IconSync } from './icons'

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
  const close = useGuardedClose([title, memberId, category, allDay, startDate, endDate, startTime, endTime, description], onClose)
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
      onClose={readOnly ? onClose : close}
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
            <button className="btn" onClick={close}>취소</button>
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

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토']
const fmtTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

type Filters = {
  hiddenMembers: Set<string>
  hiddenCats: Set<EventCategory>
  showDue: boolean
}

/** 구글 캘린더 연결 안내 + 동기화 (데스크톱 사이드, 모바일 설정 시트 공통) */
function ConnectPanel({ ws, me }: { ws: Workspace; me: Member }) {
  const [syncing, setSyncing] = useState(false)
  const [goormEmail, setGoormEmail] = useState(me.calendar_email ?? localStorage.getItem('td-goorm-email') ?? '')
  const goormOk = /^[^@\s]+@goorm\.io$/i.test(goormEmail.trim())
  const connect = async () => {
    if (!goormOk) return ws.showError('회사 이메일(@goorm.io)을 입력해 주세요.')
    localStorage.setItem('td-goorm-email', goormEmail.trim().toLowerCase())
    try {
      window.location.href = await api.startCalendarConnect(ws.teamId, goormEmail.trim().toLowerCase())
    } catch (e) {
      ws.showError(e instanceof Error ? e.message : '연결을 시작하지 못했습니다.')
    }
  }
  const disconnect = async () => {
    if (!confirm('내 구글 캘린더 연결을 해제할까요? 가져온 일정도 대시보드에서 삭제됩니다.')) return
    await ws.run(() => api.disconnectCalendar(ws.teamId))
  }
  const syncNow = async () => {
    setSyncing(true)
    await ws.run(() => api.syncCalendars(ws.teamId))
    setSyncing(false)
  }
  const lastSync = ws.members.map((m) => m.calendar_synced_at).filter(Boolean).sort().pop()

  return (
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
      <button className="btn small" onClick={syncNow} disabled={syncing}><IconSync size={14} /> {syncing ? '동기화 중…' : '전체 지금 동기화'}</button>
      {lastSync && <p className="muted small">마지막: {new Date(lastSync).toLocaleString('ko-KR')}</p>}
    </div>
  )
}

function KindPanel({ f, setF }: { f: Filters; setF: (f: Filters) => void }) {
  return (
    <div className="panel">
      <h4>표시</h4>
      {(Object.keys(CATEGORY_LABEL) as EventCategory[]).map((c) => (
        <label key={c} className="check">
          <input type="checkbox" checked={!f.hiddenCats.has(c)} onChange={() => setF({ ...f, hiddenCats: toggle(f.hiddenCats, c) })} />
          {CATEGORY_ICON[c]} {CATEGORY_LABEL[c]}
        </label>
      ))}
      <label className="check">
        <input type="checkbox" checked={f.showDue} onChange={(e) => setF({ ...f, showDue: e.target.checked })} /> ⏰ 업무 마감일
      </label>
    </div>
  )
}

function toggle<T>(set: Set<T>, v: T) {
  const n = new Set(set)
  if (n.has(v)) n.delete(v)
  else n.add(v)
  return n
}

/** 캘린더에 그릴 항목(일정 + 업무 마감일)을 하나의 모양으로 */
type Item = {
  key: string
  start: Date
  end: Date // 끝(포함 안 함). 종일은 다음날 0시
  allDay: boolean
  title: string
  sub: string
  color: string
  tag: string
  tagCls: string
  event?: CalEvent
}

function useItems(ws: Workspace, f: Filters): Item[] {
  return useMemo(() => {
    const memberMap = new Map(ws.members.map((m) => [m.id, m]))
    const list: Item[] = []
    for (const e of ws.events) {
      if ((e.member_id && f.hiddenMembers.has(e.member_id)) || f.hiddenCats.has(e.category)) continue
      const m = e.member_id ? memberMap.get(e.member_id) : undefined
      const start = new Date(e.start_at)
      const end = new Date(e.end_at)
      const lastDay = e.all_day ? addDays(end, -1) : end
      const multi = !sameDay(start, lastDay)
      const range = multi ? ` · ${start.getMonth() + 1}/${start.getDate()} – ${lastDay.getMonth() + 1}/${lastDay.getDate()}` : ''
      list.push({
        key: e.id, start, end: end > start ? end : new Date(start.getTime() + 1), allDay: e.all_day,
        title: e.category === 'vacation' && m ? `${m.name} ${e.title}` : e.title,
        sub: `${m?.name ?? '팀 전체'}${e.source === 'google' ? ' · 구글 캘린더' : ''}${range}`,
        color: m?.color ?? '#475569', tag: CATEGORY_LABEL[e.category], tagCls: e.category, event: e,
      })
    }
    if (f.showDue) {
      for (const t of ws.tasks) {
        if (!t.due_date || (t.assignee_id && f.hiddenMembers.has(t.assignee_id))) continue
        const col = ws.columns.find((c) => c.id === t.column_id)
        if (col && isDoneColumn(col)) continue
        const m = t.assignee_id ? memberMap.get(t.assignee_id) : undefined
        const start = new Date(t.due_date + 'T00:00:00')
        list.push({
          key: 'task:' + t.id, start, end: addDays(start, 1), allDay: true, title: t.title,
          sub: `${m ? m.name + ' 담당' : '미배정'}${col ? ' · ' + col.name : ''}`,
          color: m?.color ?? '#94a3b8', tag: '마감', tagCls: 'due',
        })
      }
    }
    // 종일(휴가 먼저) → 마감 → 시간순
    const rank = (i: Item) => (i.tagCls === 'due' ? 1 : i.allDay ? (i.tagCls === 'vacation' ? 0 : 0.5) : 2)
    return list.sort((a, b) => rank(a) - rank(b) || a.start.getTime() - b.start.getTime())
  }, [ws.events, ws.tasks, ws.columns, ws.members, f])
}

function AgendaItem({ item, day, onOpen, onOpenTask }: { item: Item; day: Date; onOpen: (e: CalEvent) => void; onOpenTask: (key: string) => void }) {
  const t = item.tagCls === 'due' ? ['마감', ''] : item.allDay ? ['종일', ''] : [sameDay(item.start, day) ? fmtTime(item.start) : '계속', sameDay(item.end, day) || item.end < addDays(day, 1) ? fmtTime(item.end) : '']
  const body = (
    <>
      <span className="ag-time"><span>{t[0]}</span>{t[1] && <span>{t[1]}</span>}</span>
      <span className="ag-dot" style={{ background: item.color }} />
      <span className="ag-main"><b>{item.title}</b><span>{item.sub}</span></span>
      <span className={'ag-tag ' + item.tagCls}>{item.tag}</span>
    </>
  )
  const cls = 'ag-item' + (item.tagCls === 'vacation' ? ' vac' : '')
  return (
    <button className={cls} onClick={() => (item.event ? onOpen(item.event) : onOpenTask(item.key))}>{body}</button>
  )
}

function MobileCalendar({ ws, me, f, setF, onAdd, onOpen, onOpenTask }: { ws: Workspace; me: Member; f: Filters; setF: (f: Filters) => void; onAdd: (d: Date) => void; onOpen: (e: CalEvent) => void; onOpenTask: (key: string) => void }) {
  const today = startOfDay(new Date())
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1))
  const [sel, setSel] = useState(today)
  const [view, setView] = useState<'month' | 'list'>(() => (localStorage.getItem('td-mcal-view') === 'list' ? 'list' : 'month'))
  const [settings, setSettings] = useState(false)
  const items = useItems(ws, f)
  const touchX = useRef<number | null>(null)

  const on = (d: Date) => {
    const s = d.getTime()
    const e = addDays(d, 1).getTime()
    return items.filter((i) => i.start.getTime() < e && i.end.getTime() > s)
  }
  const changeView = (v: 'month' | 'list') => {
    localStorage.setItem('td-mcal-view', v)
    setView(v)
  }
  const goMonth = (delta: number) => {
    const m = new Date(month.getFullYear(), month.getMonth() + delta, 1)
    setMonth(m)
    setSel(m.getFullYear() === today.getFullYear() && m.getMonth() === today.getMonth() ? today : m)
  }
  const goToday = () => {
    setMonth(new Date(today.getFullYear(), today.getMonth(), 1))
    setSel(today)
  }

  // 달력 칸: 일요일 시작, 앞뒤 달 날짜까지 채움
  const first = addDays(month, -month.getDay())
  const lastOfMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0)
  const weeks = Math.ceil((month.getDay() + lastOfMonth.getDate()) / 7)
  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i))

  const dayBlock = (d: Date) => {
    const list = on(d)
    return (
      <section key={d.toDateString()} className="agenda-day">
        <h2>
          {d.getMonth() + 1}월 {d.getDate()}일 ({WEEKDAY[d.getDay()]})
          {sameDay(d, today) && <span className="tag">오늘</span>}
        </h2>
        {list.map((i) => <AgendaItem key={i.key} item={i} day={d} onOpen={onOpen} onOpenTask={onOpenTask} />)}
        {!list.length && <div className="ag-empty">일정이 없어요</div>}
      </section>
    )
  }
  const listDays = Array.from({ length: 45 }, (_, i) => addDays(sel, i)).filter((d) => on(d).length)

  return (
    <div className="mcal">
      <PageHeader
        title={`${month.getFullYear()}년 ${month.getMonth() + 1}월`}
        actions={
          <>
            <button className="mcal-nav" onClick={() => goMonth(-1)} aria-label="이전 달"><IconChevronLeft size={20} /></button>
            <button className="mcal-nav" onClick={() => goMonth(1)} aria-label="다음 달"><IconChevronRight size={20} /></button>
            <button className="btn small" style={{ minHeight: 36 }} onClick={goToday}>오늘</button>
          </>
        }
      />
      <div className="mcal-bar">
        <div className="seg" role="group" aria-label="보기">
          <button className={view === 'month' ? 'on' : ''} aria-pressed={view === 'month'} onClick={() => changeView('month')}>월</button>
          <button className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => changeView('list')}>목록</button>
        </div>
        <div className="who-toggles">
          {ws.members.map((m) => {
            const off = f.hiddenMembers.has(m.id)
            return (
              <button key={m.id} className={'who-toggle' + (off ? ' off' : '')} style={{ background: m.color, borderColor: m.color }}
                aria-pressed={!off} aria-label={`${m.name} 일정 ${off ? '보이기' : '숨기기'}`} title={m.name}
                onClick={() => setF({ ...f, hiddenMembers: toggle(f.hiddenMembers, m.id) })}>
                {m.name.slice(0, 1)}
              </button>
            )
          })}
        </div>
        <button className="square-btn" style={{ width: 40, height: 40 }} onClick={() => setSettings(true)} aria-label="캘린더 설정"><IconSettings size={18} /></button>
      </div>

      {view === 'month' && (
        <div
          onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            if (touchX.current === null) return
            const dx = e.changedTouches[0].clientX - touchX.current
            touchX.current = null
            if (Math.abs(dx) > 60) goMonth(dx < 0 ? 1 : -1) // 달력을 좌우로 밀면 이전/다음 달
          }}
        >
          <div className="mgrid-week">{WEEKDAY.map((w, i) => <span key={w} className={i === 0 ? 'sun' : i === 6 ? 'sat' : ''}>{w}</span>)}</div>
          <div className="mgrid">
            {cells.map((d) => {
              const list = on(d)
              const colors = [...new Set(list.map((i) => i.color))].slice(0, 3)
              const cls = ['mday', d.getDay() === 0 && 'sun', d.getDay() === 6 && 'sat', d.getMonth() !== month.getMonth() && 'out', sameDay(d, today) && 'today', sameDay(d, sel) && 'sel'].filter(Boolean).join(' ')
              return (
                <button key={d.toDateString()} className={cls} onClick={() => { setSel(d); if (d.getMonth() !== month.getMonth()) setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }}
                  aria-label={`${d.getMonth() + 1}월 ${d.getDate()}일, 일정 ${list.length}개`} aria-pressed={sameDay(d, sel)}>
                  <span className="n">{d.getDate()}</span>
                  <span className="dots">{colors.map((c) => <i key={c} style={{ background: c }} />)}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className={'agenda' + (view === 'month' ? ' sheet' : '')}>
        {view === 'month' ? dayBlock(sel) : listDays.length ? listDays.map(dayBlock) : <div className="ag-empty">앞으로 45일 동안 일정이 없어요</div>}
      </div>

      <button className="fab" onClick={() => onAdd(sel)} aria-label="일정 추가"><IconPlus size={24} /></button>

      {settings && (
        <Modal title="캘린더 설정" onClose={() => setSettings(false)}>
          <ConnectPanel ws={ws} me={me} />
          <KindPanel f={f} setF={setF} />
        </Modal>
      )}
    </div>
  )
}

export function CalendarView({ ws, me }: { ws: Workspace; me: Member }) {
  const isMobile = useIsMobile()
  const [f, setF] = useState<Filters>({ hiddenMembers: new Set(), hiddenCats: new Set(), showDue: true })
  const [draft, setDraft] = useState<Draft | null>(null)
  const items = useItems(ws, f)

  const events: EventInput[] = useMemo(
    () =>
      items.map((i) => {
        const isDue = i.tagCls === 'due'
        const vac = i.tagCls === 'vacation'
        return {
          id: i.key,
          title: isDue ? `⏰ ${i.title}` : `${CATEGORY_ICON[i.event!.category]} ${i.title}`,
          start: i.start,
          end: i.end,
          allDay: i.allDay,
          backgroundColor: isDue ? '#fff' : vac ? i.color : i.color + '22',
          borderColor: isDue ? '#dc2626' : i.color,
          textColor: isDue ? '#b91c1c' : vac ? '#fff' : '#0f172a',
          classNames: isDue ? ['ev-due'] : [i.event!.source === 'google' ? 'ev-google' : 'ev-manual', `ev-${i.event!.category}`],
          extendedProps: { kind: isDue ? 'task' : 'event' },
        }
      }),
    [items],
  )

  const [taskId, setTaskId] = useState<string | null>(null)
  const openTask = (key: string) => setTaskId(key.slice('task:'.length))
  const openedTask = taskId ? ws.tasks.find((t) => t.id === taskId) : undefined
  const openEvent = (ev: CalEvent) => setDraft({ event: ev, date: new Date(ev.start_at) })
  const onEventClick = (arg: EventClickArg) => {
    if (arg.event.extendedProps.kind === 'task') return openTask(arg.event.id)
    const ev = ws.events.find((e) => e.id === arg.event.id)
    if (ev) openEvent(ev)
  }
  const onDateClick = (arg: DateClickArg) => setDraft({ event: null, date: arg.date })
  const modal = (
    <>
      {draft && <EventModal ws={ws} me={me} draft={draft} onClose={() => setDraft(null)} />}
      {openedTask && <TaskModal ws={ws} task={openedTask} onClose={() => setTaskId(null)} />}
    </>
  )

  if (isMobile) {
    return (
      <>
        <MobileCalendar ws={ws} me={me} f={f} setF={setF} onOpen={openEvent} onOpenTask={openTask} onAdd={(d) => setDraft({ event: null, date: startOfDay(d) })} />
        {modal}
      </>
    )
  }

  return (
    <div className="page">
      <PageHeader
        title="캘린더"
        sub="팀원 휴가 · 회의 · 업무 일정과 업무 마감일을 한곳에서"
        actions={<button className="btn primary" style={{ minHeight: 40 }} onClick={() => setDraft({ event: null, date: startOfDay(new Date()) })}><IconPlus size={16} /> 일정 추가</button>}
      />
      <div className="calendar-page">
        <aside className="cal-side">
          <ConnectPanel ws={ws} me={me} />
          <div className="panel">
            <h4>팀원</h4>
            {ws.members.map((m) => (
              <label key={m.id} className="check" style={{ width: '100%' }}>
                <input type="checkbox" checked={!f.hiddenMembers.has(m.id)} onChange={() => setF({ ...f, hiddenMembers: toggle(f.hiddenMembers, m.id) })} />
                <Avatar member={m} size={20} /> {m.name}
                {m.calendar_connected && <span className="g-badge" title="구글 캘린더 연결됨">G</span>}
              </label>
            ))}
          </div>
          <KindPanel f={f} setF={setF} />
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
      </div>
      {modal}
    </div>
  )
}
