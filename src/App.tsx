import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { DEMO_MODE, appUrl, supabase } from './lib/supabase'
import { api } from './lib/api'
import { useWorkspace } from './hooks/useWorkspace'
import { Board } from './components/Board'
import { CalendarView } from './components/CalendarView'
import { Members } from './components/Members'
import { Archive } from './components/Archive'
import { Avatar } from './components/ui'

type Tab = 'board' | 'calendar' | 'members' | 'archive'
const TABS: { id: Tab; label: string }[] = [
  { id: 'board', label: '업무 보드' },
  { id: 'calendar', label: '캘린더' },
  { id: 'members', label: '팀원 · 현황' },
  { id: 'archive', label: '아카이브' },
]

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
  const ws = useWorkspace(signedIn)

  if (!DEMO_MODE && !supabase) return <NotConfigured />
  if (DEMO_MODE && !import.meta.env.DEV) return <NotConfigured />
  if (!authReady) return <div className="center-screen muted">불러오는 중…</div>
  if (!signedIn) return <Login message={authError} />
  if (ws.loading) return <div className="center-screen muted">불러오는 중…</div>

  const email = DEMO_MODE ? 'demo@example.com' : session!.user.email?.toLowerCase()
  const me = ws.members.find((m) => m.email && m.email === email)
  const logout = () => supabase?.auth.signOut()

  if (!me) {
    return (
      <div className="center-screen">
        <div className="login-card">
          <h1>접근 권한이 없습니다</h1>
          <p className="muted">{email} 계정은 팀원으로 등록되어 있지 않아요. 관리자에게 등록을 요청하세요.</p>
          <button className="btn" onClick={logout}>다른 계정으로 로그인</button>
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">▦ 팀 업무 대시보드</div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={'tab' + (tab === t.id ? ' on' : '')} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </nav>
        <span className="spacer" />
        {DEMO_MODE && <span className="tag warn">데모 모드 (이 브라우저에만 저장)</span>}
        <div className="me">
          <Avatar member={me} size={28} />
          <span>{me.name}</span>
          {!DEMO_MODE && <button className="btn small" onClick={logout}>로그아웃</button>}
        </div>
      </header>
      <main className="main">
        {tab === 'board' && <Board ws={ws} me={me} />}
        {tab === 'calendar' && <CalendarView ws={ws} me={me} />}
        {tab === 'members' && <Members ws={ws} me={me} />}
        {tab === 'archive' && <Archive ws={ws} me={me} />}
      </main>
      {(ws.error || notice) && <div className={'toast' + (ws.error ? ' err' : '')}>{ws.error ?? notice}</div>}
    </div>
  )
}
