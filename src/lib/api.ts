// 데이터 접근 계층. 실제 서비스는 Supabase, 로컬 개발(환경변수 없음)에서는 브라우저 저장소 데모.
import { DEMO_MODE, supabase } from './supabase'
import type { AppContext, AppNotification, BoardColumn, CalEvent, Contact, Member, Note, NoteComment, NoteReaction, Task } from '../types'

export interface Snapshot {
  members: Member[]
  columns: BoardColumn[]
  tasks: Task[]
  events: CalEvent[]
  notes: Note[]
  noteComments: NoteComment[]
  noteReactions: NoteReaction[]
  notifications: AppNotification[]
}

type Table = 'members' | 'board_columns' | 'tasks' | 'events' | 'notes' | 'note_comments' | 'notifications'
type Row = { id: string } & Record<string, unknown>

export interface Api {
  context(): Promise<AppContext>
  createTeam(name: string, leaderName: string, leaderEmail: string): Promise<void>
  renameTeam(id: string, name: string): Promise<void>
  deleteTeam(id: string, confirmName: string): Promise<void>
  restoreTeam(id: string): Promise<void>
  loadAll(teamId: string): Promise<Snapshot>
  insert<T>(teamId: string, table: Table, row: Partial<T>): Promise<void>
  update<T>(table: Table, id: string, patch: Partial<T>): Promise<void>
  remove(table: Table, id: string): Promise<void>
  subscribe(teamId: string, onChange: () => void): () => void
  /** 메모에 이모지를 남기거나(on) 해제한다. 반응한 사람은 항상 로그인한 본인 */
  setReaction(teamId: string, noteId: string, memberId: string, emoji: string, on: boolean): Promise<void>
  markNotificationsRead(ids: string[]): Promise<void>
  syncCalendars(teamId: string): Promise<void>
  startCalendarConnect(teamId: string, calendarId: string): Promise<string>
  confirmCalendar(state: string): Promise<{ count: number; email: string }>
  disconnectCalendar(teamId: string): Promise<void>
  myContact(memberId: string): Promise<Contact>
  /** 서버에 저장된 최신 사진 주소 (화면 상태가 오래됐을 때 사진이 지워지는 걸 막기 위해) */
  memberAvatar(memberId: string): Promise<string | null>
  updateMyProfile(teamId: string, p: { name: string; avatar_url: string | null } & Contact): Promise<void>
  /** 이미지를 올리고 공개 주소를 돌려준다. avatar는 본인 폴더, logo는 팀 폴더에 저장 */
  uploadImage(kind: 'avatar' | 'logo', teamId: string, memberId: string, blob: Blob): Promise<string>
  setTeamLogo(teamId: string, url: string | null): Promise<void>
  /** 현재 쓰는 파일(keepUrl) 외에 내 폴더에 남은 옛 이미지를 지운다. 실패해도 조용히 넘어간다 */
  cleanupImages(kind: 'avatar' | 'logo', teamId: string, memberId: string, keepUrl: string | null): Promise<void>
}

// ---------------- Supabase ----------------
function friendly(message: string): string {
  if (/row-level security|permission denied/i.test(message)) return '권한이 없습니다. (관리자만 가능한 작업일 수 있어요)'
  if (/violates foreign key.*tasks_column_id/i.test(message)) return '이 섹션에 업무가 남아 있어 삭제할 수 없습니다. 업무를 먼저 옮겨 주세요.'
  if (/duplicate key.*email/i.test(message)) return '이미 등록된 이메일입니다.'
  return message
}

async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase!.functions.invoke(name, { body })
  if (error) {
    let msg = '요청에 실패했습니다.'
    try {
      const ctx = (error as { context?: Response }).context
      const parsed = ctx ? await ctx.json() : null
      if (parsed?.error) msg = parsed.error
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  return data as T
}

const PAGE = 1000
/** Supabase는 한 번에 1,000건까지만 돌려주므로 끝까지 나눠서 불러온다 (말없이 잘리는 것 방지) */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(friendly(error.message))
    rows.push(...((data ?? []) as T[]))
    if ((data?.length ?? 0) < PAGE) return rows
  }
}

