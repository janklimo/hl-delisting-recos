import type { CutoffSpec, Rec, Row } from './types'

export const num = (r: Row, k: string): number | null => {
  const v = r[k]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Value already in $m → compact dollar string. */
export function usdM(m: number | null): string {
  if (m === null) return '—'
  const v = m * 1e6
  if (v >= 1e9) return `$${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)}B`
  if (v >= 1e6) return `$${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M`
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`
  if (v > 0) return `$${v.toFixed(0)}`
  return '$0'
}

export function fmtMetric(metric: string, v: number | null): string {
  if (v === null) return '—'
  if (metric.includes('$m')) return usdM(v)
  if (metric.includes('%')) return `${v.toFixed(v < 1 ? 2 : 1)}%`
  if (metric.includes('Slip')) return v >= 10_000 ? 'no fill' : `${v.toFixed(1)} bps`
  if (metric.includes('(std)')) return `${(v * 100).toFixed(1)}%`
  return v.toPrecision(3)
}

export function thresholds(spec: CutoffSpec): number[] {
  const { start: s, end: e, steps: n } = spec
  return Array.from({ length: n + 1 }, (_, k) =>
    spec.kind === 'exp' ? s * (e / s) ** (k / n) : s + (e - s) * (k / n),
  )
}

/** Value needed to earn one more point on this metric, or null if maxed. */
export function nextPointAt(spec: CutoffSpec, pts: number): number | null {
  if (pts >= spec.steps) return null
  return thresholds(spec)[pts + 1]
}

export const recTone: Record<Rec, { label: string; fg: string; bg: string }> = {
  Delist: { label: 'Delist', fg: 'text-red', bg: 'bg-red-soft' },
  'Dec. Lev.': { label: 'Reduce lev.', fg: 'text-amber', bg: 'bg-amber-soft' },
  'Inc. Lev.': { label: 'Raise lev.', fg: 'text-green', bg: 'bg-green-soft' },
  List: { label: 'List', fg: 'text-green', bg: 'bg-green-soft' },
  'Pre-market': { label: 'Pre-market', fg: 'text-accent', bg: 'bg-accent-fill/15' },
  'New listing': { label: 'New listing', fg: 'text-accent', bg: 'bg-accent-fill/15' },
  '': { label: 'Hold', fg: 'text-muted', bg: 'bg-panel-2' },
}

export const recColor: Record<Rec, string> = {
  Delist: 'var(--red)',
  'Dec. Lev.': 'var(--amber)',
  'Inc. Lev.': 'var(--green)',
  List: 'var(--green)',
  'Pre-market': 'var(--accent-fill)',
  'New listing': 'var(--accent-fill)',
  '': 'var(--muted)',
}

export const SHORT_CAT: Record<string, string> = {
  'Market Cap Score': 'Mcap',
  'Spot Volume Score': 'Spot vol',
  'Futures Volume Score': 'Fut vol',
  'Price Behavior Score': 'Stability',
  'HL Activity Score': 'HL activity',
  'HL Liquidity Score': 'HL liquidity',
}

export const levLabel = (lev: number) => `${lev}x`

/** "On the bubble": not flagged yet but within `gap` points of the lower band. */
export const isBubble = (r: Row, gap = 6) => r.Recommendation === '' && r.Margin >= 0 && r.Margin < gap

export function delta(r: Row): number | null {
  const p = r['Prev Score']
  return typeof p === 'number' ? r.Score - p : null
}

export const isNewFlag = (r: Row) =>
  r['Prev Recommendation'] !== undefined &&
  r['Prev Recommendation'] !== null &&
  r.Recommendation !== '' &&
  r['Prev Recommendation'] !== r.Recommendation
