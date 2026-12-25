import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { DEMO_MODE, appUrl, getRemember, setRemember, supabase } from './lib/supabase'
import { BrandMark, GoogleG } from './components/icons'
import { api } from './lib/api'
import { useWorkspace } from './hooks/useWorkspace'
import { Board } from './components/Board'
import { CalendarView } from './components/CalendarView'
import { Members } from './components/Members'
import { Archive } from './components/Archive'
import { BottomNav, ShellContext, Sidebar, TABS, useSidebar, type Tab } from './components/shell'
import { ProfileModal } from './components/Profile'
import { TeamsModal } from './components/Teams'
import { NotesPanel } from './components/Notes'
import { NotificationBell } from './components/Notifications'
import type { AppContext, Team } from './types'

const TEAM_KEY = 'td-team'

function initialTab(): Tab {
  const h = window.location.hash.replace('#', '')
  return (TABS.find((t) => t.id === h)?.id ?? 'board') as Tab
}

// 자동 로그인: 마지막으로 로그인한 계정(이 브라우저에만 저장)으로 버튼 없이 다시 로그인
const LAST_EMAIL_KEY = 'td-last-email'
const SIGNED_OUT_KEY = 'td-signed-out' // 직접 로그아웃했으면 자동으로 다시 들어가지 않음
const AUTO_TRIED_KEY = 'td-auto-tried' // 같은 탭에서 자동 시도는 한 번만 (실패 시 무한 반복 방지)

function startGoogleLogin(hint?: string) {
  return supabase!.auth.signInWithOAuth({
    provider: 'google',
    // 계정을 알면 그 계정으로 바로, 모르면 계정 선택 화면
    options: { redirectTo: appUrl(), queryParams: hint ? { login_hint: hint } : { prompt: 'select_account' } },
  })
}

function Login({ message }: { message?: string }) {
  const [remember, setRememberState] = useState(getRemember)
  const lastEmail = remember ? localStorage.getItem(LAST_EMAIL_KEY) : null
  const [auto, setAuto] = useState(
    () => !message && remember && !!lastEmail && !localStorage.getItem(SIGNED_OUT_KEY) && !sessionStorage.getItem(AUTO_TRIED_KEY),
  )
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!auto || !lastEmail) return
    sessionStorage.setItem(AUTO_TRIED_KEY, '1')
    const t = setTimeout(() => {
      startGoogleLogin(lastEmail).then(({ error }) => error && setAuto(false))
    }, 700) // 잠깐 화면을 보여 줘서 '취소'할 틈을 둠
    return () => clearTimeout(t)
  }, [auto, lastEmail])

  const login = async (hint?: string) => {
    setBusy(true)
    setRemember(remember)
    if (!remember) localStorage.removeItem(LAST_EMAIL_KEY)
    localStorage.removeItem(SIGNED_OUT_KEY)
    const { error } = await startGoogleLogin(hint)
    if (error) {
      alert(error.message)
      setBusy(false)
    }
  }
  const forget = () => {
    localStorage.removeItem(LAST_EMAIL_KEY)
    setAuto(false)
    login()
  }

  return (
    <div className="center-screen login-screen">
      <div className="login-card">
        <div className="logo"><BrandMark size={28} /></div>
        <h1>팀 업무 대시보드</h1>
        {auto ? (
          <div className="login-auto" role="status">
            <div className="spinner" />
            <p className="muted"><b style={{ color: 'var(--text)' }}>{lastEmail}</b><br />계정으로 자동 로그인하는 중…</p>
            <button className="btn small" onClick={() => setAuto(false)}>취소</button>
          </div>
        ) : (
          <>
            <p className="muted">팀원으로 등록된 구글 계정으로 로그인하세요.</p>
            {message && <p className="hint error">{message}</p>}
            {lastEmail ? (
              <>
                <button className="btn google" onClick={() => login(lastEmail)} disabled={busy}>
                  <GoogleG size={20} /> {lastEmail}(으)로 계속
                </button>
                <button className="link-btn" onClick={forget} disabled={busy}>다른 계정으로 로그인</button>
              </>
            ) : (
              <button className="btn google" onClick={() => login()} disabled={busy}>
                <GoogleG size={20} /> Google 계정으로 로그인
              </button>
            )}
            <label className="remember">
              <input type="checkbox" checked={remember} onChange={(e) => { setRememberState(e.target.checked); setRemember(e.target.checked) }} />
              <span className="switch" aria-hidden="true" />
              자동 로그인
            </label>
            <p className="login-last">{remember ? '이 기기에서 로그인 상태를 유지해요.' : '브라우저를 닫으면 로그아웃돼요. 공용 PC라면 꺼 두세요.'}</p>
          </>
        )}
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
      const mail = s?.user.email?.toLowerCase()
      if (mail) {
        // 로그인 성공: 자동 로그인을 켠 경우에만 이 계정을 기억
        localStorage.removeItem(SIGNED_OUT_KEY)
        sessionStorage.removeItem(AUTO_TRIED_KEY)
        if (getRemember()) localStorage.setItem(LAST_EMAIL_KEY, mail)
        else localStorage.removeItem(LAST_EMAIL_KEY)
      }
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
  if (!authReady) return <Loading />
  if (!signedIn || !email) return <Login message={authError} />
  // 개발용 데모: 주소 끝에 ?preview=login 을 붙이면 로그인 화면 미리보기
  if (DEMO_MODE && import.meta.env.DEV && window.location.search.includes('preview=login')) return <Login />
  if (ctx?.email !== email) {
    if (!ctxError) return <Loading />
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
  const logout = () => {
    localStorage.setItem(SIGNED_OUT_KEY, '1')
    supabase?.auth.signOut()
  }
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
      <TeamApp key={team.id} team={team} teams={teams} owner={owner} email={email} tab={tab} setTab={setTab} notice={notice} logout={logout} switchTeam={switchTeam} openTeams={() => setTeamsOpen(true)} refreshContext={loadContext} />
      {modal}
    </>
  )
}

