import type { Meta } from '../types'
import { SHORT_CAT } from '../lib'

const REPO = 'https://github.com/janklimo/hl-delisting-recos'
const src = (file: string) => `${REPO}/blob/main/backend/hl_delisting/${file}`

const FILES = {
  config: src('config.py'),
  scoring: src('scoring.py'),
  sources: src('sources.py'),
  live: src('hl_live.py'),
}

type CatInfo = { what: string; source: string; file: keyof typeof FILES; better: 'higher' | 'lower' }

const CATS: Record<string, CatInfo> = {
  'Market Cap Score': {
    what: 'Circulating market cap (falls back to fully diluted).',
    source: 'CoinGecko or CoinMarketCap',
    file: 'sources',
    better: 'higher',
  },
  'Spot Volume Score': {
    what: '30-day average daily spot volume, summed across venues, plus the geometric mean of the 3 largest venues.',
    source: '10 spot venues via ccxt (Binance, Bybit, OKX, Coinbase, …)',
    file: 'sources',
    better: 'higher',
  },
  'Futures Volume Score': {
    what: 'Same as spot, for linear USD perps on other venues.',
    source: '11 perp venues via ccxt',
    file: 'sources',
    better: 'higher',
  },
  'Price Behavior Score': {
    what: 'Dispersion of recent daily returns and intraday ranges on spot markets, median across venues.',
    source: 'Spot daily candles',
    file: 'sources',
    better: 'lower',
  },
  'HL Activity Score': {
    what: '30-day average daily HL volume, and current HL open interest.',
    source: 'Hyperliquid API',
    file: 'live',
    better: 'higher',
  },
  'HL Liquidity Score': {
    what: "HLP's share of volume and OI, plus the order-book slippage of a $3k and a $30k market order.",
    source: 'Hyperliquid API (L2 book, HLP vaults)',
    file: 'live',
    better: 'lower',
  },
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
      {children}
    </a>
  )
}

export function Methodology({ meta }: { meta: Meta }) {
  const cats = Object.entries(meta.categories)
  const total = cats.reduce((a, [, c]) => a + c.max, 0)
  const lb = meta.bands.lb
  const ub = meta.bands.ub
  const tiers: { tier: string; low: string; high: string }[] = [
    { tier: '3x', low: `Delist below ${lb['3']}`, high: `Raise leverage at ${ub['3']}+` },
    { tier: '5x', low: `Reduce leverage below ${lb['5']}`, high: `Raise leverage at ${ub['5']}+` },
    { tier: '10x and up', low: `Reduce leverage below ${lb['10']}`, high: ub['10'] > 100 ? 'Top tier' : `Raise at ${ub['10']}+` },
  ]

  return (
    <div className="rounded-lg border border-line bg-panel p-5">
      <p className="max-w-3xl text-sm text-muted">
        Each listed perp gets a score from 0 to {total}. Each metric earns points against fixed thresholds: log-spaced for
        volumes and market cap, linear for the rest. A metric's points add to its category, and the six categories add up to
        the score. Perps on HL's strict list get +{meta.strict_boost}. The score is then compared with a line that depends on
        the perp's current max leverage. Open any perp to see its points per metric and what it needs for the next point.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cats.map(([name, c]) => {
          const info = CATS[name]
          return (
            <div key={name} className="flex flex-col gap-1.5 rounded-lg bg-panel-2 p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium">{SHORT_CAT[name] ?? name}</h3>
                <span className="num text-xs text-muted">{c.max} pts</span>
              </div>
              {info && (
                <>
                  <p className="text-xs leading-relaxed text-muted">{info.what}</p>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1 text-[11px]">
                    <span className="text-muted">
                      {info.source} · {info.better} is better
                    </span>
                    <A href={FILES[info.file]}>{FILES[info.file].split('/').pop()} ↗</A>
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-medium">What the score means</h3>
          <table className="w-full text-xs">
            <tbody>
              {tiers.map((t) => (
                <tr key={t.tier} className="border-t border-line first:border-t-0">
                  <td className="num py-1.5 pr-3 text-muted">{t.tier}</td>
                  <td className="py-1.5 pr-3 text-red">{t.low}</td>
                  <td className="py-1.5 text-green">{t.high}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">
            These are recommendations for validators to weigh, not automatic actions. The rules are in{' '}
            <A href={FILES.scoring}>scoring.py</A> and every threshold is in <A href={FILES.config}>config.py</A>.
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">Caveats</h3>
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
            <li>HL open interest, slippage and HLP's share of OI are snapshots taken at run time, not 30-day averages.</li>
            <li>HLP's share of volume uses the last 4 hours of HLP fills, the most the HL API serves.</li>
            <li>"Stability" uses only the last two daily returns, as in the original method.</li>
            <li>Market caps are matched by ticker, so tokens that share a ticker can get the wrong value.</li>
            <li>
              Exempt: pre-market perps (HL runs them in strict-isolated mode; they have no market cap or external markets
              yet) and perps listed less than {meta.new_listing_grace_days ?? 90} days ago are never flagged to delist or
              de-lever. They're shown separately with an HL-only score.
            </li>
          </ul>
        </div>
      </div>

      <p className="mt-5 border-t border-line pt-3 text-xs text-muted">
        Snapshot taken daily at 00:30 UTC. Methodology adapted from{' '}
        <A href="https://github.com/stalequant/stalequant/blob/main/delisting_reco/build_delisting_recos.py">stalequant/delisting_reco</A>
        . Source: <A href={REPO}>janklimo/hl-delisting-recos</A>
      </p>
    </div>
  )
}
