// 연결된 팀원의 구글 캘린더를 대시보드로 가져온다.
// 호출 주체: (1) 로그인한 팀원("지금 동기화" 버튼) → 자기 팀만  (2) 정기 크론 (x-cron-secret 헤더) → 모든 팀
import { activeTeamIds, adminClient, corsHeaders, isCronCall, json, markSyncError, pickMember, requireMemberships, syncMemberCalendar } from '../_shared/common.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'method not allowed' }, 405)

  const db = adminClient()
  let query = db.from('google_credentials').select('member_id, members!inner(team_id)')
  if (!(await isCronCall(req))) {
    const body = (await req.json().catch(() => null)) ?? {}
    const member = pickMember(await requireMemberships(req, db), body.team_id)
    if (!member) return json(req, { error: '등록된 팀원만 사용할 수 있습니다.' }, 403)
    query = query.eq('members.team_id', member.team_id)
  }

  const [{ data: rows, error }, active] = await Promise.all([query, activeTeamIds(db)])
  // 삭제된 팀(복구 대기 중)은 동기화하지 않는다
  const creds = (rows ?? []).filter((c) => active.has((c.members as unknown as { team_id: string }).team_id))
  if (error) {
    console.error('credential lookup failed', error.message)
    return json(req, { error: '동기화할 캘린더를 불러오지 못했습니다.' }, 500)
  }
  const results: { member_id: string; ok: boolean; count?: number }[] = []
  const syncOne = async (member_id: string) => {
    try {
      const count = await syncMemberCalendar(db, member_id)
      results.push({ member_id, ok: true, count })
    } catch (err) {
      await markSyncError(db, member_id, err)
      console.error('sync failed', member_id, err instanceof Error ? err.message : err)
      results.push({ member_id, ok: false })
    }
  }
  // 팀이 늘어도 제한 시간 안에 끝나도록 4명씩 나눠 동시에 처리
  for (let i = 0; i < creds.length; i += 4) await Promise.all(creds.slice(i, i + 4).map((c) => syncOne(c.member_id)))
  return json(req, { ok: true, results })
})
