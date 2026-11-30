import type { Meta, Row } from '../types'
import { SHORT_CAT, num } from '../lib'

/** 100-pt score split into its six categories; each segment's width is the category's
 *  max points, the filled part is what the coin earned. */
export function ScoreStrip({ row, meta, height = 8 }: { row: Row; meta: Meta; height?: number }) {
  const cats = Object.entries(meta.categories)
  const total = cats.reduce((a, [, c]) => a + c.max, 0)
  return (
    <div className="flex w-full gap-[2px]" style={{ height }}>
      {cats.map(([name, c]) => {
        const pts = num(row, name) ?? 0
        const pct = Math.min(1, pts / c.max)
        return (
          <div
            key={name}
            title={`${SHORT_CAT[name] ?? name}: ${pts}/${c.max}`}
            className="relative overflow-hidden rounded-[2px] bg-line"
            style={{ width: `${(c.max / total) * 100}%` }}
          >
            <div
              className="absolute inset-y-0 left-0"
              style={{
                width: `${pct * 100}%`,
                background: pct < 0.34 ? 'var(--red)' : pct < 0.67 ? 'var(--amber)' : 'var(--accent-fill)',
              }}
            />
          </div>
        )
      })}
    </div>
  )
}

export function CategoryLegend({ meta }: { meta: Meta }) {
  const cats = Object.entries(meta.categories)
  const total = cats.reduce((a, [, c]) => a + c.max, 0)
  return (
    <div className="flex w-full gap-[2px] text-[10px] text-muted">
      {cats.map(([name, c]) => (
        <div key={name} className="truncate" style={{ width: `${(c.max / total) * 100}%` }}>
          {SHORT_CAT[name] ?? name}
        </div>
      ))}
    </div>
  )
}