function Loading() {
  return (
    <div className="center-screen">
      <div className="loading-screen" role="status"><div className="spinner" />불러오는 중…</div>
    </div>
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
  refreshContext: () => void
}

/** 선택한 팀 하나의 화면 */
function TeamApp({ team, teams, owner, email, tab, setTab, notice, logout, switchTeam, openTeams, refreshContext }: TeamAppProps) {
  const ws = useWorkspace(team.id)
  const sb = useSidebar()
  const [profileOpen, setProfileOpen] = useState(false)
  if (ws.loading) return <Loading />
  const me = ws.members.find((m) => m.email === email)
  if (!me) return <NoAccess email={email} logout={logout} />

  return (
    <ShellContext.Provider value={{ team, teams, owner, switchTeam, openTeams, me, demo: DEMO_MODE, logout: DEMO_MODE ? undefined : logout, setTab, bell: <NotificationBell ws={ws} />, openProfile: () => setProfileOpen(true), refreshContext, showError: ws.showError }}>
      <div className={'app' + (sb.collapsed ? ' side-collapsed' : '')}>
        <Sidebar tab={tab} sb={sb} notes={<NotesPanel ws={ws} me={me} placement="sidebar" />} />
        <main className="main">
          {tab === 'board' && <Board ws={ws} me={me} />}
          {tab === 'calendar' && <CalendarView ws={ws} me={me} />}
          {tab === 'members' && <Members ws={ws} me={me} />}
          {tab === 'archive' && <Archive ws={ws} me={me} />}
        </main>
        <BottomNav tab={tab} />
        {profileOpen && <ProfileModal ws={ws} me={me} onClose={() => setProfileOpen(false)} />}
        {(ws.error || notice) && <div className={'toast' + (ws.error ? ' err' : '')}>{ws.error ?? notice}</div>}
      </div>
    </ShellContext.Provider>
  )
}
