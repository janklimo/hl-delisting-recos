"""Data download + per-source processing. Each download is cached per UTC day under cache/."""

from __future__ import annotations

import json
import math
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable

import ccxt
import numpy as np
import pandas as pd
import requests

from .config import (
    DAYS_TO_CONSIDER,
    EXCH_TOKEN_ALIASES,
    PRE_MARKET_OVERRIDES,
    REFERENCE_EXCH,
    TOKEN_ALIASES,
    Coin,
    ExchangeName,
    SpotFut,
)

HL_INFO = "https://api.hyperliquid.xyz/info"


def log(msg: str, level: int = 0) -> None:
    print("  " * level + msg, flush=True)


def clean_symbol(symbol: str, exch: ExchangeName | str = "") -> Coin:
    """Strip pair suffix and multiplier prefixes, then apply aliases (upstream logic)."""
    redone = symbol.split("/")[0]
    for suffix in ["10000000", "1000000", "1000", "k"]:
        redone = redone.replace(suffix, "")
    redone = EXCH_TOKEN_ALIASES.get((redone, exch), redone)
    return TOKEN_ALIASES.get(redone, redone)


class Cache:
    def __init__(self, root: Path, refresh: bool = False):
        self.dir = root / time.strftime("%Y-%m-%d", time.gmtime())
        self.dir.mkdir(parents=True, exist_ok=True)
        self.refresh = refresh

    def get(self, name: str, fetch: Callable[[], Any]) -> Any:
        path = self.dir / f"{name}.json"
        if path.exists() and not self.refresh:
            return json.loads(path.read_text())
        data = fetch()
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data))
        tmp.replace(path)
        return data


# ---------------------------------------------------------------- Hyperliquid


def fetch_hl_meta() -> list[Any]:
    r = requests.post(HL_INFO, json={"type": "metaAndAssetCtxs"}, timeout=30)
    r.raise_for_status()
    return r.json()


def process_hl_meta(raw: list[Any]) -> pd.DataFrame:
    universe, ctxs = raw[0]["universe"], raw[1]
    df = pd.DataFrame([u | c for u, c in zip(universe, ctxs)])
    if "isDelisted" in df:
        df = df[df.isDelisted != True]  # noqa: E712
    df.index = pd.Index([n[1:] if n.startswith("k") else n for n in df.name])
    df["Max Lev. on HL"] = df["maxLeverage"]
    df["HL Name"] = df["name"]
    df["Mark Px"] = pd.to_numeric(df["markPx"], errors="coerce")
    df["HL 24h Vol $m"] = pd.to_numeric(df["dayNtlVlm"], errors="coerce") / 1e6
    df["HL OI $m (now)"] = pd.to_numeric(df["openInterest"], errors="coerce") * df["Mark Px"] / 1e6
    df["Funding 1h %"] = pd.to_numeric(df["funding"], errors="coerce") * 100
    # HL runs pre-market perps (hyperps) in strictIsolated mode; among listed perps nothing else uses it.
    mode = df["marginMode"] if "marginMode" in df else pd.Series(None, index=df.index)
    df["Pre-market"] = (mode == "strictIsolated") | df.index.isin(PRE_MARKET_OVERRIDES)
    df["Oracle vs Mark %"] = (pd.to_numeric(df["oraclePx"], errors="coerce") / df["Mark Px"] - 1) * 100
    return df[["Max Lev. on HL", "HL Name", "Mark Px", "HL 24h Vol $m", "HL OI $m (now)", "Funding 1h %",
               "Pre-market", "Oracle vs Mark %"]]


# ---------------------------------------------------------- Reference exchanges


def _wanted_market(market: str, spot_fut: SpotFut) -> bool:
    if spot_fut == "spot" and ":" in market:
        return False
    if spot_fut == "futures" and ":USD" not in market:
        return False
    return "/USD" in market and "-" not in market


