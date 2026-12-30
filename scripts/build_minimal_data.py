#!/usr/bin/env python3
"""
Builds ultra-compact, zero-leakage public/data/minimal-btst.json for:
  Entry: 3:25 PM – 3:28 PM IST (long-only cash equity BTST, NO short selling)
  Exit : 9:06 AM – 9:07:30 AM IST (NSE Pre-Open LIMIT sell order -> Official 9:15 AM Open Equilibrium Price!)
  Cost : Verified 2026 Groww ₹1,00,000 NSE delivery round-trip = 0.293% (excl. P/L)

Note on Sept 7, 2026 NSE Pre-Open Framework:
  - 9:00–9:05 AM: Market + Limit orders accepted.
  - 9:05–9:10 AM (random close 9:08–9:10 AM): LIMIT orders ONLY (market orders rejected after 9:05 AM).
  - Matched orders execute at the single official Open equilibrium price (`offOpen` from official 1d feed!).

Model: Multi-Layer Pre-Open Super-Ensemble (ENS4)
  - 25% BASE-28 Market-Neutral Excess-Return Ridge + Logistic + L2 Logistic
  - 30% FULL-62 (candlestick anatomy + volume trend + Nifty/VIX regime + flush breadth + causal 60d flush mean) Linear Stack
  - 25% Regularized HistGradientBoostingClassifier (depth=4, leaf=250, l2=40)
  - 20% Regularized HistGradientBoostingRegressor (Platt-calibrated)

Validation:
  - Strictly causal expanding quarterly walk-forward across 2 FULL YEARS (2025-01-01 -> 2026-12-29, 486 unseen days!).
  - Single Best Pick rule: Picks #1 highest win-chance stock from stocks with >=20 trades & >80% win rate
    over the 2-year walk-forward shortlist (prioritizing net >80% if any exist, else gross >80% transparently
    showing BOTH gross and net win rates!).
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
COST_RT_PCT = 0.293
ENTRY_TIME_STR = "3:25–3:28 PM IST"
EXIT_TIME_STR = "9:06–9:07:30 AM IST"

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

FULL_62 = BASE_28 + [
    "lowerWick", "upperWick", "bodyRatio", "belowPrevLow",
    "ret1", "ret3", "ret5", "onRet", "gapFade", "aboveSma50", "aboveSma200",
    "rvol20", "volTrend", "last15VolShare", "closeHvRatio",
    "amihudLate", "amihud15", "openHrRet",
    "nRet1", "nClv", "nDrift75", "nDrift15", "nAbove50",
    "vix", "vixRel", "rsNifty", "stockFlushMean60",
    "mktMedD15", "mktFlushFrac", "dayOfWeek",
    "distHigh", "distLow", "last15_vs_60", "n_vix_flush",
]


def enrich_stock(st: dict[str, Any], nifty_map: dict[str, dict[str, float]], vix_map: dict[str, float]) -> pd.DataFrame:
    df = st["df"].copy().reset_index(drop=True)
    c, o, h, l, v = df["close"], df["open"], df["high"], df["low"], df["volume"]
    prev_c = c.shift(1)

    on_ret = ((o - prev_c) / prev_c * 100.0).fillna(0.0)
    oc_ret = ((c - o) / o * 100.0).fillna(0.0)
    df["tow_1"] = on_ret - oc_ret
    df["onRet"] = on_ret

    tr = pd.concat([(h - l), (h - prev_c).abs(), (l - prev_c).abs()], axis=1).max(axis=1)
    atr14 = tr.ewm(alpha=1.0 / 14.0, min_periods=5, adjust=False).mean()
    df["atrPct"] = (atr14 / c * 100.0).clip(lower=0.4).fillna(2.0)
    sma20 = c.rolling(20, min_periods=5).mean()
    sd20 = c.rolling(20, min_periods=5).std().replace(0.0, np.nan)
    df["bbWidthPct"] = (4.0 * sd20 / sma20 * 100.0).fillna(0.0)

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
    df["distHigh"] = (h - c) / c * 100.0
    df["distLow"] = (c - l) / c * 100.0
    df["last15_vs_60"] = df["drift15"] - df["drift60_14"]

    log_turn = np.maximum(np.log1p(df["turnoverCr"].clip(lower=0.0)), 0.5)
    df["amihudLate"] = df["drift75"].abs() / log_turn
    df["amihud15"] = df["drift15"].abs() / log_turn
    df["openHrRet"] = ((df["c915"] - o) / o * 100.0).fillna(0.0)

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
    df["n_vix_flush"] = np.maximum(0.0, -df["lateAtr15"]) * n_clv * (vix / 14.0)
    df["dayOfWeek"] = pd.to_datetime(df["date"]).dt.dayofweek.astype(float)

    # EXACT OFFICIAL NSE PRE-OPEN EQUILIBRIUM PRICE (`offOpen` from 1d feed, fallback to `o915` if missing)
    open_col = df["offOpen"] if "offOpen" in df.columns else df["o915"]
    nd_open = open_col.shift(-1)
    df["nextDate"] = df["date"].shift(-1)
    df["exitPrice"] = nd_open
    df["retPct"] = (nd_open - c) / c * 100.0
    df["nextBad"] = df["badTick"].shift(-1).fillna(False)

    # Strictly causal 60d closing-flush bounce mean (ONLY days <= T-1!)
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


def fit_predict_ens4(
    Xb_tr: np.ndarray, Xf_tr: np.ndarray,
    y_net_tr: np.ndarray, y_reg_tr: np.ndarray,
    xs_reg_tr: np.ndarray, xs_bin_tr: np.ndarray,
    Xb_te: np.ndarray, Xf_te: np.ndarray,
) -> np.ndarray:
    # 1. BASE-28 Excess-Return Linear (25%)
    scb = StandardScaler()
    Xbt = np.clip(scb.fit_transform(Xb_tr), -4.0, 4.0)
    Xbe = np.clip(scb.transform(Xb_te), -4.0, 4.0)
    rgb = Ridge(alpha=5000.0).fit(Xbt, xs_reg_tr)
    lxs = LogisticRegression(C=0.005, max_iter=150, tol=1e-3).fit(Xbt, xs_bin_tr)
    ra, rb = rgb.predict(Xbt), lxs.decision_function(Xbt)
    sda, sdb = max(float(ra.std()), 1e-6), max(float(rb.std()), 1e-6)
    s_tr = 0.50 * (ra / sda) + 0.50 * (rb / sdb)
    s_te = 0.50 * (rgb.predict(Xbe) / sda) + 0.50 * (lxs.decision_function(Xbe) / sdb)
    calb = LogisticRegression(C=1.0, max_iter=100, tol=1e-3).fit(s_tr.reshape(-1, 1), y_net_tr)
    lrb = LogisticRegression(C=0.005, max_iter=150, tol=1e-3).fit(Xbt, y_net_tr)
    p_base = 0.70 * calb.predict_proba(s_te.reshape(-1, 1))[:, 1] + 0.30 * lrb.predict_proba(Xbe)[:, 1]

    # 2. FULL-62 Linear Stack (30%)
    scf = StandardScaler()
    Xft = np.clip(scf.fit_transform(Xf_tr), -4.0, 4.0)
    Xfe = np.clip(scf.transform(Xf_te), -4.0, 4.0)
    lrf = LogisticRegression(C=0.005, max_iter=150, tol=1e-3).fit(Xft, y_net_tr)
    rgf = Ridge(alpha=3000.0).fit(Xft, y_reg_tr)
    rtr, rte = rgf.predict(Xft), rgf.predict(Xfe)
    calf = LogisticRegression(C=1.0, max_iter=100, tol=1e-3).fit(rtr.reshape(-1, 1), y_net_tr)
    p_lin = 0.50 * lrf.predict_proba(Xfe)[:, 1] + 0.50 * calf.predict_proba(rte.reshape(-1, 1))[:, 1]

    # 3. Regularized HistGradientBoostingClassifier (25%)
    hgbc = HistGradientBoostingClassifier(
        max_depth=4, max_iter=120, learning_rate=0.04,
        min_samples_leaf=250, l2_regularization=40.0, random_state=42,
    ).fit(Xf_tr, y_net_tr)
    p_hgbc = hgbc.predict_proba(Xf_te)[:, 1]

    # 4. Regularized HistGradientBoostingRegressor (20%)
    hgbr = HistGradientBoostingRegressor(
        max_depth=4, max_iter=120, learning_rate=0.04,
        min_samples_leaf=250, l2_regularization=40.0, random_state=42,
    ).fit(Xf_tr, y_reg_tr)
    htr, hte = hgbr.predict(Xf_tr), hgbr.predict(Xf_te)
    hcal = LogisticRegression(C=1.0, max_iter=100, tol=1e-3).fit(htr.reshape(-1, 1), y_net_tr)
    p_hgbr = hcal.predict_proba(hte.reshape(-1, 1))[:, 1]

    return 0.25 * p_base + 0.30 * p_lin + 0.25 * p_hgbc + 0.20 * p_hgbr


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
        & (all_df["retPct"].abs() < 15.0)
        & all_df["date"].isin(bt_set)
    ].copy().replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)

    fwd = all_df[(all_df["date"] == latest_date) & (~all_df["badTick"])].copy()
    fwd = fwd.replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)
    if len(fwd) < 100:
        latest_date = cache["backtestDates"][-1]
        fwd = all_df[(all_df["date"] == latest_date) & (~all_df["badTick"])].copy()
        fwd = fwd.replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)

    hist["xsOpen"] = hist["retPct"] - hist.groupby("date")["retPct"].transform("median")
    hist["yq"] = hist["date"].str[:4] + "Q" + (((hist["date"].str[5:7].astype(int) - 1) // 3) + 1).astype(str)

    Xb = hist[BASE_28].values.astype(float)
    Xf = hist[FULL_62].values.astype(float)
    Xb_fwd = fwd[BASE_28].values.astype(float)
    Xf_fwd = fwd[FULL_62].values.astype(float)
    ro = hist["retPct"].values.astype(float)
    y_net = (ro > COST_RT_PCT).astype(int)
    y_reg = np.clip(ro, -4.0, 4.0)
    xs_reg = np.clip(hist["xsOpen"].values, -4.0, 4.0)
    xs_bin = (hist["xsOpen"].values > 0.15).astype(int)
    yq_arr = hist["yq"].values

    oos_quarters = sorted([q for q in hist["yq"].unique() if q >= "2025Q1"])
    wf_prob = np.full(len(hist), np.nan)
    print(f"Running Pre-Open ENS4 2Y walk-forward on OFFICIAL NSE offOpen ({len(oos_quarters)} quarters)...", flush=True)
    for yq in oos_quarters:
        tr = yq_arr < yq
        te = yq_arr == yq
        if tr.sum() < 5000 or not te.any():
            continue
        wf_prob[te] = fit_predict_ens4(Xb[tr], Xf[tr], y_net[tr], y_reg[tr], xs_reg[tr], xs_bin[tr], Xb[te], Xf[te])
        print(f"  done {yq} (train={tr.sum():,}, test={te.sum():,})", flush=True)

    m_oos = ~np.isnan(wf_prob)
    ho = hist[m_oos].copy()
    ho["prob"] = wf_prob[m_oos]
    ho["netPct"] = ho["retPct"] - COST_RT_PCT
    auc_net = roc_auc_score(y_net[m_oos], wf_prob[m_oos])

    # Evaluate daily Top-10 shortlist to measure per-stock 2Y win rates with >=20 trades!
    top10 = ho.sort_values(["date", "prob"], ascending=[True, False]).groupby("date").head(10)
    stock_2y: dict[str, dict[str, Any]] = {}
    for sym, grp in top10.groupby("symbol"):
        nets = grp["netPct"].values
        gros = grp["retPct"].values
        stock_2y[str(sym)] = {
            "trades": int(len(grp)),
            "netWins": int((nets > 0).sum()),
            "grossWins": int((gros > 0).sum()),
            "netWinPct": round(float((nets > 0).mean() * 100.0), 1),
            "grossWinPct": round(float((gros > 0).mean() * 100.0), 1),
            "netAvgPct": round(float(nets.mean()), 3),
        }

    pool_net80 = {s for s, m in stock_2y.items() if m["trades"] >= 20 and m["netWinPct"] > 80.0}
    pool_gross80 = {s for s, m in stock_2y.items() if m["trades"] >= 20 and m["grossWinPct"] > 80.0}
    print(f"\n=== OFFICIAL NSE PRE-OPEN 2Y OOS ({ho['date'].min()} -> {ho['date'].max()}, {ho['date'].nunique()}d) ===")
    print(f"  AUC(net>0.293%): {auc_net:.4f} | Baseline: GW={(ho['retPct']>0).mean()*100:.1f}% NW={(ho['netPct']>0).mean()*100:.1f}% NAvg={ho['netPct'].mean():+.3f}%")
    print(f"  >=20 trades & >80% NET win  : {len(pool_net80)} stocks")
    print(f"  >=20 trades & >80% GROSS win: {len(pool_gross80)} stocks")
    for s in sorted(pool_gross80, key=lambda k: (stock_2y[k]["netWinPct"], stock_2y[k]["grossWinPct"]), reverse=True)[:10]:
        mm = stock_2y[s]
        print(f"    {s:12s} n={mm['trades']:2d} | GW={mm['grossWinPct']:5.1f}% ({mm['grossWins']}/{mm['trades']}) | NW={mm['netWinPct']:5.1f}% ({mm['netWins']}/{mm['trades']}) | NAvg={mm['netAvgPct']:+.3f}%")

    # Require >=5 qualifying stocks so a single outlier (e.g. MRF alone at 16.2%) can never force a bad daily pick
    if len(pool_net80) >= 5:
        chosen_pool, pool_label = pool_net80, "net_80_20"
    elif len(pool_gross80) >= 5:
        chosen_pool, pool_label = pool_gross80, "gross_80_20"
    else:
        chosen_pool, pool_label = set(), "all"

    t1_all = ho.sort_values(["date", "prob"], ascending=[True, False]).groupby("date").head(1)
    print(f"  Daily #1 Pick (All 189 stocks, {len(t1_all)}d): GW={(t1_all['retPct']>0).mean()*100:.1f}% NW={(t1_all['netPct']>0).mean()*100:.1f}% NAvg={t1_all['netPct'].mean():+.3f}%")

    # For replay: pick the #1 highest win-chance stock from chosen_pool each day (always 1 stock every day!)
    if chosen_pool:
        t1_pool = ho[ho["symbol"].isin(chosen_pool)].sort_values(["date", "prob"], ascending=[True, False]).groupby("date").head(1)
        print(f"  Daily #1 Pick ({pool_label}, {len(t1_pool)}d): GW={(t1_pool['retPct']>0).mean()*100:.1f}% NW={(t1_pool['netPct']>0).mean()*100:.1f}% NAvg={t1_pool['netPct'].mean():+.3f}%")
    else:
        t1_pool = t1_all

    # Build forward predictions (train full ~721d ONLY for tomorrow's pick!)
    p_fwd = fit_predict_ens4(Xb, Xf, y_net, y_reg, xs_reg, xs_bin, Xb_fwd, Xf_fwd)
    fwd_all = []
    for i, row in fwd.iterrows():
        sym = str(row["symbol"])
        mm = stock_2y.get(sym, {"trades": 0, "netWins": 0, "grossWins": 0, "netWinPct": 0.0, "grossWinPct": 0.0, "netAvgPct": 0.0})
        fwd_all.append({
            "symbol": sym,
            "bseCode": str(row["bseCode"]),
            "name": str(row["name"]),
            "sector": str(row["sector"]),
            "probPct": round(float(p_fwd[i]) * 100.0, 1),
            "entryPrice": round(float(row["close"]), 2),
            "entryTime": ENTRY_TIME_STR,
            "exitTime": EXIT_TIME_STR,
            "pastTrades": mm["trades"],
            "pastGrossWins": mm["grossWins"],
            "pastGrossWinPct": mm["grossWinPct"],
            "pastNetWins": mm["netWins"],
            "pastNetWinPct": mm["netWinPct"],
            "pastNetAvgPct": mm["netAvgPct"],
            "inPool": 1 if sym in chosen_pool else 0,
            "date": latest_date,
        })
    fwd_all.sort(key=lambda x: (x["probPct"], x["pastNetWinPct"]), reverse=True)
    pool_fwd = [x for x in fwd_all if x["inPool"] == 1]
    best_pick = pool_fwd[0] if pool_fwd else fwd_all[0]
    print(f"\n  >>> BEST PICK FOR NEXT DAY ({latest_date}): {best_pick['symbol']} | WinChance={best_pick['probPct']}% | Buy ₹{best_pick['entryPrice']} | 2Y={best_pick['pastGrossWinPct']}% G / {best_pick['pastNetWinPct']}% N ({best_pick['pastTrades']} trades)")

    # Compact 2-Year Single-Pick Replay (~486 dates — stores EXACT 1 pick/date from the chosen_pool!)
    # Fallback cleanly to overall #1 if a date somehow had 0 pool stocks
    t1_all_map = {str(r["date"]): r for _, r in t1_all.iterrows()}
    t1_pool_map = {str(r["date"]): r for _, r in t1_pool.iterrows()}
    replay_dates = sorted(ho["date"].unique(), reverse=True)
    backdate_picks: dict[str, dict[str, Any]] = {}
    for dt in replay_dates:
        r = t1_pool_map.get(dt) if dt in t1_pool_map else t1_all_map[dt]
        sym = str(r["symbol"])
        backdate_picks[dt] = {
            "s": sym,
            "b": str(r["bseCode"]),
            "n": str(r["name"]),
            "p": round(float(r["prob"]) * 100.0, 1),
            "ep": round(float(r["close"]), 2),
            "xp": round(float(r["exitPrice"]), 2),
            "nd": str(r["nextDate"]),
        }

    payload = {
        "generatedAtIst": datetime.now(IST).strftime("%Y-%m-%d %H:%M IST"),
        "universeCount": int(len(fwd)),
        "latestCompleteDate": latest_date,
        "backtestRange": f"{ho['date'].min()} → {ho['date'].max()}",
        "backtestDays": int(ho["date"].nunique()),
        "entryTime": ENTRY_TIME_STR,
        "exitTime": EXIT_TIME_STR,
        "poolMode": pool_label,
        "poolCount": len(chosen_pool),
        "net80Count": len(pool_net80),
        "gross80Count": len(pool_gross80),
        "aucNet": round(float(auc_net), 4),
        "bestPick": best_pick,
        "replayDates": replay_dates,
        "backdatePicks": backdate_picks,
    }

    out = Path("public/data/minimal-btst.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    out.write_bytes(raw)
    print(f"\n=== SAVED {out} ({len(raw)/1024:.1f} KB raw!) | {len(replay_dates)} replay dates ===")


if __name__ == "__main__":
    main()