const supabaseApi: Api = {
  async context() {
    const { data, error } = await supabase!.rpc('my_context')
    if (error) throw new Error(friendly(error.message))
    return data as AppContext
  },
  async createTeam(name, leaderName, leaderEmail) {
    const { error } = await supabase!.rpc('create_team', { p_name: name, p_leader_name: leaderName, p_leader_email: leaderEmail })
    if (error) throw new Error(friendly(error.message))
  },
  async renameTeam(id, name) {
    const { data, error } = await supabase!.from('teams').update({ name }).eq('id', id).select('id')
    if (error) throw new Error(friendly(error.message))
    if (!data.length) throw new Error('팀 이름을 바꿀 권한이 없습니다.')
  },
  async deleteTeam(id, confirmName) {
    const { error } = await supabase!.rpc('delete_team', { p_team: id, p_confirm: confirmName })
    if (error) throw new Error(friendly(error.message))
  },
  async restoreTeam(id) {
    const { error } = await supabase!.rpc('restore_team', { p_team: id })
    if (error) throw new Error(friendly(error.message))
  },
  async loadAll(teamId) {
    const sb = supabase!
    const since = new Date(Date.now() - 120 * 86400_000).toISOString()
    const [m, c, tasks, events, notes, noteComments, noteReactions, nf] = await Promise.all([
      sb.from('members').select('*').eq('team_id', teamId).order('created_at'),
      sb.from('board_columns').select('*').eq('team_id', teamId).order('position'),
      allRows<Task>((from, to) => sb.from('tasks').select('*').eq('team_id', teamId).order('position').order('id').range(from, to)),
      allRows<CalEvent>((from, to) =>
        sb.from('events').select('id,member_id,title,description,start_at,end_at,all_day,category,source').eq('team_id', teamId).gte('end_at', since).order('start_at').order('id').range(from, to),
      ),
      allRows<Note>((from, to) => sb.from('notes').select('*').eq('team_id', teamId).order('created_at', { ascending: false }).order('id').range(from, to)),
      allRows<NoteComment>((from, to) => sb.from('note_comments').select('id,note_id,author_id,author_name,content,created_at').eq('team_id', teamId).order('created_at').order('id').range(from, to)),
      allRows<NoteReaction>((from, to) => sb.from('note_reactions').select('note_id,member_id,emoji').eq('team_id', teamId).order('created_at').order('note_id').order('member_id').order('emoji').range(from, to)),
      // 내 알림만 (서버 권한이 본인 것만 돌려줌), 최근 50개
      sb.from('notifications').select('id,kind,task_id,actor_name,title,read_at,created_at').eq('team_id', teamId).order('created_at', { ascending: false }).limit(50),
    ])
    const err = m.error || c.error || nf.error
    if (err) throw new Error(friendly(err.message))
    return { members: m.data as Member[], columns: c.data as BoardColumn[], tasks, events, notes, noteComments, noteReactions, notifications: nf.data as AppNotification[] }
  },
  async insert(teamId, table, row) {
    const { error } = await supabase!.from(table).insert({ ...(row as object), team_id: teamId })
    if (error) throw new Error(friendly(error.message))
  },
  async update(table, id, patch) {
    const { error } = await supabase!.from(table).update(patch as object).eq('id', id)
    if (error) throw new Error(friendly(error.message))
  },
  async remove(table, id) {
    const { error } = await supabase!.from(table).delete().eq('id', id)
    if (error) throw new Error(friendly(error.message))
  },
  subscribe(teamId, onChange) {
    let timer: number | undefined
    const debounced = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(onChange, 250)
    }
    const ch = supabase!.channel('workspace-' + teamId)
    for (const table of ['members', 'board_columns', 'tasks', 'events', 'notes', 'note_comments', 'note_reactions', 'notifications']) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, debounced)
    }
    ch.subscribe()
    return () => {
      window.clearTimeout(timer)
      supabase!.removeChannel(ch)
    }
  },
  async setReaction(teamId, noteId, memberId, emoji, on) {
    const sb = supabase!
    if (on) {
      const { error } = await sb.from('note_reactions').insert({ team_id: teamId, note_id: noteId, emoji })
      if (error && !/duplicate key/i.test(error.message)) throw new Error(friendly(error.message))
    } else {
      const { error } = await sb.from('note_reactions').delete().eq('note_id', noteId).eq('member_id', memberId).eq('emoji', emoji)
      if (error) throw new Error(friendly(error.message))
    }
  },
  async markNotificationsRead(ids) {
    if (!ids.length) return
    const { error } = await supabase!.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)
    if (error) throw new Error(friendly(error.message))
  },
  async syncCalendars(teamId) {
    await callFunction('calendar-sync', { team_id: teamId })
  },
  async startCalendarConnect(teamId, calendarId) {
    const r = await callFunction<{ url: string }>('google-connect', { action: 'start', team_id: teamId, calendar_id: calendarId })
    if (!/^https:\/\/accounts\.google\.com\//.test(r.url)) throw new Error('잘못된 연결 주소입니다.')
    return r.url
  },
  async confirmCalendar(state) {
    return callFunction<{ count: number; email: string }>('google-connect', { action: 'confirm', state })
  },
  async disconnectCalendar(teamId) {
    await callFunction('google-connect', { action: 'disconnect', team_id: teamId })
  },
  async myContact(memberId) {
    const { data, error } = await supabase!.from('member_contacts').select('phone,address,contact_email').eq('member_id', memberId).maybeSingle()
    if (error) throw new Error(friendly(error.message))
    return (data as Contact | null) ?? { phone: '', address: '', contact_email: '' }
  },
  async memberAvatar(memberId) {
    const { data, error } = await supabase!.from('members').select('avatar_url').eq('id', memberId).maybeSingle()
    if (error) throw new Error(friendly(error.message))
    return (data as { avatar_url: string | null } | null)?.avatar_url ?? null
  },
  async updateMyProfile(teamId, p) {
    const { error } = await supabase!.rpc('update_my_profile', { p_team: teamId, p_name: p.name, p_avatar_url: p.avatar_url, p_phone: p.phone, p_address: p.address, p_contact_email: p.contact_email })
    if (error) throw new Error(friendly(error.message))
  },
  async uploadImage(kind, teamId, memberId, blob) {
    const bucket = kind === 'avatar' ? 'avatars' : 'team-logos'
    const path = (kind === 'avatar' ? `${teamId}/${memberId}/` : `${teamId}/`) + crypto.randomUUID() + '.webp'
    const { error } = await supabase!.storage.from(bucket).upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000' })
    if (error) throw new Error(friendly(error.message))
    return supabase!.storage.from(bucket).getPublicUrl(path).data.publicUrl
  },
  async cleanupImages(kind, teamId, memberId, keepUrl) {
    try {
      const bucket = kind === 'avatar' ? 'avatars' : 'team-logos'
      const folder = kind === 'avatar' ? `${teamId}/${memberId}` : teamId
      const keep = keepUrl ? decodeURIComponent(keepUrl.split('?')[0].split('/').pop() ?? '') : ''
      const { data } = await supabase!.storage.from(bucket).list(folder, { limit: 100 })
      const old = (data ?? []).filter((f) => f.id && f.name !== keep).map((f) => `${folder}/${f.name}`)
      if (old.length) await supabase!.storage.from(bucket).remove(old)
    } catch {
      /* 정리는 덤: 실패해도 저장 결과에는 영향 없음 */
    }
  },
  async setTeamLogo(teamId, url) {
    const { error } = await supabase!.rpc('set_team_logo', { p_team: teamId, p_url: url })
    if (error) throw new Error(friendly(error.message))
  },
}