def fetch_exchange_candles(
    exch: ExchangeName, spot_fut: SpotFut, coins: set[Coin] | None
) -> dict[str, Any]:
    """Daily OHLCV for USD-quoted markets; only markets mapping to `coins` when given."""
    api = getattr(ccxt, exch)({"enableRateLimit": True, "timeout": 20_000})
    # ccxt paces HL candleSnapshot at ~5 req/s, but HL charges weight 20 against a 1200/min per-IP
    # budget. One call per 2.8s ~= 430 weight/min per instance, so spot + futures together stay under.
    min_gap = 2.8 if exch == "hyperliquid" else 0.0
    last_call = 0.0
    api.load_markets()
    since = int((time.time() - (DAYS_TO_CONSIDER + 8) * 86400) * 1000)
    out: dict[str, Any] = {"candles": {}, "contract_size": {}}
    markets = [
        m for m in api.markets
        if _wanted_market(m, spot_fut) and (coins is None or clean_symbol(m, exch) in coins)
    ]
    for i, market in enumerate(markets):
        for attempt in range(3):
            try:
                time.sleep(max(0.0, last_call + min_gap - time.monotonic()))
                last_call = time.monotonic()
                out["candles"][market] = api.fetch_ohlcv(market, "1d", since=since, limit=DAYS_TO_CONSIDER + 8)
                out["contract_size"][market] = api.markets[market].get("contractSize")
                break
            except Exception as e:  # noqa: BLE001 - exchange errors are many and varied
                if attempt == 2:
                    log(f"{exch} {market}: giving up ({type(e).__name__}: {str(e)[:80]})", 3)
                    break
                rate_limited = isinstance(e, (ccxt.RateLimitExceeded, ccxt.DDoSProtection))
                time.sleep((20 if rate_limited else 2) * (attempt + 1))
    log(f"{exch} {spot_fut}: {len(out['candles'])}/{len(markets)} markets", 2)
    del api  # drop the market list before the next exchange loads
    return out


def download_reference(cache: Cache, coins: set[Coin] | None) -> dict[tuple[str, str], Any]:
    jobs = [(e, sf) for e, sfs in REFERENCE_EXCH.items() for sf in sfs]
    suffix = "hl" if coins is not None else "all"
    results: dict[tuple[str, str], Any] = {}
    # Each ccxt instance holds its full market list in memory; cap concurrency for small VMs.
    workers = int(os.environ.get("CCXT_WORKERS", "5"))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = {
            pool.submit(
                cache.get,
                f"candles_{e}_{sf}_{suffix}",
                lambda e=e, sf=sf: fetch_exchange_candles(e, sf, coins),
            ): (e, sf)
            for e, sf in jobs
        }
        for fut in as_completed(futs):
            e, sf = futs[fut]
            try:
                results[e, sf] = fut.result()
            except Exception as ex:  # noqa: BLE001
                log(f"!! {e} {sf} failed entirely: {type(ex).__name__}: {str(ex)[:120]}", 2)
    return results


def geomean_three(s: pd.Series) -> float:
    """Geometric mean of the three largest per-exchange volumes."""
    return float(np.exp(np.log(s + 1).sort_values().iloc[-3:].sum() / 3) - 1)


def process_reference(raw: dict[tuple[str, str], Any]) -> pd.DataFrame:
    cutoff_ms = (time.time() - (DAYS_TO_CONSIDER + 5) * 86400) * 1000
    rows: dict[tuple[str, str, Coin], dict[str, float]] = {}
    for (exch, spot_fut), data in raw.items():
        for symbol, candles in data["candles"].items():
            if not candles:
                continue
            coin = clean_symbol(symbol, exch)
            m = (
                pd.DataFrame(candles, columns=[*"tohlcv"])
                .set_index("t")
                .sort_index()
                .loc[cutoff_ms:]
                .iloc[-DAYS_TO_CONSIDER - 1 : -1]  # drop today's partial candle
                .astype(float)
            )
            if not len(m):
                continue
            cs = min(data["contract_size"].get(symbol) or 1, 1)
            vol = (np.minimum(m.l, m.c.iloc[-1]) * m.v).mean() * cs / 1e6
            if vol >= rows.get((exch, spot_fut, coin), {}).get("volume", 0):
                # NB: upstream measures volatility over only the last 2 daily returns.
                rows[exch, spot_fut, coin] = {
                    "volume": vol,
                    "std": (m.c / m.c.shift() - 1).iloc[-2:].dropna().std(),
                    "intra_day_range": (m.h / m.l - 1).iloc[-2:].dropna().std(),
                }

    df = pd.DataFrame(rows).T
    df.index.names = ["exch", "spot_fut", "coin"]
    df = df.astype(float).fillna(0)
    out = (
        df.groupby(["spot_fut", "coin"])
        .agg({"volume": [geomean_three, "sum"], "std": "median", "intra_day_range": "median"})
        .unstack(0)
        .fillna(0)
    )
    names = {"volume": "Volume", "intra_day_range": "Intraday range", "std": "Volatility"}
    msrs = {"geomean_three": "Geomean-3 $m", "sum": "$m", "median": "(std)"}
    out.columns = [
        f"{'Spot' if sf == 'spot' else 'Fut'} {names[item]} {msrs[msr]}" for item, msr, sf in out.columns
    ]
    # Count of venues with meaningful volume (>$100k/day), useful context for delisting.
    venues = df[df.volume > 0.1].groupby(["coin", "spot_fut"]).size().unstack(fill_value=0)
    out["Spot venues"] = venues.get("spot", 0)
    out["Fut venues"] = venues.get("futures", 0)
    return out


