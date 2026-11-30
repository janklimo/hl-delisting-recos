"""Scoring + recommendation logic, ported from upstream."""

from __future__ import annotations

import pandas as pd

from .config import (
    HL_STRICT,
    HL_STRICT_BOOST,
    NEW_LISTING_GRACE_DAYS,
    SCORE_CUTOFFS,
    SCORE_LB,
    SCORE_UB,
)


def _thresholds(spec) -> list[tuple[float, int]]:
    s, e, n = spec["start"], spec["end"], spec["steps"]
    if spec["kind"] == "exp":
        return [(s * (e / s) ** (k / n), k) for k in range(n + 1)]
    return [(s + (e - s) * (k / n), k) for k in range(n + 1)]


def build_scores(df: pd.DataFrame) -> pd.DataFrame:
    out: dict[str, pd.Series] = {}
    for cat, metrics in SCORE_CUTOFFS.items():
        out[cat] = pd.Series(0, index=df.index)
        for var, spec in metrics.items():
            pts = pd.Series(0, index=df.index)
            vals = df[var]
            if spec["kind"] in ("exp", "linear"):
                for lb, v in sorted(_thresholds(spec)):
                    pts[vals >= lb] = v
            elif spec["kind"] == "reverse_linear":
                for lb, v in reversed(sorted(_thresholds(spec))):
                    pts[vals <= lb] = v
            else:
                raise ValueError(spec["kind"])
            out["Pts " + var] = pts
            out[cat] = out[cat] + pts

    sc = pd.concat(out, axis=1)
    not_on_hl = df["Max Lev. on HL"] < 1
    sc.loc[not_on_hl, [c for c in sc if "HL" in c]] = 0
    sc["Non-HL Boost"] = (
        0.5 * not_on_hl * sc[["Market Cap Score", "Spot Volume Score", "Futures Volume Score"]].sum(axis=1)
    ).astype(int)
    sc["Strict"] = sc.index.isin(HL_STRICT)
    sc["Score"] = sc[[*SCORE_CUTOFFS, "Non-HL Boost"]].sum(axis=1) + sc["Strict"] * HL_STRICT_BOOST
    return sc


def tier(lev: float) -> int:
    """Largest configured tier <= max leverage (upstream used min(10, int(lev)), which
    KeyErrors on 1x/2x/4x; this is identical for 0/3/5/10+)."""
    return max(t for t in SCORE_LB if t <= int(lev))


def recommend(row: pd.Series) -> str:
    lev, score = row["Max Lev. on HL"], row["Score"]
    t = tier(lev)
    below = score < SCORE_LB[t]
    above = score >= SCORE_UB[t]
    if lev > 3 and below:
        return "Dec. Lev."
    if lev == 3 and below:
        return "Delist"
    if lev == 0 and above:
        return "List"
    if lev > 0 and above:
        return "Inc. Lev."
    return ""


def exemption(row: pd.Series) -> str:
    """Perps the score can't fairly judge yet. They keep their would-be rule in 'Rule Result'."""
    if bool(row.get("Pre-market")):
        return "Pre-market"
    days = row.get("Days on HL")
    if days is not None and pd.notna(days) and days < NEW_LISTING_GRACE_DAYS:
        return "New listing"
    return ""


def add_recommendations(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df["Rule Result"] = df.apply(recommend, axis=1)
    df["Exemption"] = df.apply(exemption, axis=1)
    # Exemptions only suppress negative actions; a pre-market perp can't be "Delist" or "Dec. Lev.".
    negative = df["Rule Result"].isin(["Delist", "Dec. Lev."])
    df["Recommendation"] = df["Rule Result"].where(~(negative & (df["Exemption"] != "")), df["Exemption"])
    df.loc[df["Exemption"] == "Pre-market", "Recommendation"] = "Pre-market"
    hl_cats = ["HL Activity Score", "HL Liquidity Score"]
    hl_max = sum(spec["steps"] for c in hl_cats for spec in SCORE_CUTOFFS[c].values())
    df["HL-only Score"] = (df[hl_cats].sum(axis=1) / hl_max * 100).round()
    df["Tier"] = df["Max Lev. on HL"].map(tier)
    df["Lower Band"] = df["Tier"].map(SCORE_LB)
    df["Upper Band"] = df["Tier"].map(SCORE_UB)
    # Positive = cushion above the delist/de-lever line; negative = how far below it.
    df["Margin"] = df["Score"] - df["Lower Band"]
    return df
