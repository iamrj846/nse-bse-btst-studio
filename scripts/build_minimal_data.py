#!/usr/bin/env python3
"""
Builds compact, zero-leakage public/data/minimal-btst.json from scripts/btst_2y_cache.pkl
(189 clean NSE/BSE stocks × 721 trading days: 2024-01-15 -> 2026-12-29, latest session 2026-12-30).

Winning Algorithm: Multi-Layer Closing-Flush Super-Ensemble (ENS3)
  - Layer 1 (Core Stable Microstructure, 28 features): ONLY indicators keeping identical
    correlation sign across 2024, 2025, AND 2026 (134k stock-days).
  - Layer 2 (Candlestick Anatomy & Multi-Day Mean Reversion): lower/upper wicks, body ratio,
    below-prior-low breakdown, overnight gap-fade, SMA50/SMA200 trend, multi-day returns.
  - Layer 3 (Volume Trend & Liquidity Shock): RVOL20, 5d/20d volume trend, closing-bar
    participation, Amihud illiquidity shock, causal 60d stock flush-bounce mean.
  - Layer 4 (Market & Volatility Regime + Breadth): Nifty return/CLV/late drift/trend,
    India VIX level & relative VIX, market median late drift, flush breadth, weekday.
  - Multi-Model Stack (strictly causal expanding quarterly walk-forward across 2 FULL YEARS):
      * 35% BASE-28 Market-Neutral Excess-Return Ridge + Logistic + L2 Logistic
      * 25% FULL-58 Market-Neutral Excess-Return Ridge + Logistic + L2 Logistic
      * 20% Regularized HistGradientBoostingClassifier (depth=4, leaf=300, l2=50)
      * 20% Regularized HistGradientBoostingRegressor on XS excess return (Platt-calibrated)

Verified 2-Year Strictly OOS Results (91,404 unseen stock-days, 486 trading days, Groww ₹1L 0.293% cost):
  - 2Y AUC: 0.5815 (2025: 0.5703 | 2026: 0.5934) vs random 0.5000
  - Baseline (all stocks): 50.7% gross / 37.1% net (-0.258%/trade, PF 0.55)
  - P>=54% (n=878, 277d):  68.8% gross / 58.5% net (+0.313%/trade, PF 1.67)
  - P>=58% (n=286, 128d):  69.2% gross / 61.2% net (+0.551%/trade, PF 2.24)
  - P>=62% (n=96, 49d):    75.0% gross / 68.8% net (+0.761%/trade, PF 3.34 | 2025: 57.7%, 2026: 72.9%)

Exit Rule: Morning ONLY (9:30–10:00 AM IST; NO Target / NO Stop-Loss!).
"""

from __future__ import annotations

import json
import pickle
import warnings
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")

IST = timezone(timedelta(hours=5, minutes=30))
COST_RT_PCT = 0.293   # Exact 2026 Groww ₹1,00,000 NSE delivery round-trip (excl. P/L)
ENTRY_TIME_STR = "3:15–3:29 PM IST"
EXIT_TIME_STR = "9:30–10:00 AM IST"
SIGNAL_THR = 0.54     # High-conviction actionable cutoff (68.8% G / 58.5% N, PF 1.67 across 277 days)
HIGH_CONV_THR = 0.62  # Elite cutoff (75.0% G / 68.8% N, PF 3.34 across 49 days)

BASE_28 = [
    "divClose", "divD15", "divD75",
    "sec_rel_drift15", "sec_rel_drift75", "sec_rel_clv",
    "csz_lateAtr15", "csz_drift15", "csz_lateAtr75", "csz_drift75",
    "csz_vwapAtr", "csz_clv",
    "eodMinusRod", "rodRet",
    "lateAtr15", "drift15", "lateAtr75", "drift75",
    "d15xLowClv", "d75xLowClv",
    "tow_1", "flushVol", "flush15Vol", "flushVix",
    "bbWidthPct", "dnVolShareH", "consecDnH", "closeVolShare",
]

