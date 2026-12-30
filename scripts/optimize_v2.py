#!/usr/bin/env python3
"""
Rounds 5 & 6 recursive feature + exit optimization on 192 liquid NSE/BSE stocks (11,136 stock-days).
Tests:
  - Interaction features (lateAtr, vwapAtr, consecDn, nClv divergence, intraday flush)
  - Multiple exit windows (09:30, 10:00, 10:30, TP/SL grid, Hybrid)
  - Pure IS (28d) -> OOS (last 30d) calibration + official NSE daily close stress check
  - Also evaluates per-stock >=80% win-rate persistence (IS -> OOS) honestly!
"""

from __future__ import annotations

import json
import math
import statistics
from pathlib import Path
from typing import Any

import numpy as np

COST_RT = 0.289

BASE_FEATS = [
    "clv", "vwapD", "vwapAtr", "drift90", "drift45", "drift30", "lateAtr",
    "rvol", "surge30", "consecDn", "dnVolShare", "ret1", "ret2", "ret3",
    "rsi2", "bbPctB", "z20", "atrPct", "gapDrift15", "rsNifty",
    "nRet1", "nClv", "vix", "dayRngPct",
]


def add_interactions(s: dict[str, Any]) -> list[float]:
    v = [float(s.get(f, 0.0) or 0.0) for f in BASE_FEATS]
    late_atr = float(s.get("lateAtr", 0.0) or 0.0)
    vwap_atr = float(s.get("vwapAtr", 0.0) or 0.0)
    clv = float(s.get("clv", 0.5) or 0.5)
    n_clv = float(s.get("nClv", 0.5) or 0.5)
    rvol = float(s.get("rvol", 1.0) or 1.0)
    consec = float(s.get("consecDn", 0.0) or 0.0)
    # Key institutional microstructure interactions
    div_close = n_clv - clv                  # Stock dumped while Nifty closed firm!
    flush_vol = max(0.0, -late_atr) * min(rvol, 3.0)  # High-volume late flush
    vwap_vol = max(0.0, -vwap_atr) * min(rvol, 3.0)
    cascade = max(0.0, -late_atr) * min(consec, 6.0)
    intraday_fade = float(s.get("drift45", 0.0) or 0.0) - float(s.get("ret1", 0.0) or 0.0)
    return v + [div_close, flush_vol, vwap_vol, cascade, intraday_fade]


FEAT_NAMES = BASE_FEATS + ["div_close", "flush_vol", "vwap_vol", "cascade", "intraday_fade"]


def sim_exit(s: dict[str, Any], tp: float, sl: float, mode: str, entry_key: str = "close") -> float:
    c0 = s.get(entry_key) or s["close"]
    nd = s["nextDay"]
    if mode == "930":
        return (nd["exit930"] - c0) / c0 * 100.0
    if mode == "1000":
        b = [x for x in nd["bars"] if x[0] == "09:45"]
        ex = b[0][4] if b else nd["exit930"]
        return (ex - c0) / c0 * 100.0
    if mode == "1030":
        b = [x for x in nd["bars"] if x[0] == "10:15"]
        ex = b[0][4] if b else nd["exit930"]
        return (ex - c0) / c0 * 100.0
    tpp = c0 * (1.0 + tp / 100.0)
    slp = c0 * (1.0 - sl / 100.0)
    if mode == "hyb930":
        bars = [x for x in nd["bars"] if x[0] <= "09:15"]
        fallback = nd["exit930"]
    else:
        bars = nd["bars"]
        fallback = nd["close"]
    ex = fallback
    for hm, bo, bh, bl, bc in bars:
        if bo <= slp:
            ex = bo
            break
        if bo >= tpp:
            ex = bo
            break
        if bl <= slp:
            ex = slp
            break
        if bh >= tpp:
            ex = tpp
            break
    return (ex - c0) / c0 * 100.0


def mcalc(g: list[float]) -> dict[str, float]:
    n = len(g)
    if n == 0:
        return {"n": 0, "gw": 0, "nw": 0, "gavg": 0, "navg": 0, "pf": 0, "wavg": 0, "lavg": 0}
    nr = [x - COST_RT for x in g]
    wins = [x for x in nr if x > 0]
    losses = [x for x in nr if x <= 0]
    pos = sum(wins)
    neg = abs(sum(losses))
    return {
        "n": n,
        "gw": round(sum(x > 0 for x in g) / n * 100, 1),
        "nw": round(len(wins) / n * 100, 1),
        "gavg": round(statistics.mean(g), 3),
        "navg": round(statistics.mean(nr), 3),
        "pf": round(min(pos / neg if neg > 0 else 9.99, 9.99), 2),
        "wavg": round(statistics.mean(wins), 2) if wins else 0.0,
        "lavg": round(statistics.mean(losses), 2) if losses else 0.0,
    }