// ---------------- Demo (localStorage) ----------------
const DEMO_TEAMS_KEY = 'team-dashboard-demo-teams'
let demoTeam = 'demo'
const demoKey = () => 'team-dashboard-demo-v1' + (demoTeam === 'demo' ? '' : '-' + demoTeam)
const readDemoTeams = (): AppContext['teams'] =>
  JSON.parse(localStorage.getItem(DEMO_TEAMS_KEY) ?? 'null') ?? [{ id: 'demo', name: '데모팀', member: true, member_count: 3 }]
const listeners = new Set<() => void>()

function seed(): Snapshot {
  const now = new Date().toISOString()
  const d = (offset: number) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10)
  const members: Member[] = [
    { id: 'm1', name: '관리자(나)', email: 'demo@example.com', role: 'admin', color: '#4f46e5', calendar_connected: true, calendar_synced_at: now, calendar_error: null, calendar_email: 'demo@goorm.io', created_at: now },
    { id: 'm2', name: '김팀원', email: 'kim@example.com', role: 'member', color: '#059669', calendar_connected: false, calendar_synced_at: null, calendar_error: null, calendar_email: null, created_at: now },
    { id: 'm3', name: '이팀원', email: 'lee@example.com', role: 'member', color: '#d97706', calendar_connected: false, calendar_synced_at: null, calendar_error: null, calendar_email: null, created_at: now },
  ]
  const columns: BoardColumn[] = [
    { id: 'c1', name: '진행 전', color: '#64748b', position: 1000 },
    { id: 'c2', name: '진행 중', color: '#2563eb', position: 2000 },
    { id: 'c3', name: '논의 필요', color: '#d97706', position: 3000 },
    { id: 'c4', name: '완료', color: '#16a34a', position: 4000 },
  ]
  const t = (id: string, column_id: string, title: string, assignee_id: string | null, priority: Task['priority'], due: number | null, position: number): Task => ({
    id, column_id, title, description: '', assignee_id, priority, due_date: due === null ? null : d(due), position, created_at: now, updated_at: now, completed_at: column_id === 'c4' ? now : null,
  })
  const tasks: Task[] = [
    t('t1', 'c1', '6기 모집 공고 초안 작성', 'm2', 'high', 3, 1000),
    t('t2', 'c1', '수료생 설문 문항 정리', 'm3', 'normal', 7, 2000),
    t('t3', 'c2', '네트워킹데이 장소 섭외', 'm1', 'urgent', 1, 1000),
    t('t4', 'c3', '강사 섭외 예산 범위 논의', null, 'normal', null, 1000),
    t('t5', 'c4', '12월 출결 마감', 'm2', 'low', -2, 1000),
    { ...t('t6', 'c4', '11월 수료식 준비', 'm3', 'normal', -20, 2000), completed_at: new Date(Date.now() - 10 * 86400_000).toISOString() },
  ]
  const at = (day: number, h: number) => new Date(new Date(d(day) + 'T00:00:00').getTime() + h * 3600_000).toISOString()
  const events: CalEvent[] = [
    { id: 'e1', member_id: 'm2', title: '연차', description: '', start_at: at(2, 0), end_at: at(4, 0), all_day: true, category: 'vacation', source: 'manual' },
    { id: 'e4', member_id: 'm3', title: '연차', description: '', start_at: at(0, 0), end_at: at(1, 0), all_day: true, category: 'vacation', source: 'manual' },
    { id: 'e2', member_id: 'm1', title: '주간 운영 회의', description: '', start_at: at(1, 10), end_at: at(1, 11), all_day: false, category: 'meeting', source: 'google' },
    { id: 'e3', member_id: 'm3', title: '외부 미팅', description: '', start_at: at(0, 14), end_at: at(0, 16), all_day: false, category: 'work', source: 'manual' },
  ]
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
  const notes: Note[] = [
    { id: 'n1', author_id: 'm1', author_name: '관리자(나)', content: '이번 주 금요일 17시 전체 회의 있어요. 각자 진행 업무 한 줄씩 정리해 와 주세요.', pinned: true, pinned_at: ago(20), created_at: ago(26), edited_at: null, clock_at: ago(26) },
    { id: 'n2', author_id: 'm2', author_name: '김팀원', content: '수료생 설문 링크 공유드려요. 오늘까지 검토 부탁드립니다!', pinned: false, pinned_at: null, created_at: ago(3), edited_at: null, clock_at: ago(3) },
  ]
  const notifications: AppNotification[] = [
    { id: 'nf1', kind: 'task_assigned', task_id: 't3', actor_name: '팀장 김OO', title: '네트워킹데이 장소 섭외', read_at: null, created_at: ago(1) },
  ]
  const noteComments: NoteComment[] = [
    { id: 'c1', note_id: 'n2', author_id: 'm1', author_name: '관리자(나)', content: '확인했어요, 감사합니다!', created_at: ago(2) },
  ]
  const noteReactions: NoteReaction[] = [
    { note_id: 'n2', member_id: 'm1', emoji: '👍' },
    { note_id: 'n2', member_id: 'm3', emoji: '👍' },
    { note_id: 'n1', member_id: 'm2', emoji: '✅' },
  ]
  return { members, columns, tasks, events, notes, noteComments, noteReactions, notifications }
}

