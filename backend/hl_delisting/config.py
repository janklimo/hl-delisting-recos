"""Scoring constants, ported verbatim from stalequant's build_delisting_recos.py
(updated 2026-03-27). Change thresholds here, not in scoring.py."""

from typing import Literal, TypedDict

type Coin = str
type ExchangeName = str
type SpotFut = Literal["spot", "futures"]


class CutoffSpec(TypedDict):
    kind: Literal["exp", "linear", "reverse_linear"]
    start: float
    end: float
    steps: int


STABLE_COINS: set[Coin] = {"USDC", "USDT", "USDH", "USDE", "USD"}

REFERENCE_EXCH: dict[ExchangeName, list[SpotFut]] = {
    "binance": ["spot", "futures"],
    "bybit": ["spot", "futures"],
    "okx": ["spot", "futures"],
    "gate": ["spot", "futures"],
    "kucoin": ["spot"],
    "kucoinfutures": ["futures"],
    "mexc": ["spot", "futures"],
    # bitmex is downloaded upstream but skipped during processing, so we skip it entirely.
    "htx": ["futures"],
    "cryptocom": ["spot", "futures"],
    "coinbase": ["spot", "futures"],
    "kraken": ["spot"],
    "krakenfutures": ["futures"],
    "hyperliquid": ["spot", "futures"],
}

TOKEN_ALIASES: dict[Coin, Coin] = {
    "HPOS10I": "BITCOIN",
    "HPOS": "HPOS",
    "HPO": "HPOS",
    "BITCOIN": "HPOS",
    "NEIROCTO": "NEIRO",
    "1MCHEEMS": "CHEEMS",
    "1MBABYDOGE": "BABYDOGE",
    "JELLYJELLY": "JELLY",
    "UBTC": "BTC",
    "UETH": "ETH",
    "USOL": "SOL",
    "UFART": "FARTCOIN",
    "HPENGU": "PENGU",
    "UPUMP": "PUMP",
    "UUUSPX": "UUUSPX",
    "UBONK": "BONK",
    "UXPL": "XPL",
    "UWLD": "WLD",
    "LINK0": "LINK",
    "AVAX0": "AVAX",
    "AAVE0": "AAVE",
    "Neiro Ethereum": "NEIROETH",
    "HarryPotterObamaSonic10Inu (ERC-20)": "HPOS",
    "FRAX": "FXS",
    "Frax (prev. FXS)": "FXS",
    "XAUT0": "XAUT",
    "BabyDoge": "BABYDOGE",
    "TSTBSC": "TST",
    "BEAMX": "BEAM",
    "RONIN": "RON",
}
EXCH_TOKEN_ALIASES: dict[tuple[Coin, ExchangeName], Coin] = {
    ("NEIRO", "bybit"): "NEIROETH",
    ("NEIRO", "gate"): "NEIROETH",
    ("NEIRO", "kucoin"): "NEIROETH",
}

# Category -> metric column -> piecewise cutoff spec.
SCORE_CUTOFFS: dict[str, dict[str, CutoffSpec]] = {
    "Market Cap Score": {
        "MC $m": {"kind": "exp", "start": 1, "end": 5000, "steps": 15},
    },
    "Spot Volume Score": {
        "Spot Volume $m": {"kind": "exp", "start": 0.01, "end": 1000, "steps": 10},
        "Spot Volume Geomean-3 $m": {"kind": "exp", "start": 0.01, "end": 1000, "steps": 10},
    },
    "Futures Volume Score": {
        "Fut Volume $m": {"kind": "exp", "start": 0.01, "end": 1000, "steps": 10},
        "Fut Volume Geomean-3 $m": {"kind": "exp", "start": 0.01, "end": 1000, "steps": 10},
    },
    "Price Behavior Score": {
        "Spot Volatility (std)": {"kind": "reverse_linear", "start": 0.13, "end": 0.03, "steps": 5},
        "Spot Intraday range (std)": {"kind": "reverse_linear", "start": 0.13, "end": 0.03, "steps": 5},
    },
    "HL Activity Score": {
        "Volume on HL $m": {"kind": "exp", "start": 0.001, "end": 1000, "steps": 10},
        "OI on HL $m": {"kind": "exp", "start": 0.001, "end": 1000, "steps": 5},
    },
    "HL Liquidity Score": {
        "HLP Vol Share %": {"kind": "linear", "start": 50, "end": -0.5, "steps": 5},
        "HLP OI Share %": {"kind": "linear", "start": 10, "end": -0.5, "steps": 5},
        "HL Slip. $3k": {"kind": "linear", "start": 5, "end": 0, "steps": 5},
        "HL Slip. $30k": {"kind": "linear", "start": 50, "end": 0, "steps": 5},
    },
}

# Max points per category (sum of steps), used to draw breakdown bars.
CATEGORY_MAX: dict[str, int] = {
    cat: sum(spec["steps"] for spec in metrics.values()) for cat, metrics in SCORE_CUTOFFS.items()
}

HL_STRICT: set[Coin] = {
    "PURR", "CATBAL", "HFUN", "PIP", "JEFF", "VAPOR", "SOLV",
    "FARM", "ATEHUN", "SCHIZO", "OMNIX", "POINTS", "RAGE",
}
HL_STRICT_BOOST: float = 5
DAYS_TO_CONSIDER: int = 30

# Pre-market perps ("hyperps") have no external spot/perp market or market cap yet, so 55 of the
# 100 points are unavailable by construction. HL lists them in strictIsolated margin mode, which we
# auto-detect; add tickers here to exempt one explicitly.
PRE_MARKET_OVERRIDES: set[Coin] = set()
# Perps listed on HL more recently than this get "New listing" instead of Delist / Dec. Lev.
NEW_LISTING_GRACE_DAYS: int = 90

# Recommendation bands keyed by HL max-leverage tier.
# Score < LB -> "Delist" (3x) / "Dec. Lev." (>3x); score >= UB -> "Inc. Lev." / "List".
SCORE_UB: dict[int, float] = {0: 62, 3: 75, 5: 85, 10: 101}
SCORE_LB: dict[int, float] = {0: 0, 3: 37, 5: 48, 10: 60}