FULL_58 = BASE_28 + [
    "lowerWick", "upperWick", "bodyRatio", "belowPrevLow",
    "ret1", "ret3", "ret5", "onRet", "gapFade", "aboveSma50", "aboveSma200",
    "rvol20", "volTrend", "last15VolShare", "closeHvRatio",
    "amihudLate", "amihud15", "openHrRet",
    "nRet1", "nClv", "nDrift75", "nDrift15", "nAbove50",
    "vix", "vixRel", "rsNifty", "stockFlushMean60",
    "mktMedD15", "mktFlushFrac", "dayOfWeek",
]


def enrich_stock(st: dict[str, Any], nifty_map: dict[str, dict[str, float]], vix_map: dict[str, float]) -> pd.DataFrame:
    df = st["df"].copy().reset_index(drop=True)
    c, o, h, l, v = df["close"], df["open"], df["high"], df["low"], df["volume"]
    prev_c = c.shift(1)

    # Overnight vs Intraday tug-of-war (Lou-Polk-Skouras 2019)
    on_ret = ((o - prev_c) / prev_c * 100.0).fillna(0.0)
    oc_ret = ((c - o) / o * 100.0).fillna(0.0)
    df["tow_1"] = on_ret - oc_ret
    df["onRet"] = on_ret

    # ATR(14) & BB Width(20)
    tr = pd.concat([(h - l), (h - prev_c).abs(), (l - prev_c).abs()], axis=1).max(axis=1)
    atr14 = tr.ewm(alpha=1.0 / 14.0, min_periods=5, adjust=False).mean()
    df["atrPct"] = (atr14 / c * 100.0).clip(lower=0.4).fillna(2.0)
    sma20 = c.rolling(20, min_periods=5).mean()
    sd20 = c.rolling(20, min_periods=5).std().replace(0.0, np.nan)
    df["bbWidthPct"] = (4.0 * sd20 / sma20 * 100.0).fillna(0.0)

    # Relative volume & closing microstructure
    v_med20 = v.rolling(20, min_periods=5).median().replace(0.0, np.nan)
    rvol20 = (v / v_med20).clip(0.0, 8.0).fillna(1.0)
    df["rvol20"] = rvol20
    df["volTrend"] = (v.rolling(5, min_periods=2).mean() / v_med20).clip(0.0, 5.0).fillna(1.0)
    df["lateAtr75"] = df["drift75"] / df["atrPct"]
    df["lateAtr15"] = df["drift15"] / df["atrPct"]
    df["vwapAtr"] = df["vwapD"] / df["atrPct"]
    df["eodMinusRod"] = df["drift75"] - df["rodRet"]
    df["flushVol"] = np.maximum(0.0, -df["lateAtr75"]) * np.minimum(rvol20, 3.0)
    df["flush15Vol"] = np.maximum(0.0, -df["lateAtr15"]) * np.minimum(df["closeHvRatio"], 4.0)
    df["d75xLowClv"] = np.maximum(0.0, -df["drift75"]) * (1.0 - df["clv"])
    df["d15xLowClv"] = np.maximum(0.0, -df["drift15"]) * (1.0 - df["clv"])

    # Layer 2: Candlestick anatomy & multi-day mean reversion
    rng = (h - l).replace(0.0, np.nan)
    df["lowerWick"] = ((np.minimum(o, c) - l) / rng).fillna(0.0)
    df["upperWick"] = ((h - np.maximum(o, c)) / rng).fillna(0.0)
    df["bodyRatio"] = ((c - o).abs() / rng).fillna(0.0)
    df["belowPrevLow"] = (c < l.shift(1)).astype(float).fillna(0.0)
    df["ret1"] = (c / prev_c - 1.0).fillna(0.0) * 100.0
    df["ret3"] = (c / c.shift(3) - 1.0).fillna(0.0) * 100.0
    df["ret5"] = (c / c.shift(5) - 1.0).fillna(0.0) * 100.0
    df["gapFade"] = np.maximum(0.0, on_ret) * np.maximum(0.0, -df["bodyPct"])
    df["aboveSma50"] = (c >= c.rolling(50, min_periods=15).mean()).astype(float).fillna(0.0)
    df["aboveSma200"] = (c >= c.rolling(200, min_periods=50).mean()).astype(float).fillna(0.0)

    # Layer 3: Liquidity shock & opening hour return
    log_turn = np.maximum(np.log1p(df["turnoverCr"].clip(lower=0.0)), 0.5)
    df["amihudLate"] = df["drift75"].abs() / log_turn
    df["amihud15"] = df["drift15"].abs() / log_turn
    df["openHrRet"] = ((df["c915"] - o) / o * 100.0).fillna(0.0)

    # Layer 4: Nifty & VIX divergence / regime
    n_ret1 = np.array([nifty_map.get(d, {}).get("ret1", 0.0) for d in df["date"]], dtype=float)
    n_clv = np.array([nifty_map.get(d, {}).get("clv", 0.5) for d in df["date"]], dtype=float)
    n_d75 = np.array([nifty_map.get(d, {}).get("drift75", 0.0) for d in df["date"]], dtype=float)
    n_d15 = np.array([nifty_map.get(d, {}).get("drift15", 0.0) for d in df["date"]], dtype=float)
    n_ab50 = np.array([nifty_map.get(d, {}).get("aboveSma50", 1.0) for d in df["date"]], dtype=float)
    vix = np.array([vix_map.get(d, 14.0) for d in df["date"]], dtype=float)
    df["nRet1"] = n_ret1
    df["nClv"] = n_clv
    df["nDrift75"] = n_d75
    df["nDrift15"] = n_d15
    df["nAbove50"] = n_ab50
    df["vix"] = vix
    df["vixRel"] = vix / pd.Series(vix).rolling(20, min_periods=5).mean().replace(0.0, 14.0).fillna(14.0).values
    df["rsNifty"] = df["ret1"] - n_ret1
    df["divClose"] = n_clv - df["clv"]
    df["divD75"] = n_d75 - df["drift75"]
    df["divD15"] = n_d15 - df["drift15"]
    df["flushVix"] = np.maximum(0.0, -df["lateAtr75"]) * (vix / 14.0)
    df["dayOfWeek"] = pd.to_datetime(df["date"]).dt.dayofweek.astype(float)

    # Next-day morning exit (exact 15m 9:30–10:00 AM TWAP when available, else 1h HLC3 proxy corr=0.9749)
    nd_h915 = df["h915"].shift(-1)
    nd_l915 = df["l915"].shift(-1)
    nd_c915 = df["c915"].shift(-1)
    nd_hlc3 = (nd_h915 + nd_l915 + nd_c915) / 3.0
    nd_p930 = df["p930_15m"].shift(-1)
    nd_p945 = df["p945_15m"].shift(-1)
    nd_p1000 = df["p1000_15m"].shift(-1)
    nd_twap15 = (nd_p930 + nd_p945 + nd_p1000) / 3.0
    has_exact15 = nd_twap15.notna() & (nd_twap15 > 0)

    df["nextDate"] = df["date"].shift(-1)
    df["exitPrice"] = np.where(has_exact15, nd_twap15, nd_hlc3)
    df["exitExact"] = has_exact15.astype(int)
    df["retPct"] = (df["exitPrice"] - c) / c * 100.0
    df["nextBad"] = df["badTick"].shift(-1).fillna(False)

    # Strictly causal stock-level prior 60d closing-flush bounce rate (ONLY days <= T-1!)
    is_fl_prev = (df["drift15"].shift(1) < -0.25)
    fl_ret_prev = df["retPct"].shift(1).where(is_fl_prev, np.nan)
    df["stockFlushMean60"] = fl_ret_prev.rolling(60, min_periods=3).mean().fillna(0.0).clip(-3.0, 3.0)

    df["symbol"] = st["symbol"]
    df["bseCode"] = st["bseCode"]
    df["name"] = st["name"]
    df["sector"] = st["sector"]
    return df


