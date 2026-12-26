import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Member, Team } from '../types'
import { Avatar } from './ui'
import { TeamSwitcher } from './Teams'
import { api } from '../lib/api'
import { resizeImage } from '../lib/image'
import { BrandMark, IconArchive, IconBoard, IconCalendar, IconCamera, IconLogout, IconMenu, IconMoon, IconSidebar, IconSun, IconUsers } from './icons'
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
  openProfile: () => void
  /** 팀 정보(로고 등)를 서버에서 다시 불러오기 */
  refreshContext: () => void
  showError: (msg: string) => void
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
  const { me, logout, demo, openProfile } = useShell()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const logoFile = useRef<HTMLInputElement>(null)
  const teamLogo = useTeamLogo()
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
      <input ref={logoFile} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { setOpen(false); void teamLogo.upload(e.target.files?.[0]); e.target.value = '' }} />
      {open && (
        <div className="me-pop" aria-label="내 계정 메뉴">
          <div className="me-pop-head">
            <b>{me.name}</b>
            <span className="muted small">{me.email}</span>
            {demo && <span className="tag warn">데모 모드</span>}
          </div>
          <TeamSwitcher />
          <button className="me-pop-item" onClick={() => { setOpen(false); openProfile() }}>내 프로필 설정</button>
          {teamLogo.isAdmin && (
            <>
              <button className="me-pop-item" disabled={teamLogo.busy} onClick={() => logoFile.current?.click()}><IconCamera size={18} /> 팀 로고 변경 (관리자)</button>
              {teamLogo.logo && <button className="me-pop-item" disabled={teamLogo.busy} onClick={() => { setOpen(false); void teamLogo.remove() }}>팀 로고 지우기</button>}
            </>
          )}
          <ThemeToggle withLabel />
          {logout && <button className="me-pop-item" onClick={logout}><IconLogout size={18} /> 로그아웃</button>}
        </div>
      )}
    </div>
  )
}

/** 각 화면 맨 위 제목줄. actions는 데스크톱/모바일 공통 버튼 */
export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  const { team } = useShell()
  return (
    <div className="page-head">
      {/* 휴대폰에서는 사이드바가 없어서 팀 로고가 여기에 보여야 한다 (관리자는 오른쪽 위 내 계정 메뉴에서 변경) */}
      <span className="page-logo only-mobile" aria-label={team.name} title={team.name}>
        <span className="brand-logo">{team.logo_url ? <img src={team.logo_url} alt="" /> : <BrandMark size={18} />}</span>
      </span>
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

const SIDE_COLLAPSED_KEY = 'td-side-collapsed'

/** 사이드바 접기 상태. 접혀 있어도 왼쪽 가장자리에 마우스를 가져가면 잠깐 나타났다가, 벗어나면 다시 들어간다. */
export function useSidebar() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDE_COLLAPSED_KEY) === '1')
  const [peek, setPeek] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const openPeek = useCallback(() => {
    window.clearTimeout(timer.current)
    setPeek(true)
  }, [])
  const closePeek = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setPeek(false), 220) // 살짝 벗어나도 바로 닫히지 않게
  }, [])
  const toggle = useCallback(() => {
    window.clearTimeout(timer.current)
    setPeek(false)
    setCollapsed((c) => {
      localStorage.setItem(SIDE_COLLAPSED_KEY, c ? '0' : '1')
      return !c
    })
  }, [])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return { collapsed, peek, openPeek, closePeek, toggle }
}
export type SidebarState = ReturnType<typeof useSidebar>

