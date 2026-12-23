import type { ReactNode } from 'react'

/** 선 아이콘 (stroke = currentColor) */
function I({ size = 20, sw = 2, children }: { size?: number; sw?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}
type P = { size?: number }

export const IconBoard = (p: P) => <I {...p}><rect x="3" y="3" width="7" height="18" rx="2" /><rect x="14" y="3" width="7" height="11" rx="2" /></I>
export const IconCalendar = (p: P) => <I {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></I>
export const IconUsers = (p: P) => <I {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.4 3.5 5.2" /></I>
export const IconArchive = (p: P) => <I {...p}><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" /></I>
export const IconPlus = (p: P) => <I sw={2.5} {...p}><path d="M12 5v14M5 12h14" /></I>
export const IconSearch = (p: P) => <I {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>
export const IconClock = (p: P) => <I sw={2.2} {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></I>
export const IconChevronLeft = (p: P) => <I sw={2.2} {...p}><path d="m15 6-6 6 6 6" /></I>
export const IconChevronRight = (p: P) => <I sw={2.2} {...p}><path d="m9 6 6 6-6 6" /></I>
export const IconChevronDown = (p: P) => <I sw={2.2} {...p}><path d="m6 9 6 6 6-6" /></I>
export const IconChevronUp = (p: P) => <I sw={2.2} {...p}><path d="m6 15 6-6 6 6" /></I>
export const IconClose = (p: P) => <I sw={2.2} {...p}><path d="M6 6l12 12M18 6 6 18" /></I>
export const IconSettings = (p: P) => <I {...p}><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></I>
export const IconText = (p: P) => <I {...p}><path d="M4 6h16M4 12h16M4 18h10" /></I>
export const IconHand = (p: P) => <I {...p}><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L3.5 14a1.5 1.5 0 0 1 2.4-1.8L9 15" /></I>
export const IconLogout = (p: P) => <I {...p}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" /></I>
export const IconPin = (p: P) => <I {...p}><path d="M9 4h6M10 4v5.5L7 13v2h10v-2l-3-3.5V4M12 15v5" /></I>
export const IconEdit = (p: P) => <I {...p}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" /></I>
export const IconTrash = (p: P) => <I {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></I>
export const IconBell = (p: P) => <I {...p}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 0 0 4 0" /></I>
export const IconSync = (p: P) => <I {...p}><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" /></I>
