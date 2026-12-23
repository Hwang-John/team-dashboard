import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { DEMO_MODE, appUrl, supabase } from './lib/supabase'
import { api } from './lib/api'
import { useWorkspace } from './hooks/useWorkspace'
import { Board } from './components/Board'
import { CalendarView } from './components/CalendarView'
import { Members } from './components/Members'
import { Archive } from './components/Archive'
import { BottomNav, ShellContext, Sidebar, TABS, type Tab } from './components/shell'
import { TeamsModal } from './components/Teams'
import { NotesPanel } from './components/Notes'
import { NotificationBell } from './components/Notifications'
import type { AppContext, Team } from './types'

const TEAM_KEY = 'td-team'

function initialTab(): Tab {
  const h = window.location.hash.replace('#', '')
  return (TABS.find((t) => t.id === h)?.id ?? 'board') as Tab
}

function Login({ message }: { message?: string }) {
  const [busy, setBusy] = useState(false)
  const login = async () => {
    setBusy(true)
    const { error } = await supabase!.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: appUrl(), queryParams: { prompt: 'select_account' } },
    })
    if (error) {
      alert(error.message)
      setBusy(false)
    }
  }
  return (
    <div className="center-screen">
      <div className="login-card">
        <div className="logo">▦</div>
        <h1>팀 업무 대시보드</h1>
        <p className="muted">팀원으로 등록된 구글 계정으로 로그인하세요.</p>
        {message && <p className="hint error">{message}</p>}
        <button className="btn google" onClick={login} disabled={busy}>
          <span className="g">G</span> Google 계정으로 로그인
        </button>
      </div>
    </div>
  )
}