/** 팀 로고: 관리자는 눌러서 이미지를 바꿀 수 있다 */
/** 팀 로고 올리기/지우기 (관리자). 화면 크기와 상관없이 같은 동작 */
function useTeamLogo() {
  const { team, me, refreshContext, showError } = useShell()
  const [busy, setBusy] = useState(false)
  const upload = async (file?: File) => {
    if (!file) return
    setBusy(true)
    try {
      const blob = await resizeImage(file, 128, true)
      const url = await api.uploadImage('logo', team.id, me.id, blob)
      await api.setTeamLogo(team.id, url)
      void api.cleanupImages('logo', team.id, me.id, url)
      refreshContext()
    } catch (e) {
      showError(e instanceof Error ? e.message : '로고를 바꾸지 못했어요.')
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!confirm('팀 로고를 지우고 기본 아이콘으로 되돌릴까요?')) return
    setBusy(true)
    try {
      await api.setTeamLogo(team.id, null)
      void api.cleanupImages('logo', team.id, me.id, null)
      refreshContext()
    } catch (e) {
      showError(e instanceof Error ? e.message : '로고를 지우지 못했어요.')
    } finally {
      setBusy(false)
    }
  }
  return { upload, remove, busy, logo: team.logo_url, isAdmin: me.role === 'admin' }
}

/** 팀 로고: 관리자는 눌러서 이미지를 바꿀 수 있다 */
function TeamLogo() {
  const fileRef = useRef<HTMLInputElement>(null)
  const { upload, remove, busy, logo, isAdmin } = useTeamLogo()
  const mark = logo ? <img src={logo} alt="" /> : <BrandMark size={18} />
  if (!isAdmin) return <span className="brand-logo">{mark}</span>
  return (
    <span className="brand-logo-wrap">
      <button type="button" className={'brand-logo editable' + (busy ? ' busy' : '')} onClick={() => fileRef.current?.click()} aria-label="팀 로고 이미지 변경" title="팀 로고 변경 (관리자)" disabled={busy}>
        {mark}
        <span className="logo-edit"><IconCamera size={14} /></span>
      </button>
      {logo && <button type="button" className="logo-remove" onClick={remove} aria-label="팀 로고 지우기" title="로고 지우기">×</button>}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
    </span>
  )
}

export function Sidebar({ tab, notes, sb }: { tab: Tab; notes?: ReactNode; sb: SidebarState }) {
  const { me, logout, demo, setTab, openProfile } = useShell()
  const { collapsed, peek } = sb
  const hidden = collapsed && !peek
  return (
    <>
      {collapsed && <div className="side-hot" onMouseEnter={sb.openPeek} onMouseLeave={sb.closePeek} aria-hidden="true" />}
      {hidden && (
        <button className="side-open-btn" onMouseEnter={sb.openPeek} onMouseLeave={sb.closePeek} onFocus={sb.openPeek} onClick={sb.toggle} aria-label="메뉴 열기" title="메뉴 열기">
          <IconMenu size={18} />
        </button>
      )}
      <aside
        className={'sidebar' + (collapsed ? ' floating' : '') + (peek ? ' peek' : '')}
        onMouseEnter={collapsed ? sb.openPeek : undefined}
        onMouseLeave={collapsed ? sb.closePeek : undefined}
        onFocus={collapsed ? sb.openPeek : undefined}
        onBlur={collapsed ? sb.closePeek : undefined}
        inert={hidden}
      >
        <div className="brand">
          <TeamLogo />
          <span className="brand-name">팀 업무 대시보드</span>
          <button className="icon-btn side-collapse" onClick={sb.toggle} aria-label={collapsed ? '메뉴 고정해서 펼치기' : '메뉴 접기'} title={collapsed ? '메뉴 고정' : '메뉴 접기'}>
            <IconSidebar size={18} />
          </button>
        </div>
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
          <button className="side-me-btn" onClick={openProfile} title="내 프로필 설정" aria-label="내 프로필 설정">
            <Avatar member={me} size={32} />
            <div className="side-me-text">
              <b>{me.name}</b>
              <span>{me.role === 'admin' ? '관리자' : '팀원'}</span>
            </div>
          </button>
          <ThemeToggle />
          {logout && <button className="icon-btn" onClick={logout} aria-label="로그아웃" title="로그아웃"><IconLogout size={18} /></button>}
        </div>
      </aside>
    </>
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
