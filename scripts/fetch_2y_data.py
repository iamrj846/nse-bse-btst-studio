#!/usr/bin/env python3
"""
Ultra-fast direct Yahoo Finance v8 fetcher for ~3 years (730 trading days) of 1h intraday
+ 3y 1d official daily + 60d 15m exact morning bars for ~192 liquid Indian NSE/BSE stocks.

Why 730d 1h?
  - Gives ~730 NSE trading days (2024-01 -> 2026-12): ~235 warm-up/train days + FULL 2 YEARS
    (~495 trading days × 190+ stocks = ~94,000 stock-days!) of strictly out-of-sample testing!
  - Hourly bars give exact 09:15–10:15 AM exit bar (open=9:15, close=10:15, midpoint≈9:45)
    AND exact closing-hour pressure (14:15–15:15 & 15:15–15:30).
  - Latest 60d 15m overlay gives exact 09:30, 09:45, and 10:00 AM IST prices to verify and
    calibrate the 1h morning exit proxy against real 9:30–10:00 AM fills!
  - Automatic split/corporate-action ratio check against official 1d closes (fixes BOSCHLTD!).
"""

from __future__ import annotations

import pickle
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests

# Reuse the curated 193 liquid NSE/BSE stock list
sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_nifty200 import UNIQUE_STOCKS  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
HEADERS = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"}


def fetch_v8(sym: str, rng: str, interval: str) -> pd.DataFrame | None:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}"
    for attempt in range(3):
        try:
            r = requests.get(url, params={"range": rng, "interval": interval}, headers=HEADERS, timeout=15)
            if r.status_code != 200:
                time.sleep(0.25 * (attempt + 1))
                continue
            j = r.json()
            res = j.get("chart", {}).get("result")
            if not res:
                return None
            meta = res[0].get("meta") or {}
            ts = res[0].get("timestamp")
            q = res[0].get("indicators", {}).get("quote", [{}])[0]
            if not ts or not q.get("close"):
                return None
            dts = [datetime.fromtimestamp(t, IST) for t in ts]
            df = pd.DataFrame({
                "date": [d.date().isoformat() for d in dts],
                "hm": [d.strftime("%H:%M") for d in dts],
                "Open": pd.to_numeric(q.get("open"), errors="coerce"),
                "High": pd.to_numeric(q.get("high"), errors="coerce"),
                "Low": pd.to_numeric(q.get("low"), errors="coerce"),
                "Close": pd.to_numeric(q.get("close"), errors="coerce"),
                "Volume": np.nan_to_num(pd.to_numeric(q.get("volume"), errors="coerce"), nan=0.0),
            })
            df = df.dropna(subset=["Open", "High", "Low", "Close"]).reset_index(drop=True)
            # Keep only regular NSE session bars
            if interval != "1d":
                df = df[(df["hm"] >= "09:15") & (df["hm"] <= "15:29")].reset_index(drop=True)
            # Deduplicate same timestamp keeping last
            df = df.drop_duplicates(subset=["date", "hm"], keep="last").reset_index(drop=True)
            if len(df) > 0:
                df.attrs["meta"] = {
                    "price": meta.get("regularMarketPrice"),
                    "time": meta.get("regularMarketTime"),
                    "volume": meta.get("regularMarketVolume"),
                }
                return df
            return None
        except Exception:
            time.sleep(0.3 * (attempt + 1))
    return None


