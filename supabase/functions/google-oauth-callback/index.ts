// 구글 동의 화면에서 돌아오는 곳. 코드를 토큰으로 바꿔 암호화 저장 후 대시보드로 되돌려 보낸다.
import { APP_URL, CALENDAR_DOMAINS, adminClient, encrypt, exchangeCode, googleEmail } from '../_shared/common.ts'

const back = (params: Record<string, string>) => {
  const url = new URL(APP_URL)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } })
}

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams
  const stateId = q.get('state') ?? ''
  const code = q.get('code') ?? ''
  if (q.get('error')) return back({ calendar_error: '구글 연결이 취소되었습니다.' })
  if (!/^[0-9a-f-]{36}$/i.test(stateId) || !code) return back({ calendar_error: '잘못된 요청입니다.' })

  const db = adminClient()
  const { data: state } = await db
    .from('oauth_states')
    .select('id, expires_at, completed')
    .eq('id', stateId)
    .maybeSingle()
  if (!state || state.completed || new Date(state.expires_at).getTime() < Date.now()) {
    return back({ calendar_error: '연결 요청이 만료되었습니다. 다시 시도해 주세요.' })
  }

  try {
    const { refreshToken, accessToken } = await exchangeCode(code)
    const email = await googleEmail(accessToken)
    if (!email) return back({ calendar_error: '구글 계정 이메일을 확인할 수 없습니다.' })
    const domain = email.split('@')[1]
    if (CALENDAR_DOMAINS.length && !CALENDAR_DOMAINS.includes(domain)) {
      await db.from('oauth_states').delete().eq('id', stateId)
      return back({ calendar_error: `${CALENDAR_DOMAINS.join(', ')} 계정만 캘린더로 연결할 수 있습니다.` })
    }
    // 아직 연결 확정 전: 대시보드에 로그인한 본인이 confirm 해야 최종 저장된다
    await db
      .from('oauth_states')
      .update({
        google_email: email,
        refresh_token_enc: await encrypt(refreshToken),
        completed: true,
        expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      })
      .eq('id', stateId)
    return back({ calendar_state: stateId })
  } catch (err) {
    await db.from('oauth_states').delete().eq('id', stateId)
    console.error('oauth callback failed', err instanceof Error ? err.message : err)
    return back({ calendar_error: err instanceof Error ? err.message : '캘린더 연결에 실패했습니다.' })
  }
})
