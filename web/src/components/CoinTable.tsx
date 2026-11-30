import { useMemo, useState } from 'react'
import type { Meta, Row } from '../types'
import { delta, isBubble, num, usdM } from '../lib'
import { ScoreStrip } from './ScoreStrip'
import { Delta, RecBadge } from './RecBadge'

type Col = { key: string; label: string; get: (r: Row) => number | string; render?: (r: Row) => React.ReactNode; align?: 'r' }

const FILTERS = [
  ['all', 'All'],
  ['flagged', 'Flagged'],
  ['Delist', 'Delist'],
  ['Dec. Lev.', 'Reduce lev.'],
  ['bubble', 'On the bubble'],
  ['Inc. Lev.', 'Raise lev.'],
  ['exempt', 'Exempt'],
] as const

export function CoinTable({ rows, meta, onOpen }: { rows: Row[]; meta: Meta; onOpen: (s: string) => void }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all')
  const [lev, setLev] = useState<number | 'all'>('all')
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'Margin', dir: 1 })

  const cols: Col[] = [
    { key: 'Symbol', label: 'Perp', get: (r) => r.Symbol, render: (r) => <span className="font-medium">{r['HL Name'] ?? r.Symbol}</span> },
    { key: 'Max Lev. on HL', label: 'Lev', get: (r) => r['Max Lev. on HL'], render: (r) => <span className="num text-muted">{r['Max Lev. on HL']}x</span>, align: 'r' },
    { key: 'Score', label: 'Score', get: (r) => r.Score, render: (r) => <span className="num font-medium">{r.Score}</span>, align: 'r' },
    {
      key: 'Margin',
      label: 'vs line',
      get: (r) => r.Margin,
      render: (r) => <span className={`num ${r.Margin < 0 ? 'text-red' : r.Margin < 6 ? 'text-amber' : 'text-muted'}`}>{r.Margin > 0 ? `+${r.Margin}` : r.Margin}</span>,
      align: 'r',
    },
    { key: 'delta', label: 'Δ', get: (r) => delta(r) ?? 0, render: (r) => <Delta d={delta(r)} />, align: 'r' },
    { key: 'Recommendation', label: 'Action', get: (r) => r.Recommendation, render: (r) => (r.Recommendation ? <RecBadge rec={r.Recommendation} small /> : null) },
    { key: 'breakdown', label: 'Breakdown', get: (r) => r.Score, render: (r) => <div className="w-40"><ScoreStrip row={r} meta={meta} height={6} /></div> },
    { key: 'MC $m', label: 'Mcap', get: (r) => num(r, 'MC $m') ?? -1, render: (r) => <span className="num">{usdM(num(r, 'MC $m'))}</span>, align: 'r' },
    { key: 'Spot Volume $m', label: 'Spot vol', get: (r) => num(r, 'Spot Volume $m') ?? -1, render: (r) => <span className="num">{usdM(num(r, 'Spot Volume $m'))}</span>, align: 'r' },
    { key: 'Fut Volume $m', label: 'Perp vol', get: (r) => num(r, 'Fut Volume $m') ?? -1, render: (r) => <span className="num">{usdM(num(r, 'Fut Volume $m'))}</span>, align: 'r' },
    { key: 'Volume on HL $m', label: 'HL vol', get: (r) => num(r, 'Volume on HL $m') ?? -1, render: (r) => <span className="num">{usdM(num(r, 'Volume on HL $m'))}</span>, align: 'r' },
    { key: 'OI on HL $m', label: 'HL OI', get: (r) => num(r, 'OI on HL $m') ?? -1, render: (r) => <span className="num">{usdM(num(r, 'OI on HL $m'))}</span>, align: 'r' },
  ]

  const levels = useMemo(() => [...new Set(rows.map((r) => r['Max Lev. on HL']))].sort((a, b) => a - b), [rows])

  const shown = useMemo(() => {
    const col = cols.find((c) => c.key === sort.key) ?? cols[2]
    const needle = q.trim().toUpperCase()
    return rows
      .filter((r) => !needle || r.Symbol.toUpperCase().includes(needle) || String(r['HL Name']).toUpperCase().includes(needle))
      .filter((r) => lev === 'all' || r['Max Lev. on HL'] === lev)
      .filter((r) =>
        filter === 'all' ? true : filter === 'flagged' ? r.Recommendation === 'Delist' || r.Recommendation === 'Dec. Lev.' : filter === 'bubble' ? isBubble(r) : filter === 'exempt' ? !!r.Exemption : r.Recommendation === filter,
      )
      .sort((a, b) => {
        const va = col.get(a)
        const vb = col.get(b)
        return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))) * sort.dir
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, filter, lev, sort])

  return (
    <div className="rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search perp…"
          className="w-40 rounded-md border border-line bg-panel-2 px-2.5 py-1.5 text-sm outline-none placeholder:text-faint focus:border-faint"
        />
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`rounded-md px-2.5 py-1 text-xs ${filter === k ? 'bg-accent-fill text-on-accent' : 'text-muted hover:bg-panel-2'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={String(lev)}
          onChange={(e) => setLev(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          className="rounded-md border border-line bg-panel-2 px-2 py-1 text-xs"
        >
          <option value="all">All leverage</option>
          {levels.map((l) => (
            <option key={l} value={l}>
              {l}x
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs text-muted">{shown.length} perps</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
              {cols.map((c) => (
                <th
                  key={c.key}
                  onClick={() => c.key !== 'breakdown' && setSort((s) => ({ key: c.key, dir: s.key === c.key ? (-s.dir as 1 | -1) : typeof c.get(rows[0]) === 'string' || ['Score', 'Margin', 'delta'].includes(c.key) ? 1 : -1 }))}
                  className={`cursor-pointer whitespace-nowrap px-3 py-2 font-medium hover:text-fg ${c.align === 'r' ? 'text-right' : ''}`}
                >
                  {c.label}
                  {sort.key === c.key && <span className="ml-1">{sort.dir === 1 ? '↑' : '↓'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.Symbol} onClick={() => onOpen(r.Symbol)} className="cursor-pointer border-t border-line hover:bg-panel-2">
                {cols.map((c) => (
                  <td key={c.key} className={`whitespace-nowrap px-3 py-1.5 ${c.align === 'r' ? 'text-right' : ''}`}>
                    {c.render ? c.render(r) : String(c.get(r))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
