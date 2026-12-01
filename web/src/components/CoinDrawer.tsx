import { useEffect, useState } from 'react'
import type { Meta, Row } from '../types'
import { fetchPayload } from '../data'
import { SHORT_CAT, fmtMetric, nextPointAt, num, usdM } from '../lib'
import { RecBadge } from './RecBadge'

function useHistory(symbol: string, dates: string[]) {
  const [pts, setPts] = useState<{ date: string; score: number; lev: number }[]>([])
  useEffect(() => {
    let live = true
    Promise.all(
      dates.slice(0, 60).map((d) =>
        fetchPayload(`history/${d}.json`)
          .then((p) => {
            const r = p.rows.find((x) => x.Symbol === symbol)
            return r ? { date: d, score: r.Score, lev: r['Max Lev. on HL'] } : null
          })
          .catch(() => null),
      ),
    ).then((xs) => live && setPts(xs.filter((x) => x !== null).reverse()))
    return () => {
      live = false
    }
  }, [symbol, dates])
  return pts
}

function Spark({ pts, line }: { pts: { score: number }[]; line: number }) {
  if (pts.length < 2) return <div className="text-xs text-faint">History builds up as you run the backend daily.</div>
  const w = 280
  const h = 56
  const vals = [...pts.map((p) => p.score), line]
  const lo = Math.min(...vals) - 3
  const hi = Math.max(...vals) + 3
  const x = (i: number) => (i / (pts.length - 1)) * w
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h
  return (
    <svg width={w} height={h} className="overflow-visible">
      <line x1={0} x2={w} y1={y(line)} y2={y(line)} stroke="var(--red)" strokeDasharray="3 3" opacity={0.7} />
      <polyline points={pts.map((p, i) => `${x(i)},${y(p.score)}`).join(' ')} fill="none" stroke="var(--accent-fill)" strokeWidth={1.5} />
      <circle cx={x(pts.length - 1)} cy={y(pts[pts.length - 1].score)} r={3} fill="var(--accent-fill)" />
    </svg>
  )
}

export function CoinDrawer({ row, meta, dates, onClose }: { row: Row; meta: Meta; dates: string[]; onClose: () => void }) {
  const hist = useHistory(row.Symbol, dates)
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    // Keep the page underneath from scrolling while the panel is open.
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', k)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const hlName = String(row['HL Name'] ?? row.Symbol)
  const ctx: [string, string][] = [
    ['Mark', num(row, 'Mark Px')?.toPrecision(5) ?? '—'],
    ['24h vol', usdM(num(row, 'HL 24h Vol $m'))],
    ['OI now', usdM(num(row, 'HL OI $m (now)'))],
    ['Funding 1h', num(row, 'Funding 1h %') !== null ? `${num(row, 'Funding 1h %')!.toFixed(4)}%` : '—'],
  ]

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${hlName} details`}
        onClick={(e) => e.stopPropagation()}
        className="h-full w-full max-w-md overflow-y-auto overscroll-contain border-l border-line bg-panel shadow-2xl"
      >
        {/* Sticky bar so the close button stays reachable on phones, where the panel is full-width
            and there's no backdrop left to tap. */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-panel/95 px-5 py-2.5 backdrop-blur">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">Perp detail</span>
          <button
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 grid h-9 w-9 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-fg"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold">{hlName}</h2>
              <span className="num rounded bg-panel-2 px-1.5 text-xs text-muted">{row['Max Lev. on HL']}x</span>
              {row.Strict && <span className="rounded bg-panel-2 px-1.5 text-[10px] text-muted">strict +{meta.strict_boost}</span>}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <RecBadge rec={row.Recommendation} />
              {row.Exemption && row['Rule Result'] && row['Rule Result'] !== row.Recommendation && (
                <span className="text-xs text-muted">rule says {row['Rule Result']}</span>
              )}
            </div>
          </div>
          <div className="text-right">
            <div className="num text-3xl font-medium leading-none">{row.Score}</div>
            <div className="num mt-1 text-xs text-muted">
              line {row['Lower Band']} · raise ≥ {row['Upper Band'] > 100 ? '—' : row['Upper Band']}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-2 rounded-lg bg-panel-2 p-2.5 text-xs">
          {ctx.map(([k, v]) => (
            <div key={k}>
              <div className="text-muted">{k}</div>
              <div className="num">{v}</div>
            </div>
          ))}
        </div>

        <div className="mt-5">
          <div className="mb-1 text-xs font-medium text-muted">Score history</div>
          <Spark pts={hist} line={row['Lower Band']} />
        </div>

        <div className="mt-5 flex flex-col gap-4">
          {Object.entries(meta.categories).map(([cat, c]) => {
            const got = num(row, cat) ?? 0
            return (
              <section key={cat}>
                <div className="mb-1.5 flex items-baseline justify-between">
                  <h3 className="text-sm font-medium">{SHORT_CAT[cat] ?? cat}</h3>
                  <span className="num text-xs text-muted">
                    {got}/{c.max}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {Object.entries(c.metrics).map(([m, spec]) => {
                    const pts = num(row, `Pts ${m}`) ?? 0
                    const next = nextPointAt(spec, pts)
                    return (
                      <div key={m} className="grid grid-cols-[1fr_auto] items-center gap-x-3 text-xs">
                        <div className="text-muted">{m.replace(' $m', '')}</div>
                        <div className="num text-right">{fmtMetric(m, num(row, m))}</div>
                        <div className="col-span-2 mt-0.5 flex items-center gap-2">
                          <div className="flex flex-1 gap-[2px]">
                            {Array.from({ length: spec.steps }, (_, i) => (
                              <div key={i} className="h-1.5 flex-1 rounded-[1px]" style={{ background: i < pts ? 'var(--accent-fill)' : 'var(--line)' }} />
                            ))}
                          </div>
                          <span className="num w-32 shrink-0 text-right text-[10px] text-faint">
                            {next === null ? 'max' : `+1 at ${spec.kind === 'reverse_linear' ? '≤' : '≥'} ${fmtMetric(m, next)}`}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
        <a
          className="mt-6 inline-block text-xs text-accent hover:underline"
          href={`https://app.hyperliquid.xyz/trade/${hlName}`}
          target="_blank"
          rel="noreferrer"
        >
          Open {hlName} on Hyperliquid ↗
        </a>
        </div>
      </aside>
    </div>
  )
}