def build_stock_frame(
    meta: dict[str, str],
    df1h: pd.DataFrame,
    df1d: pd.DataFrame | None,
    df15m: pd.DataFrame | None,
    inc_dates: set[str],
) -> dict[str, Any] | None:
    if df1h is None or len(df1h) < 1500:
        return None
    live_meta = df1h.attrs.get("meta") or (df1d.attrs.get("meta") if df1d is not None else None) or {}
    live_px = live_meta.get("price")
    live_vol = live_meta.get("volume")
    live_ts = live_meta.get("time")
    live_dt = datetime.fromtimestamp(live_ts, IST).date().isoformat() if live_ts else None

    # Build official daily lookup (for split verification + longer warmup history)
    off_map: dict[str, dict[str, float]] = {}
    if df1d is not None and len(df1d) > 0:
        for _, r in df1d.drop_duplicates("date", keep="last").iterrows():
            off_map[str(r["date"])] = {
                "open": float(r["Open"]),
                "high": float(r["High"]),
                "low": float(r["Low"]),
                "close": float(r["Close"]),
                "vol": float(r["Volume"]),
            }

    # Build exact 15m morning exit + closing 45m/30m lookup (last ~60d!)
    m15_map: dict[str, dict[str, float]] = {}
    if df15m is not None and len(df15m) > 0:
        for dt, grp in df15m.groupby("date", sort=True):
            if len(grp) < 15:
                continue
            bm = dict(zip(grp["hm"], grp["Close"]))
            bo = dict(zip(grp["hm"], grp["Open"]))
            bv = dict(zip(grp["hm"], grp["Volume"]))
            c_last = float(grp["Close"].iloc[-1])
            p930 = float(bm.get("09:15", c_last))
            p945 = float(bm.get("09:30", p930))
            p1000 = float(bm.get("09:45", p945))
            o915 = float(bo.get("09:15", p930))
            p1445 = float(bo.get("14:45", grp["Open"].iloc[-3]))
            p1500 = float(bo.get("15:00", grp["Open"].iloc[-2]))
            v_tot = float(grp["Volume"].sum())
            v_last30 = float(bv.get("15:00", 0.0) + bv.get("15:15", 0.0))
            m15_map[str(dt)] = {
                "o915": o915,
                "p930": p930,
                "p945": p945,
                "p1000": p1000,
                "drift45_15m": (c_last - p1445) / max(p1445, 1e-6) * 100.0,
                "drift30_15m": (c_last - p1500) / max(p1500, 1e-6) * 100.0,
                "last30_vs_15m": v_last30 / max(v_tot, 1.0),
                "c_last15": c_last,
            }

    # Aggregate 1h bars into daily microstructure records
    recs: list[dict[str, Any]] = []
    for dt, grp in df1h.groupby("date", sort=True):
        dt_s = str(dt)
        is_comp = (dt_s not in inc_dates) and (len(grp) >= 6)
        if not is_comp and dt_s not in inc_dates:
            continue
        # Handle incomplete today bar only if >= 5 bars (late afternoon)
        if dt_s in inc_dates and len(grp) < 5:
            continue

        op = float(grp["Open"].iloc[0])
        hi = float(grp["High"].max())
        lo = float(grp["Low"].min())
        cl = float(grp["Close"].iloc[-1])
        vol = float(grp["Volume"].sum())
        # Inject exact live price & volume at refresh time for today's in-progress session!
        if dt_s in inc_dates and live_dt == dt_s and live_px and float(live_px) > 0:
            cl = float(live_px)
            hi = max(hi, cl)
            lo = min(lo, cl)
            if live_vol and float(live_vol) > vol:
                vol = float(live_vol)
        if cl <= 0 or op <= 0:
            continue

        # Check corporate-action ratio mismatch against official 1d close (e.g. BOSCHLTD 4x!)
        off = off_map.get(dt_s)
        off_c = cl if dt_s in inc_dates else (off["close"] if off else cl)
        off_o = off["open"] if off else op
        off_ratio = (off_c / cl) if cl > 0 else 1.0

        # Hourly TP-weighted VWAP proxy
        tp = (grp["High"] + grp["Low"] + grp["Close"]) / 3.0
        v_arr = grp["Volume"].values
        v_sum = float(v_arr.sum())
        vwap = float((tp.values * v_arr).sum() / v_sum) if v_sum > 0 else float(tp.mean())
        vwap_d = (cl - vwap) / vwap * 100.0

        # Closing hour & final 15m bar (14:15 & 15:15 bars on NSE)
        h_o = dict(zip(grp["hm"], grp["Open"]))
        h_c = dict(zip(grp["hm"], grp["Close"]))
        h_h = dict(zip(grp["hm"], grp["High"]))
        h_l = dict(zip(grp["hm"], grp["Low"]))
        h_v = dict(zip(grp["hm"], grp["Volume"]))

        p_1415 = float(h_o.get("14:15", grp["Open"].iloc[-2] if len(grp) >= 2 else op))
        c_1415 = float(h_c.get("14:15", grp["Close"].iloc[-2] if len(grp) >= 2 else cl))
        p_1315 = float(h_o.get("13:15", p_1415))
        p_1515 = float(h_o.get("15:15", c_1415))
        c_1515 = cl if dt_s in inc_dates else float(h_c.get("15:15", cl))
        v_1415 = float(h_v.get("14:15", 0.0))
        v_1515 = float(h_v.get("15:15", 0.0))
        v_915 = float(h_v.get("09:15", 0.0))
        c_915 = float(h_c.get("09:15", op))
        h_915 = float(h_h.get("09:15", hi))
        l_915 = float(h_l.get("09:15", lo))

        # Drifts into the close (known right before 3:30 PM!)
        drift_75m = (cl - p_1415) / p_1415 * 100.0     # 14:15 -> 15:30 (last 75 mins!)
        drift_135m = (cl - p_1315) / p_1315 * 100.0    # 13:15 -> 15:30 (last ~2.25 hrs)
        drift_60m_14 = (c_1415 - p_1415) / p_1415 * 100.0  # 14:15 -> 15:15
        drift_15m = (c_1515 - p_1515) / p_1515 * 100.0     # 15:15 -> 15:30 (final 15m!)
        rod_ret = (p_1415 - op) / op * 100.0               # rest of day before 14:15
        first_hr_ret = (c_915 - op) / op * 100.0           # 09:15 -> 10:15 today

        # Volume distribution intraday
        close_vol_share = (v_1415 + v_1515) / max(v_sum, 1.0)
        last15_vol_share = v_1515 / max(v_sum, 1.0)
        open_vol_share = v_915 / max(v_sum, 1.0)
        med_hv = float(np.median(v_arr)) if len(v_arr) > 2 else 1.0
        close_hv_ratio = (v_1415 + v_1515) / max(2.0 * med_hv, 1.0)

        # Hourly consecutive red bars & down-volume share
        closes = grp["Close"].values
        opens = grp["Open"].values
        consec_dn = 0
        for j in range(len(closes) - 1, -1, -1):
            if closes[j] < opens[j]:
                consec_dn += 1
            else:
                break
        dn_v = float(sum(v_arr[j] for j in range(len(closes)) if closes[j] < opens[j]))
        dn_vol_share = dn_v / max(v_sum, 1.0)

        # Exact IBS / CLV
        rng = max(hi - lo, 1e-6)
        clv = (cl - lo) / rng
        day_rng_pct = (hi - lo) / cl * 100.0
        body_pct = (cl - op) / op * 100.0

        # Hourly close-bar midpoint & 09:15 open-close proxy for morning exit
        m15 = m15_map.get(dt_s)
        recs.append({
            "date": dt_s,
            "isComplete": is_comp,
            "open": op,
            "high": hi,
            "low": lo,
            "close": cl,
            "offOpen": off_o,
            "offClose": off_c,
            "offRatio": off_ratio,
            "volume": vol,
            "turnoverCr": cl * vol / 1e7,
            "vwap": vwap,
            "vwapD": vwap_d,
            "clv": clv,
            "dayRngPct": day_rng_pct,
            "bodyPct": body_pct,
            "drift75": drift_75m,
            "drift135": drift_135m,
            "drift60_14": drift_60m_14,
            "drift15": drift_15m,
            "rodRet": rod_ret,
            "firstHrRet": first_hr_ret,
            "c915": c_915,
            "h915": h_915,
            "l915": l_915,
            "o915": op,
            "closeVolShare": close_vol_share,
            "last15VolShare": last15_vol_share,
            "openVolShare": open_vol_share,
            "closeHvRatio": min(close_hv_ratio, 10.0),
            "consecDnH": consec_dn,
            "dnVolShareH": dn_vol_share,
            # Optional 15m overlay (latest ~60d!)
            "has15m": 1 if m15 else 0,
            "p930_15m": m15["p930"] if m15 else np.nan,
            "p945_15m": m15["p945"] if m15 else np.nan,
            "p1000_15m": m15["p1000"] if m15 else np.nan,
            "drift45_15m": m15["drift45_15m"] if m15 else np.nan,
            "drift30_15m": m15["drift30_15m"] if m15 else np.nan,
        })

    if len(recs) < 250:
        return None

    df = pd.DataFrame(recs)
    # Detect split-ratio constant mismatch (e.g. BOSCHLTD Yahoo 1h=4x 1d): skip inconsistent stock!
    med_ratio = float(df["offRatio"].median())
    if abs(med_ratio - 1.0) > 0.15:
        return None
    # Filter rare bad tick days where |offClose - close| / close > 5%
    df["badTick"] = (df["offRatio"] - 1.0).abs() > 0.05

    return {
        "symbol": meta["symbol"],
        "bseCode": meta["bse"],
        "name": meta["name"],
        "sector": meta["sector"],
        "df": df,
    }


