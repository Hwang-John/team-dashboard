import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** 환경변수가 없고 개발 모드일 때만 데모(브라우저 저장) 모드로 동작 */
export const DEMO_MODE = !url || !key
export const supabase = DEMO_MODE
  ? null
  : createClient(url!, key!, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true } })

export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'

export function appUrl(): string {
  return window.location.origin + import.meta.env.BASE_URL
}