function NotConfigured() {
  return (
    <div className="center-screen">
      <div className="login-card">
        <h1>설정이 필요합니다</h1>
        <p className="muted">VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 환경변수가 없습니다. README의 설정 안내를 확인하세요.</p>
      </div>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(DEMO_MODE)
  const [tab, setTab] = useState<Tab>(initialTab)
  const [notice, setNotice] = useState<string | null>(null)

  // URL 에러 파라미터(예: 초대되지 않은 계정의 가입 차단) 표시
  const [authError] = useState(() => {
    const p = new URLSearchParams(window.location.search + '&' + window.location.hash.replace(/^#/, ''))
    const d = p.get('error_description')
    return d ? decodeURIComponent(d.replace(/\+/g, ' ')) : undefined
  })

  useEffect(() => {
    if (DEMO_MODE || !supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthReady(true)
      // 로그인 처리가 끝난 뒤 주소창의 ?code= 등 정리
      if (window.location.search) window.history.replaceState(null, '', window.location.pathname + window.location.hash)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      setAuthReady(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    window.history.replaceState(null, '', '#' + tab)
    window.scrollTo(0, 0)
  }, [tab])

  // 구글 캘린더 동의 후 돌아왔을 때: 로그인한 본인이 연결을 확정
  const [calendarReturn] = useState(() => {
    const p = new URLSearchParams(window.location.search)
    return { state: p.get('calendar_state'), error: p.get('calendar_error') }
  })
  const calendarHandled = useRef(false)
  useEffect(() => {
    if (!session || calendarHandled.current) return
    calendarHandled.current = true
    if (calendarReturn.error) {
      setTab('calendar')
      setNotice(calendarReturn.error)
    } else if (calendarReturn.state && /^[0-9a-f-]{36}$/i.test(calendarReturn.state)) {
      setTab('calendar')
      setNotice('구글 캘린더를 연결하는 중…')
      api
        .confirmCalendar(calendarReturn.state)
        .then((r) => setNotice(`${r.email} 캘린더 연결 완료! 일정 ${r.count}개를 가져왔어요.`))
        .catch((e) => setNotice(e instanceof Error ? e.message : '연결 실패'))
    } else return
    setTimeout(() => setNotice(null), 10000)
  }, [session, calendarReturn])

  const signedIn = DEMO_MODE || !!session
  const email = DEMO_MODE ? 'demo@example.com' : session?.user.email?.toLowerCase()

  // 내가 속한 팀 목록 (운영자는 전체 팀 이름까지)
  const [ctx, setCtx] = useState<{ email: string; data: AppContext } | null>(null)
  const [ctxError, setCtxError] = useState<string | null>(null)
  const [teamId, setTeamId] = useState(() => localStorage.getItem(TEAM_KEY))
  const [teamsOpen, setTeamsOpen] = useState(false)
  const loadContext = useCallback(async () => {
    if (!email) return
    setCtxError(null)
    try {
      setCtx({ email, data: await api.context() })
    } catch (e) {
      setCtxError(e instanceof Error ? e.message : '팀 정보를 불러오지 못했습니다.')
    }
  }, [email])
  useEffect(() => {
    loadContext()
  }, [loadContext])

  if (!DEMO_MODE && !supabase) return <NotConfigured />
  if (DEMO_MODE && !import.meta.env.DEV) return <NotConfigured />
  if (!authReady) return <div className="center-screen muted">불러오는 중…</div>
  if (!signedIn || !email) return <Login message={authError} />
  if (ctx?.email !== email) {
    if (!ctxError) return <div className="center-screen muted">불러오는 중…</div>
    return (
      <div className="center-screen">
        <div className="login-card">
          <h1>불러오지 못했습니다</h1>
          <p className="muted">{ctxError}</p>
          <button className="btn" onClick={loadContext}>다시 시도</button>
        </div>
      </div>
    )
  }

  const { owner, teams } = ctx.data
  const mine = teams.filter((t) => t.member)
  const team = mine.find((t) => t.id === teamId) ?? mine[0]
  const logout = () => supabase?.auth.signOut()
  const switchTeam = (id: string) => {
    localStorage.setItem(TEAM_KEY, id)
    setTeamId(id)
  }
  const modal = teamsOpen && owner && <TeamsModal teams={teams} onChanged={loadContext} onClose={() => setTeamsOpen(false)} />

  if (!team) {
    return (
      <>
        <NoAccess email={email} logout={logout}>
          {owner && <button className="btn primary" onClick={() => setTeamsOpen(true)}>팀 관리</button>}
        </NoAccess>
        {modal}
      </>
    )
  }
  return (
    <>
      <TeamApp key={team.id} team={team} teams={teams} owner={owner} email={email} tab={tab} setTab={setTab} notice={notice} logout={logout} switchTeam={switchTeam} openTeams={() => setTeamsOpen(true)} />
      {modal}
    </>
  )
}

function NoAccess({ email, logout, children }: { email: string; logout: () => void; children?: ReactNode }) {
  return (
    <div className="center-screen">
      <div className="login-card">
        <h1>접근 권한이 없습니다</h1>
        <p className="muted">{email} 계정은 팀원으로 등록되어 있지 않아요. 팀 관리자에게 등록을 요청하세요.</p>
        {children}
        <button className="btn" onClick={logout}>다른 계정으로 로그인</button>
      </div>
    </div>
  )
}

type TeamAppProps = {
  team: Team
  teams: Team[]
  owner: boolean
  email: string
  tab: Tab
  setTab: (t: Tab) => void
  notice: string | null
  logout: () => void
  switchTeam: (id: string) => void
  openTeams: () => void
}

/** 선택한 팀 하나의 화면 */
function TeamApp({ team, teams, owner, email, tab, setTab, notice, logout, switchTeam, openTeams }: TeamAppProps) {
  const ws = useWorkspace(team.id)
  if (ws.loading) return <div className="center-screen muted">불러오는 중…</div>
  const me = ws.members.find((m) => m.email === email)
  if (!me) return <NoAccess email={email} logout={logout} />

  return (
    <ShellContext.Provider value={{ team, teams, owner, switchTeam, openTeams, me, demo: DEMO_MODE, logout: DEMO_MODE ? undefined : logout, setTab, bell: <NotificationBell ws={ws} /> }}>
      <div className="app">
        <Sidebar tab={tab} notes={<NotesPanel ws={ws} me={me} placement="sidebar" />} />
        <main className="main">
          {tab === 'board' && <Board ws={ws} me={me} />}
          {tab === 'calendar' && <CalendarView ws={ws} me={me} />}
          {tab === 'members' && <Members ws={ws} me={me} />}
          {tab === 'archive' && <Archive ws={ws} me={me} />}
        </main>
        <BottomNav tab={tab} />
        {(ws.error || notice) && <div className={'toast' + (ws.error ? ' err' : '')}>{ws.error ?? notice}</div>}
      </div>
    </ShellContext.Provider>
  )
}
