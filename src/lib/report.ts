import { PRIORITY_LABEL, type Member, type Task } from '../types'

/** 분기 키: '2026-Q4' */
export function quarterOf(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`
}
export const quarterLabel = (q: string) => (q === 'all' ? '전체 기간' : `${q.slice(0, 4)}년 ${q.slice(-1)}분기`)
export const currentQuarter = () => quarterOf(new Date().toISOString())

const ymd = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export type ReportRow = {
  task: Task
  owner: string
  completed: string // YYYY-MM-DD
  onTime: boolean | null // 마감일 없으면 null
  days: number // 등록 → 완료까지 걸린 일수
}

export function toRow(t: Task, memberMap: Map<string, Member>): ReportRow {
  const completed = ymd(t.completed_at!)
  return {
    task: t,
    owner: t.assignee_id ? (memberMap.get(t.assignee_id)?.name ?? '(삭제된 팀원)') : '미배정',
    completed,
    onTime: t.due_date ? completed <= t.due_date : null,
    days: Math.max(0, Math.round((new Date(t.completed_at!).getTime() - new Date(t.created_at).getTime()) / 86400_000)),
  }
}

export type Summary = { count: number; share: number | null; onTimeRate: number | null; avgDays: number | null; byPriority: Record<string, number> }

export function summarize(rows: ReportRow[], teamCount: number, single: boolean): Summary {
  const withDue = rows.filter((r) => r.onTime !== null)
  const byPriority: Record<string, number> = {}
  for (const p of ['urgent', 'high', 'normal', 'low'] as const) byPriority[PRIORITY_LABEL[p]] = rows.filter((r) => r.task.priority === p).length
  return {
    count: rows.length,
    share: single && teamCount ? Math.round((rows.length / teamCount) * 100) : null,
    onTimeRate: withDue.length ? Math.round((withDue.filter((r) => r.onTime).length / withDue.length) * 100) : null,
    avgDays: rows.length ? Math.round((rows.reduce((s, r) => s + r.days, 0) / rows.length) * 10) / 10 : null,
    byPriority,
  }
}

const csvCell = (v: string | number) => {
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: ReportRow[]): string {
  const head = ['담당자', '업무', '설명', '우선순위', '등록일', '마감일', '완료일', '기한 준수', '소요일']
  const body = rows.map((r) =>
    [r.owner, r.task.title, r.task.description, PRIORITY_LABEL[r.task.priority], ymd(r.task.created_at), r.task.due_date ?? '', r.completed, r.onTime === null ? '-' : r.onTime ? '예' : '아니오', r.days]
      .map(csvCell)
      .join(','),
  )
  return '\uFEFF' + [head.join(','), ...body].join('\r\n') // BOM: 엑셀에서 한글 깨짐 방지
}

export function toMarkdown(rows: ReportRow[], s: Summary, who: string, period: string): string {
  const lines = [
    `# ${who} · ${period} 업무 실적`,
    '',
    `- 완료 업무: **${s.count}건**${s.share !== null ? ` (팀 전체 완료 업무의 ${s.share}%)` : ''}`,
    s.onTimeRate !== null ? `- 기한 내 완료율: **${s.onTimeRate}%**` : '',
    s.avgDays !== null ? `- 평균 소요 기간: ${s.avgDays}일` : '',
    `- 우선순위별: ${Object.entries(s.byPriority).filter(([, n]) => n).map(([k, n]) => `${k} ${n}건`).join(' · ') || '-'}`,
    '',
    '## 완료한 업무',
    '',
    ...rows.map((r) => {
      const meta = [PRIORITY_LABEL[r.task.priority], r.onTime === null ? null : r.onTime ? '기한 내' : '기한 초과', `${r.days}일 소요`].filter(Boolean).join(', ')
      const desc = r.task.description.trim().split('\n')[0]
      return `- **${r.task.title}** (${r.completed} 완료 · ${meta})${desc ? `\n  - ${desc}` : ''}`
    }),
  ]
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n') + '\n'
}

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
