import { createClient, type SupportedStorage } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** 자동 로그인 설정 (기본: 켬). 끄면 로그인 정보가 이 탭에만 남고 브라우저를 닫으면 로그아웃 */
const REMEMBER_KEY = 'td-remember'
export const getRemember = () => localStorage.getItem(REMEMBER_KEY) !== '0'
export const setRemember = (on: boolean) => localStorage.setItem(REMEMBER_KEY, on ? '1' : '0')

/** 자동 로그인 여부에 따라 로그인 정보를 오래 남는 저장소(localStorage) 또는 탭 저장소(sessionStorage)에 둔다 */
const authStorage: SupportedStorage = {
  getItem: (k) => localStorage.getItem(k) ?? sessionStorage.getItem(k),
  setItem: (k, v) => {
    const [keep, drop] = getRemember() ? [localStorage, sessionStorage] : [sessionStorage, localStorage]
    keep.setItem(k, v)
    drop.removeItem(k)
  },
  removeItem: (k) => {
    localStorage.removeItem(k)
    sessionStorage.removeItem(k)
  },
}

/** 환경변수가 없고 개발 모드일 때만 데모(브라우저 저장) 모드로 동작 */
export const DEMO_MODE = !url || !key
export const supabase = DEMO_MODE
  ? null
  : createClient(url!, key!, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, storage: authStorage } })

export function appUrl(): string {
  return window.location.origin + import.meta.env.BASE_URL
}
