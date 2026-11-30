# HL delisting recos

Scores every perp on the Hyperliquid main dex and flags **delist** (3x perps below the
line) and **reduce leverage** (higher-tier perps below their line) candidates. The
methodology is ported from
[stalequant/delisting_reco](https://github.com/stalequant/stalequant/blob/main/delisting_reco/build_delisting_recos.py).

```
make setup     # once
make dev       # fetch today's data → open http://localhost:5173
make build     # static site in web/dist/, deployable anywhere
```

## Layout

- `backend/hl_delisting/` (Python): downloads data, scores, and writes JSON to `web/public/data/`:
  - `history/<date>.json`: one snapshot per UTC day (`meta` + `rows`)
  - `latest.json`, `index.json` (list of available dates)
- `web/` (Vite + React + Tailwind): reads that JSON. It shows candidate cards, a score-by-leverage
  chart, a sortable table and a per-perp drawer with each metric's points, the value needed for the
  next point, and the score history.

Run `make data` once a day (cron/launchd). This builds up history, so the app can show score
changes (Δ) and newly flagged perps.

## Scoring (0–100, +5 for HL "strict" tokens)

| Category | Pts | Metrics |
|---|---|---|
| Market cap | 15 | CoinMarketCap (if `CMC_API_KEY` env or keyring `cmc/cmc`), else CoinGecko |
| Spot volume | 20 | 30d mean daily USD volume across 10 spot venues via ccxt: sum and top-3 geomean |
| Futures volume | 20 | same, across 11 perp venues |
| Price behaviour | 10 | dispersion of recent daily returns / intraday ranges (lower = better) |
| HL activity | 15 | HL 30d volume, HL OI |
| HL liquidity | 20 | HLP share of volume / OI (lower = better), book slippage at $3k / $30k |

Lines by max leverage: 3x → delist below **37**; 5x → de-lever below **48**; 10x+ → below **60**.
Raise leverage at ≥ 75 / 85 (3x / 5x). The thresholds are in `backend/hl_delisting/config.py`.

## Differences from upstream

- **HL activity/liquidity come from the HL API directly.** Upstream used Thunderhead's
  CloudFront feed, which stopped updating on 2026-04-03. All perps listed since then would score 0
  on 35% of the scale. Live substitutes: 30d volume from HL daily candles (same definition); OI and
  slippage are *current snapshots* (upstream: 30d avg / median); HLP volume share uses the last 4h of
  HLP fills (the HL API only serves the newest 10k fills per address).
- Reference candles are fetched only for coins listed on HL, using ccxt's rate limiter
  (upstream fetches every USD market with a 2s sleep, which takes hours). Use `--full` to score unlisted coins too.
- Cache is per UTC day (`backend/cache/<date>/`); upstream's cache never expired.
- The leverage tier lookup no longer KeyErrors on 1x/2x/4x/20x-style tiers.
- Kept as-is: "volatility" uses only the last 2 daily returns (upstream behaviour).

## Deploy (Fly.io)

One machine in `fra` with a 1 GB volume at `/data`. The machine runs:
- **Caddy**, which serves the built app plus `/data/public` (snapshots) from the volume
- **`hl_delisting.scheduler`**, which takes a snapshot on boot if today's is missing, then daily at `RUN_AT_UTC` (00:30)

Raw downloads go in `/data/cache` and are pruned after 2 days. Snapshots in `/data/public/history` are kept forever.

```
fly apps create hl-delisting-recos
fly volumes create hl_delisting_data --region fra --size 1
fly deploy
fly logs                      # watch the first snapshot (~6 min)
fly ssh console -C "python -m hl_delisting --refresh"   # manual re-run
```
