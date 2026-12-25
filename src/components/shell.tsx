import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Member, Team } from '../types'
import { Avatar } from './ui'
import { TeamSwitcher } from './Teams'
import { BrandMark, IconArchive, IconBoard, IconCalendar, IconLogout, IconMoon, IconSun, IconUsers } from './icons'
import { toggleTheme, useTheme } from '../lib/theme'

export type Tab = 'board' | 'calendar' | 'members' | 'archive'
export const TABS: { id: Tab; label: string; short: string; Icon: (p: { size?: number }) => ReactNode }[] = [
  { id: 'board', label: '업무 보드', short: '보드', Icon: IconBoard },
  { id: 'calendar', label: '캘린더', short: '캘린더', Icon: IconCalendar },
  { id: 'members', label: '팀원 · 현황', short: '팀원', Icon: IconUsers },
  { id: 'archive', label: '아카이브', short: '아카이브', Icon: IconArchive },
]

type Shell = {
  team: Team
  teams: Team[]
  owner: boolean
  switchTeam: (id: string) => void
  openTeams: () => void
  me: Member; demo: boolean; logout?: () => void; setTab: (t: Tab) => void
  /** 화면 위 알림 종 */
  bell?: ReactNode }
export const ShellContext = createContext<Shell | null>(null)
export const useShell = () => useContext(ShellContext)!

/** 라이트/다크 전환 버튼 */
export function ThemeToggle({ withLabel }: { withLabel?: boolean }) {
  const dark = useTheme() === 'dark'
  const label = dark ? '라이트 모드로 전환' : '다크 모드로 전환'
  return withLabel ? (
    <button className="me-pop-item" onClick={toggleTheme}>{dark ? <IconSun size={18} /> : <IconMoon size={18} />} {dark ? '라이트 모드' : '다크 모드'}</button>
  ) : (
    <button className="icon-btn" onClick={toggleTheme} aria-label={label} title={label}>{dark ? <IconSun size={18} /> : <IconMoon size={18} />}</button>
  )
}

/** 휴대폰에서만 보이는 내 계정 버튼 (데스크톱은 사이드바 아래에 있음) */
function MeMenu() {
  const { me, logout, demo } = useShell()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <div className="me-menu only-mobile" ref={ref}>
      <button className="me-btn" onClick={() => setOpen((v) => !v)} aria-label="내 계정" aria-expanded={open}>
        <Avatar member={me} size={32} />
      </button>
      {open && (
        <div className="me-pop" aria-label="내 계정 메뉴">
          <div className="me-pop-head">
            <b>{me.name}</b>
            <span className="muted small">{me.email}</span>
            {demo && <span className="tag warn">데모 모드</span>}
          </div>
          <TeamSwitcher />
          <ThemeToggle withLabel />
          {logout && <button className="me-pop-item" onClick={logout}><IconLogout size={18} /> 로그아웃</button>}
        </div>
      )}
    </div>
  )
}

/** 각 화면 맨 위 제목줄. actions는 데스크톱/모바일 공통 버튼 */
export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="page-title">
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      <span className="spacer" />
      {actions}
      {useShell().bell}
      <MeMenu />
    </div>
  )
}

export function Sidebar({ tab, notes }: { tab: Tab; notes?: ReactNode }) {
  const { me, logout, demo, setTab } = useShell()
  return (
    <aside className="sidebar">
      <div className="brand"><span className="brand-logo"><BrandMark size={18} /></span>팀 업무 대시보드</div>
      <TeamSwitcher />
      <nav className="side-nav" aria-label="메뉴">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} className={'side-link' + (tab === id ? ' on' : '')} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <Icon size={18} /> {label}
          </button>
        ))}
      </nav>
      {notes ? <div className="side-notes">{notes}</div> : <span className="spacer" />}
      {demo && <span className="tag warn">데모 모드 (이 브라우저에만 저장)</span>}
      <div className="side-me">
        <Avatar member={me} size={32} />
        <div className="side-me-text">
          <b>{me.name}</b>
          <span>{me.role === 'admin' ? '관리자' : '팀원'}</span>
        </div>
        <ThemeToggle />
        {logout && <button className="icon-btn" onClick={logout} aria-label="로그아웃" title="로그아웃"><IconLogout size={18} /></button>}
      </div>
    </aside>
  )
}

export function BottomNav({ tab }: { tab: Tab }) {
  const { setTab } = useShell()
  return (
    <nav className="bottom-nav" aria-label="메뉴">
      {TABS.map(({ id, short, Icon }) => (
        <button key={id} className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
          <Icon size={22} />
          <span>{short}</span>
        </button>
      ))}
    </nav>
  )
}
