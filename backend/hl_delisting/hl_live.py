"""HL activity + liquidity metrics from the public HL info API.

  Volume on HL $m     30d mean daily notional, from 1d candles
  OI on HL $m         current OI notional (snapshot)
  HL Slip. $3k/$30k   current L2 book, mean of buy+sell slippage vs mid, bps (snapshot)
  HLP OI Share %      |HLP position| / OI, summed over HLP's child vaults (snapshot)
  HLP Vol Share %     HLP fill notional / HL volume over the last few hours
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict
from typing import Any

import requests

from .config import DAYS_TO_CONSIDER

HL_INFO = "https://api.hyperliquid.xyz/info"
HLP_VAULT = "0xdfc24b077bc1425ad1dea75bcb6f8158e10df303"
AGE_LOOKBACK_DAYS = 120  # candles fetched this far back, to detect recent listings
HLP_FILL_WINDOW_H = 4  # HL only serves the 10k most recent fills per address (~2k/h for HLP)
SLIP_SIZES = (3_000, 30_000)
NO_FILL_BPS = 10_000.0  # book too thin to fill the size at all


class _Limiter:
    """HL allows 1200 request-weight per minute per IP; stay under ~1000."""

    def __init__(self, per_min: float = 1000):
        self.rate = per_min / 60
        self.lock = threading.Lock()
        self.next_ok = time.monotonic()

    def wait(self, weight: float) -> None:
        with self.lock:
            now = time.monotonic()
            start = max(now, self.next_ok)
            self.next_ok = start + weight / self.rate
        time.sleep(max(0.0, start - now))


_limit = _Limiter()
_session = requests.Session()


def _info(body: dict, weight: float = 20) -> Any:
    for attempt in range(5):
        _limit.wait(weight)
        r = _session.post(HL_INFO, json=body, timeout=30)
        if r.status_code == 429:
            time.sleep(10 * (attempt + 1))
            continue
        r.raise_for_status()
        return r.json()
    raise RuntimeError(f"HL info rate-limited: {body.get('type')}")


def _slippage_bps(book: dict, notional: float) -> float:
    levels = book.get("levels") or [[], []]
    bids, asks = levels[0], levels[1]
    if not bids or not asks:
        return NO_FILL_BPS
    mid = (float(bids[0]["px"]) + float(asks[0]["px"])) / 2
    out = []
    for side in (asks, bids):
        left, cost, qty = notional, 0.0, 0.0
        for lvl in side:
            px, sz = float(lvl["px"]), float(lvl["sz"])
            take = min(left, px * sz)
            cost += take
            qty += take / px
            left -= take
            if left <= 1e-9:
                break
        if left > 1e-9:
            out.append(NO_FILL_BPS)
        else:
            out.append(abs(cost / qty / mid - 1) * 10_000)
    return sum(out) / 2


def fetch_hl_live(names: list[str], log=print) -> dict[str, Any]:
    now = int(time.time() * 1000)
    day = 86_400_000
    out: dict[str, Any] = {"fetched_at": now, "candle_start": now - AGE_LOOKBACK_DAYS * day, "coins": {}, "hlp": {}}

    log(f"candles + L2 books for {len(names)} perps (rate-limited, ~4 min)", 2)
    for i, name in enumerate(names):
        candles = _info(
            {"type": "candleSnapshot", "req": {"coin": name, "interval": "1d",
                                               "startTime": now - AGE_LOOKBACK_DAYS * day, "endTime": now}},
            weight=22,
        )
        book = _info({"type": "l2Book", "coin": name}, weight=2)
        out["coins"][name] = {
            "candles": [[c["t"], float(c["c"]), float(c["v"])] for c in candles],
            "slip": [_slippage_bps(book, n) for n in SLIP_SIZES],
        }
        if (i + 1) % 50 == 0:
            log(f"{i + 1}/{len(names)}", 3)

    vault = _info({"type": "vaultDetails", "vaultAddress": HLP_VAULT})
    children = vault.get("relationship", {}).get("data", {}).get("childAddresses", [])
    pos_ntl: dict[str, float] = defaultdict(float)
    fill_rate: dict[str, float] = defaultdict(float)  # HLP notional per hour
    for child in children:
        st = _info({"type": "clearinghouseState", "user": child}, weight=2)
        if not st["assetPositions"]:
            continue
        for ap in st["assetPositions"]:
            p = ap["position"]
            pos_ntl[p["coin"]] += abs(float(p["positionValue"]))
        # Walk the last few hours in 15-minute chunks (each well under the 2000-fill page cap).
        ntl: dict[str, float] = defaultdict(float)
        start = now - HLP_FILL_WINDOW_H * 3_600_000
        for t0 in range(start, now, 900_000):
            fills = _info({"type": "userFillsByTime", "user": child, "startTime": t0, "endTime": min(t0 + 899_999, now)},
                          weight=60)
            if len(fills) >= 2000:
                log(f"HLP {child[:8]}: 15-min chunk hit page cap; volume share understated", 3)
            for f in fills:
                ntl[f["coin"]] += float(f["sz"]) * float(f["px"])
        for c, v in ntl.items():
            fill_rate[c] += v / HLP_FILL_WINDOW_H
    out["hlp"] = {"children": children, "pos_ntl": pos_ntl, "fill_rate_per_h": fill_rate,
                  "window_h": HLP_FILL_WINDOW_H}
    return out


def process_hl_live(raw: dict[str, Any], hl: "pd.DataFrame") -> "pd.DataFrame":
    """`hl` is process_hl_meta() output (index = symbol, has 'HL Name', 24h vol, OI now)."""
    import numpy as np
    import pandas as pd

    rows = {}
    cutoff = raw["fetched_at"] - (DAYS_TO_CONSIDER + 2) * 86_400_000
    for sym, r in hl.iterrows():
        d = raw["coins"].get(r["HL Name"])
        if d is None:
            continue
        # Days since the first HL candle; None if it predates the fetched window (an old listing).
        start = raw.get("candle_start", raw["fetched_at"] - (DAYS_TO_CONSIDER + 3) * 86_400_000)
        first = d["candles"][0][0] if d["candles"] else None
        age = (raw["fetched_at"] - first) / 86_400_000 if first and first > start + 86_400_000 else None
        candles = [c for c in d["candles"] if c[0] >= cutoff][:-1][-DAYS_TO_CONSIDER:]  # drop today's partial
        vol = np.mean([c[1] * c[2] for c in candles]) / 1e6 if candles else np.nan
        day_vol = (r["HL 24h Vol $m"] or 0) * 1e6
        oi = (r["HL OI $m (now)"] or 0) * 1e6
        hlp_rate = raw["hlp"]["fill_rate_per_h"].get(r["HL Name"], 0.0)
        hlp_pos = raw["hlp"]["pos_ntl"].get(r["HL Name"], 0.0)
        rows[sym] = {
            "Volume on HL $m": vol,
            "OI on HL $m": oi / 1e6,
            "HL Slip. $3k": d["slip"][0],
            "HL Slip. $30k": d["slip"][1],
            "HLP Vol Share %": max(min(hlp_rate * 24 / day_vol * 100, 100), 0.0001) if day_vol > 0 else np.nan,
            "HLP OI Share %": max(min(hlp_pos / oi * 100, 100), 0.0001) if oi > 0 else np.nan,
            "Days on HL": round(age) if age is not None else np.nan,
        }
    return pd.DataFrame(rows).T.astype(float)
