// 팀원이 구글 캘린더를 연결/해제한다.
// - goorm.io Workspace가 외부 앱을 막아서: goorm 캘린더를 '로그인 gmail'에 공유 → gmail 계정으로 연결해 그 캘린더를 읽는다
// - start: 가져올 캘린더 ID(goorm 이메일)를 받아 1회용 state를 만들고 구글 동의 화면 주소를 돌려준다
// - 동의 후 구글 → google-oauth-callback 함수로 바로 돌아오므로, 토큰은 브라우저를 거치지 않는다
import {
  CALLBACK_URL,
  adminClient,
  corsHeaders,
  json,
  markSyncError,
  pickMember,
  requireMemberships,
  syncMemberCalendar,
  validCalendarId,
} from '../_shared/common.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'method not allowed' }, 405)

  const db = adminClient()
  const memberships = await requireMemberships(req, db)
  if (!memberships.length) return json(req, { error: '등록된 팀원만 사용할 수 있습니다.' }, 403)

  const body = (await req.json().catch(() => null)) ?? {}

  if (body.action === 'confirm') {
    // 구글 동의를 마친 요청이 '지금 로그인한 본인'이 시작한 것인지 확인 후 확정 (어느 팀에서 시작했는지는 state에 기록됨)
    const stateId = typeof body.state === 'string' ? body.state : ''
    const { data: state } = await db
      .from('oauth_states')
      .delete()
      .eq('id', stateId)
      .in('member_id', memberships.map((m) => m.id))
      .eq('completed', true)
      .select('member_id, google_email, refresh_token_enc, expires_at, calendar_id')
      .maybeSingle()
    if (!state || new Date(state.expires_at).getTime() < Date.now()) {
      return json(req, { error: '연결 요청이 만료되었거나 본인이 시작한 요청이 아닙니다.' }, 403)
    }
    await db.from('google_credentials').upsert({
      member_id: state.member_id,
      google_email: state.google_email,
      refresh_token_enc: state.refresh_token_enc,
      updated_at: new Date().toISOString(),
    })
    await db.from('members').update({ calendar_email: state.calendar_id }).eq('id', state.member_id)
    try {
      const count = await syncMemberCalendar(db, state.member_id)
      return json(req, { ok: true, count, email: state.calendar_id })
    } catch (err) {
      await markSyncError(db, state.member_id, err)
      console.error('confirm sync failed', err instanceof Error ? err.message : err)
      return json(req, { error: '연결은 저장됐지만 첫 동기화에 실패했어요. 잠시 후 \'지금 동기화\'를 눌러 주세요.' }, 500)
    }
  }

  const member = pickMember(memberships, body.team_id)
  if (!member) return json(req, { error: '이 팀의 팀원만 사용할 수 있습니다.' }, 403)

  if (body.action === 'disconnect') {
    await db.from('google_credentials').delete().eq('member_id', member.id)
    await db.from('events').delete().eq('member_id', member.id).eq('source', 'google')
    await db
      .from('members')
      .update({ calendar_connected: false, calendar_error: null, calendar_email: null })
      .eq('id', member.id)
    return json(req, { ok: true })
  }

  if (body.action === 'start') {
    const calendarId = validCalendarId(body.calendar_id)
    if (!calendarId) return json(req, { error: '가져올 캘린더의 회사 이메일(@goorm.io)을 정확히 입력해 주세요.' }, 400)
    // 오래된 state 정리 후 새로 발급
    await db.from('oauth_states').delete().lt('expires_at', new Date().toISOString())
    const { data: state, error } = await db
      .from('oauth_states')
      .insert({ member_id: member.id, calendar_id: calendarId })
      .select('id')
      .single()
    if (error || !state) return json(req, { error: '연결을 시작하지 못했습니다.' }, 500)

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.searchParams.set('client_id', Deno.env.get('GOOGLE_CLIENT_ID') ?? '')
    url.searchParams.set('redirect_uri', CALLBACK_URL)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('scope', 'openid email https://www.googleapis.com/auth/calendar.readonly')
    url.searchParams.set('access_type', 'offline')
    url.searchParams.set('prompt', 'consent select_account')
    url.searchParams.set('include_granted_scopes', 'true')
    url.searchParams.set('state', state.id)
    if (member.email) url.searchParams.set('login_hint', member.email)
    return json(req, { url: url.toString() })
  }

  return json(req, { error: '잘못된 요청입니다.' }, 400)
})
