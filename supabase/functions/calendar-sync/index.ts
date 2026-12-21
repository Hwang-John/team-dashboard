// 연결된 모든 팀원의 구글 캘린더를 대시보드로 가져온다.
// 호출 주체: (1) 로그인한 팀원("지금 동기화" 버튼)  (2) 정기 크론 (x-cron-secret 헤더)
import { adminClient, corsHeaders, isCronCall, json, markSyncError, requireMember, syncMemberCalendar } from '../_shared/common.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'method not allowed' }, 405)

  const db = adminClient()
  if (!(await isCronCall(req))) {
    const member = await requireMember(req, db)
    if (!member) return json(req, { error: '등록된 팀원만 사용할 수 있습니다.' }, 403)
  }

  const { data: creds } = await db.from('google_credentials').select('member_id')
  const results: { member_id: string; ok: boolean; count?: number }[] = []
  for (const { member_id } of creds ?? []) {
    try {
      const count = await syncMemberCalendar(db, member_id)
      results.push({ member_id, ok: true, count })
    } catch (err) {
      await markSyncError(db, member_id, err)
      console.error('sync failed', member_id, err instanceof Error ? err.message : err)
      results.push({ member_id, ok: false })
    }
  }
  return json(req, { ok: true, results })
})