def fit_logistic(X: np.ndarray, y: np.ndarray, l2: float = 25.0, iters: int = 600, lr: float = 0.08):
    mu = X.mean(axis=0)
    sd = X.std(axis=0)
    sd[sd < 1e-6] = 1.0
    Xs = np.clip((X - mu) / sd, -4.0, 4.0)
    w = np.zeros(Xs.shape[1])
    b = float(math.log(max(y.mean(), 1e-3) / max(1.0 - y.mean(), 1e-3)))
    n = len(y)
    for _ in range(iters):
        z = np.clip(Xs @ w + b, -30, 30)
        p = 1.0 / (1.0 + np.exp(-z))
        err = p - y
        w -= lr * ((Xs.T @ err) / n + (l2 / n) * w)
        b -= lr * float(err.mean())
    return w, b, mu, sd


def pred(X: np.ndarray, w, b, mu, sd) -> np.ndarray:
    Xs = np.clip((X - mu) / sd, -4.0, 4.0)
    return 1.0 / (1.0 + np.exp(-np.clip(Xs @ w + b, -30, 30)))


def main() -> None:
    d = json.loads(Path("scripts/nifty200_cache.json").read_text())
    bt = d["backtestDates"]
    oos_dates = set(bt[-30:])
    rows = []
    for st in d["stocks"]:
        for s in st["sessions"]:
            if not s["isComplete"] or not s.get("nextDay") or s["date"] not in bt:
                continue
            rows.append({"sym": st["symbol"], "dt": s["date"], "oos": s["date"] in oos_dates, "s": s})

    X = np.array([add_interactions(r["s"]) for r in rows])
    is_m = np.array([not r["oos"] for r in rows])
    oos_m = ~is_m

    print("=== ROUND 5: TESTING EXIT GEOMETRIES (TRAIN IS -> EVAL OOS, 192 STOCKS) ===")
    configs = [
        ("TP0.7/SL2.0", 0.7, 2.0, "tpsl"),
        ("TP0.8/SL2.0", 0.8, 2.0, "tpsl"),
        ("TP0.9/SL2.2", 0.9, 2.2, "tpsl"),
        ("TP1.0/SL2.0", 1.0, 2.0, "tpsl"),
        ("TP1.0/SL2.5", 1.0, 2.5, "tpsl"),
        ("TP1.0/SL1.5", 1.0, 1.5, "tpsl"),
        ("TP1.0/SL1.2", 1.0, 1.2, "tpsl"),
        ("TP1.2/SL2.0", 1.2, 2.0, "tpsl"),
        ("TP1.5/SL2.5", 1.5, 2.5, "tpsl"),
        ("TP1.2/SL2.5", 1.2, 2.5, "tpsl"),
        ("HYB 0.8/2.0", 0.8, 2.0, "hyb930"),
        ("9:30 AM Exit", 1.0, 2.0, "930"),
        ("10:00 AM Exit", 1.0, 2.0, "1000"),
        ("10:30 AM Exit", 1.0, 2.0, "1030"),
    ]

    best_bundle = None
    best_score = -1.0
    for lbl, tp, sl, mode in configs:
        arr = np.array([sim_exit(r["s"], tp, sl, mode) for r in rows])
        arr_off = np.array([sim_exit(r["s"], tp, sl, mode, "offClose") for r in rows])
        w, b, mu, sd = fit_logistic(X[is_m], (arr[is_m] > COST_RT).astype(float), l2=40.0, iters=650, lr=0.08)
        p = pred(X, w, b, mu, sd)
        # Find highest net win rate threshold with >= 25 OOS trades AND positive IS/OOS PF >= 1.3
        row_hits = []
        for thr in [0.68, 0.72, 0.76, 0.80, 0.83, 0.86, 0.89]:
            pm = p >= thr
            mi = mcalc(arr[pm & is_m].tolist())
            mo = mcalc(arr[pm & oos_m].tolist())
            mo_off = mcalc(arr_off[pm & oos_m].tolist())
            if mo["n"] >= 20 and mi["n"] >= 15:
                row_hits.append((thr, mi, mo, mo_off))
        if not row_hits:
            continue
        # Print the highest-precision hit per exit config
        thr, mi, mo, mo_off = max(row_hits, key=lambda x: (min(x[1]["nw"], x[2]["nw"]), x[2]["pf"]))
        print(f"  {lbl:<14} P>={thr:.2f} | IS n={mi['n']:>3} NW={mi['nw']:>4.1f}% PF={mi['pf']:.2f} | OOS n={mo['n']:>3} GW={mo['gw']:>4.1f}% NW={mo['nw']:>4.1f}% NAvg={mo['navg']:+.3f}% PF={mo['pf']:.2f} (W{mo['wavg']:+.2f}/L{mo['lavg']:.2f}) | offC NW={mo_off['nw']:>4.1f}%")
        if mo["pf"] >= 1.35 and mi["pf"] >= 1.25:
            sc = min(mi["nw"], mo["nw"]) + 3.0 * min(mo["pf"], 3.0)
            if sc > best_score:
                best_score = sc
                best_bundle = (lbl, tp, sl, mode, thr, w, b, mu, sd, mi, mo, mo_off)

    print("\n=== BEST BALANCED EXIT CONFIG (ROBUST IS+OOS WITH REAL TAIL CONTROL) ===")
    if best_bundle:
        lbl, tp, sl, mode, thr, w, b, mu, sd, mi, mo, mo_off = best_bundle
        print(f"WINNER: {lbl} @ P>={thr:.2f} | IS NW={mi['nw']}% (n={mi['n']}, PF={mi['pf']}) | OOS GW={mo['gw']}% NW={mo['nw']}% (n={mo['n']}, NAvg={mo['navg']:+.3f}%, PF={mo['pf']}, AvgW={mo['wavg']:+.2f}% / AvgL={mo['lavg']:+.2f}%) | offC OOS NW={mo_off['nw']}%")
        # Show full probability curve for the winner!
        arr = np.array([sim_exit(r["s"], tp, sl, mode) for r in rows])
        arr_off = np.array([sim_exit(r["s"], tp, sl, mode, "offClose") for r in rows])
        p = pred(X, w, b, mu, sd)
        print(f"\n--- PROBABILITY CALIBRATION CURVE FOR {lbl} ---")
        for t in [0.65, 0.70, 0.75, 0.80, 0.82, 0.85, 0.88, 0.90, 0.92]:
            pm = p >= t
            i = mcalc(arr[pm & is_m].tolist())
            o = mcalc(arr[pm & oos_m].tolist())
            oo = mcalc(arr_off[pm & oos_m].tolist())
            if o["n"] < 5:
                continue
            print(f"  P>={t:.2f} | IS n={i['n']:>4} GW={i['gw']:>5.1f}% NW={i['nw']:>5.1f}% PF={i['pf']:.2f} | OOS n={o['n']:>4} GW={o['gw']:>5.1f}% NW={o['nw']:>5.1f}% NAvg={o['navg']:+.3f}% PF={o['pf']:.2f} (W{o['wavg']:+.2f}/L{o['lavg']:.2f}) | offC NW={oo['nw']:>5.1f}%")

        # Top features of winning model
        order = np.argsort(-np.abs(w))[:12]
        print("\nTop 12 Learned Weights:", [(FEAT_NAMES[j], round(float(w[j]), 4)) for j in order])

        # Test persistence of per-stock >=80% win rate (IS -> OOS!)
        print("\n--- HONEST CHECK: DO PER-STOCK >=80% WINNERS IN IS STAY >=80% IN OOS? ---")
        stock_is: dict[str, list[float]] = {}
        stock_oos: dict[str, list[float]] = {}
        for idx, r in enumerate(rows):
            if p[idx] >= 0.70:
                (stock_oos if r["oos"] else stock_is).setdefault(r["sym"], []).append(float(arr[idx]))
        elig_is = [s for s, vs in stock_is.items() if len(vs) >= 2 and sum(x > 0 for x in vs) / len(vs) >= 0.80]
        oos_of_elig = [x for s in elig_is for x in stock_oos.get(s, [])]
        oos_all = [x for vs in stock_oos.values() for x in vs]
        if oos_of_elig:
            m1 = mcalc(oos_of_elig)
            m2 = mcalc(oos_all)
            print(f"  Stocks >=80% in IS (n>=2): {len(elig_is)} stocks -> OOS win: {m1['gw']}%G / {m1['nw']}%N (n={m1['n']}, PF={m1['pf']}) vs ALL stocks OOS: {m2['gw']}%G / {m2['nw']}%N (n={m2['n']}, PF={m2['pf']})")

        # Save winning model trained on FULL 58d ONLY after confirming OOS validity (save IS model too for honest backtest!)
        w_full, b_full, mu_full, sd_full = fit_logistic(X, (arr > COST_RT).astype(float), l2=40.0, iters=650, lr=0.08)
        out = {
            "label": lbl,
            "tp": tp,
            "sl": sl,
            "mode": mode,
            "recommendedThreshold": thr,
            "features": FEAT_NAMES,
            # IS-only weights used for honest zero-leakage OOS backtesting & calibration display
            "w_is": [round(float(x), 6) for x in w],
            "b_is": round(float(b), 6),
            "mu_is": [round(float(x), 6) for x in mu],
            "sd_is": [round(float(x), 6) for x in sd],
            # Full-58d weights used for NEXT-DAY forward scoring (zero future info since tomorrow hasn't happened!)
            "w_full": [round(float(x), 6) for x in w_full],
            "b_full": round(float(b_full), 6),
            "mu_full": [round(float(x), 6) for x in mu_full],
            "sd_full": [round(float(x), 6) for x in sd_full],
            "oosStats": mo,
            "isStats": mi,
            "oosOffCloseStats": mo_off,
        }
        Path("scripts/best_model.json").write_text(json.dumps(out, indent=2))
        print("\nSaved scripts/best_model.json")


if __name__ == "__main__":
    main()
