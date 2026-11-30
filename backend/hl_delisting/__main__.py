"""Run: python -m hl_delisting [--refresh] [--full]

Writes JSON for the web app: <out>/latest.json, <out>/history/<date>.json, <out>/index.json."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

from . import sources as src
from .config import CATEGORY_MAX, HL_STRICT_BOOST, NEW_LISTING_GRACE_DAYS, SCORE_CUTOFFS, SCORE_LB, SCORE_UB, STABLE_COINS
from .hl_live import fetch_hl_live, process_hl_live
from .scoring import add_recommendations, build_scores

ROOT = Path(__file__).resolve().parent.parent  # backend/
DEFAULT_OUT = Path(os.environ.get("HL_OUT_DIR", ROOT.parent / "web" / "public" / "data"))
DEFAULT_CACHE = Path(os.environ.get("HL_CACHE_DIR", ROOT / "cache"))


def main() -> int:
    ap = argparse.ArgumentParser(description="Hyperliquid perp delisting recommendations")
    ap.add_argument("--refresh", action="store_true", help="ignore today's cache and re-download everything")
    ap.add_argument("--full", action="store_true", help="also score coins not listed on HL (listing candidates; slow)")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output dir (env HL_OUT_DIR; default web/public/data)")
    ap.add_argument("--cache", type=Path, default=DEFAULT_CACHE, help="cache dir (env HL_CACHE_DIR; default backend/cache)")
    ap.add_argument("--keep-cache-days", type=int, default=2, help="delete cache days older than this")
    args = ap.parse_args()

    t0 = time.time()
    cache = src.Cache(args.cache, refresh=args.refresh)
    _prune_cache(args.cache, args.keep_cache_days)

    src.log("Hyperliquid meta")
    hl = src.process_hl_meta(cache.get("hl_meta", src.fetch_hl_meta))
    hl_coins = set(hl.index)
    src.log(f"{len(hl)} listed perps on the main dex", 1)

    src.log("Reference exchanges (ccxt)")
    ref = src.process_reference(src.download_reference(cache, None if args.full else hl_coins))

    src.log("HL activity + liquidity (HL info API)")
    live_raw = cache.get("hl_live", lambda: fetch_hl_live(list(hl["HL Name"]), log=src.log))
    th = process_hl_live(live_raw, hl)
    hl_live_at = dt.datetime.fromtimestamp(live_raw["fetched_at"] / 1000, dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    src.log("Market caps")
    mc_coins = hl_coins | (set(ref.index) if args.full else set())
    mc_raw = cache.get("market_caps" + ("_full" if args.full else ""), lambda: src.fetch_market_caps(mc_coins))
    mc = src.process_market_caps(mc_raw)
    src.log(f"source: {mc_raw['source']}, {len(mc)} symbols", 1)

    df = pd.concat([mc, ref, hl, th], axis=1)
    df = df.loc[~df.index.isin(STABLE_COINS)]
    df["Max Lev. on HL"] = df["Max Lev. on HL"].fillna(0)
    if not args.full:
        df = df[df["Max Lev. on HL"] > 0]
    df = pd.concat([df, build_scores(df)], axis=1)
    df = add_recommendations(df).sort_values("Score", ascending=False)
    df["Symbol"] = df.index

    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    data_dir = args.out / "history"
    data_dir.mkdir(parents=True, exist_ok=True)
    prev = _previous_run(data_dir, today)

    records = _records(df)
    if prev:
        prev_by = {r["Symbol"]: r for r in prev["rows"]}
        for r in records:
            p = prev_by.get(r["Symbol"])
            r["Prev Score"] = p["Score"] if p else None
            r["Prev Recommendation"] = p["Recommendation"] if p else None

    payload = {
        "meta": {
            "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
            "date": today,
            "hl_live_at": hl_live_at,
            "market_cap_source": mc_raw["source"],
            "full": args.full,
            "prev_date": prev["meta"]["date"] if prev else None,
            "categories": {c: {"max": CATEGORY_MAX[c], "metrics": m} for c, m in SCORE_CUTOFFS.items()},
            "strict_boost": HL_STRICT_BOOST,
            "new_listing_grace_days": NEW_LISTING_GRACE_DAYS,
            "bands": {"lb": SCORE_LB, "ub": SCORE_UB},
            "delisted_on_hl": _delisted_names(cache),
        },
        "rows": records,
    }
    body = json.dumps(payload, separators=(",", ":"))
    _atomic_write(data_dir / f"{today}.json", body)
    _atomic_write(args.out / "latest.json", body)
    dates = sorted((p.stem for p in data_dir.glob("*.json")), reverse=True)
    _atomic_write(args.out / "index.json", json.dumps({"dates": dates}))

    counts = df["Recommendation"].value_counts().to_dict()
    src.log(f"\nDone in {time.time() - t0:.0f}s: {counts}")
    for _, r in df[df.Recommendation == "Delist"].sort_values("Score").iterrows():
        src.log(f"DELIST  {r.name:<12} score {r.Score:>3.0f}  (band {r['Lower Band']:.0f})", 1)
    src.log(f"\nWrote {args.out / 'latest.json'}")
    return 0


def _atomic_write(path: Path, text: str) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text)
    tmp.replace(path)


def _prune_cache(root: Path, keep_days: int) -> None:
    """Raw downloads are ~130MB/day; keep only the last few days (snapshots are kept forever)."""
    import shutil

    cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=keep_days)).strftime("%Y-%m-%d")
    for d in root.glob("20??-??-??"):
        if d.is_dir() and d.name < cutoff:
            shutil.rmtree(d, ignore_errors=True)


def _clean(v):
    if isinstance(v, (np.bool_, bool)):
        return bool(v)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        return None if not np.isfinite(v) else round(float(v), 6)
    return v


def _records(df: pd.DataFrame) -> list[dict]:
    return [{k: _clean(v) for k, v in row.items()} for row in df.to_dict(orient="records")]


def _previous_run(data_dir: Path, today: str) -> dict | None:
    files = sorted(p for p in data_dir.glob("*.json") if p.stem < today)
    return json.loads(files[-1].read_text()) if files else None


def _delisted_names(cache: src.Cache) -> list[str]:
    raw = cache.get("hl_meta", src.fetch_hl_meta)
    return [u["name"] for u in raw[0]["universe"] if u.get("isDelisted")]


if __name__ == "__main__":
    sys.exit(main())