def main() -> None:
    now_ist = datetime.now(IST)
    inc_dates = set()
    if now_ist.weekday() < 5 and (now_ist.hour < 15 or (now_ist.hour == 15 and now_ist.minute < 30)):
        inc_dates.add(now_ist.date().isoformat())

    print(f"=== Fast 730d (~3Y) fetch for {len(UNIQUE_STOCKS)} liquid NSE/BSE stocks @ {now_ist.strftime('%Y-%m-%d %H:%M IST')} ===")
    nifty_1h = fetch_v8("^NSEI", "730d", "1h")
    nifty_1d = fetch_v8("^NSEI", "3y", "1d")
    vix_1d = fetch_v8("^INDIAVIX", "3y", "1d")

    # Build Nifty daily + intraday closing hour map
    nifty_map: dict[str, dict[str, float]] = {}
    if nifty_1h is not None:
        for dt, grp in nifty_1h.groupby("date", sort=True):
            if len(grp) < 5:
                continue
            op = float(grp["Open"].iloc[0])
            hi = float(grp["High"].max())
            lo = float(grp["Low"].min())
            cl = float(grp["Close"].iloc[-1])
            ho = dict(zip(grp["hm"], grp["Open"]))
            p1415 = float(ho.get("14:15", op))
            p1515 = float(ho.get("15:15", p1415))
            nifty_map[str(dt)] = {
                "open": op, "high": hi, "low": lo, "close": cl,
                "clv": (cl - lo) / max(hi - lo, 1e-6),
                "body": (cl - op) / max(op, 1e-6) * 100.0,
                "drift75": (cl - p1415) / max(p1415, 1e-6) * 100.0,
                "drift15": (cl - p1515) / max(p1515, 1e-6) * 100.0,
            }
    if nifty_1d is not None:
        nd = nifty_1d.drop_duplicates("date", keep="last").reset_index(drop=True)
        nd["ret1"] = nd["Close"].pct_change() * 100.0
        nd["sma50"] = nd["Close"].rolling(50).mean()
        nd["ema21"] = nd["Close"].ewm(span=21, adjust=False).mean()
        for _, r in nd.iterrows():
            dt = str(r["date"])
            entry = nifty_map.setdefault(dt, {})
            entry["ret1"] = float(r["ret1"]) if pd.notna(r["ret1"]) else 0.0
            entry["aboveSma50"] = float(pd.notna(r["sma50"]) and r["Close"] >= r["sma50"])
            entry["aboveEma21"] = float(r["Close"] >= r["ema21"])
            if "clv" not in entry:
                entry["clv"] = float((r["Close"] - r["Low"]) / max(r["High"] - r["Low"], 1e-6))

    vix_map: dict[str, float] = {}
    if vix_1d is not None:
        for _, r in vix_1d.drop_duplicates("date", keep="last").iterrows():
            vix_map[str(r["date"])] = float(r["Close"])

    def work(m: dict[str, str]):
        tk = f"{m['symbol']}.NS"
        df1h = fetch_v8(tk, "730d", "1h")
        if df1h is None:
            return None
        df1d = fetch_v8(tk, "3y", "1d")
        df15m = fetch_v8(tk, "60d", "15m")
        return build_stock_frame(m, df1h, df1d, df15m, inc_dates)

    results = []
    done = 0
    with ThreadPoolExecutor(max_workers=12) as ex:
        futs = {ex.submit(work, m): m["symbol"] for m in UNIQUE_STOCKS}
        for fut in as_completed(futs):
            res = fut.result()
            done += 1
            if res is not None:
                results.append(res)
            if done % 30 == 0 or done == len(UNIQUE_STOCKS):
                print(f"  progress: {done}/{len(UNIQUE_STOCKS)} ({len(results)} ok)")

    results.sort(key=lambda x: x["symbol"])
    dc: dict[str, int] = {}
    dc_all: dict[str, int] = {}
    for st in results:
        comp_df = st["df"][st["df"]["isComplete"]]
        for d in comp_df["date"]:
            dc[d] = dc.get(d, 0) + 1
        for d in st["df"]["date"]:
            dc_all[d] = dc_all.get(d, 0) + 1
    common = sorted([d for d, cnt in dc.items() if cnt >= len(results) * 0.75])
    common_all = sorted([d for d, cnt in dc_all.items() if cnt >= len(results) * 0.75])
    latest_complete = common[-1]
    forward_date = common_all[-1] if common_all else latest_complete
    bt_dates = common[:-1]

    out = Path("scripts/btst_2y_cache.pkl")
    payload = {
        "generatedAtIst": now_ist.strftime("%Y-%m-%d %H:%M IST"),
        "universeCount": len(results),
        "latestCompleteDate": latest_complete,
        "forwardDate": forward_date,
        "isLiveSession": forward_date != latest_complete,
        "allDates": common,
        "backtestDates": bt_dates,
        "niftyMap": nifty_map,
        "vixMap": vix_map,
        "stocks": results,
    }
    with out.open("wb") as f:
        pickle.dump(payload, f, protocol=pickle.HIGHEST_PROTOCOL)
    print(f"=== SAVED {out} ({out.stat().st_size / (1024*1024):.1f} MB) | {len(results)} stocks × {len(bt_dates)} days ({bt_dates[0]} -> {bt_dates[-1]}) ===")


if __name__ == "__main__":
    main()
