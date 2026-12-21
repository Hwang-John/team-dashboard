import { useMemo, useState } from 'react'
import type { Member } from '../types'
import type { Workspace } from '../hooks/useWorkspace'
import { doneColumnIds } from '../lib/archive'
import { Avatar } from './ui'

const UNASSIGNED = '#a5adba'
const R = 70 // 도넛 바깥 반지름
const W = 22 // 도넛 두께
const GAP = 0.03 // 조각 사이 여백(라디안)

type Slice = { key: string; name: string; color: string; count: number; member?: Member }

function arc(start: number, end: number): string {
  const r0 = R - W
  const p = (r: number, a: number) => `${(R + r * Math.sin(a)).toFixed(2)} ${(R - r * Math.cos(a)).toFixed(2)}`
  const large = end - start > Math.PI ? 1 : 0
  return `M ${p(R, start)} A ${R} ${R} 0 ${large} 1 ${p(R, end)} L ${p(r0, end)} A ${r0} ${r0} 0 ${large} 0 ${p(r0, start)} Z`
}

/** 업무 보드 오른쪽: 완료되지 않은 업무가 누구에게 얼마나 배정됐는지 (원형 그래프 + 순위 목록) */
export function WorkloadPanel({ ws, onPick }: { ws: Workspace; onPick: (memberId: string) => void }) {
  const [hover, setHover] = useState<string | null>(null)

  const { slices, total } = useMemo(() => {
    const doneIds = doneColumnIds(ws.columns)
    const open = ws.tasks.filter((t) => !doneIds.has(t.column_id))
    const counts = new Map<string | null, number>()
    for (const t of open) counts.set(t.assignee_id, (counts.get(t.assignee_id) ?? 0) + 1)
    const list: Slice[] = ws.members.map((m) => ({ key: m.id, name: m.name, color: m.color, count: counts.get(m.id) ?? 0, member: m }))
    list.sort((a, b) => b.count - a.count)
    const none = counts.get(null) ?? 0
    if (none) list.push({ key: 'none', name: '미배정', color: UNASSIGNED, count: none })
    return { slices: list, total: open.length }
  }, [ws.tasks, ws.columns, ws.members])

  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0)
  const drawn = slices.filter((s) => s.count > 0)
  let angle = 0
  const arcs = drawn.map((s) => {
    const sweep = (s.count / total) * Math.PI * 2
    const g = drawn.length > 1 ? GAP : 0
    const d = drawn.length === 1 ? null : arc(angle + g / 2, angle + sweep - g / 2)
    angle += sweep
    return { ...s, d }
  })
  const focus = slices.find((s) => s.key === hover)

  return (
    <aside className="panel workload">
      <h4>업무 배정 현황</h4>
      <p className="hint" style={{ marginTop: -6 }}>완료되지 않은 업무 {total}개 기준</p>

      <div className="donut-wrap">
        <svg viewBox={`0 0 ${R * 2} ${R * 2}`} className="donut" role="img" aria-label={`업무 배정 비율: ${drawn.map((s) => `${s.name} ${pct(s.count)}%`).join(', ')}`}>
          {total === 0 && <circle cx={R} cy={R} r={R - W / 2} fill="none" stroke="var(--border)" strokeWidth={W} />}
          {arcs.map((s) =>
            s.d ? (
              <path
                key={s.key}
                d={s.d}
                fill={s.color}
                opacity={hover && hover !== s.key ? 0.35 : 1}
                onMouseEnter={() => setHover(s.key)}
                onMouseLeave={() => setHover(null)}
              />
            ) : (
              <circle key={s.key} cx={R} cy={R} r={R - W / 2} fill="none" stroke={s.color} strokeWidth={W}
                onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} />
            ),
          )}
        </svg>
        <div className="donut-center">
          {focus ? (
            <>
              <b>{pct(focus.count)}%</b>
              <span>{focus.name} · {focus.count}개</span>
            </>
          ) : (
            <>
              <b>{total}</b>
              <span>진행할 업무</span>
            </>
          )}
        </div>
      </div>

      <ul className="load-list">
        {slices.map((s) => (
          <li
            key={s.key}
            className={hover === s.key ? 'on' : ''}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(null)}
            onClick={() => onPick(s.key)}
            title={`${s.name} 업무만 보기`}
          >
            <Avatar member={s.member} size={20} />
            <span className="load-name">{s.name}</span>
            <span className="load-num">{s.count}개</span>
            <span className="load-pct">{pct(s.count)}%</span>
            <span className="load-bar"><i style={{ width: `${pct(s.count)}%`, background: s.color }} /></span>
          </li>
        ))}
        {!slices.length && <li className="muted">등록된 팀원이 없어요.</li>}
      </ul>
    </aside>
  )
}
