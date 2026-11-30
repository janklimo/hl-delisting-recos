import type { Meta, Row } from '../types'
import { num, recTone, usdM } from '../lib'
import { RecBadge } from './RecBadge'

/** Perps the score can't judge fairly yet: pre-market (no external market) or recently listed. */
export function ExemptCard({ row, meta, onOpen }: { row: Row; meta: Meta; onOpen: (s: string) => void }) {
  const rule = row['Rule Result'] ?? ''
  const days = num(row, 'Days on HL')
  const why =
    row.Exemption === 'Pre-market'
      ? 'Pre-launch token: no market cap or external spot/perp markets yet, so 55 of 100 points are unavailable.'
      : `Listed ${days ?? '?'} days ago, inside the ${meta.new_listing_grace_days ?? 90}-day grace period.`
  return (
    <button
      onClick={() => onOpen(row.Symbol)}
      className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-4 text-left transition hover:border-faint"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg font-semibold tracking-tight">{row['HL Name'] ?? row.Symbol}</span>
            <span className="num rounded bg-panel-2 px-1.5 text-[11px] text-muted">{row['Max Lev. on HL']}x</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <RecBadge rec={row.Exemption || row.Recommendation} small />
            {rule && rule !== row.Recommendation && (
              <span className="text-[11px] text-muted">
                rule says <span className={recTone[rule].fg}>{recTone[rule].label}</span>
              </span>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="num text-2xl font-medium leading-none">{num(row, 'HL-only Score') ?? '—'}</div>
          <div className="mt-1 text-[11px] text-muted">HL-only score</div>
          <div className="num text-[11px] text-faint">full score {row.Score}</div>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-muted">{why}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        {(
          [
            ['HL vol/d', usdM(num(row, 'Volume on HL $m'))],
            ['HL OI', usdM(num(row, 'OI on HL $m'))],
            ['Days on HL', days !== null ? String(days) : '90+'],
            ['Slip. $30k', (num(row, 'HL Slip. $30k') ?? 0) >= 10_000 ? 'no fill' : `${num(row, 'HL Slip. $30k')?.toFixed(0)} bps`],
          ] as [string, string][]
        ).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <dt className="text-muted">{k}</dt>
            <dd className="num">{v}</dd>
          </div>
        ))}
      </dl>
    </button>
  )
}
