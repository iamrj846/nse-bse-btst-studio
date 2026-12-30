#!/usr/bin/env python3
"""
Builds compact, zero-leakage public/data/minimal-btst.json for:
  Entry: 3:25 PM – 3:28 PM IST (long-only cash equity BTST, NO short selling)
  Exit : 9:06 AM – 9:07:30 AM IST (NSE Pre-Open LIMIT sell order -> Official Open `offOpen`)
  Cost : Verified 2026 Groww ₹1,00,000 NSE delivery round-trip = 0.293% (excl. P/L)

Model: ENS5 Multi-Family Risk-Filtered Pre-Open Ensemble (equal 20% weights, zero overfitting)
  - 20% LR-365    : Recency-weighted L2 Logistic Regression (hl=365d, SUPER-162) -> P(netWin)
  - 20% LR-RankXS : Recency-weighted L2 Logistic Regression (hl=180d, RANK-135) -> P(excess > 0.20%)
  - 20% XS-Ridge  : Unweighted L2 Excess-Return Ridge (RANK-135) -> daily cross-sectional return rank
  - 20% MLP-3     : 3-seed bagged regularized Neural Network (32-16, SUPER-162) -> P(netWin)
  - 20% HGB-3     : 3-seed bagged shallow HistGradientBoostingClassifier (depth=3, SUPER-162) -> P(netWin)
  Tail-risk guard: atrPct <= 4.0% (avoids extreme gap-down whipsaw tickers; falls back cleanly if needed).

All 5 families are blended using strictly leak-free daily cross-sectional z-scores.
Overnight drift features use the split-adjusted official 1d feed (`offOpen / offClose.shift(1) - 1`).
"""

from __future__ import annotations

import json
import pickle
import time
import warnings
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import roc_auc_score
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")

IST = timezone(timedelta(hours=5, minutes=30))
COST_RT_PCT = 0.293
ENTRY_TIME_STR = "3:25–3:28 PM IST"
EXIT_TIME_STR = "9:06–9:07:30 AM IST"
ATR_CAP_PCT = 4.0