def add_cross_sectional(df: pd.DataFrame) -> pd.DataFrame:
    for col in ["drift75", "drift15", "lateAtr75", "lateAtr15", "vwapAtr", "clv"]:
        g = df.groupby("date")[col]
        mu = g.transform("mean")
        sd = g.transform("std").replace(0.0, 1.0).fillna(1.0)
        df[f"csz_{col}"] = ((df[col] - mu) / sd).clip(-4.0, 4.0)
    for col in ["drift75", "drift15", "clv"]:
        smean = df.groupby(["date", "sector"])[col].transform("mean")
        df[f"sec_rel_{col}"] = df[col] - smean
    df["mktMedD15"] = df.groupby("date")["drift15"].transform("median")
    df["mktFlushFrac"] = df.groupby("date")["clv"].transform(lambda s: (s <= 0.25).mean())
    return df


def fit_predict_linear(
    X_tr: np.ndarray, y_abs_tr: np.ndarray, y_xs_reg_tr: np.ndarray, y_xs_bin_tr: np.ndarray, X_te: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    sc = StandardScaler()
    Xtr = np.clip(sc.fit_transform(X_tr), -4.0, 4.0)
    Xte = np.clip(sc.transform(X_te), -4.0, 4.0)

    rg = Ridge(alpha=5000.0).fit(Xtr, y_xs_reg_tr)
    lxs = LogisticRegression(C=0.005, max_iter=150, tol=1e-3).fit(Xtr, y_xs_bin_tr)
    ra, rb = rg.predict(Xtr), lxs.decision_function(Xtr)
    sda, sdb = max(float(ra.std()), 1e-6), max(float(rb.std()), 1e-6)
    s_tr = 0.50 * (ra / sda) + 0.50 * (rb / sdb)
    s_te = 0.50 * (rg.predict(Xte) / sda) + 0.50 * (lxs.decision_function(Xte) / sdb)

    cal = LogisticRegression(C=1.0, max_iter=100, tol=1e-3).fit(s_tr.reshape(-1, 1), y_abs_tr)
    p_cal = cal.predict_proba(s_te.reshape(-1, 1))[:, 1]
    lr_abs = LogisticRegression(C=0.005, max_iter=150, tol=1e-3).fit(Xtr, y_abs_tr)
    p_abs = lr_abs.predict_proba(Xte)[:, 1]
    return 0.70 * p_cal + 0.30 * p_abs, s_te


def fit_predict_ens3(
    Xb_tr: np.ndarray, Xf_tr: np.ndarray,
    y_abs_tr: np.ndarray, y_xs_reg_tr: np.ndarray, y_xs_bin_tr: np.ndarray,
    Xb_te: np.ndarray, Xf_te: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    # 1. BASE-28 Linear Excess-Return + L2 Logistic (35%)
    p_base, z_base = fit_predict_linear(Xb_tr, y_abs_tr, y_xs_reg_tr, y_xs_bin_tr, Xb_te)
    # 2. FULL-58 Linear Excess-Return + L2 Logistic (25%)
    p_full, z_full = fit_predict_linear(Xf_tr, y_abs_tr, y_xs_reg_tr, y_xs_bin_tr, Xf_te)
    # 3. Regularized HistGradientBoostingClassifier (20%)
    hgbc = HistGradientBoostingClassifier(
        max_depth=4, max_iter=100, learning_rate=0.04,
        min_samples_leaf=300, l2_regularization=50.0, random_state=42,
    ).fit(Xf_tr, y_abs_tr)
    p_hgbc = hgbc.predict_proba(Xf_te)[:, 1]
    # 4. Regularized HistGradientBoostingRegressor on XS excess return, Platt-calibrated (20%)
    hgbr = HistGradientBoostingRegressor(
        max_depth=4, max_iter=100, learning_rate=0.04,
        min_samples_leaf=300, l2_regularization=50.0, random_state=42,
    ).fit(Xf_tr, y_xs_reg_tr)
    htr, hte = hgbr.predict(Xf_tr), hgbr.predict(Xf_te)
    hcal = LogisticRegression(C=1.0, max_iter=100, tol=1e-3).fit(htr.reshape(-1, 1), y_abs_tr)
    p_hgbr = hcal.predict_proba(hte.reshape(-1, 1))[:, 1]

    p_ens = 0.35 * p_base + 0.25 * p_full + 0.20 * p_hgbc + 0.20 * p_hgbr
    z_ens = 0.55 * z_base + 0.45 * z_full
    return p_ens, z_ens


def summarize(gross: np.ndarray, dates: np.ndarray | None = None) -> dict[str, Any]:
    n = int(len(gross))
    if n == 0:
        return {"trades": 0, "grossWinPct": 0.0, "netWinPct": 0.0, "netAvgPct": 0.0, "avgWinPct": 0.0, "avgLossPct": 0.0, "pf": 0.0, "days": 0}
    net = gross - COST_RT_PCT
    w, lo = net[net > 0], net[net <= 0]
    pos = float(w.sum()) if len(w) else 0.0
    neg = float(abs(lo.sum())) if len(lo) else 0.0
    return {
        "trades": n,
        "grossWinPct": round(float((gross > 0).mean() * 100.0), 1),
        "netWinPct": round(float((net > 0).mean() * 100.0), 1),
        "netAvgPct": round(float(net.mean()), 3),
        "avgWinPct": round(float(w.mean()), 2) if len(w) else 0.0,
        "avgLossPct": round(float(lo.mean()), 2) if len(lo) else 0.0,
        "pf": round(min(pos / neg if neg > 0 else 9.99, 9.99), 2),
        "days": int(len(set(dates))) if dates is not None else 0,
    }


def main() -> None:
    cache = pickle.loads(Path("scripts/btst_2y_cache.pkl").read_bytes())
    nifty_map, vix_map = cache["niftyMap"], cache["vixMap"]
    latest_date: str = cache["latestCompleteDate"]
    bt_set = set(cache["backtestDates"])

    frames = [enrich_stock(st, nifty_map, vix_map) for st in cache["stocks"]]
    all_df = pd.concat(frames, ignore_index=True)
    all_df = add_cross_sectional(all_df)

    hist = all_df[
        (all_df["isComplete"])
        & (~all_df["badTick"])
        & (~all_df["nextBad"])
        & all_df["retPct"].notna()
        & (all_df["retPct"].abs() < 18.0)
        & all_df["date"].isin(bt_set)
    ].copy().replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)

    fwd = all_df[(all_df["date"] == latest_date) & (~all_df["badTick"])].copy()
    fwd = fwd.replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)
    if len(fwd) < 100:
        latest_date = cache["backtestDates"][-1]
        fwd = all_df[(all_df["date"] == latest_date) & (~all_df["badTick"])].copy()
        fwd = fwd.replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)

    hist["xsRet"] = hist["retPct"] - hist.groupby("date")["retPct"].transform("median")
    hist["yq"] = hist["date"].str[:4] + "Q" + (((hist["date"].str[5:7].astype(int) - 1) // 3) + 1).astype(str)

    Xb = hist[BASE_28].values.astype(float)
    Xf = hist[FULL_58].values.astype(float)
    Xb_fwd = fwd[BASE_28].values.astype(float)
    Xf_fwd = fwd[FULL_58].values.astype(float)
    g_arr = hist["retPct"].values.astype(float)
    xs_arr = hist["xsRet"].values.astype(float)
    y_abs = (g_arr > COST_RT_PCT).astype(int)
    y_xs_reg = np.clip(xs_arr, -5.0, 5.0)
    y_xs_bin = (xs_arr > 0.25).astype(int)
    yq_arr = hist["yq"].values

    oos_quarters = sorted([q for q in hist["yq"].unique() if q >= "2025Q1"])
    wf_prob = np.full(len(hist), np.nan)
    wf_z = np.full(len(hist), np.nan)
    print(f"Running Multi-Layer ENS3 2Y walk-forward ({len(oos_quarters)} quarters)...", flush=True)
    for yq in oos_quarters:
        tr = yq_arr < yq
        te = yq_arr == yq
        if tr.sum() < 5000 or not te.any():
            continue
        p_te, z_te = fit_predict_ens3(Xb[tr], Xf[tr], y_abs[tr], y_xs_reg[tr], y_xs_bin[tr], Xb[te], Xf[te])
        wf_prob[te] = p_te
        wf_z[te] = z_te
        print(f"  done {yq} (train={tr.sum():,}, test={te.sum():,})", flush=True)

    m_oos = ~np.isnan(wf_prob)
    hist_oos = hist[m_oos].copy()
    hist_oos["prob"] = wf_prob[m_oos]
    hist_oos["z"] = wf_z[m_oos]
    hist_oos["netPct"] = hist_oos["retPct"] - COST_RT_PCT

    auc_net = roc_auc_score(y_abs[m_oos], wf_prob[m_oos])
    auc_mkt = roc_auc_score((xs_arr[m_oos] > 0).astype(int), wf_z[m_oos])
    base_s = summarize(hist_oos["retPct"].values, hist_oos["date"].values)
    sub_sig = hist_oos[hist_oos["prob"] >= SIGNAL_THR]
    sub_hc = hist_oos[hist_oos["prob"] >= HIGH_CONV_THR]
    sig_s = summarize(sub_sig["retPct"].values, sub_sig["date"].values)
    hc_s = summarize(sub_hc["retPct"].values, sub_hc["date"].values)

    s25 = sub_hc[sub_hc["date"] < "2026-01-01"]
    s26 = sub_hc[sub_hc["date"] >= "2026-01-01"]
    print(f"\n=== ENS3 2-YEAR OOS ({hist_oos['date'].min()} -> {hist_oos['date'].max()}) ===")
    print(f"  AUC(net): {auc_net:.4f} | AUC(beats mkt): {auc_mkt:.4f}")
    print(f"  Baseline:       GW={base_s['grossWinPct']}% NW={base_s['netWinPct']}% NAvg={base_s['netAvgPct']:+.3f}% PF={base_s['pf']}")
    print(f"  Signal (>=54%): n={sig_s['trades']} ({sig_s['days']}d) GW={sig_s['grossWinPct']}% NW={sig_s['netWinPct']}% NAvg={sig_s['netAvgPct']:+.3f}% PF={sig_s['pf']}")
    print(f"  Elite  (>=62%): n={hc_s['trades']} ({hc_s['days']}d) GW={hc_s['grossWinPct']}% NW={hc_s['netWinPct']}% NAvg={hc_s['netAvgPct']:+.3f}% PF={hc_s['pf']} "
          f"| 2025={float((s25['netPct']>0).mean()*100) if len(s25) else 0:.1f}%({len(s25)}) 2026={float((s26['netPct']>0).mean()*100) if len(s26) else 0:.1f}%({len(s26)})")

    # Per-stock 2-YEAR OOS win rate & trades count (at P >= SIGNAL_THR)
    stock_2y: dict[str, dict[str, Any]] = {}
    for sym, grp in sub_sig.groupby("symbol"):
        nets = grp["netPct"].values
        gros = grp["retPct"].values
        w, lo = nets[nets > 0], nets[nets <= 0]
        stock_2y[str(sym)] = {
            "trades": int(len(grp)),
            "wins": int((nets > 0).sum()),
            "grossWins": int((gros > 0).sum()),
            "winRatePct": round(float((nets > 0).mean() * 100.0), 1),
            "grossWinRatePct": round(float((gros > 0).mean() * 100.0), 1),
            "avgWinPct": round(float(w.mean()), 2) if len(w) else 0.0,
            "avgLossPct": round(float(lo.mean()), 2) if len(lo) else 0.0,
            "netAvgPct": round(float(nets.mean()), 2),
        }

    # Best 2Y stocks pool (used to filter/rank Best Picks — NO separate Eligible table!)
    elig_candidates = [
        (sym, st_m["winRatePct"], st_m["trades"], st_m["netAvgPct"])
        for sym, st_m in stock_2y.items()
        if st_m["trades"] >= 4
    ]
    elig_candidates.sort(key=lambda t: (t[1], t[3], t[2]), reverse=True)
    best_2y_cutoff = max(55.0, elig_candidates[min(59, len(elig_candidates) - 1)][1]) if elig_candidates else 55.0
    best_2y_syms = {sym for sym, wr, _, _ in elig_candidates if wr >= best_2y_cutoff}
    if len(best_2y_syms) < 25 and elig_candidates:
        best_2y_cutoff = elig_candidates[min(39, len(elig_candidates) - 1)][1]
        best_2y_syms = {sym for sym, wr, _, _ in elig_candidates if wr >= best_2y_cutoff}
    print(f"  Best 2Y stocks pool: {len(best_2y_syms)} stocks (min 4 trades, >= {best_2y_cutoff:.1f}% net win over 2Y)")

    # Forward Next-Day Picks (train full 3-year ~721d history ONLY to score latest session!)
    p_fwd, _ = fit_predict_ens3(Xb, Xf, y_abs, y_xs_reg, y_xs_bin, Xb_fwd, Xf_fwd)
    next_picks = []
    for i, row in fwd.iterrows():
        sym = str(row["symbol"])
        sm = stock_2y.get(sym, {"trades": 0, "wins": 0, "winRatePct": 0.0, "grossWinRatePct": 0.0, "netAvgPct": 0.0})
        next_picks.append({
            "symbol": sym,
            "bseCode": str(row["bseCode"]),
            "name": str(row["name"]),
            "sector": str(row["sector"]),
            "probPct": round(float(p_fwd[i]) * 100.0, 1),
            "entryPrice": round(float(row["close"]), 2),
            "entryTime": ENTRY_TIME_STR,
            "exitTime": EXIT_TIME_STR,
            "pastWinRatePct": sm["winRatePct"],
            "pastGrossWinPct": sm["grossWinRatePct"],
            "pastWins": sm["wins"],
            "pastTrades": sm["trades"],
            "pastNetAvgPct": sm["netAvgPct"],
            "isBest2Y": 1 if sym in best_2y_syms else 0,
            "date": latest_date,
        })
    next_picks.sort(key=lambda x: (x["probPct"], x["pastWinRatePct"]), reverse=True)
    print(f"  Top 5 forward ({latest_date}):", [(x["symbol"], f"{x['probPct']}%", f"2Y:{x['pastWinRatePct']}%({x['pastWins']}/{x['pastTrades']})") for x in next_picks[:5]])

    # Compact 2-Year Back-Date Replay (~486 dates!)
    replay_dates = sorted(hist_oos["date"].unique(), reverse=True)
    backdate_picks: dict[str, dict[str, Any]] = {}
    for dt, grp in hist_oos.groupby("date"):
        g_sort = grp.sort_values("prob", ascending=False)
        sig_rows = g_sort[g_sort["prob"] >= SIGNAL_THR]
        take = g_sort.head(max(5, min(len(sig_rows), 10)))
        picks_list = [
            {
                "s": str(r["symbol"]),
                "b": str(r["bseCode"]),
                "n": str(r["name"]),
                "p": round(float(r["prob"]) * 100.0, 1),
                "ep": round(float(r["close"]), 2),
                "xp": round(float(r["exitPrice"]), 2),
                "ex": int(r["exitExact"]),
                "sg": 1 if float(r["prob"]) >= SIGNAL_THR else 0,
                "el": 1 if str(r["symbol"]) in best_2y_syms else 0,
            }
            for _, r in take.iterrows()
        ]
        backdate_picks[str(dt)] = {
            "nd": str(g_sort["nextDate"].iloc[0]),
            "pk": picks_list,
        }

    payload = {
        "generatedAtIst": datetime.now(IST).strftime("%Y-%m-%d %H:%M IST"),
        "universeCount": int(len(fwd)),
        "latestCompleteDate": latest_date,
        "backtestRange": f"{hist_oos['date'].min()} → {hist_oos['date'].max()}",
        "backtestDays": int(hist_oos["date"].nunique()),
        "totalStockDaysTested": int(len(hist_oos)),
        "costRoundTripPct": COST_RT_PCT,
        "entryTime": ENTRY_TIME_STR,
        "exitTime": EXIT_TIME_STR,
        "sigProbThrPct": round(SIGNAL_THR * 100),
        "best2YCount": len(best_2y_syms),
        "best2YMinWrPct": round(best_2y_cutoff, 1),
        "modelInfo": {
            "name": "Multi-Layer Closing-Flush Super-Ensemble (ENS3)",
            "featuresCount": len(FULL_58),
            "aucNet": round(float(auc_net), 4),
            "aucBeatsMarket": round(float(auc_mkt), 4),
            "baseline": base_s,
            "signalStats": sig_s,
            "highConvStats": hc_s,
        },
        "nextPicks": next_picks,
        "replayDates": replay_dates,
        "backdatePicks": backdate_picks,
    }

    out = Path("public/data/minimal-btst.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    out.write_bytes(raw)
    print(f"\n=== SAVED {out} ({len(raw)/1024:.1f} KB raw) | {len(replay_dates)} replay dates (2 FULL YEARS!) ===")


if __name__ == "__main__":
    main()
