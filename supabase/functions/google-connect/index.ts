// 팀원이 자기 구글 캘린더를 연결/해제한다.
// - 브라우저가 받은 refresh token을 서버에서 검증(본인 계정인지)한 뒤 암호화해 저장
// - 토큰은 다시는 브라우저로 내보내지 않는다
import {
  adminClient,
  corsHeaders,
  encrypt,
  googleAccessToken,
  googleEmail,
  json,
  markSyncError,
  requireMember,
  syncMemberCalendar,
} from '../_shared/common.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'method not allowed' }, 405)

  const db = adminClient()
  const member = await requireMember(req, db)
  if (!member || !member.email) return json(req, { error: '등록된 팀원만 사용할 수 있습니다.' }, 403)

  const body = await req.json().catch(() => ({}))

  if (body.action === 'disconnect') {
    await db.from('google_credentials').delete().eq('member_id', member.id)
    await db.from('events').delete().eq('member_id', member.id).eq('source', 'google')
    await db.from('members').update({ calendar_connected: false, calendar_error: null }).eq('id', member.id)
    return json(req, { ok: true })
  }

  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token : ''
  if (!refreshToken || refreshToken.length > 2048) return json(req, { error: '잘못된 요청입니다.' }, 400)

  try {
    // 토큰이 실제로 "로그인한 본인" 구글 계정의 것인지 확인 (남의 캘린더 연결 방지)
    const accessToken = await googleAccessToken(refreshToken)
    const email = await googleEmail(accessToken)
    if (email !== member.email) {
      return json(req, { error: '팀원으로 등록된 이메일과 다른 구글 계정입니다.' }, 403)
    }
    await db.from('google_credentials').upsert({
      member_id: member.id,
      google_email: email,
      refresh_token_enc: await encrypt(refreshToken),
      updated_at: new Date().toISOString(),
    })
    const count = await syncMemberCalendar(db, member.id)
    return json(req, { ok: true, count })
  } catch (err) {
    await markSyncError(db, member.id, err)
    console.error('google-connect failed', member.id, err instanceof Error ? err.message : err)
    return json(req, { error: '캘린더 연결에 실패했습니다. 다시 시도해 주세요.' }, 500)
  }
})
