// 서버 함수 공통 유틸: 설정, CORS, 인증, 토큰 암호화, 구글 API
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

// ---------- 공개 설정값 (비밀 아님) ----------
export const APP_URL = Deno.env.get('APP_URL') ?? 'https://hwang-john.github.io/team-dashboard/'
const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://hwang-john.github.io,http://localhost:5179')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
/** 가져올 수 있는 캘린더(ID=이메일)의 도메인 (비우면 제한 없음) */
export const CALENDAR_DOMAINS = (Deno.env.get('CALENDAR_ALLOWED_DOMAINS') ?? 'goorm.io')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
/** 가져올 캘린더 ID 검증: 이메일 형식 + 허용 도메인 */
export function validCalendarId(v: unknown): string | null {
  const id = typeof v === 'string' ? v.trim().toLowerCase() : ''
  if (!EMAIL_RE.test(id) || id.length > 200) return null
  if (CALENDAR_DOMAINS.length && !CALENDAR_DOMAINS.includes(id.split('@')[1])) return null
  return id
}
export const CALLBACK_URL = `${Deno.env.get('SUPABASE_URL')}/functions/v1/google-oauth-callback`

export function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('origin') ?? ''
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] ?? ''
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export type MemberRow = { id: string; team_id: string; email: string | null; role: string; name: string }

/** 요청자의 JWT를 검증하고, 그 사람이 속한 (삭제되지 않은) 모든 팀의 팀원 정보를 돌려준다. */
export async function requireMemberships(req: Request, db: SupabaseClient): Promise<MemberRow[]> {
  const auth = req.headers.get('authorization') ?? ''
  const token = auth.replace(/^Bearer\s+/i, '')
  if (!token) return []
  const { data, error } = await db.auth.getUser(token)
  const email = data?.user?.email?.toLowerCase()
  if (error || !email) return []
  const { data: members } = await db.from('members').select('id, team_id, email, role, name').eq('email', email)
  if (!members?.length) return []
  const active = await activeTeamIds(db, [...new Set(members.map((m) => m.team_id))])
  return members.filter((m) => active.has(m.team_id))
}

/** 삭제되지 않은 팀 id 목록 (ids를 주면 그중에서만) */
export async function activeTeamIds(db: SupabaseClient, ids?: string[]): Promise<Set<string>> {
  let q = db.from('teams').select('id').is('deleted_at', null)
  if (ids) q = q.in('id', ids)
  const { data, error } = await q
  if (error) throw new Error('team lookup failed')
  return new Set((data ?? []).map((t) => t.id as string))
}

/** 요청한 팀의 소속 정보. 팀을 지정하지 않으면 한 팀에만 속한 경우에 한해 그 팀으로 본다. */
export function pickMember(members: MemberRow[], teamId: unknown): MemberRow | null {
  if (teamId === undefined) return members.length === 1 ? members[0] : null
  return members.find((m) => m.team_id === teamId) ?? null
}

// ---------- 서버 비밀값 (DB Vault에서 읽음, service_role 전용) ----------
let secretsCache: Record<string, string> | null = null
async function serverSecrets(): Promise<Record<string, string>> {
  if (secretsCache) return secretsCache
  const { data, error } = await adminClient().rpc('get_server_secrets')
  if (error || !data) throw new Error('server secrets unavailable')
  secretsCache = data as Record<string, string>
  return secretsCache
}

/** 크론(정기 동기화) 호출 여부: 비밀 헤더를 상수시간 비교 */
export async function isCronCall(req: Request): Promise<boolean> {
  const got = req.headers.get('x-cron-secret') ?? ''
  if (!got) return false
  const expected = (await serverSecrets()).calendar_cron_secret ?? ''
  if (expected.length < 32 || got.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ got.charCodeAt(i)
  return diff === 0
}

// ---------- AES-GCM 암호화 (키: Vault의 token_enc_key) ----------
async function encKey(): Promise<CryptoKey> {
  const raw = Uint8Array.from(atob((await serverSecrets()).token_enc_key ?? ''), (c) => c.charCodeAt(0))
  if (raw.length !== 32) throw new Error('token_enc_key must be 32 bytes (base64)')
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function encrypt(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encKey(), new TextEncoder().encode(plain)),
  )
  return `${b64(iv)}.${b64(ct)}`
}

export async function decrypt(blob: string): Promise<string> {
  const [iv, ct] = blob.split('.')
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await encKey(), unb64(ct))
  return new TextDecoder().decode(pt)
}

// ---------- 구글 ----------
export class GoogleAuthError extends Error {}

export async function googleAccessToken(refreshToken: string): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '',
      client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '',
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.access_token) {
    throw new GoogleAuthError(body.error === 'invalid_grant' ? '연결이 만료되었습니다. 다시 연결해 주세요.' : '구글 인증 실패')
  }
  return body.access_token as string
}

/** 구글 인증 코드 → refresh token 교환 */
export async function exchangeCode(code: string): Promise<{ refreshToken: string; accessToken: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '',
      client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '',
      code,
      grant_type: 'authorization_code',
      redirect_uri: CALLBACK_URL,
    }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.access_token) throw new Error('구글 인증 코드 교환 실패')
  if (!body.refresh_token) throw new Error('구글이 오프라인 권한을 주지 않았습니다. 다시 시도해 주세요.')
  const scopes = String(body.scope ?? '').split(' ')
  if (!scopes.includes('https://www.googleapis.com/auth/calendar.readonly')) {
    throw new Error('캘린더 읽기 권한에 동의하지 않았습니다. 다시 연결하면서 체크해 주세요.')
  }
  return { refreshToken: body.refresh_token, accessToken: body.access_token }
}

