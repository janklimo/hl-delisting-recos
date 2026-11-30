import type { Rec } from '../types'
import { recTone } from '../lib'

export function RecBadge({ rec, small }: { rec: Rec; small?: boolean }) {
  const t = recTone[rec]
  return (
    <span
      className={`inline-flex items-center rounded-full font-medium ${t.fg} ${t.bg} ${
        small ? 'px-1.5 py-px text-[10px]' : 'px-2 py-0.5 text-xs'
      }`}
    >
      {t.label}
    </span>
  )
}

export function Delta({ d }: { d: number | null }) {
  if (d === null || d === 0) return <span className="num text-faint">{d === 0 ? '±0' : ''}</span>
  return (
    <span className={`num ${d > 0 ? 'text-green' : 'text-red'}`}>
      {d > 0 ? '▲' : '▼'}
      {Math.abs(d)}
    </span>
  )
}
