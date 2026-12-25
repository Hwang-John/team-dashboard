import { useMemo, useState } from 'react'
import { PRIORITY_LABEL, type Member } from '../types'
import type { Workspace } from '../hooks/useWorkspace'
import { ARCHIVE_DAYS, doneColumnIds, isArchived, isDoneColumn } from '../lib/archive'
import { currentQuarter, download, quarterLabel, quarterOf, summarize, toCsv, toMarkdown, toRow } from '../lib/report'
import { Avatar } from './ui'
import { PageHeader } from './shell'

/** 아카이브 + 분기별 개인 실적 리포트 (연봉협상·처우개선·포트폴리오용 내보내기) */
export function Archive({ ws, me }: { ws: Workspace; me: Member }) {
  const [who, setWho] = useState<string>(me.id) // 팀원 id | 'all'
  const [quarter, setQuarter] = useState<string>(currentQuarter()) // '2026-Q4' | 'all'
  const [query, setQuery] = useState('')
  const [copied, setCopied] = useState(false)
  const memberMap = useMemo(() => new Map(ws.members.map((m) => [m.id, m])), [ws.members])
  const doneIds = useMemo(() => doneColumnIds(ws.columns), [ws.columns])
  const restoreTo = ws.columns.find((c) => !isDoneColumn(c))

  // 완료 섹션에 있는(보관된 것 + 아직 보드에 있는 것) 모든 완료 업무
  const completed = useMemo(() => ws.tasks.filter((t) => doneIds.has(t.column_id) && t.completed_at), [ws.tasks, doneIds])
  const quarters = useMemo(() => {
    const set = new Set(completed.map((t) => quarterOf(t.completed_at!)))
    set.add(currentQuarter())
    return [...set].sort().reverse()
  }, [completed])

  const inPeriod = completed.filter((t) => quarter === 'all' || quarterOf(t.completed_at!) === quarter)
  const rows = inPeriod
    .filter((t) => who === 'all' || t.assignee_id === who)
    .map((t) => toRow(t, memberMap))
    .sort((a, b) => b.task.completed_at!.localeCompare(a.task.completed_at!))
  const summary = summarize(rows, inPeriod.length, who !== 'all')
  const q = query.trim().toLowerCase()
  const shown = q ? rows.filter((r) => r.task.title.toLowerCase().includes(q) || r.task.description.toLowerCase().includes(q)) : rows

  const whoName = who === 'all' ? '팀 전체' : (memberMap.get(who)?.name ?? '')
  const fileBase = `업무실적_${whoName}_${quarter === 'all' ? '전체기간' : quarter}`.replace(/\s+/g, '')

  const restore = (id: string) => {
    if (!restoreTo) return ws.showError('되돌릴 섹션이 없어요. 업무 보드에 섹션을 먼저 만들어 주세요.')
    const last = ws.tasks.filter((t) => t.column_id === restoreTo.id).reduce((m, t) => Math.max(m, t.position), 0)
    ws.moveTask(id, restoreTo.id, last + 1000)
  }
  const copyMarkdown = async () => {
    const md = toMarkdown(rows, summary, whoName, quarterLabel(quarter))
    try {
      await navigator.clipboard.writeText(md)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      download(fileBase + '.md', md, 'text/markdown;charset=utf-8')
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="아카이브 · 실적"
        sub={<>‘완료’ 섹션에 옮긴 지 {ARCHIVE_DAYS}일 지난 업무가 여기 보관돼요. 분기별 개인 실적을 엑셀·마크다운으로 뽑을 수 있어요.</>}
      />

      <div className="report-bar">
        <select className="search" value={who} onChange={(e) => setWho(e.target.value)} aria-label="담당자">
          {ws.members.map((m) => (
            <option key={m.id} value={m.id}>{m.name}{m.id === me.id && !m.name.includes('(나)') ? ' (나)' : ''}</option>
          ))}
          <option value="all">팀 전체</option>
        </select>
        <select className="search" value={quarter} onChange={(e) => setQuarter(e.target.value)} aria-label="기간">
          {quarters.map((x) => (
            <option key={x} value={x}>{quarterLabel(x)}</option>
          ))}
          <option value="all">전체 기간</option>
        </select>
        <input className="search" placeholder="업무 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="spacer" />
        <button className="btn" onClick={() => download(fileBase + '.csv', toCsv(rows), 'text/csv;charset=utf-8')} disabled={!rows.length}>
          엑셀(CSV) 다운로드
        </button>
        <button className="btn" onClick={copyMarkdown} disabled={!rows.length} title="노션·문서·포트폴리오에 붙여넣기">{copied ? '복사됨!' : '마크다운 복사'}</button>
      </div>

      <div className="stat-row">
        <div className="stat"><span>완료 업무</span><b>{summary.count}건</b></div>
        {summary.share !== null && <div className="stat"><span>팀 내 비중</span><b>{summary.share}%</b><small>{quarterLabel(quarter)} 팀 완료 {inPeriod.length}건 중</small></div>}
        <div className="stat"><span>기한 내 완료율</span><b>{summary.onTimeRate === null ? '-' : `${summary.onTimeRate}%`}</b><small>마감일 있는 업무 기준</small></div>
        <div className="stat"><span>평균 소요 기간</span><b>{summary.avgDays === null ? '-' : `${summary.avgDays}일`}</b><small>등록 → 완료</small></div>
        <div className="stat"><span>우선순위별</span><small className="pri">{Object.entries(summary.byPriority).map(([k, n]) => `${k} ${n}`).join(' · ')}</small></div>
      </div>

      {/* 휴대폰: 표 대신 카드 목록 */}
      <ul className="m-list only-mobile">
        {shown.map((r) => {
          const m = r.task.assignee_id ? memberMap.get(r.task.assignee_id) : undefined
          const archived = isArchived(r.task, doneIds)
          return (
            <li key={r.task.id} className="m-card">
              <div className="row">
                <b className="spacer" style={{ wordBreak: 'break-word' }}>{r.task.title}</b>
                {who === 'all' && <Avatar member={m} size={26} />}
              </div>
              {r.task.description && <div className="muted small">{r.task.description.slice(0, 120)}</div>}
              <div className="m-stats">
                <span>완료 <b>{r.completed}</b></span>
                <span>소요 <b>{r.days}일</b></span>
                <span>{PRIORITY_LABEL[r.task.priority]}</span>
                {r.onTime !== null && <span className={r.onTime ? '' : 'late'}>{r.onTime ? '기한 내' : '기한 초과'}</span>}
              </div>
              {archived && (me.role === 'admin' || r.task.assignee_id === me.id) && <button className="btn small" style={{ minHeight: 36, alignSelf: 'flex-start' }} onClick={() => restore(r.task.id)}>보드로 되돌리기</button>}
            </li>
          )
        })}
        {!shown.length && <li className="ag-empty">{query ? '검색 결과가 없어요.' : `${quarterLabel(quarter)}에 완료한 업무가 없어요.`}</li>}
      </ul>

      <div className="table-wrap only-desktop">
        <table className="table">
          <thead>
            <tr>
              <th>업무</th>
              {who === 'all' && <th>담당자</th>}
              <th>우선순위</th>
              <th>완료일</th>
              <th>기한</th>
              <th className="num">소요</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const m = r.task.assignee_id ? memberMap.get(r.task.assignee_id) : undefined
              const archived = isArchived(r.task, doneIds)
              return (
                <tr key={r.task.id}>
                  <td className="archive-title">
                    <b>{r.task.title}</b>
                    {r.task.description && <div className="muted small">{r.task.description.slice(0, 120)}</div>}
                  </td>
                  {who === 'all' && (
                    <td><span className="archive-who"><Avatar member={m} size={22} /> {r.owner}</span></td>
                  )}
                  <td>{PRIORITY_LABEL[r.task.priority]}</td>
                  <td>{r.completed}</td>
                  <td>{r.onTime === null ? <span className="muted">-</span> : r.onTime ? '기한 내' : <span className="late">초과</span>}</td>
                  <td className="num">{r.days}일</td>
                  <td className="num">
                    {archived ? (me.role !== 'admin' && r.task.assignee_id !== me.id) ? <span className="muted small">담당자만</span> : (
                      <button className="btn small" onClick={() => restore(r.task.id)} title={restoreTo ? `‘${restoreTo.name}’ 섹션으로 옮겨요` : undefined}>보드로 되돌리기</button>
                    ) : (
                      <span className="muted small">보드에 있음</span>
                    )}
                  </td>
                </tr>
              )
            })}
            {!shown.length && (
              <tr className="muted-row">
                <td colSpan={7}>{query ? '검색 결과가 없어요.' : `${quarterLabel(quarter)}에 완료한 업무가 없어요.`}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">설명 칸에 성과(수치, 결과물 링크 등)를 적어두면 내보낸 실적 자료에 그대로 들어가요.</p>
    </div>
  )
}
