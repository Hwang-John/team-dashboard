import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'td-theme'
const listeners = new Set<() => void>()
const media = window.matchMedia('(prefers-color-scheme: dark)')

/** 직접 고른 테마가 있으면 그것, 없으면 기기(OS) 설정을 따른다 */
function resolve(): Theme {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* 저장소를 못 쓰는 환경 */ }
  return media.matches ? 'dark' : 'light'
}

function apply() {
  const t = resolve()
  document.documentElement.dataset.theme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0e1117' : '#f4f6fa')
  listeners.forEach((l) => l())
}

/** 화면이 그려지기 전에 한 번 호출 (깜빡임 방지) */
export function initTheme() {
  apply()
  media.addEventListener('change', apply)
}

export function toggleTheme() {
  try { localStorage.setItem(KEY, resolve() === 'dark' ? 'light' : 'dark') } catch { /* 저장 실패해도 이번 접속에는 적용 */ }
  apply()
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
    resolve,
  )
}
