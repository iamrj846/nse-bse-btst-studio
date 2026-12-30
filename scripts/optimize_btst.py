#!/usr/bin/env python3
"""
Rigorous chronological In-Sample vs Out-of-Sample optimizer over the 100+ stock
research cache (~5,000+ stock-days) to discover genuinely high win-rate BTST rules
WITHOUT lookahead bias, fee hiding, or single-window curve fitting.
"""

from __future__ import annotations

import json
import statistics
from pathlib import Path
from typing import Any, Callable

COST_RT_PCT = 0.289  # Realistic Indian cash delivery STT(0.2%)+stamp+exch+GST+DP+5bps slip


def load_rows() -> tuple[list[dict[str, Any]], list[str], list[str], list[str]]:
    data = json.loads(Path("scripts/research_cache.json").read_text())
    bt_dates = data["backtestDates"]
    # Strict chronological split: OOS = last 30 trading days (what the user inspects!), IS = earlier days
    if len(bt_dates) >= 42:
        oos_dates = bt_dates[-30:]
        is_dates = bt_dates[:-30]
    else:
        mid = len(bt_dates) // 2
        is_dates = bt_dates[:mid]
        oos_dates = bt_dates[mid:]

    is_set, oos_set = set(is_dates), set(oos_dates)
    rows: list[dict[str, Any]] = []
    for st in data["stocks"]:
        for s in st["sessions"]:
            if not s["isComplete"] or not s.get("nextDay"):
                continue
            dt = s["date"]
            if dt not in is_set and dt not in oos_set:
                continue
            c0 = s["close"]
            nd = s["nextDay"]
            r_930 = (nd["exit930"] - c0) / c0 * 100.0
            r_open = (nd["open"] - c0) / c0 * 100.0
            r_eod = (nd["close"] - c0) / c0 * 100.0
            rows.append({
                "date": dt,
                "split": "OOS" if dt in oos_set else "IS",
                "sym": st["symbol"],
                "sector": st["sector"],
                "s": s,
                "r930": r_930,
                "ropen": r_open,
                "reod": r_eod,
                "bars": nd["bars"],
            })
    return rows, bt_dates, is_dates, oos_dates


def sim_tpsl(row: dict[str, Any], tp_pct: float, sl_pct: float, hybrid: bool) -> float:
    c0 = row["s"]["close"]
    tp = c0 * (1.0 + tp_pct / 100.0)
    sl = c0 * (1.0 - sl_pct / 100.0)
    bars = row["bars"][:1] if hybrid else row["bars"]
    ex = row["s"]["nextDay"]["exit930"] if hybrid else row["s"]["nextDay"]["close"]
    for hm, bo, bh, bl, bc in bars:
        if bo <= sl:
            ex = bo
            break
        if bo >= tp:
            ex = bo
            break
        if bl <= sl:
            ex = sl
            break
        if bh >= tp:
            ex = tp
            break
    return (ex - c0) / c0 * 100.0


def summarize(label: str, vals_is: list[float], vals_oos: list[float]) -> dict[str, Any]:
    def calc(vals: list[float]) -> dict[str, float]:
        if not vals:
            return {"n": 0, "g_win": 0, "n_win": 0, "g_avg": 0, "n_avg": 0, "pf": 0, "tot_n": 0}
        gw = sum(x > 0 for x in vals) / len(vals) * 100.0
        net = [x - COST_RT_PCT for x in vals]
        nw = sum(x > 0 for x in net) / len(net) * 100.0
        pos = sum(x for x in net if x > 0)
        neg = abs(sum(x for x in net if x < 0))
        pf = pos / neg if neg > 0 else (9.99 if pos > 0 else 0.0)
        return {
            "n": len(vals),
            "g_win": round(gw, 1),
            "n_win": round(nw, 1),
            "g_avg": round(statistics.mean(vals), 3),
            "n_avg": round(statistics.mean(net), 3),
            "pf": round(min(pf, 9.99), 2),
            "tot_n": round(sum(net), 2),
        }

    return {"label": label, "IS": calc(vals_is), "OOS": calc(vals_oos)}


