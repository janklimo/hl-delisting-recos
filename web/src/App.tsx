import { useEffect, useMemo, useState } from 'react'
import type { Payload } from './types'
import { isBubble } from './lib'
import { CandidateCard } from './components/CandidateCard'
import { StripChart } from './components/StripChart'
import { CoinTable } from './components/CoinTable'
import { CoinDrawer } from './components/CoinDrawer'
import { fetchPayload } from './data'
import { Methodology } from './components/Methodology'
import { ThemeToggle } from './components/ThemeToggle'
import { ExemptCard } from './components/ExemptCard'

function Section({ title, sub, id, children }: { title: string; sub?: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-6">
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {sub && <span className="text-xs text-muted">{sub}</span>}
      </div>
      {children}
    </section>
  )
}

function Kpi({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`num mt-1 text-2xl font-medium ${tone ?? ''}`}>{value}</div>
    </div>
  )
}

export default function App() {
  const [dates, setDates] = useState<string[]>([])
  const [date, setDate] = useState<string | null>(null)
  const [data, setData] = useState<Payload | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    fetch('data/index.json')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((i: { dates: string[] }) => {
        setDates(i.dates)
        setDate(i.dates[0] ?? null)
      })
      .catch(() => setErr('No snapshot yet. Locally: run `make data`. On Fly the first snapshot takes ~6 min after deploy.'))
  }, [])

  useEffect(() => {
    if (!date) return
    fetchPayload(`history/${date}.json`).then(setData, () => setErr(`Could not load ${date}`))
  }, [date])

  const rows = useMemo(() => data?.rows.filter((r) => r['Max Lev. on HL'] > 0) ?? [], [data])
  const delist = rows.filter((r) => r.Recommendation === 'Delist').sort((a, b) => a.Margin - b.Margin)
  const delever = rows.filter((r) => r.Recommendation === 'Dec. Lev.').sort((a, b) => a.Margin - b.Margin)
  const bubble = rows.filter((r) => isBubble(r) && r['Max Lev. on HL'] === 3).sort((a, b) => a.Margin - b.Margin)
  const raise = rows.filter((r) => r.Recommendation === 'Inc. Lev.')
  const exempt = rows.filter((r) => r.Exemption).sort((a, b) => a.Score - b.Score)
  const openRow = rows.find((r) => r.Symbol === open)

  if (err) return <div className="p-10 text-muted">{err}</div>
  if (!data) return <div className="p-10 text-muted">Loading…</div>
  const { meta } = data

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5 pt-8">
        <div>
          <div className="text-xs font-medium uppercase tracking-[0.18em] text-accent">Hyperliquid · main perp dex</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Delisting watch</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Every listed perp scored 0–100 on market cap, external spot and perp volume, price stability, and HL activity and
            liquidity. 3x perps below their line are delisting candidates; higher-leverage perps below theirs should be de-levered.{' '}
            <a href="#methodology" className="text-accent hover:underline">
              How it's scored ↓
            </a>
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 text-xs text-muted">
          <div className="flex items-center gap-2">
            <select value={date ?? ''} onChange={(e) => setDate(e.target.value)} className="num h-8 rounded-md border border-line bg-panel px-2 text-sm text-fg">
              {dates.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
            <ThemeToggle />
          </div>
          <span>generated {meta.generated}</span>
          <span>
            HL book + HLP {meta.hl_live_at} · mcap {meta.market_cap_source}
            {meta.prev_date && <> · Δ vs {meta.prev_date}</>}
          </span>
        </div>
      </header>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Kpi label="Listed perps" value={rows.length} />
        <Kpi label="Delist" value={delist.length} tone="text-red" />
        <Kpi label="Reduce leverage" value={delever.length} tone="text-amber" />
        <Kpi label="3x on the bubble" value={bubble.length} tone="text-amber" />
        <Kpi label="Raise leverage" value={raise.length} tone="text-green" />
      </div>

      <Section title="Delist candidates" sub="3x perps scoring below the line, worst first">
        {delist.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {delist.map((r) => (
              <CandidateCard key={r.Symbol} row={r} meta={meta} onOpen={setOpen} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">No 3x perp is below the line.</p>
        )}
      </Section>

      {delever.length > 0 && (
        <Section title="Reduce leverage" sub="above 3x but below their tier's line">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {delever.map((r) => (
              <CandidateCard key={r.Symbol} row={r} meta={meta} onOpen={setOpen} />
            ))}
          </div>
        </Section>
      )}

      {exempt.length > 0 && (
        <Section title="Exempt" sub="pre-market and recently listed perps aren't held to the delist line">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {exempt.map((r) => (
              <ExemptCard key={r.Symbol} row={r} meta={meta} onOpen={setOpen} />
            ))}
          </div>
        </Section>
      )}

      {bubble.length > 0 && (
        <Section title="On the bubble" sub="3x perps within 6 points of the delist line">
          <div className="flex flex-wrap gap-2">
            {bubble.map((r) => (
              <button
                key={r.Symbol}
                onClick={() => setOpen(r.Symbol)}
                className="num rounded-lg border border-line bg-panel px-3 py-1.5 text-sm hover:border-faint"
              >
                {r['HL Name'] ?? r.Symbol} <span className="text-muted">{r.Score}</span>{' '}
                <span className="text-amber">+{r.Margin}</span>
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section title="All perps by leverage tier" sub="dot = perp · red zone = below line · click for detail">
        <div className="rounded-lg border border-line bg-panel p-3">
          <StripChart rows={rows} meta={meta} selected={open} onOpen={setOpen} />
        </div>
      </Section>

      <Section title="Full table">
        <CoinTable rows={rows} meta={meta} onOpen={setOpen} />
      </Section>

      <Section id="methodology" title="How the score works">
        <Methodology meta={meta} />
      </Section>

      {openRow && <CoinDrawer row={openRow} meta={meta} dates={dates} onClose={() => setOpen(null)} />}
    </div>
  )
}
