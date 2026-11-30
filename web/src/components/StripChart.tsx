import { useEffect, useMemo, useRef, useState } from 'react'
import type { Meta, Row } from '../types'
import { recColor, recTone } from '../lib'

const TIERS = [3, 5, 10, 20] as const
const tierOf = (lev: number) => (lev >= 20 ? 20 : lev >= 10 ? 10 : lev >= 5 ? 5 : 3)
const tierLabel = (t: number) => (t === 20 ? '20x+' : `${t}x`)

function hash(s: string) {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return ((h >>> 0) % 1000) / 1000
}

/** Every listed perp as a dot: column = max leverage, height = score.
 *  Red zone = below the delist / de-lever line, green = eligible for more leverage. */
export function StripChart({
  rows,
  meta,
  selected,
  onOpen,
}: {
  rows: Row[]
  meta: Meta
  selected: string | null
  onOpen: (s: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(900)
  const [hover, setHover] = useState<Row | null>(null)

  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])

  const h = 420
  const pad = { l: 36, r: 12, t: 12, b: 28 }
  const scores = rows.map((r) => r.Score)
  const yMin = Math.max(0, Math.floor((Math.min(...scores, 40) - 5) / 10) * 10)
  const yMax = 105
  const y = (v: number) => pad.t + ((yMax - v) / (yMax - yMin)) * (h - pad.t - pad.b)
  const colW = (w - pad.l - pad.r) / TIERS.length
  const cx = (i: number) => pad.l + colW * (i + 0.5)

  const pts = useMemo(
    () =>
      rows.map((r) => {
        const i = TIERS.indexOf(tierOf(r['Max Lev. on HL']) as (typeof TIERS)[number])
        const jitter = (hash(r.Symbol) - 0.5) * colW * 0.7
        return { r, x: cx(i) + jitter, y: y(r.Score) }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, w, yMin],
  )

  const band = (t: number, key: 'lb' | 'ub') => meta.bands[key][String(t === 20 ? 10 : t)]
  // Label flagged perps, worst first, skipping any label that would collide with one already placed.
  const labelled = useMemo(() => {
    const placed: { x: number; y: number; w: number }[] = []
    const out = new Set<string>()
    const flagged = pts
      .filter(({ r }) => r.Recommendation === 'Delist' || r.Recommendation === 'Dec. Lev.')
      .sort((a, b) => a.r.Margin - b.r.Margin)
    for (const p of flagged) {
      const lw = String(p.r['HL Name'] ?? p.r.Symbol).length * 6 + 8
      const hit = placed.some((q) => Math.abs(q.y - p.y) < 11 && p.x < q.x + q.w && q.x < p.x + lw)
      if (!hit) {
        placed.push({ x: p.x, y: p.y, w: lw })
        out.add(p.r.Symbol)
      }
    }
    return out
  }, [pts])

  return (
    <div ref={ref} className="relative w-full select-none">
      <svg width={w} height={h} className="block">
        {[...Array(Math.floor((yMax - yMin) / 10) + 1)].map((_, k) => {
          const v = yMin + k * 10
          if (v > 100) return null
          return (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} stroke="var(--line)" />
              <text x={pad.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="num fill-muted text-[10px]">
                {v}
              </text>
            </g>
          )
        })}
        {TIERS.map((t, i) => {
          const lb = band(t, 'lb')
          const ub = band(t, 'ub')
          const x0 = cx(i) - colW * 0.45
          return (
            <g key={t}>
              <rect x={x0} width={colW * 0.9} y={y(Math.max(lb, yMin))} height={Math.max(0, y(yMin) - y(lb))} fill="var(--red-soft)" />
              {ub <= 100 && <rect x={x0} width={colW * 0.9} y={y(100)} height={y(ub) - y(100)} fill="var(--green-soft)" />}
              <line x1={x0} x2={x0 + colW * 0.9} y1={y(lb)} y2={y(lb)} stroke="var(--red)" strokeDasharray="3 3" opacity={0.7} />
              <text x={x0 + colW * 0.9} y={y(lb)} dy={-4} textAnchor="end" className="num fill-red text-[10px]">
                {t === 3 ? 'delist' : 'de-lever'} &lt; {lb}
              </text>
              <text x={cx(i)} y={h - 8} textAnchor="middle" className="fill-muted text-[11px]">
                {tierLabel(t)} · {rows.filter((r) => tierOf(r['Max Lev. on HL']) === t).length}
              </text>
            </g>
          )
        })}
        {pts.map(({ r, x, y: py }) => {
          const sel = r.Symbol === selected || r.Symbol === hover?.Symbol
          return (
            <g key={r.Symbol} onMouseEnter={() => setHover(r)} onMouseLeave={() => setHover(null)} onClick={() => onOpen(r.Symbol)} className="cursor-pointer">
              <circle cx={x} cy={py} r={sel ? 6 : 4} fill={recColor[r.Recommendation]} fillOpacity={r.Recommendation ? 0.95 : 0.45} stroke={sel ? 'var(--fg)' : 'none'} />
              {labelled.has(r.Symbol) && (
                <text x={x + 7} y={py} dy="0.32em" className="fill-fg text-[10px] font-medium">
                  {r['HL Name'] ?? r.Symbol}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs shadow-lg"
          style={{
            left: Math.min(pts.find((p) => p.r === hover)!.x + 12, w - 170),
            top: pts.find((p) => p.r === hover)!.y - 10,
          }}
        >
          <div className="font-semibold">{hover['HL Name'] ?? hover.Symbol}</div>
          <div className="num text-muted">
            score {hover.Score} · {hover['Max Lev. on HL']}x
          </div>
          <div className={recTone[hover.Recommendation].fg}>{recTone[hover.Recommendation].label}</div>
        </div>
      )}
    </div>
  )
}