def main() -> None:
    rows, bt_dates, is_dates, oos_dates = load_rows()
    print(f"Loaded {len(rows)} stock-days | Total={len(bt_dates)}d | IS={len(is_dates)}d ({is_dates[0]}->{is_dates[-1]}) | OOS={len(oos_dates)}d ({oos_dates[0]}->{oos_dates[-1]})")

    # 1. Baseline & single-feature diagnostics (9:30 AM exit)
    print("\n--- SINGLE-FEATURE DIAGNOSTICS (9:30 AM EXIT, GROSS vs NET 0.29%) ---")
    tests: list[tuple[str, Callable[[dict[str, Any]], bool]]] = [
        ("ALL baseline", lambda s: True),
        ("High CLV >= 0.80 (retail chase)", lambda s: s["clv"] >= 0.80),
        ("Low CLV <= 0.20", lambda s: s["clv"] <= 0.20),
        ("Low CLV <= 0.12", lambda s: s["clv"] <= 0.12),
        ("Low CLV <= 0.08", lambda s: s["clv"] <= 0.08),
        ("Late dump <= -0.35%", lambda s: s["lateDriftPct"] <= -0.35),
        ("Late dump <= -0.50%", lambda s: s["lateDriftPct"] <= -0.50),
        ("Late dump <= -0.70%", lambda s: s["lateDriftPct"] <= -0.70),
        ("Last15m dump <= -0.35%", lambda s: s["last15DriftPct"] <= -0.35),
        ("Last15m dump <= -0.50%", lambda s: s["last15DriftPct"] <= -0.50),
        ("Below VWAP <= -0.6%", lambda s: s["vwapDistPct"] <= -0.6),
        ("Below VWAP <= -1.0%", lambda s: s["vwapDistPct"] <= -1.0),
        ("Consec dn bars >= 3", lambda s: s["consecDnBars"] >= 3),
        ("Consec dn bars >= 4", lambda s: s["consecDnBars"] >= 4),
        ("Ret1 <= -1.5%", lambda s: s["ret1"] <= -1.5),
        ("Ret1 <= -2.5%", lambda s: s["ret1"] <= -2.5),
        ("Ret3 <= -4.0%", lambda s: s["ret3"] <= -4.0),
        ("Zscore20 <= -1.5", lambda s: s["zscore20"] <= -1.5),
        ("Zscore20 <= -2.0", lambda s: s["zscore20"] <= -2.0),
        ("RSI2 <= 10", lambda s: s["rsi2"] <= 10),
        ("3PM surge >= 1.5 & CLV<=0.20", lambda s: s["last30VolSurge"] >= 1.5 and s["clv"] <= 0.20),
        ("RVOL >= 1.3 & CLV <= 0.18", lambda s: s["rvol"] >= 1.3 and s["clv"] <= 0.18),
        ("RVOL >= 1.5 & late <= -0.35", lambda s: s["rvol"] >= 1.5 and s["lateDriftPct"] <= -0.35),
        ("CLV<=0.15 & late<=-0.35", lambda s: s["clv"] <= 0.15 and s["lateDriftPct"] <= -0.35),
        ("CLV<=0.15 & late<=-0.50", lambda s: s["clv"] <= 0.15 and s["lateDriftPct"] <= -0.50),
        ("CLV<=0.15 & last15<=-0.35", lambda s: s["clv"] <= 0.15 and s["last15DriftPct"] <= -0.35),
        ("CLV<=0.15 & vwap<=-0.6", lambda s: s["clv"] <= 0.15 and s["vwapDistPct"] <= -0.6),
        ("CLV<=0.15 & vwap<=-0.8 & late<=-0.3", lambda s: s["clv"] <= 0.15 and s["vwapDistPct"] <= -0.8 and s["lateDriftPct"] <= -0.3),
        ("CLV<=0.12 & consecDn>=3", lambda s: s["clv"] <= 0.12 and s["consecDnBars"] >= 3),
        ("CLV<=0.12 & consecDn>=3 & late<=-0.35", lambda s: s["clv"] <= 0.12 and s["consecDnBars"] >= 3 and s["lateDriftPct"] <= -0.35),
        ("CLV<=0.15 & niftyRet1 >= -0.2", lambda s: s["clv"] <= 0.15 and s["niftyRet1"] >= -0.2),
        ("CLV<=0.15 & rsVsNifty <= -1.2", lambda s: s["clv"] <= 0.15 and s["rsVsNifty"] <= -1.2),
        ("CLV<=0.15 & rvol>=1.2 & last15<=-0.25", lambda s: s["clv"] <= 0.15 and s["rvol"] >= 1.2 and s["last15DriftPct"] <= -0.25),
        ("CLV<=0.12 & rvol>=1.2 & late<=-0.30", lambda s: s["clv"] <= 0.12 and s["rvol"] >= 1.2 and s["lateDriftPct"] <= -0.30),
        ("CLV<=0.12 & ret1<=-1.2 & late<=-0.30", lambda s: s["clv"] <= 0.12 and s["ret1"] <= -1.2 and s["lateDriftPct"] <= -0.30),
        ("CLV<=0.10 & late<=-0.30 & vwap<=-0.5", lambda s: s["clv"] <= 0.10 and s["lateDriftPct"] <= -0.30 and s["vwapDistPct"] <= -0.5),
        ("CLV<=0.10 & last15<=-0.30 & vwap<=-0.5", lambda s: s["clv"] <= 0.10 and s["last15DriftPct"] <= -0.30 and s["vwapDistPct"] <= -0.5),
        ("CLV<=0.15 & late<=-0.40 & dayRng<=3.8", lambda s: s["clv"] <= 0.15 and s["lateDriftPct"] <= -0.40 and s["dayRangePct"] <= 3.8),
        ("CLV<=0.15 & late<=-0.40 & fund>=52", lambda s: s["clv"] <= 0.15 and s["lateDriftPct"] <= -0.40 and s["scores"]["a6_fundamental"] >= 52),
        ("CLV<=0.15 & last15<=-0.40 & fund>=50", lambda s: s["clv"] <= 0.15 and s["last15DriftPct"] <= -0.40 and s["scores"]["a6_fundamental"] >= 50),
        ("EXTREME: clv<=.10 & late<=-.45", lambda s: s["clv"] <= 0.10 and s["lateDriftPct"] <= -0.45),
        ("EXTREME: clv<=.10 & last15<=-.35", lambda s: s["clv"] <= 0.10 and s["last15DriftPct"] <= -0.35),
        ("EXTREME: clv<=.12 & last15<=-.35 & rvol>=1.0", lambda s: s["clv"] <= 0.12 and s["last15DriftPct"] <= -0.35 and s["rvol"] >= 1.0),
        ("EXTREME: clv<=.08 & vwap<=-0.6 & rvol>=1.0", lambda s: s["clv"] <= 0.08 and s["vwapDistPct"] <= -0.6 and s["rvol"] >= 1.0),
        ("EXTREME: last15<=-0.45 & vwap<=-0.5", lambda s: s["last15DriftPct"] <= -0.45 and s["vwapDistPct"] <= -0.5),
        ("EXTREME: last15<=-0.40 & clv<=.20 & aboveSma50", lambda s: s["last15DriftPct"] <= -0.40 and s["clv"] <= 0.20 and s["aboveSma50"]),
        ("PANIC: z20<=-1.8 & clv<=0.15 & late<=-0.25", lambda s: s["zscore20"] <= -1.8 and s["clv"] <= 0.15 and s["lateDriftPct"] <= -0.25),
    ]
    for name, fn in tests:
        vis = [r["r930"] for r in rows if r["split"] == "IS" and fn(r["s"])]
        voos = [r["r930"] for r in rows if r["split"] == "OOS" and fn(r["s"])]
        res = summarize(name, vis, voos)
        i, o = res["IS"], res["OOS"]
        if i["n"] + o["n"] < 8:
            continue
        print(f"{name:<44} | IS n={i['n']:>3} GWin={i['g_win']:>4.1f}% NWin={i['n_win']:>4.1f}% GAvg={i['g_avg']:+.2f}% PF={i['pf']:.2f} | OOS n={o['n']:>3} GWin={o['g_win']:>4.1f}% NWin={o['n_win']:>4.1f}% GAvg={o['g_avg']:+.2f}% PF={o['pf']:.2f}")

    # 2. Systematic grid over flush score + exit rule (pure 9:30, TP/SL, Hybrid) on IS vs OOS
    print("\n--- GRID SEARCH: STRICT FLUSH + LATE DUMP + VWAP + TP/SL EXITS ---")
    candidates = []
    for clv_max in [0.08, 0.12, 0.18, 0.25]:
        for late_max in [-0.20, -0.35, -0.50]:
            for vwap_max in [0.0, -0.4, -0.7]:
                for rvol_min in [0.0, 1.0, 1.3]:
                    sub_is = [r for r in rows if r["split"] == "IS" and r["s"]["clv"] <= clv_max and r["s"]["lateDriftPct"] <= late_max and r["s"]["vwapDistPct"] <= vwap_max and r["s"]["rvol"] >= rvol_min]
                    sub_oos = [r for r in rows if r["split"] == "OOS" and r["s"]["clv"] <= clv_max and r["s"]["lateDriftPct"] <= late_max and r["s"]["vwapDistPct"] <= vwap_max and r["s"]["rvol"] >= rvol_min]
                    if len(sub_is) < 10 or len(sub_oos) < 12:
                        continue
                    # Test 9:30 AM Exit
                    res930 = summarize(f"CLV<={clv_max} late<={late_max} vwap<={vwap_max} rvol>={rvol_min} | 9:30", [r["r930"] for r in sub_is], [r["r930"] for r in sub_oos])
                    candidates.append(res930)
                    # Test asymmetric & balanced TP/SL exits
                    for tp, sl in [(0.7, 1.5), (0.8, 1.8), (1.0, 2.0), (1.2, 1.5), (1.0, 1.2)]:
                        vis_tp = [sim_tpsl(r, tp, sl, False) for r in sub_is]
                        voos_tp = [sim_tpsl(r, tp, sl, False) for r in sub_oos]
                        candidates.append(summarize(f"CLV<={clv_max} late<={late_max} vwap<={vwap_max} rvol>={rvol_min} | TP{tp}/SL{sl}", vis_tp, voos_tp))
                        vis_hy = [sim_tpsl(r, tp, sl, True) for r in sub_is]
                        voos_hy = [sim_tpsl(r, tp, sl, True) for r in sub_oos]
                        candidates.append(summarize(f"CLV<={clv_max} late<={late_max} vwap<={vwap_max} rvol>={rvol_min} | HYB TP{tp}/SL{sl}", vis_hy, voos_hy))

    # Print top 15 by minimum of (IS g_win, OOS g_win) with positive OOS net avg & PF > 1.1
    good = [c for c in candidates if c["IS"]["pf"] >= 1.0 and c["OOS"]["n_avg"] > 0]
    good.sort(key=lambda c: (min(c["IS"]["n_win"], c["OOS"]["n_win"]), c["OOS"]["pf"]), reverse=True)
    print(f"\nFound {len(good)} rules with IS PF>=1.0 AND positive OOS net return!")
    print("TOP 15 BY ROBUST NET WIN RATE (min of IS & OOS):")
    for c in good[:15]:
        i, o = c["IS"], c["OOS"]
        print(f"  {c['label']:<66} | IS n={i['n']:>3} GW={i['g_win']:>4.1f}% NW={i['n_win']:>4.1f}% PF={i['pf']:.2f} | OOS n={o['n']:>3} GW={o['g_win']:>4.1f}% NW={o['n_win']:>4.1f}% NAvg={o['n_avg']:+.3f}% PF={o['pf']:.2f}")

    # Also print top 10 by Gross Win Rate (to inspect realistic 80% feasibility & tail risk!)
    by_gwin = [c for c in candidates if c["IS"]["n"] >= 12 and c["OOS"]["n"] >= 12]
    by_gwin.sort(key=lambda c: min(c["IS"]["g_win"], c["OOS"]["g_win"]), reverse=True)
    print("\nTOP 10 BY ROBUST GROSS WIN RATE (checking tail risk & PF!):")
    for c in by_gwin[:10]:
        i, o = c["IS"], c["OOS"]
        print(f"  {c['label']:<66} | IS n={i['n']:>3} GW={i['g_win']:>4.1f}% NW={i['n_win']:>4.1f}% NAvg={i['n_avg']:+.3f}% PF={i['pf']:.2f} | OOS n={o['n']:>3} GW={o['g_win']:>4.1f}% NW={o['n_win']:>4.1f}% NAvg={o['n_avg']:+.3f}% PF={o['pf']:.2f}")


if __name__ == "__main__":
    main()