function readDemo(): Snapshot {
  try {
    const raw = localStorage.getItem(demoKey())
    if (raw) return { notes: [], noteComments: [], noteReactions: [], notifications: [], ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  const s = seed()
  if (demoTeam !== 'demo') Object.assign(s, { members: s.members.slice(0, 1), tasks: [], events: [], notes: [], noteComments: [], noteReactions: [], notifications: [] }) // 새 팀은 빈 보드
  localStorage.setItem(demoKey(), JSON.stringify(s))
  return s
}

function writeDemo(s: Snapshot) {
  localStorage.setItem(demoKey(), JSON.stringify(s))
  listeners.forEach((l) => l())
}

const keyOf: Record<Table, keyof Snapshot> = { members: 'members', board_columns: 'columns', tasks: 'tasks', events: 'events', notes: 'notes', note_comments: 'noteComments', notifications: 'notifications' }

/** 서버 트리거(notes_before_insert/update)와 같은 규칙 */
function demoNote(s: Snapshot, row: Note, prev?: Note) {
  const now = new Date().toISOString()
  const me = s.members.find((m) => m.email === 'demo@example.com')
  if (!prev) {
    Object.assign(row, { author_id: me?.id ?? null, author_name: me?.name ?? '', content: row.content.trim(), pinned: !!row.pinned, pinned_at: row.pinned ? now : null, created_at: now, edited_at: null, clock_at: now })
    return
  }
  const content = row.content.trim()
  Object.assign(row, { author_id: prev.author_id, author_name: prev.author_name, created_at: prev.created_at, edited_at: prev.edited_at, clock_at: prev.clock_at, pinned_at: prev.pinned_at, content })
  if (content !== prev.content) {
    if (!me || prev.author_id !== me.id) throw new Error('메모 내용은 작성자만 수정할 수 있습니다.')
    Object.assign(row, { edited_at: now, clock_at: now })
  }
  if (row.pinned && !prev.pinned) row.pinned_at = now
  else if (!row.pinned && prev.pinned) Object.assign(row, { pinned_at: null, clock_at: now })
}

/** 서버 트리거(set_task_completed_at)와 같은 규칙: 완료 섹션에 들어간 시각 기록 */
function demoCompletedAt(s: Snapshot, t: Task, prev?: Task) {
  const done = (colId?: string) => s.columns.some((c) => c.id === colId && /완료|done/i.test(c.name))
  if (prev && prev.column_id === t.column_id) t.completed_at = prev.completed_at ?? null
  else t.completed_at = done(t.column_id) ? (prev && done(prev.column_id) ? prev.completed_at : new Date().toISOString()) : null
}

const demoApi: Api = {
  async context() {
    return { owner: true, teams: readDemoTeams() }
  },
  async createTeam(name, _leader, email) {
    const t = { id: crypto.randomUUID(), name, member: email === 'demo@example.com', member_count: 1 }
    localStorage.setItem(DEMO_TEAMS_KEY, JSON.stringify([...readDemoTeams(), t]))
  },
  async renameTeam(id, name) {
    localStorage.setItem(DEMO_TEAMS_KEY, JSON.stringify(readDemoTeams().map((t) => (t.id === id ? { ...t, name } : t))))
  },
  async deleteTeam(id, confirmName) {
    const t = readDemoTeams().find((x) => x.id === id)
    if (!t || t.deleted_at) throw new Error('이미 삭제되었거나 없는 팀입니다.')
    if (t.member) throw new Error('내가 속한 팀은 삭제할 수 없습니다.')
    if (confirmName.trim() !== t.name) throw new Error('팀 이름이 일치하지 않습니다.')
    localStorage.setItem(DEMO_TEAMS_KEY, JSON.stringify(readDemoTeams().map((x) => (x.id === id ? { ...x, deleted_at: new Date().toISOString() } : x))))
  },
  async restoreTeam(id) {
    localStorage.setItem(DEMO_TEAMS_KEY, JSON.stringify(readDemoTeams().map((x) => (x.id === id ? { ...x, deleted_at: null } : x))))
  },
  async loadAll(teamId) {
    demoTeam = teamId
    const s = readDemo()
    return { ...s, columns: [...s.columns].sort((a, b) => a.position - b.position), tasks: [...s.tasks].sort((a, b) => a.position - b.position) }
  },
  async insert(_teamId, table, row) {
    const s = readDemo()
    const list = s[keyOf[table]] as unknown as Row[]
    if (table === 'members' && list.some((m) => m.email && m.email === (row as Row).email)) throw new Error('이미 등록된 이메일입니다.')
    const now = new Date().toISOString()
    const r = { id: crypto.randomUUID(), created_at: now, ...(table === 'tasks' ? { updated_at: now } : {}), ...(row as object) } as Row
    if (table === 'tasks') demoCompletedAt(s, r as unknown as Task)
    if (table === 'notes') demoNote(s, r as unknown as Note)
    if (table === 'note_comments') {
      const me = s.members.find((m) => m.email === 'demo@example.com')
      Object.assign(r, { author_id: me?.id ?? null, author_name: me?.name ?? '', content: String(r.content).trim() })
    }
    list.push(r)
    writeDemo(s)
  },
  async update(table, id, patch) {
    const s = readDemo()
    const list = s[keyOf[table]] as unknown as Row[]
    const i = list.findIndex((r) => r.id === id)
    if (i >= 0) {
      const prev = list[i]
      list[i] = { ...prev, ...(patch as object), ...(table === 'tasks' ? { updated_at: new Date().toISOString() } : {}) }
      if (table === 'tasks') demoCompletedAt(s, list[i] as unknown as Task, prev as unknown as Task)
      if (table === 'notes') demoNote(s, list[i] as unknown as Note, prev as unknown as Note)
    }
    writeDemo(s)
  },
  async remove(table, id) {
    const s = readDemo()
    if (table === 'board_columns' && s.tasks.some((t) => t.column_id === id)) {
      throw new Error('이 섹션에 업무가 남아 있어 삭제할 수 없습니다. 업무를 먼저 옮겨 주세요.')
    }
    ;(s as unknown as Record<string, Row[]>)[keyOf[table]] = (s[keyOf[table]] as unknown as Row[]).filter((r) => r.id !== id)
    if (table === 'members') s.tasks.forEach((t) => t.assignee_id === id && (t.assignee_id = null))
    if (table === 'notes') {
      s.noteComments = s.noteComments.filter((c) => c.note_id !== id)
      s.noteReactions = s.noteReactions.filter((r) => r.note_id !== id)
    }
    writeDemo(s)
  },
  async setReaction(_teamId, noteId, memberId, emoji, on) {
    const s = readDemo()
    s.noteReactions = s.noteReactions.filter((r) => !(r.note_id === noteId && r.member_id === memberId && r.emoji === emoji))
    if (on) s.noteReactions.push({ note_id: noteId, member_id: memberId, emoji })
    writeDemo(s)
  },
  subscribe(_teamId, onChange) {
    listeners.add(onChange)
    return () => listeners.delete(onChange)
  },
  async markNotificationsRead(ids) {
    const s = readDemo()
    const now = new Date().toISOString()
    s.notifications.forEach((n) => ids.includes(n.id) && !n.read_at && (n.read_at = now))
    writeDemo(s)
  },
  async syncCalendars() {
    await new Promise((r) => setTimeout(r, 400))
  },
  async startCalendarConnect(): Promise<string> {
    throw new Error('데모 모드에서는 구글 연결을 할 수 없어요.')
  },
  async confirmCalendar() {
    return { count: 0, email: '' }
  },
  async disconnectCalendar() {},
  async myContact(memberId) {
    return JSON.parse(localStorage.getItem('td-demo-contact-' + memberId) ?? 'null') ?? { phone: '', address: '', contact_email: '' }
  },
  async memberAvatar(memberId) {
    return readDemo().members.find((m) => m.id === memberId)?.avatar_url ?? null
  },
  async updateMyProfile(_teamId, p) {
    const s = readDemo()
    const me = s.members.find((m) => m.email === 'demo@example.com')
    if (!me) throw new Error('내 정보를 찾을 수 없어요.')
    me.name = p.name
    me.avatar_url = p.avatar_url
    localStorage.setItem('td-demo-contact-' + me.id, JSON.stringify({ phone: p.phone, address: p.address, contact_email: p.contact_email }))
    writeDemo(s)
  },
  async uploadImage(_kind, _teamId, _memberId, blob) {
    // 데모: 서버가 없으니 이미지를 주소 문자열(data URL)로 저장
    return new Promise<string>((res, rej) => {
      const r = new FileReader()
      r.onload = () => res(String(r.result))
      r.onerror = () => rej(new Error('이미지를 읽지 못했어요.'))
      r.readAsDataURL(blob)
    })
  },
  async cleanupImages() {},
  async setTeamLogo(teamId, url) {
    localStorage.setItem(DEMO_TEAMS_KEY, JSON.stringify(readDemoTeams().map((t) => (t.id === teamId ? { ...t, logo_url: url } : t))))
  },
}

export const api: Api = DEMO_MODE ? demoApi : supabaseApi