export async function googleEmail(accessToken: string): Promise<string | null> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!res.ok) return null
  const body = await res.json()
  return body.email_verified ? String(body.email).toLowerCase() : null
}

type GEvent = {
  id: string
  status?: string
  summary?: string
  description?: string
  visibility?: string
  eventType?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
  attendees?: { self?: boolean; responseStatus?: string }[]
}

const VACATION_RE = /(휴가|연차|반차|반반차|병가|휴무|오프|vacation|holiday|pto|ooo|out of office|leave)/i
const MEETING_RE = /(회의|미팅|meeting|sync|1:1|면담|인터뷰)/i

/** 한 팀원의 캘린더(members.calendar_email, 없으면 연결 계정 기본 캘린더)를 가져와 events 테이블과 맞춘다. (과거 30일 ~ 미래 180일) */
export async function syncMemberCalendar(db: SupabaseClient, memberId: string): Promise<number> {
  const { data: cred } = await db
    .from('google_credentials')
    .select('refresh_token_enc')
    .eq('member_id', memberId)
    .maybeSingle()
  if (!cred) return 0
  const { data: m } = await db.from('members').select('calendar_email').eq('id', memberId).maybeSingle()
  const calendarId = m?.calendar_email || 'primary'

  const accessToken = await googleAccessToken(await decrypt(cred.refresh_token_enc))
  const timeMin = new Date(Date.now() - 30 * 86400_000)
  const timeMax = new Date(Date.now() + 180 * 86400_000)

  const items: GEvent[] = []
  let pageToken: string | undefined
  do {
    const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`)
    url.searchParams.set('singleEvents', 'true')
    url.searchParams.set('orderBy', 'startTime')
    url.searchParams.set('maxResults', '2500')
    url.searchParams.set('timeMin', timeMin.toISOString())
    url.searchParams.set('timeMax', timeMax.toISOString())
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } })
    if (res.status === 404 || res.status === 403) {
      throw new Error(`${calendarId} 캘린더를 읽을 수 없습니다. 연결한 구글 계정에 '모든 일정 세부정보 보기'로 공유됐는지 확인하세요.`)
    }
    if (!res.ok) throw new Error(`캘린더 조회 실패 (${res.status})`)
    const body = await res.json()
    items.push(...(body.items ?? []))
    pageToken = body.nextPageToken
  } while (pageToken && items.length < 10000)

  const rows = items
    .filter((e) => e.status !== 'cancelled' && (e.start?.date || e.start?.dateTime))
    .filter((e) => !e.attendees?.some((a) => a.self && a.responseStatus === 'declined'))
    .filter((e) => e.eventType !== 'workingLocation' && e.eventType !== 'birthday')
    .map((e) => {
      // 비공개 일정은 내용 없이 "바쁨"으로만 저장 (개인정보 보호)
      const isPrivate = e.visibility === 'private' || e.visibility === 'confidential'
      const title = isPrivate ? '바쁨 (비공개 일정)' : (e.summary?.trim() || '(제목 없음)').slice(0, 300)
      const allDay = !!e.start?.date
      const category =
        e.eventType === 'outOfOffice' || (!isPrivate && VACATION_RE.test(title))
          ? 'vacation'
          : !isPrivate && MEETING_RE.test(title)
            ? 'meeting'
            : 'work'
      return {
        member_id: memberId,
        source: 'google',
        external_id: e.id,
        title,
        description: isPrivate ? '' : (e.description ?? '').slice(0, 5000),
        all_day: allDay,
        start_at: allDay ? `${e.start!.date}T00:00:00+09:00` : e.start!.dateTime!,
        end_at: allDay ? `${e.end?.date ?? e.start!.date}T00:00:00+09:00` : (e.end?.dateTime ?? e.start!.dateTime!),
        category,
      }
    })

  if (rows.length) {
    const { error } = await db.from('events').upsert(rows, { onConflict: 'member_id,source,external_id' })
    if (error) throw new Error(error.message)
  }

  // 구글에서 삭제된 일정 정리 (조회 구간 안에서만)
  const keep = new Set(rows.map((r) => r.external_id))
  const { data: existing } = await db
    .from('events')
    .select('id, external_id')
    .eq('member_id', memberId)
    .eq('source', 'google')
    .gte('start_at', timeMin.toISOString())
    .lte('start_at', timeMax.toISOString())
  const stale = (existing ?? []).filter((r) => !keep.has(r.external_id)).map((r) => r.id)
  for (let i = 0; i < stale.length; i += 200) {
    await db.from('events').delete().in('id', stale.slice(i, i + 200))
  }

  await db
    .from('members')
    .update({ calendar_connected: true, calendar_synced_at: new Date().toISOString(), calendar_error: null })
    .eq('id', memberId)
  return rows.length
}

export async function markSyncError(db: SupabaseClient, memberId: string, err: unknown) {
  const message = err instanceof Error ? err.message : '알 수 없는 오류'
  const patch: Record<string, unknown> = { calendar_error: message.slice(0, 300) }
  if (err instanceof GoogleAuthError) {
    patch.calendar_connected = false
    patch.calendar_email = null
    await db.from('google_credentials').delete().eq('member_id', memberId)
  }
  await db.from('members').update(patch).eq('id', memberId)
}