def build_features(cache: dict[str, Any]) -> tuple[pd.DataFrame, list[str], list[str]]:
    nifty_map = cache["niftyMap"]
    vix_map = cache["vixMap"]
    frames = []

    for st in cache["stocks"]:
        df = st["df"].copy().reset_index(drop=True)
        c, o, h, l, v = df["close"], df["open"], df["high"], df["low"], df["volume"]
        off_o = df["offOpen"] if "offOpen" in df.columns else df["o915"]
        off_c = df["offClose"] if "offClose" in df.columns else c
        prev_c = c.shift(1)
        prev_off_c = off_c.shift(1)
        prev_h, prev_l = h.shift(1), l.shift(1)

        # Target: buy 3:25-3:28 PM price `c` -> sell next morning official NSE Pre-Open `off_o`
        nd_open = off_o.shift(-1)
        df["nextDate"] = df["date"].shift(-1)
        df["exitPrice"] = nd_open
        df["retPct"] = (nd_open - c) / c * 100.0
        df["nextBad"] = df["badTick"].shift(-1).fillna(False)

        # Split-adjusted official 1d overnight return (known by 9:15 AM on day t!)
        on_ret = ((off_o - prev_off_c) / prev_off_c * 100.0).fillna(0.0).clip(-12.0, 12.0)
        oc_ret = ((c - o) / o * 100.0).fillna(0.0).clip(-12.0, 12.0)
        df["onRet"] = on_ret
        df["ocRet"] = oc_ret
        df["tow_1"] = on_ret - oc_ret
        df["prevOnRet"] = on_ret.shift(1).fillna(0.0)

        # Causal Lou-Polk-Skouras overnight clientele persistence
        for w in (20, 60, 120):
            mp = max(5, w // 4)
            df[f"stkOnMean{w}"] = on_ret.rolling(w, min_periods=mp).mean().fillna(0.0).clip(-1.2, 1.2)
            df[f"stkOnStd{w}"] = on_ret.rolling(w, min_periods=mp).std().replace(0.0, np.nan).fillna(0.85).clip(0.3, 3.0)
            df[f"stkOnSharpe{w}"] = (df[f"stkOnMean{w}"] / df[f"stkOnStd{w}"]).clip(-1.8, 1.8)
            df[f"stkOcMean{w}"] = oc_ret.rolling(w, min_periods=mp).mean().fillna(0.0).clip(-1.2, 1.2)
            df[f"stkTowMean{w}"] = df[f"stkOnMean{w}"] - df[f"stkOcMean{w}"]
        df["stkOnWin60"] = (on_ret > 0).astype(float).rolling(60, min_periods=15).mean().fillna(0.55)
        df["stkOnNetWin60"] = (on_ret > COST_RT_PCT).astype(float).rolling(60, min_periods=15).mean().fillna(0.33)
        df["stkOnNetWin120"] = (on_ret > COST_RT_PCT).astype(float).rolling(120, min_periods=20).mean().fillna(0.33)
        df["stkOnQ20_60"] = on_ret.rolling(60, min_periods=15).quantile(0.20).fillna(-0.6).clip(-3.0, 1.0)
        df["stkOnQ80_60"] = on_ret.rolling(60, min_periods=15).quantile(0.80).fillna(0.6).clip(-1.0, 3.0)
        df["stkOnDown60"] = np.sqrt(np.minimum(0.0, on_ret).pow(2).rolling(60, min_periods=15).mean()).fillna(0.5).clip(0.1, 2.5)
        df["stkOnSkew60"] = on_ret.rolling(60, min_periods=20).skew().fillna(0.0).clip(-3.0, 3.0)

        # Causal closing-flush bounce history (on_ret[t] follows day t-1's close!)
        d15_p = df["drift15"].shift(1)
        d75_p = df["drift75"].shift(1)
        clv_p = df["clv"].shift(1)
        df["stkFlush15Mean60"] = on_ret.where(d15_p < -0.20, np.nan).rolling(60, min_periods=3).mean().fillna(0.0).clip(-2.0, 2.0)
        df["stkFlush75Mean60"] = on_ret.where(d75_p < -0.35, np.nan).rolling(60, min_periods=3).mean().fillna(0.0).clip(-2.0, 2.0)
        df["stkLowClvMean60"] = on_ret.where(clv_p < 0.25, np.nan).rolling(60, min_periods=3).mean().fillna(0.0).clip(-2.0, 2.0)
        df["stkRevBeta80"] = d75_p.rolling(80, min_periods=20).corr(on_ret).fillna(0.0).clip(-0.8, 0.8)

        # ATR & volatility
        tr = pd.concat([(h - l), (h - prev_c).abs(), (l - prev_c).abs()], axis=1).max(axis=1)
        tr = np.where((tr / np.maximum(c, 1e-6)) > 0.15, (h - l), tr)
        atr14 = pd.Series(tr).ewm(alpha=1.0 / 14.0, min_periods=5, adjust=False).mean()
        df["atrPct"] = (atr14 / np.maximum(c, 1e-6) * 100.0).clip(0.4, 8.0).fillna(2.0)
        df["dayRngAtr"] = (df["dayRngPct"] / df["atrPct"]).clip(0.0, 5.0)
        sma20 = c.rolling(20, min_periods=5).mean()
        sd20 = c.rolling(20, min_periods=5).std().replace(0.0, np.nan)
        df["bbWidthPct"] = (4.0 * sd20 / sma20 * 100.0).fillna(0.0).clip(0.0, 30.0)
        df["zClose20"] = ((c - sma20) / sd20).fillna(0.0).clip(-4.0, 4.0)

        # Intraday closing microstructure & volume
        v_med20 = v.rolling(20, min_periods=5).median().replace(0.0, np.nan)
        rvol20 = (v / v_med20).clip(0.0, 8.0).fillna(1.0)
        df["rvol20"] = rvol20
        df["volTrend"] = (v.rolling(5, min_periods=2).mean() / v_med20).clip(0.0, 5.0).fillna(1.0)
        df["lateAtr75"] = (df["drift75"] / df["atrPct"]).clip(-4.0, 4.0)
        df["lateAtr15"] = (df["drift15"] / df["atrPct"]).clip(-4.0, 4.0)
        df["lateAtr135"] = (df["drift135"] / df["atrPct"]).clip(-4.0, 4.0)
        df["vwapAtr"] = (df["vwapD"] / df["atrPct"]).clip(-4.0, 4.0)
        df["eodMinusRod"] = (df["drift75"] - df["rodRet"]).clip(-8.0, 8.0)
        df["last15_vs_60"] = (df["drift15"] - df["drift60_14"]).clip(-5.0, 5.0)
        df["lateVsFirst"] = (df["drift75"] - df["firstHrRet"]).clip(-8.0, 8.0)
        df["redLateBoth"] = ((df["drift15"] < 0) & (df["drift60_14"] < 0)).astype(float)
        df["redCloseHv"] = np.maximum(0.0, -df["drift75"]) * np.minimum(df["closeHvRatio"], 5.0)
        df["flushVol"] = np.maximum(0.0, -df["lateAtr75"]) * np.minimum(rvol20, 3.0)
        df["flush15Vol"] = np.maximum(0.0, -df["lateAtr15"]) * np.minimum(df["closeHvRatio"], 4.0)
        df["d75xLowClv"] = np.maximum(0.0, -df["drift75"]) * (1.0 - df["clv"])
        df["d15xLowClv"] = np.maximum(0.0, -df["drift15"]) * (1.0 - df["clv"])
        df["nearLow10"] = (df["clv"] <= 0.10).astype(float)
        df["nearLow20"] = (df["clv"] <= 0.20).astype(float)
        df["nearHigh20"] = (df["clv"] >= 0.80).astype(float)
        df["prevClv"] = df["clv"].shift(1).fillna(0.5)
        df["prevDrift15"] = df["drift15"].shift(1).fillna(0.0)
        df["twoDayFlush"] = np.maximum(0.0, -df["drift15"]) + np.maximum(0.0, -df["prevDrift15"])

        # Candle anatomy & split-adjusted multi-day returns
        rng = (h - l).replace(0.0, np.nan)
        df["lowerWick"] = ((np.minimum(o, c) - l) / rng).fillna(0.0)
        df["upperWick"] = ((h - np.maximum(o, c)) / rng).fillna(0.0)
        df["bodyRatio"] = ((c - o).abs() / rng).fillna(0.0)
        df["belowPrevLow"] = (c < prev_l).astype(float).fillna(0.0)
        df["abovePrevHigh"] = (c > prev_h).astype(float).fillna(0.0)
        df["ret1"] = (off_c / prev_off_c - 1.0).fillna(0.0).clip(-0.15, 0.15) * 100.0
        df["ret2"] = (off_c / off_c.shift(2) - 1.0).fillna(0.0).clip(-0.25, 0.25) * 100.0
        df["ret3"] = (off_c / off_c.shift(3) - 1.0).fillna(0.0).clip(-0.30, 0.30) * 100.0
        df["ret5"] = (off_c / off_c.shift(5) - 1.0).fillna(0.0).clip(-0.35, 0.35) * 100.0
        df["ret10"] = (off_c / off_c.shift(10) - 1.0).fillna(0.0).clip(-0.45, 0.45) * 100.0
        df["ret20"] = (off_c / off_c.shift(20) - 1.0).fillna(0.0).clip(-0.60, 0.60) * 100.0
        df["gapFade"] = np.maximum(0.0, on_ret) * np.maximum(0.0, -df["bodyPct"])
        df["gapUpHold"] = (on_ret > 0.3).astype(float) * df["clv"]
        df["aboveSma50"] = (off_c >= off_c.rolling(50, min_periods=15).mean()).astype(float).fillna(0.0)
        df["aboveSma200"] = (off_c >= off_c.rolling(200, min_periods=50).mean()).astype(float).fillna(0.0)
        df["distHigh"] = (h - c) / np.maximum(c, 1e-6) * 100.0
        df["distLow"] = (c - l) / np.maximum(c, 1e-6) * 100.0
        df["distHigh20"] = (off_c / off_c.rolling(20, min_periods=5).max() - 1.0).fillna(0.0) * 100.0
        df["distLow20"] = (off_c / off_c.rolling(20, min_periods=5).min() - 1.0).fillna(0.0) * 100.0
        df["logTurn"] = np.maximum(np.log1p(df["turnoverCr"].clip(lower=0.0)), 0.5)
        df["amihudLate"] = df["drift75"].abs() / df["logTurn"]
        df["amihud15"] = df["drift15"].abs() / df["logTurn"]
        df["amihudSigned15"] = (-df["drift15"] / df["logTurn"]).clip(-2.0, 2.0)
        df["amihudSigned75"] = (-df["drift75"] / df["logTurn"]).clip(-2.5, 2.5)
        df["openHrRet"] = ((df["c915"] - o) / np.maximum(o, 1e-6) * 100.0).fillna(0.0).clip(-8.0, 8.0)
        df["logPrice"] = np.log(np.maximum(c, 1.0))

        dn_day = (off_c < prev_off_c).astype(int)
        streak = []
        sv = 0
        for x in dn_day.values:
            sv = sv + 1 if x == 1 else 0
            streak.append(min(sv, 8))
        df["consecDnDays"] = np.array(streak, dtype=float)

        # Market & VIX
        n_ret1 = np.array([nifty_map.get(d, {}).get("ret1", 0.0) for d in df["date"]], dtype=float)
        n_clv = np.array([nifty_map.get(d, {}).get("clv", 0.5) for d in df["date"]], dtype=float)
        n_d75 = np.array([nifty_map.get(d, {}).get("drift75", 0.0) for d in df["date"]], dtype=float)
        n_d15 = np.array([nifty_map.get(d, {}).get("drift15", 0.0) for d in df["date"]], dtype=float)
        n_ab50 = np.array([nifty_map.get(d, {}).get("aboveSma50", 1.0) for d in df["date"]], dtype=float)
        n_ab21 = np.array([nifty_map.get(d, {}).get("aboveEma21", 1.0) for d in df["date"]], dtype=float)
        vix = np.array([vix_map.get(d, 14.0) for d in df["date"]], dtype=float)
        vix_s = pd.Series(vix)
        df["nRet1"] = n_ret1
        df["nClv"] = n_clv
        df["nDrift75"] = n_d75
        df["nDrift15"] = n_d15
        df["nAbove50"] = n_ab50
        df["nAbove21"] = n_ab21
        df["vix"] = vix
        df["vixRel"] = vix / vix_s.rolling(20, min_periods=5).mean().replace(0.0, 14.0).fillna(14.0).values
        df["vixChg1"] = vix_s.pct_change(1).fillna(0.0).values * 100.0
        df["vixChg5"] = vix_s.pct_change(5).fillna(0.0).values * 100.0
        df["rsNifty"] = df["ret1"] - n_ret1
        df["divClose"] = n_clv - df["clv"]
        df["divD75"] = n_d75 - df["drift75"]
        df["divD15"] = n_d15 - df["drift15"]
        df["flushVix"] = np.maximum(0.0, -df["lateAtr75"]) * (vix / 14.0)
        df["n_vix_flush"] = np.maximum(0.0, -df["lateAtr15"]) * n_clv * (vix / 14.0)

        # Causal beta & idiosyncratic final-15m/75m closing shocks
        n_ret_s = pd.Series(n_ret1)
        cov_sn = df["ret1"].rolling(60, min_periods=20).cov(n_ret_s)
        var_n = n_ret_s.rolling(60, min_periods=20).var().replace(0.0, np.nan)
        df["beta60"] = (cov_sn / var_n).fillna(1.0).clip(0.0, 2.5)
        df["residRet1"] = df["ret1"] - df["beta60"] * n_ret1
        df["residD15"] = (df["drift15"] - df["beta60"] * n_d15).clip(-5.0, 5.0)
        df["residD75"] = (df["drift75"] - df["beta60"] * n_d75).clip(-6.0, 6.0)
        df["residLateAtr15"] = (df["residD15"] / df["atrPct"]).clip(-4.0, 4.0)
        df["residLateAtr75"] = (df["residD75"] / df["atrPct"]).clip(-4.0, 4.0)

        # Calendar / SIP / expiry effects
        dts = pd.to_datetime(df["date"])
        df["dayOfWeek"] = dts.dt.dayofweek.astype(float)
        df["isMon"] = (dts.dt.dayofweek == 0).astype(float)
        df["isTue"] = (dts.dt.dayofweek == 1).astype(float)
        df["isThu"] = (dts.dt.dayofweek == 3).astype(float)
        df["isFri"] = (dts.dt.dayofweek == 4).astype(float)
        df["isMonthEnd"] = (dts.dt.day >= 26).astype(float)
        df["isMonthStart"] = (dts.dt.day <= 5).astype(float)

        df["symbol"] = st["symbol"]
        df["bseCode"] = st["bseCode"]
        df["name"] = st["name"]
        df["sector"] = st["sector"]
        frames.append(df)

    all_df = pd.concat(frames, ignore_index=True)

    # Cross-sectional Z-scores, percentile ranks, sector-relative
    for col in [
        "drift75", "drift15", "drift135", "lateAtr75", "lateAtr15", "vwapAtr", "clv",
        "ret1", "ret5", "rvol20", "bodyPct", "stkOnMean60", "stkOnSharpe60",
        "stkOnStd60", "dayRngAtr", "dnVolShareH", "closeHvRatio",
        "residD15", "residD75", "residLateAtr15", "amihudSigned15", "eodMinusRod",
    ]:
        g = all_df.groupby("date")[col]
        mu = g.transform("mean")
        sd = g.transform("std").replace(0.0, 1.0).fillna(1.0)
        all_df[f"csz_{col}"] = ((all_df[col] - mu) / sd).clip(-4.0, 4.0)

    for col in ["drift15", "drift75", "clv", "vwapAtr", "residD15"]:
        all_df[f"pct_{col}"] = all_df.groupby("date")[col].rank(pct=True)

    for col in ["drift75", "drift15", "clv", "ret1", "residD15"]:
        smean = all_df.groupby(["date", "sector"])[col].transform("mean")
        all_df[f"sec_rel_{col}"] = all_df[col] - smean

    all_df["mktMedD15"] = all_df.groupby("date")["drift15"].transform("median")
    all_df["mktMedD75"] = all_df.groupby("date")["drift75"].transform("median")
    all_df["mktFlushFrac"] = all_df.groupby("date")["clv"].transform(lambda s: (s <= 0.25).mean())
    all_df["mktFlush15Frac"] = all_df.groupby("date")["drift15"].transform(lambda s: (s <= -0.35).mean())
    all_df["mktUpFrac"] = all_df.groupby("date")["ret1"].transform(lambda s: (s > 0).mean())
    all_df["mktDisp1"] = all_df.groupby("date")["ret1"].transform("std").fillna(1.0)

    day_on = all_df.groupby("date")["onRet"].mean().sort_index()
    all_df["mktOnMean5"] = all_df["date"].map(day_on.rolling(5, min_periods=2).mean()).fillna(0.0)
    all_df["mktOnMean20"] = all_df["date"].map(day_on.rolling(20, min_periods=5).mean()).fillna(0.0)
    all_df["mktOnStd20"] = all_df["date"].map(day_on.rolling(20, min_periods=5).std()).fillna(0.5)
    day_gu = all_df.groupby("date")["onRet"].apply(lambda s: (s > 0).mean())
    all_df["mktGapUpFrac"] = all_df["date"].map(day_gu).fillna(0.55)

    all_df["flushXstkOn"] = np.maximum(0.0, -all_df["lateAtr15"]) * all_df["stkOnMean60"]
    all_df["div15XnClv"] = all_df["divD15"] * all_df["nClv"]
    all_df["resid15XnClv"] = -all_df["residD15"] * all_df["nClv"]
    all_df["flushXbreadth"] = np.maximum(0.0, -all_df["csz_drift15"]) * all_df["mktFlushFrac"]
    all_df["lowVolFlush"] = np.maximum(0.0, -all_df["lateAtr15"]) / np.maximum(all_df["stkOnStd60"], 0.4)
    all_df["resid15Xvol"] = -all_df["residD15"] * np.minimum(all_df["closeHvRatio"], 4.0)

    super_feats = list(dict.fromkeys([
        "divClose", "divD15", "divD75", "div15XnClv",
        "residD15", "residD75", "residLateAtr15", "residLateAtr75",
        "csz_residD15", "csz_residD75", "csz_residLateAtr15", "pct_residD15", "sec_rel_residD15",
        "resid15XnClv", "resid15Xvol",
        "sec_rel_drift15", "sec_rel_drift75", "sec_rel_clv", "sec_rel_ret1",
        "csz_lateAtr15", "csz_drift15", "csz_lateAtr75", "csz_drift75", "csz_drift135",
        "csz_vwapAtr", "csz_clv", "csz_ret1", "csz_ret5", "csz_rvol20", "csz_bodyPct",
        "csz_dayRngAtr", "csz_dnVolShareH", "csz_closeHvRatio", "csz_eodMinusRod", "csz_amihudSigned15",
        "pct_drift15", "pct_drift75", "pct_clv", "pct_vwapAtr",
        "eodMinusRod", "rodRet", "lateAtr15", "drift15", "lateAtr75", "drift75", "drift135", "lateAtr135",
        "d15xLowClv", "d75xLowClv", "tow_1", "flushVol", "flush15Vol", "flushVix",
        "bbWidthPct", "dnVolShareH", "consecDnH", "closeVolShare", "last15VolShare", "closeHvRatio",
        "lowerWick", "upperWick", "bodyRatio", "belowPrevLow", "abovePrevHigh",
        "ret1", "ret2", "ret3", "ret5", "ret10", "ret20", "onRet", "gapFade", "gapUpHold",
        "aboveSma50", "aboveSma200", "rvol20", "volTrend", "distHigh", "distLow", "distHigh20", "distLow20",
        "last15_vs_60", "lateVsFirst", "redLateBoth", "redCloseHv", "nearLow10", "nearLow20", "nearHigh20",
        "prevOnRet", "prevClv", "prevDrift15", "twoDayFlush", "dayRngAtr", "zClose20",
        "logTurn", "amihudLate", "amihud15", "amihudSigned15", "amihudSigned75", "openHrRet", "logPrice",
        "consecDnDays", "beta60", "residRet1",
        "stkOnMean20", "stkOnMean60", "stkOnMean120",
        "stkOnStd20", "stkOnStd60", "stkOnStd120",
        "stkOnSharpe20", "stkOnSharpe60", "stkOnSharpe120",
        "stkOcMean20", "stkOcMean60", "stkTowMean60",
        "stkOnWin60", "stkOnNetWin60", "stkOnNetWin120",
        "stkOnQ20_60", "stkOnQ80_60", "stkOnDown60", "stkOnSkew60",
        "stkFlush15Mean60", "stkFlush75Mean60", "stkLowClvMean60", "stkRevBeta80",
        "csz_stkOnMean60", "csz_stkOnSharpe60", "csz_stkOnStd60",
        "nRet1", "nClv", "nDrift75", "nDrift15", "nAbove50", "nAbove21",
        "vix", "vixRel", "vixChg1", "vixChg5", "rsNifty", "n_vix_flush",
        "mktMedD15", "mktMedD75", "mktFlushFrac", "mktFlush15Frac", "mktUpFrac", "mktDisp1",
        "mktOnMean5", "mktOnMean20", "mktOnStd20", "mktGapUpFrac",
        "dayOfWeek", "isMon", "isTue", "isThu", "isFri", "isMonthEnd", "isMonthStart",
        "flushXstkOn", "flushXbreadth", "lowVolFlush",
    ]))
    rank_feats = [
        f for f in super_feats
        if not f.startswith(("nRet", "nClv", "nDrift", "nAbove", "vix", "mkt", "isMon", "isTue", "isThu", "isFri", "isMonth", "dayOfWeek"))
    ]
    return all_df, super_feats, rank_feats


def day_z_arr(values: np.ndarray, dates: np.ndarray) -> np.ndarray:
    s = pd.Series(values)
    g = s.groupby(dates)
    mu = g.transform("mean")
    sd = g.transform("std").replace(0.0, 1.0).fillna(1.0)
    return ((s - mu) / sd).fillna(0.0).values


def fit_predict_ens5(
    Xs_tr: np.ndarray, Xr_tr: np.ndarray,
    d_tr: pd.Series, d_te: np.ndarray,
    y_net_tr: np.ndarray, xs_reg_tr: np.ndarray, xs_bin_tr: np.ndarray,
    Xs_te: np.ndarray, Xr_te: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    max_d = d_tr.max()
    age = (max_d - d_tr).dt.days.values.astype(float)
    sw180 = np.exp(-age / 180.0); sw180 /= sw180.mean()
    sw270 = np.exp(-age / 270.0); sw270 /= sw270.mean()
    sw365 = np.exp(-age / 365.0); sw365 /= sw365.mean()

    scs = StandardScaler()
    Xst = np.clip(scs.fit_transform(Xs_tr), -4.0, 4.0)
    Xse = np.clip(scs.transform(Xs_te), -4.0, 4.0)
    scr = StandardScaler()
    Xrt = np.clip(scr.fit_transform(Xr_tr), -4.0, 4.0)
    Xre = np.clip(scr.transform(Xr_te), -4.0, 4.0)

    # 1. Recency-weighted L2 Logistic Regression (SUPER-162, hl=365d)
    p_lr365 = LogisticRegression(C=0.002, max_iter=150, tol=1e-3).fit(Xst, y_net_tr, sample_weight=sw365).predict_proba(Xse)[:, 1]

    # 2. Pure cross-sectional excess-win Logistic Regression (RANK-135, hl=180d)
    p_lr_xs = LogisticRegression(C=0.002, max_iter=150, tol=1e-3).fit(Xrt, xs_bin_tr, sample_weight=sw180).predict_proba(Xre)[:, 1]

    # 3. Unweighted Excess-Return Ridge (RANK-135) + Platt calibration for probability display
    rg = Ridge(alpha=10000.0).fit(Xrt, xs_reg_tr)
    r_tr, r_te = rg.predict(Xrt), rg.predict(Xre)
    cal_r = LogisticRegression(C=1.0, max_iter=100, tol=1e-3).fit(r_tr.reshape(-1, 1), y_net_tr)
    p_xs = cal_r.predict_proba(r_te.reshape(-1, 1))[:, 1]

    # 4. 3-seed bagged regularized Neural Network (MLP 32-16, SUPER-162)
    p_mlp = np.zeros(len(Xs_te), dtype=float)
    for seed in (7, 42, 99):
        mlp = MLPClassifier(
            hidden_layer_sizes=(32, 16), alpha=5.0, batch_size=512,
            max_iter=12, learning_rate_init=0.002, early_stopping=True, random_state=seed,
        )
        p_mlp += mlp.fit(Xst, y_net_tr).predict_proba(Xse)[:, 1] / 3.0

    # 5. 3-seed bagged shallow HistGradientBoostingClassifier (depth=3, SUPER-162, hl=270d)
    p_hgb = np.zeros(len(Xs_te), dtype=float)
    for seed in (7, 42, 99):
        clf = HistGradientBoostingClassifier(
            max_depth=3, max_iter=150, learning_rate=0.035,
            min_samples_leaf=220, l2_regularization=60.0, random_state=seed,
        )
        p_hgb += clf.fit(Xs_tr, y_net_tr, sample_weight=sw270).predict_proba(Xs_te)[:, 1] / 3.0

    # Equal-weight 5-family daily cross-sectional z-score (strictly leak-free ranking score!)
    score = (
        0.20 * day_z_arr(p_lr365, d_te)
        + 0.20 * day_z_arr(p_lr_xs, d_te)
        + 0.20 * day_z_arr(r_te, d_te)
        + 0.20 * day_z_arr(p_mlp, d_te)
        + 0.20 * day_z_arr(p_hgb, d_te)
    )
    # Calibrated net-of-Groww-fees probability (average of direct probability estimators)
    prob = 0.25 * p_lr365 + 0.25 * p_xs + 0.25 * p_mlp + 0.25 * p_hgb
    return score, prob


def calc_period_stats(sub: pd.DataFrame) -> dict[str, Any]:
    net = sub["netPct"].values
    gro = sub["retPct"].values
    w = net[net > 0]
    ls = net[net <= 0]
    eq = np.cumsum(net)
    dd = float((eq - np.maximum.accumulate(eq)).min()) if len(eq) else 0.0
    pf = float(w.sum() / abs(ls.sum())) if len(ls) and abs(ls.sum()) > 0 else 0.0
    return {
        "days": int(len(sub)),
        "wins": int(len(w)),
        "losses": int(len(ls)),
        "grossWinPct": round(float((gro > 0).mean() * 100.0), 1) if len(gro) else 0.0,
        "netWinPct": round(float((net > 0).mean() * 100.0), 1) if len(net) else 0.0,
        "avgProfitPct": round(float(w.mean()), 2) if len(w) else 0.0,
        "avgLossPct": round(float(ls.mean()), 2) if len(ls) else 0.0,
        "totalNetPct": round(float(net.sum()), 2),
        "profitFactor": round(pf, 2),
        "maxDdPct": round(dd, 2),
        "range": f"{sub['date'].min()} → {sub['date'].max()}" if len(sub) else "",
    }


def main() -> None:
    t0 = time.time()
    cache = pickle.loads(Path("scripts/btst_2y_cache.pkl").read_bytes())
    bt_set = set(cache["backtestDates"])
    latest_complete: str = cache["latestCompleteDate"]
    forward_date: str = cache.get("forwardDate", latest_complete)
    is_live_session = bool(cache.get("isLiveSession", False))

    all_df, SUPER, RANK = build_features(cache)

    hist = all_df[
        all_df["isComplete"]
        & (~all_df["badTick"])
        & (~all_df["nextBad"])
        & all_df["retPct"].notna()
        & (all_df["retPct"].abs() < 15.0)
        & all_df["date"].isin(bt_set)
    ].copy().replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)

    fwd = all_df[(all_df["date"] == forward_date) & (~all_df["badTick"])].copy()
    fwd = fwd.replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)
    if len(fwd) < 100:
        forward_date = latest_complete
        is_live_session = False
        fwd = all_df[(all_df["date"] == forward_date) & (~all_df["badTick"])].copy()
        fwd = fwd.replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)
    if len(fwd) < 100:
        forward_date = cache["backtestDates"][-1]
        is_live_session = False
        fwd = all_df[(all_df["date"] == forward_date) & (~all_df["badTick"])].copy()
        fwd = fwd.replace([np.inf, -np.inf], np.nan).fillna(0.0).reset_index(drop=True)

    hist["xsOpen"] = hist["retPct"] - hist.groupby("date")["retPct"].transform("median")
    hist["yq"] = hist["date"].str[:4] + "Q" + (((hist["date"].str[5:7].astype(int) - 1) // 3) + 1).astype(str)

    Xs = hist[SUPER].values.astype(float)
    Xr = hist[RANK].values.astype(float)
    Xs_fwd = fwd[SUPER].values.astype(float)
    Xr_fwd = fwd[RANK].values.astype(float)
    ro = hist["retPct"].values.astype(float)
    y_net = (ro > COST_RT_PCT).astype(int)
    xs_reg = np.clip(hist["xsOpen"].values, -4.0, 4.0)
    xs_bin = (hist["xsOpen"].values > 0.20).astype(int)
    dates_s = pd.to_datetime(hist["date"])
    yq_arr = hist["yq"].values

    oos_quarters = sorted([q for q in hist["yq"].unique() if q >= "2025Q1"])
    wf_score = np.full(len(hist), np.nan)
    wf_prob = np.full(len(hist), np.nan)
    print(f"Running ENS5 2Y walk-forward ({len(oos_quarters)} quarters, SUPER={len(SUPER)}, RANK={len(RANK)})...", flush=True)
    for yq in oos_quarters:
        tr = yq_arr < yq
        te = yq_arr == yq
        if tr.sum() < 5000 or not te.any():
            continue
        sc, pr = fit_predict_ens5(
            Xs[tr], Xr[tr], dates_s[tr], hist.loc[te, "date"].values,
            y_net[tr], xs_reg[tr], xs_bin[tr], Xs[te], Xr[te],
        )
        wf_score[te] = sc
        wf_prob[te] = pr
        print(f"  done {yq} (train={tr.sum():,}, test={te.sum():,})", flush=True)

    m_oos = ~np.isnan(wf_score)
    ho = hist[m_oos].copy()
    ho["score"] = wf_score[m_oos]
    ho["prob"] = wf_prob[m_oos]
    ho["netPct"] = ho["retPct"] - COST_RT_PCT
    auc_net = float(roc_auc_score(y_net[m_oos], ho["prob"].values))
    auc_score = float(roc_auc_score(y_net[m_oos], ho["score"].values))

    # Per-stock 2Y Top-10 history (for display in Panel 1 only — zero lookahead selection bias!)
    top10 = ho.sort_values(["date", "score"], ascending=[True, False]).groupby("date").head(10)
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

    # Strictly causal Daily #1 Pick with ATR <= 4.0% tail-risk guard (falls back cleanly if day empty)
    ho_cap = ho[ho["atrPct"] <= ATR_CAP_PCT]
    t1_cap = ho_cap.sort_values(["date", "score"], ascending=[True, False]).groupby("date").head(1)
    t1_all = ho.sort_values(["date", "score"], ascending=[True, False]).groupby("date").head(1)
    t1_cap_map = {str(r["date"]): r for _, r in t1_cap.iterrows()}
    t1_all_map = {str(r["date"]): r for _, r in t1_all.iterrows()}

    replay_dates = sorted(ho["date"].unique(), reverse=True)
    picked_rows = [t1_cap_map.get(dt, t1_all_map[dt]) for dt in replay_dates]
    picked_df = pd.DataFrame(picked_rows).sort_values("date").reset_index(drop=True)

    stats_2y = calc_period_stats(picked_df)
    stats_25 = calc_period_stats(picked_df[picked_df["date"] < "2026"])
    stats_26 = calc_period_stats(picked_df[picked_df["date"] >= "2026"])
    stats_60 = calc_period_stats(picked_df.tail(60))

    print(f"\n=== ENS5 OFFICIAL NSE PRE-OPEN 2Y OOS ({stats_2y['range']}, {stats_2y['days']}d) ===")
    print(f"  AUC(prob)={auc_net:.4f} | AUC(score)={auc_score:.4f}")
    print(f"  2Y  : GW={stats_2y['grossWinPct']}% NW={stats_2y['netWinPct']}% ({stats_2y['wins']}/{stats_2y['days']}) | +W={stats_2y['avgProfitPct']:+.2f}% -L={stats_2y['avgLossPct']:+.2f}% | TOT={stats_2y['totalNetPct']:+.1f}% | PF={stats_2y['profitFactor']} | DD={stats_2y['maxDdPct']:+.1f}%")
    print(f"  2025: GW={stats_25['grossWinPct']}% NW={stats_25['netWinPct']}% | TOT={stats_25['totalNetPct']:+.1f}% | PF={stats_25['profitFactor']}")
    print(f"  2026: GW={stats_26['grossWinPct']}% NW={stats_26['netWinPct']}% | TOT={stats_26['totalNetPct']:+.1f}% | PF={stats_26['profitFactor']}")
    print(f"  60d : GW={stats_60['grossWinPct']}% NW={stats_60['netWinPct']}% ({stats_60['wins']}/{stats_60['days']}) | +W={stats_60['avgProfitPct']:+.2f}% -L={stats_60['avgLossPct']:+.2f}% | TOT={stats_60['totalNetPct']:+.1f}% | PF={stats_60['profitFactor']}")

    # Forward prediction trained on ALL completed historical data (using exact forward_date live prices!)
    fwd_score, fwd_prob = fit_predict_ens5(
        Xs, Xr, dates_s, fwd["date"].values,
        y_net, xs_reg, xs_bin, Xs_fwd, Xr_fwd,
    )
    fwd_candidates = []
    for i, row in fwd.iterrows():
        sym = str(row["symbol"])
        mm = stock_2y.get(sym, {"trades": 0, "netWins": 0, "grossWins": 0, "netWinPct": 0.0, "grossWinPct": 0.0, "netAvgPct": 0.0})
        fwd_candidates.append({
            "symbol": sym,
            "bseCode": str(row["bseCode"]),
            "name": str(row["name"]),
            "sector": str(row["sector"]),
            "score": float(fwd_score[i]),
            "probPct": round(float(fwd_prob[i]) * 100.0, 1),
            "entryPrice": round(float(row["close"]), 2),
            "atrPct": round(float(row["atrPct"]), 2),
            "entryTime": ENTRY_TIME_STR,
            "exitTime": EXIT_TIME_STR,
            "pastTrades": mm["trades"],
            "pastGrossWins": mm["grossWins"],
            "pastGrossWinPct": mm["grossWinPct"],
            "pastNetWins": mm["netWins"],
            "pastNetWinPct": mm["netWinPct"],
            "pastNetAvgPct": mm["netAvgPct"],
            "date": forward_date,
            "isLivePrice": is_live_session,
        })
    fwd_cap = [x for x in fwd_candidates if x["atrPct"] <= ATR_CAP_PCT]
    pool = fwd_cap if fwd_cap else fwd_candidates
    pool.sort(key=lambda x: x["score"], reverse=True)
    best_pick = dict(pool[0])
    best_pick.pop("score", None)
    print(
        f"\n  >>> BEST PICK ({forward_date}, live={is_live_session}): {best_pick['symbol']} "
        f"| WinChance={best_pick['probPct']}% | Buy ₹{best_pick['entryPrice']} | ATR={best_pick['atrPct']}% "
        f"| 2Y={best_pick['pastGrossWinPct']}% G / {best_pick['pastNetWinPct']}% N ({best_pick['pastTrades']} trades)"
    )

    backdate_picks: dict[str, dict[str, Any]] = {}
    for dt in replay_dates:
        r = t1_cap_map.get(dt, t1_all_map[dt])
        backdate_picks[dt] = {
            "s": str(r["symbol"]),
            "b": str(r["bseCode"]),
            "n": str(r["name"]),
            "p": round(float(r["prob"]) * 100.0, 1),
            "ep": round(float(r["close"]), 2),
            "xp": round(float(r["exitPrice"]), 2),
            "nd": str(r["nextDate"]),
        }

    now_ist = datetime.now(IST)
    payload = {
        "generatedAtIst": now_ist.strftime("%d %b, %H:%M IST"),
        "generatedIso": now_ist.isoformat(timespec="seconds"),
        "universeCount": int(len(fwd)),
        "latestCompleteDate": latest_complete,
        "forwardDate": forward_date,
        "isLiveSession": is_live_session,
        "backtestRange": stats_2y["range"],
        "backtestDays": stats_2y["days"],
        "entryTime": ENTRY_TIME_STR,
        "exitTime": EXIT_TIME_STR,
        "aucNet": round(auc_net, 4),
        "stats60d": stats_60,
        "stats2y": stats_2y,
        "bestPick": best_pick,
        "replayDates": replay_dates,
        "backdatePicks": backdate_picks,
    }

    out = Path("public/data/minimal-btst.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    out.write_bytes(raw)
    print(f"\n=== SAVED {out} ({len(raw)/1024:.1f} KB raw) | {len(replay_dates)} dates | Elapsed {time.time()-t0:.1f}s ===")


if __name__ == "__main__":
    main()