# --------------------------------------------------------------- Market caps


def _cmc_key() -> str | None:
    if key := os.environ.get("CMC_API_KEY"):
        return key
    try:
        import keyring

        return keyring.get_password("cmc", "cmc")
    except Exception:  # noqa: BLE001
        return None


def fetch_market_caps(coins: set[Coin]) -> dict[str, Any]:
    """CoinMarketCap if a key is configured (env CMC_API_KEY or keyring cmc/cmc), else CoinGecko."""
    if key := _cmc_key():
        r = requests.get(
            "https://pro-api.coinmarketcap.com/v1/cryptocurrency/listings/latest",
            params={"limit": 5000},
            headers={"X-CMC_PRO_API_KEY": key},
            timeout=30,
        )
        r.raise_for_status()
        rows = [
            {
                "symbol": TOKEN_ALIASES.get(a["name"], a["symbol"]),
                "mc": a["quote"]["USD"]["market_cap"],
                "fd_mc": a["quote"]["USD"]["fully_diluted_market_cap"],
            }
            for a in r.json()["data"]
        ]
        return {"source": "CoinMarketCap", "rows": rows}

    # CoinGecko free API: look up exactly the symbols we care about (plus alias spellings).
    lookup = set(coins) | {k for k, v in TOKEN_ALIASES.items() if v in coins and " " not in k}
    symbols = sorted(s.lower() for s in lookup)
    rows = []
    for i in range(0, len(symbols), 50):
        batch = symbols[i : i + 50]
        for attempt in range(6):
            r = requests.get(
                "https://api.coingecko.com/api/v3/coins/markets",
                params={"vs_currency": "usd", "symbols": ",".join(batch), "include_tokens": "top", "per_page": 250},
                timeout=30,
            )
            if r.status_code == 429:
                time.sleep(15 * (attempt + 1))
                continue
            r.raise_for_status()
            break
        for a in r.json():
            rows.append(
                {
                    "symbol": TOKEN_ALIASES.get(a["name"], a["symbol"].upper()),
                    "mc": a.get("market_cap") or 0,
                    "fd_mc": a.get("fully_diluted_valuation") or 0,
                }
            )
        time.sleep(3)
    return {"source": "CoinGecko", "rows": rows}


def process_market_caps(raw: dict[str, Any]) -> pd.DataFrame:
    df = pd.DataFrame(raw["rows"])
    df["symbol"] = df["symbol"].map(clean_symbol)
    df[["mc", "fd_mc"]] = df[["mc", "fd_mc"]].apply(pd.to_numeric, errors="coerce")
    df = df.groupby("symbol")[["mc", "fd_mc"]].max()
    df.loc[df.mc <= 0, "mc"] = np.nan
    df["MC $m"] = df.mc.fillna(df.fd_mc) / 1e6
    return df[["MC $m"]]


def sig_figs(x: float, n: int = 3) -> float:
    if x is None or not np.isfinite(x) or x <= 0:
        return 0
    return round(x, int(n - 1 - math.floor(math.log10(x))))
