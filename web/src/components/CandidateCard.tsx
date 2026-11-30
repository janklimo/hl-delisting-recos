import type { Meta, Row } from '../types'
import { delta, isNewFlag, num, usdM } from '../lib'
import { CategoryLegend, ScoreStrip } from './ScoreStrip'
import { Delta, RecBadge } from './RecBadge'

export function CandidateCard({ row, meta, onOpen }: { row: Row; meta: Meta; onOpen: (s: string) => void }) {
  const gap = row.Score - row['Lower Band']
  const stats: [string, string][] = [
    ['Mcap', usdM(num(row, 'MC $m'))],
    ['Ext. spot vol/d', usdM(num(row, 'Spot Volume $m'))],
    ['Ext. perp vol/d', usdM(num(row, 'Fut Volume $m'))],
    ['HL vol/d', usdM(num(row, 'Volume on HL $m'))],
    ['HL OI', usdM(num(row, 'OI on HL $m'))],
    ['Venues', `${num(row, 'Spot venues') ?? 0} spot · ${num(row, 'Fut venues') ?? 0} perp`],
  ]
  return (
    <button
      onClick={() => onOpen(row.Symbol)}
      className="group flex flex-col gap-3 rounded-xl border border-line bg-panel p-4 text-left transition hover:border-faint"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg font-semibold tracking-tight">{row['HL Name'] ?? row.Symbol}</span>
            <span className="num rounded bg-panel-2 px-1.5 text-[11px] text-muted">{row['Max Lev. on HL']}x</span>
            {isNewFlag(row) && (
              <span className="rounded bg-accent-fill/20 px-1.5 text-[10px] font-medium uppercase tracking-wide text-accent">
                new
              </span>
            )}
          </div>
          <div className="mt-1">
            <RecBadge rec={row.Recommendation} small />
          </div>
        </div>
        <div className="text-right">
          <div className="num text-2xl font-medium leading-none">{row.Score}</div>
          <div className="num mt-1 text-[11px] text-muted">
            line {row['Lower Band']} · <span className="text-red">{gap}</span>
          </div>
          <div className="text-[11px]">
            <Delta d={delta(row)} />
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <ScoreStrip row={row} meta={meta} />
        <CategoryLegend meta={meta} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        {stats.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <dt className="text-muted">{k}</dt>
            <dd className="num">{v}</dd>
          </div>
        ))}
      </dl>
    </button>
  )
}
