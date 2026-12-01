import { useEffect, useRef, useState } from 'react'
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

type HistPt = { date: string; score: number; lev: number }

/** Score over past snapshots, with the delist / de-lever line, end values and dates labelled. */
function ScoreHistory({ pts, line, lineLabel }: { pts: HistPt[]; line: number; lineLabel: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])

  const first = pts[0]
  const last = pts[pts.length - 1]
  const header = (
    <div className="mb-1 flex items-baseline justify-between text-xs">
      <span className="font-medium text-muted">Score history</span>
      {pts.length >= 2 && (
        <span className="num text-muted">
          {first.score} → <span className="text-fg">{last.score}</span>{' '}
          <span className={last.score - first.score < 0 ? 'text-red' : last.score - first.score > 0 ? 'text-green' : ''}>
            {last.score - first.score > 0 ? '+' : last.score - first.score < 0 ? '−' : '±'}
            {Math.abs(last.score - first.score)}
          </span>{' '}
          over {pts.length} snapshots
        </span>
      )}
    </div>
  )
  if (pts.length < 2)
    return (
      <div ref={ref}>
        {header}
        <div className="text-xs text-faint">
          {pts.length === 1 ? `One snapshot so far (${first.date}, score ${first.score}).` : 'No history yet.'} A new
          point is added every day.
        </div>
      </div>
    )

  const h = 96
  const pad = { l: 26, r: 30, t: 14, b: 18 }
  const vals = [...pts.map((p) => p.score), line]
  const lo = Math.floor((Math.min(...vals) - 4) / 5) * 5
  const hi = Math.ceil((Math.max(...vals) + 4) / 5) * 5
  const x = (i: number) => pad.l + (i / (pts.length - 1)) * (w - pad.l - pad.r)
  const y = (v: number) => pad.t + ((hi - v) / (hi - lo)) * (h - pad.t - pad.b)
  const fmt = (d: string) => d.slice(5).replace('-', '/')

  return (
    <div ref={ref}>
      {header}
      <svg width={w} height={h} className="block overflow-visible">
        {/* y-axis: bounds */}
        {[hi, lo].map((v) => (
          <text key={v} x={pad.l - 6} y={y(v)} dy="0.32em" textAnchor="end" className="num fill-faint text-[10px]">
            {v}
          </text>
        ))}
        <line x1={pad.l} x2={w - pad.r} y1={y(lo)} y2={y(lo)} stroke="var(--line)" />
        {/* delist / de-lever line */}
        <line x1={pad.l} x2={w - pad.r} y1={y(line)} y2={y(line)} stroke="var(--red)" strokeDasharray="3 3" opacity={0.8} />
        <text x={pad.l + 2} y={y(line)} dy={-4} className="num fill-red text-[10px]">
          {lineLabel} &lt; {line}
        </text>
        {/* score */}
        <polyline
          points={pts.map((p, i) => `${x(i)},${y(p.score)}`).join(' ')}
          fill="none"
          stroke="var(--accent-fill)"
          strokeWidth={1.75}
          strokeLinejoin="round"
        />
        {pts.map((p, i) => (
          <circle key={p.date} cx={x(i)} cy={y(p.score)} r={i === pts.length - 1 ? 3.5 : 2} fill="var(--accent-fill)">
            <title>{`${p.date}: score ${p.score} (${p.lev}x)`}</title>
          </circle>
        ))}
        {/* end values */}
        <text x={x(0)} y={y(first.score)} dy={-7} textAnchor="start" className="num fill-muted text-[10px]">
          {first.score}
        </text>
        <text x={x(pts.length - 1) + 7} y={y(last.score)} dy="0.32em" className="num fill-fg text-[11px] font-medium">
          {last.score}
        </text>
        {/* x-axis: dates */}
        <text x={x(0)} y={h - 3} textAnchor="start" className="num fill-faint text-[10px]">
          {fmt(first.date)}
        </text>
        <text x={x(pts.length - 1)} y={h - 3} textAnchor="end" className="num fill-faint text-[10px]">
          {fmt(last.date)}
        </text>
      </svg>
    </div>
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
          <ScoreHistory pts={hist} line={row['Lower Band']} lineLabel={row['Max Lev. on HL'] <= 3 ? 'delist' : 'de-lever'} />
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
