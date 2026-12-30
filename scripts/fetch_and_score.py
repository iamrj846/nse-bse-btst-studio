#!/usr/bin/env python3
"""
Fetch real NSE & BSE intraday (15m), daily (6mo), benchmark (^NSEI, ^BSESN, ^INDIAVIX),
fundamentals (income, profit, margins, ROE, debt, valuation), upcoming events (calendar),
and news (yfinance + Google News RSS en-IN) into a compact, zero-rate-limit JSON snapshot
for the BTST (Long-Only) Parallel Algorithm Studio & 30-Day Backtester.
"""

from __future__ import annotations

import json
import math
import os
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, date, timezone, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import yfinance as yf

IST = timezone(timedelta(hours=5, minutes=30))

# Curated liquid NSE & BSE large/mid-cap universe across sectors (with verified BSE scrip codes)
UNIVERSE: list[dict[str, str]] = [
    {"symbol": "RELIANCE", "bse": "500325", "name": "Reliance Industries", "sector": "Energy & Retail"},
    {"symbol": "TCS", "bse": "532540", "name": "Tata Consultancy Services", "sector": "IT"},
    {"symbol": "HDFCBANK", "bse": "500180", "name": "HDFC Bank", "sector": "Banking"},
    {"symbol": "ICICIBANK", "bse": "532174", "name": "ICICI Bank", "sector": "Banking"},
    {"symbol": "INFY", "bse": "500209", "name": "Infosys", "sector": "IT"},
    {"symbol": "BHARTIARTL", "bse": "532454", "name": "Bharti Airtel", "sector": "Telecom"},
    {"symbol": "SBIN", "bse": "500112", "name": "State Bank of India", "sector": "Banking"},
    {"symbol": "ITC", "bse": "500875", "name": "ITC Ltd", "sector": "FMCG"},
    {"symbol": "LT", "bse": "500510", "name": "Larsen & Toubro", "sector": "Infra & CapGoods"},
    {"symbol": "KOTAKBANK", "bse": "500247", "name": "Kotak Mahindra Bank", "sector": "Banking"},
    {"symbol": "HINDUNILVR", "bse": "500696", "name": "Hindustan Unilever", "sector": "FMCG"},
    {"symbol": "AXISBANK", "bse": "532215", "name": "Axis Bank", "sector": "Banking"},
    {"symbol": "BAJFINANCE", "bse": "500034", "name": "Bajaj Finance", "sector": "Financials"},
    {"symbol": "HCLTECH", "bse": "532281", "name": "HCL Technologies", "sector": "IT"},
    {"symbol": "SUNPHARMA", "bse": "524715", "name": "Sun Pharma", "sector": "Pharma"},
    {"symbol": "MARUTI", "bse": "532500", "name": "Maruti Suzuki", "sector": "Auto"},
    {"symbol": "NTPC", "bse": "532555", "name": "NTPC Ltd", "sector": "Power"},
    {"symbol": "M&M", "bse": "500520", "name": "Mahindra & Mahindra", "sector": "Auto"},
    {"symbol": "ULTRACEMCO", "bse": "532538", "name": "UltraTech Cement", "sector": "Infra & CapGoods"},
    {"symbol": "POWERGRID", "bse": "532898", "name": "Power Grid Corp", "sector": "Power"},
    {"symbol": "TITAN", "bse": "500114", "name": "Titan Company", "sector": "Consumer"},
    {"symbol": "ADANIPORTS", "bse": "532921", "name": "Adani Ports & SEZ", "sector": "Infra & CapGoods"},
    {"symbol": "ADANIENT", "bse": "512599", "name": "Adani Enterprises", "sector": "Metals & Energy"},
    {"symbol": "TATASTEEL", "bse": "500470", "name": "Tata Steel", "sector": "Metals & Energy"},
    {"symbol": "JSWSTEEL", "bse": "500228", "name": "JSW Steel", "sector": "Metals & Energy"},
    {"symbol": "HINDALCO", "bse": "500440", "name": "Hindalco Industries", "sector": "Metals & Energy"},
    {"symbol": "COALINDIA", "bse": "533278", "name": "Coal India", "sector": "Metals & Energy"},
    {"symbol": "ONGC", "bse": "500312", "name": "ONGC", "sector": "Energy & Retail"},
    {"symbol": "BAJAJ-AUTO", "bse": "532977", "name": "Bajaj Auto", "sector": "Auto"},
    {"symbol": "EICHERMOT", "bse": "505200", "name": "Eicher Motors", "sector": "Auto"},
    {"symbol": "WIPRO", "bse": "507685", "name": "Wipro", "sector": "IT"},
    {"symbol": "TECHM", "bse": "532755", "name": "Tech Mahindra", "sector": "IT"},
    {"symbol": "DRREDDY", "bse": "500124", "name": "Dr. Reddy's Labs", "sector": "Pharma"},
    {"symbol": "CIPLA", "bse": "500087", "name": "Cipla", "sector": "Pharma"},
    {"symbol": "APOLLOHOSP", "bse": "508869", "name": "Apollo Hospitals", "sector": "Pharma"},
    {"symbol": "ASIANPAINT", "bse": "500820", "name": "Asian Paints", "sector": "Consumer"},
    {"symbol": "TRENT", "bse": "500251", "name": "Trent Ltd", "sector": "Consumer"},
    {"symbol": "HAL", "bse": "541154", "name": "Hindustan Aeronautics", "sector": "Defence"},
    {"symbol": "BEL", "bse": "500049", "name": "Bharat Electronics", "sector": "Defence"},
    {"symbol": "INDUSINDBK", "bse": "532187", "name": "IndusInd Bank", "sector": "Banking"},
    {"symbol": "JIOFIN", "bse": "543940", "name": "Jio Financial Services", "sector": "Financials"},
    {"symbol": "TMPV", "bse": "500570", "name": "Tata Motors PV", "sector": "Auto"},
]

POSITIVE_WORDS = {
    "beat": 2.2, "beats": 2.2, "surge": 2.0, "surges": 2.0, "surged": 2.0, "rally": 1.8,
    "rallies": 1.8, "soar": 2.0, "soars": 2.0, "record": 1.8, "strong": 1.4, "upgrade": 2.4,
    "upgrades": 2.4, "upgraded": 2.4, "outperform": 2.0, "overweight": 1.8, "buy": 1.2,
    "order": 1.6, "orders": 1.6, "contract": 1.6, "wins": 1.9, "win": 1.6, "bagged": 2.0,
    "bags": 2.0, "profit": 1.2, "growth": 1.4, "jump": 1.8, "jumps": 1.8, "jumped": 1.8,
    "rise": 1.1, "rises": 1.1, "gain": 1.2, "gains": 1.2, "boost": 1.7, "bullish": 2.0,
    "buyback": 2.2, "dividend": 1.5, "bonus": 1.8, "expansion": 1.5, "launch": 1.2,
    "approval": 1.8, "approved": 1.8, "partnership": 1.4, "acquisition": 1.2, "stake": 1.0,
    "target": 0.9, "raised": 1.8, "raises": 1.8, "positive": 1.4, "breakout": 1.7,
    "fii": 1.1, "institutional": 1.0, "top pick": 2.2, "accumulate": 1.7, "optimistic": 1.5,
}

NEGATIVE_WORDS = {
    "miss": -2.2, "misses": -2.2, "slump": -2.1, "slumps": -2.1, "plunge": -2.3, "plunges": -2.3,
    "fall": -1.3, "falls": -1.3, "drop": -1.4, "drops": -1.4, "dips": -1.0, "dip": -0.9,
    "crash": -2.6, "downgrade": -2.4, "downgrades": -2.4, "downgraded": -2.4, "underperform": -2.0,
    "underweight": -1.8, "sell": -1.4, "loss": -2.0, "losses": -2.0, "weak": -1.6, "penalty": -2.1,
    "fine": -1.9, "probe": -2.2, "investigation": -2.3, "fraud": -3.0, "sebi": -0.9, "tax": -0.8,
    "lawsuit": -2.0, "warning": -1.9, "cut": -1.6, "cuts": -1.6, "slashed": -2.1, "bearish": -2.0,
    "resign": -1.9, "resigns": -1.9, "resignation": -1.9, "delay": -1.5, "pressure": -1.3,
    "tariff": -1.2, "tariffs": -1.2, "decline": -1.5, "declines": -1.5, "slide": -1.6, "slides": -1.6,
    "recall": -1.8, "default": -2.8, "risk": -0.9, "concern": -1.2, "concerns": -1.2, "headwind": -1.4,
    "selloff": -2.2, "sell-off": -2.2, "lower": -0.9, "down": -0.8, "block deal": -0.6,
}

EVENT_KEYWORDS = {
    "earnings": r"\b(q[1-4]|results|earnings|quarter|fy\d\d)\b",
    "dividend": r"\b(dividend|interim dividend|final dividend)\b",
    "order": r"\b(order|contract|deal|tender|awarded|bagged)\b",
    "regulatory": r"\b(sebi|rbi|usfda|fda|probe|penalty|notice|court)\b",
    "corporate_action": r"\b(bonus|split|buyback|merger|demerger|ipo|rights issue)\b",
    "analyst": r"\b(upgrade|downgrade|target price|brokerage|jefferies|nomura|goldman|motilal|clsa|morgan stanley|kotak|icici sec)\b",
}


def safe_float(val: Any, digits: int = 4) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, digits)
    except (TypeError, ValueError):
        return None


def clamp(v: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, v))


def score_text_sentiment(text: str) -> tuple[float, list[str]]:
    lower = text.lower()
    score = 0.0
    tags: list[str] = []
    # Multi-word checks
    for phrase, w in [("top pick", 2.2), ("block deal", -0.6), ("target raised", 2.2), ("target cut", -2.2)]:
        if phrase in lower:
            score += w
    tokens = re.findall(r"[a-zA-Z\-]+", lower)
    for tok in tokens:
        if tok in POSITIVE_WORDS:
            score += POSITIVE_WORDS[tok]
        if tok in NEGATIVE_WORDS:
            score += NEGATIVE_WORDS[tok]
    for tag, pattern in EVENT_KEYWORDS.items():
        if re.search(pattern, lower):
            tags.append(tag)
    # Normalize roughly into -1..+1
    norm = math.tanh(score / 3.5)
    return round(norm, 3), tags


def fetch_google_news_rss(company_name: str, symbol: str, limit: int = 5) -> list[dict[str, Any]]:
    query = urllib.parse.quote(f'"{company_name}" OR "{symbol}" NSE stock')
    url = f"https://news.google.com/rss/search?q={query}&hl=en-IN&gl=IN&ceid=IN:en"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; BTSTBot/1.0)"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw = resp.read()
        root = ET.fromstring(raw)
        items = []
        now_ts = time.time()
        for it in root.findall(".//item")[:limit]:
            title = (it.findtext("title") or "").strip()
            link = (it.findtext("link") or "").strip()
            pub_str = (it.findtext("pubDate") or "").strip()
            source = ""
            src_el = it.find("source")
            if src_el is not None and src_el.text:
                source = src_el.text.strip()
            if " - " in title and not source:
                parts = title.rsplit(" - ", 1)
                title, source = parts[0].strip(), parts[1].strip()
            pub_iso = None
            age_hours = 72.0
            if pub_str:
                try:
                    from email.utils import parsedate_to_datetime
                    dt = parsedate_to_datetime(pub_str)
                    pub_iso = dt.astimezone(IST).strftime("%Y-%m-%d %H:%M")
                    age_hours = max(0.5, (now_ts - dt.timestamp()) / 3600.0)
                except Exception:
                    pass
            sent, tags = score_text_sentiment(title)
            items.append({
                "title": title,
                "source": source or "Google News IN",
                "url": link,
                "publishedAt": pub_iso,
                "ageHours": round(age_hours, 1),
                "sentiment": sent,
                "tags": tags,
                "origin": "rss",
            })
        return items
    except Exception:
        return []


def compute_rsi(series: pd.Series, period: int = 2) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0)
    loss = -delta.clip(upper=0)
    avg_gain = gain.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    rs = avg_gain / avg_loss.replace(0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    return rsi.fillna(50.0)


def compute_atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    high, low, close = df["High"], df["Low"], df["Close"]
    prev_close = close.shift(1)
    tr = pd.concat([
        (high - low),
        (high - prev_close).abs(),
        (low - prev_close).abs(),
    ], axis=1).max(axis=1)
    return tr.ewm(alpha=1.0 / period, adjust=False, min_periods=1).mean()


def normalize_intraday(df: pd.DataFrame) -> pd.DataFrame:
    if df is None or df.empty:
        return pd.DataFrame()
    d = df.copy()
    if d.index.tz is None:
        d.index = d.index.tz_localize("UTC").tz_convert(IST)
    else:
        d.index = d.index.tz_convert(IST)
    d = d[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Open", "High", "Low", "Close"])
    d["Volume"] = d["Volume"].fillna(0)
    d["date"] = d.index.strftime("%Y-%m-%d")
    d["hm"] = d.index.strftime("%H:%M")
    return d


def fetch_with_retry(fn, retries: int = 3, delay: float = 1.2, require_nonempty: bool = False):
    last_err = None
    for i in range(retries):
        try:
            res = fn()
            if require_nonempty and (res is None or (hasattr(res, "empty") and res.empty)):
                raise RuntimeError("empty dataframe")
            return res
        except Exception as e:
            last_err = e
            time.sleep(delay * (i + 1))
    if require_nonempty:
        return pd.DataFrame()
    raise last_err if last_err else RuntimeError("fetch failed")


def build_daily_session_features(
    intra: pd.DataFrame,
    daily_full: pd.DataFrame,
    nifty_day_map: dict[str, dict[str, float]],
    sensex_day_map: dict[str, dict[str, float]],
    vix_day_map: dict[str, dict[str, float]],
    fundamental_score: float,
    news_score: float,
    upcoming_earnings_days: int | None,
    upcoming_exdiv_days: int | None,
    is_live_incomplete_day: dict[str, bool],
) -> list[dict[str, Any]]:
    """
    Build one structured record per completed trading session using intraday 15m bars
    + strictly causal daily history up to Day T (ZERO lookahead bias).
    """
    if intra.empty:
        return []

    # Group intraday bars by trading date
    sessions_raw: dict[str, pd.DataFrame] = {}
    for dt_str, grp in intra.groupby("date", sort=True):
        grp_s = grp.sort_index()
        # Keep regular NSE market hours (09:15 to 15:30 IST)
        reg = grp_s[(grp_s["hm"] >= "09:15") & (grp_s["hm"] <= "15:29")]
        if len(reg) >= 12:  # Ignore corrupted tiny sessions
            sessions_raw[dt_str] = reg

    sorted_dates = sorted(sessions_raw.keys())
    if len(sorted_dates) < 20:
        return []

    # Build a clean daily OHLCV dataframe from full daily history (6mo) merged with intraday-derived latest days
    daily_rows = []
    for dt_str in sorted_dates:
        reg = sessions_raw[dt_str]
        o = float(reg["Open"].iloc[0])
        h = float(reg["High"].max())
        l = float(reg["Low"].min())
        c = float(reg["Close"].iloc[-1])
        v = float(reg["Volume"].sum())
        daily_rows.append({"date": dt_str, "Open": o, "High": h, "Low": l, "Close": c, "Volume": v})
    ddf_intra = pd.DataFrame(daily_rows).set_index("date")

    if daily_full is not None and not daily_full.empty:
        df_d = daily_full.copy()
        if df_d.index.tz is not None:
            df_d.index = df_d.index.tz_convert(IST)
        df_d["date"] = df_d.index.strftime("%Y-%m-%d")
        df_d = df_d.drop_duplicates(subset=["date"], keep="last").set_index("date")[["Open", "High", "Low", "Close", "Volume"]]
        # Use daily_full for earlier dates before intraday window, and intraday-accurate values inside window
        earlier = df_d[~df_d.index.isin(ddf_intra.index)]
        ddf = pd.concat([earlier, ddf_intra]).sort_index()
        # Fill zero-volume day values from daily_full if intraday lacked volume on closing bar
        for dt_str in ddf_intra.index:
            if ddf.loc[dt_str, "Volume"] <= 0 and dt_str in df_d.index and df_d.loc[dt_str, "Volume"] > 0:
                ddf.loc[dt_str, "Volume"] = df_d.loc[dt_str, "Volume"]
    else:
        ddf = ddf_intra

    # Strictly causal indicators computed across sorted dates
    ddf["ema9"] = ddf["Close"].ewm(span=9, adjust=False).mean()
    ddf["ema21"] = ddf["Close"].ewm(span=21, adjust=False).mean()
    ddf["sma50"] = ddf["Close"].rolling(50, min_periods=20).mean()
    ddf["rsi2"] = compute_rsi(ddf["Close"], 2)
    ddf["rsi5"] = compute_rsi(ddf["Close"], 5)
    ddf["rsi14"] = compute_rsi(ddf["Close"], 14)
    ddf["atr14"] = compute_atr(ddf, 14)
    ddf["atr_pct"] = (ddf["atr14"] / ddf["Close"]) * 100.0
    ddf["ret1"] = ddf["Close"].pct_change() * 100.0
    ddf["ret5"] = ddf["Close"].pct_change(5) * 100.0
    ddf["ret10"] = ddf["Close"].pct_change(10) * 100.0
    ddf["ret20"] = ddf["Close"].pct_change(20) * 100.0
    ddf["range"] = ddf["High"] - ddf["Low"]
    ddf["range_min4"] = ddf["range"].rolling(4, min_periods=4).min()
    ddf["range_min7"] = ddf["range"].rolling(7, min_periods=7).min()
    ddf["high10_prev"] = ddf["High"].shift(1).rolling(10, min_periods=5).max()
    ddf["high20_prev"] = ddf["High"].shift(1).rolling(20, min_periods=10).max()
    ddf["vol_med20_prev"] = ddf["Volume"].shift(1).rolling(20, min_periods=10).median()
    ddf["turnover"] = ddf["Close"] * ddf["Volume"]
    ddf["turnover_avg20_prev"] = ddf["turnover"].shift(1).rolling(20, min_periods=10).mean()

    # Bollinger Band Width (20, 2)
    bb_mid = ddf["Close"].rolling(20, min_periods=10).mean()
    bb_std = ddf["Close"].rolling(20, min_periods=10).std()
    ddf["bb_width"] = ((4.0 * bb_std) / bb_mid.replace(0, np.nan)) * 100.0
    ddf["bb_pct_rank"] = ddf["bb_width"].rolling(60, min_periods=15).apply(
        lambda x: float((x <= x.iloc[-1]).mean() * 100.0), raw=False
    )

    # OBV & 5-day OBV slope
    obv_dir = np.sign(ddf["Close"].diff().fillna(0))
    ddf["obv"] = (obv_dir * ddf["Volume"]).cumsum()
    ddf["obv_chg5"] = (ddf["obv"] - ddf["obv"].shift(5)) / (ddf["vol_med20_prev"] * 5.0 + 1e-9)

    # Historical overnight gap (Open[t] - Close[t-1]) / Close[t-1] — CAUSAL when rolled up to T!
    ddf["overnight_gap_in"] = ((ddf["Open"] - ddf["Close"].shift(1)) / ddf["Close"].shift(1)) * 100.0
    ddf["gap_drift_15d"] = ddf["overnight_gap_in"].rolling(15, min_periods=8).mean()
    ddf["gap_pos_rate_15d"] = ddf["overnight_gap_in"].rolling(15, min_periods=8).apply(
        lambda x: float((x > 0).mean() * 100.0), raw=False
    )

    # Precompute 20-day rolling bucket average for last-30m volume share
    last30_shares: list[float] = []
    session_records: list[dict[str, Any]] = []

    for i, dt_str in enumerate(sorted_dates):
        reg = sessions_raw[dt_str]
        # Skip partial/incomplete live session at end (we handle live/today's incomplete separately)
        last_hm = reg["hm"].iloc[-1]
        is_complete = last_hm >= "15:00" and not is_live_incomplete_day.get(dt_str, False)

        row = ddf.loc[dt_str]
        o = float(row["Open"])
        h = float(row["High"])
        l = float(row["Low"])
        c = float(row["Close"])
        v = float(row["Volume"])
        rng = max(h - l, 1e-6)

        # Exact Intraday VWAP across 15m bars
        typ = (reg["High"] + reg["Low"] + reg["Close"]) / 3.0
        vol_sum = float(reg["Volume"].sum())
        if vol_sum > 0:
            vwap = float((typ * reg["Volume"]).sum() / vol_sum)
        else:
            vwap = float(typ.mean())
        vwap_dist_pct = ((c - vwap) / vwap) * 100.0

        # Close Location Value (0 = closed at day low, 1 = closed at day high)
        clv = (c - l) / rng
        lower_wick_ratio = (min(o, c) - l) / rng
        upper_wick_ratio = (h - max(o, c)) / rng
        body_ratio = abs(c - o) / rng

        # Closing 30m window (15:00–15:29) and final 15m bar (15:15–15:29)
        last_30 = reg[reg["hm"] >= "15:00"]
        last_15 = reg.iloc[-1:]
        v_last30 = float(last_30["Volume"].sum()) if not last_30.empty else 0.0
        v_last15 = float(last_15["Volume"].sum())
        last30_share = (v_last30 / vol_sum) if vol_sum > 0 else 0.08
        prev_shares = last30_shares[-20:]
        avg_last30_share = float(np.mean(prev_shares)) if len(prev_shares) >= 5 else 0.14
        last30_vol_surge = last30_share / max(avg_last30_share, 0.04)
        if is_complete:
            last30_shares.append(last30_share)

        # Late session price drift (14:45 -> 15:30 close)
        pre_close_bars = reg[reg["hm"] <= "14:45"]
        p_1445 = float(pre_close_bars["Close"].iloc[-1]) if not pre_close_bars.empty else o
        late_drift_pct = ((c - p_1445) / p_1445) * 100.0

        # Intraday up-volume vs down-volume balance + block print spike
        bar_chg = reg["Close"] - reg["Open"]
        up_vol = float(reg.loc[bar_chg >= 0, "Volume"].sum())
        dn_vol = float(reg.loc[bar_chg < 0, "Volume"].sum())
        up_dn_vol_ratio = (up_vol + 1.0) / (dn_vol + 1.0)
        med_bar_vol = float(reg["Volume"].median()) if len(reg) > 3 else 1.0
        block_spike = float(reg["Volume"].max() / max(med_bar_vol, 1.0)) if med_bar_vol > 0 else 1.0
        closing_bar_vol_ratio = float(v_last15 / max(med_bar_vol, 1.0)) if med_bar_vol > 0 else 1.0

        # Daily relative volume
        vol_med20 = float(row["vol_med20_prev"]) if pd.notna(row["vol_med20_prev"]) and row["vol_med20_prev"] > 0 else v
        rvol = v / max(vol_med20, 1.0)
        rvol = min(rvol, 8.0)

        turnover_cr = (c * v) / 1e7
        turnover_avg_cr = (float(row["turnover_avg20_prev"]) / 1e7) if pd.notna(row["turnover_avg20_prev"]) else turnover_cr

        # 5-day up/down day volume balance (proxy for delivery accumulation)
        idx_pos = ddf.index.get_loc(dt_str)
        if isinstance(idx_pos, slice):
            idx_pos = idx_pos.stop - 1
        win5 = ddf.iloc[max(0, idx_pos - 4): idx_pos + 1]
        up5 = float(win5.loc[win5["Close"] >= win5["Open"], "Volume"].sum())
        dn5 = float(win5.loc[win5["Close"] < win5["Open"], "Volume"].sum())
        accum5_ratio = (up5 + 1.0) / (dn5 + 1.0)

        # Benchmarks
        nifty_info = nifty_day_map.get(dt_str, {})
        sensex_info = sensex_day_map.get(dt_str, {})
        vix_info = vix_day_map.get(dt_str, {})
        ret1 = float(row["ret1"]) if pd.notna(row["ret1"]) else 0.0
        nifty_ret1 = nifty_info.get("ret1", 0.0)
        sensex_ret1 = sensex_info.get("ret1", 0.0)
        rs_vs_nifty = ret1 - nifty_ret1
        rs_vs_sensex = ret1 - sensex_ret1

        # Indicator values
        ema9 = float(row["ema9"])
        ema21 = float(row["ema21"])
        sma50 = float(row["sma50"]) if pd.notna(row["sma50"]) else ema21
        rsi2 = float(row["rsi2"])
        rsi5 = float(row["rsi5"])
        rsi14 = float(row["rsi14"])
        atr14 = float(row["atr14"])
        atr_pct = float(row["atr_pct"]) if pd.notna(row["atr_pct"]) else 1.8
        bb_pct_rank = float(row["bb_pct_rank"]) if pd.notna(row["bb_pct_rank"]) else 50.0
        obv_chg5 = float(row["obv_chg5"]) if pd.notna(row["obv_chg5"]) else 0.0
        gap_drift_15d = float(row["gap_drift_15d"]) if pd.notna(row["gap_drift_15d"]) else 0.0
        gap_pos_rate = float(row["gap_pos_rate_15d"]) if pd.notna(row["gap_pos_rate_15d"]) else 50.0
        ret5 = float(row["ret5"]) if pd.notna(row["ret5"]) else 0.0
        ret20 = float(row["ret20"]) if pd.notna(row["ret20"]) else 0.0

        is_nr4 = bool(pd.notna(row["range_min4"]) and abs(float(row["range"]) - float(row["range_min4"])) < 1e-6)
        is_nr7 = bool(pd.notna(row["range_min7"]) and abs(float(row["range"]) - float(row["range_min7"])) < 1e-6)
        brk_10d = bool(pd.notna(row["high10_prev"]) and c > float(row["high10_prev"]))
        brk_20d = bool(pd.notna(row["high20_prev"]) and c > float(row["high20_prev"]))
        prev_day_nr = False
        if idx_pos > 0:
            prev_r = ddf.iloc[idx_pos - 1]
            prev_day_nr = bool(pd.notna(prev_r["range_min4"]) and abs(float(prev_r["range"]) - float(prev_r["range_min4"])) < 1e-6)

        # ---------------- 8 PARALLEL INSTITUTIONAL ALGORITHMS (0..100) ----------------

        # A1: Closing-Auction Institutional Footprint (MOC Proxy)
        a1 = 0.0
        a1 += clamp(clv * 100.0) * 0.36
        a1 += clamp(50.0 + (last30_vol_surge - 1.0) * 35.0) * 0.24
        a1 += clamp(50.0 + late_drift_pct * 38.0) * 0.22
        # Reward sitting cleanly above VWAP (0%..+2%), penalize chasing >+3.5% or weak below VWAP
        if 0.0 <= vwap_dist_pct <= 2.2:
            vwap_pts = 82.0 + (1.0 - abs(vwap_dist_pct - 0.8) / 1.4) * 18.0
        elif vwap_dist_pct > 2.2:
            vwap_pts = max(35.0, 82.0 - (vwap_dist_pct - 2.2) * 18.0)
        else:
            vwap_pts = clamp(55.0 + vwap_dist_pct * 22.0)
        a1 += vwap_pts * 0.18
        if upper_wick_ratio > 0.45:
            a1 -= 12.0  # Closing rejection penalty
        a1 = round(clamp(a1), 1)

        # A2: Volume Anomaly & Smart-Money Accumulation
        a2 = 0.0
        rvol_pts = clamp((rvol - 0.6) / 1.8 * 85.0 + 15.0)
        updn_pts = clamp(25.0 + math.log(max(up_dn_vol_ratio, 0.2)) * 34.0 + 25.0)
        accum_pts = clamp(25.0 + math.log(max(accum5_ratio, 0.2)) * 32.0 + 25.0)
        obv_pts = clamp(50.0 + obv_chg5 * 35.0)
        block_pts = clamp((closing_bar_vol_ratio - 0.8) * 30.0 + 30.0)
        a2 = rvol_pts * 0.30 + updn_pts * 0.24 + accum_pts * 0.18 + obv_pts * 0.14 + block_pts * 0.14
        # Bonus if high volume actually pushed close near top (institutional accumulation, not distribution!)
        if rvol >= 1.3 and clv >= 0.72:
            a2 += 8.0
        elif rvol >= 1.5 and clv <= 0.30:
            a2 -= 16.0  # Heavy volume dump = distribution!
        a2 = round(clamp(a2), 1)

        # A3: Overnight Gap-Drift & Relative Strength vs Nifty 50 / Sensex
        rs_avg = (rs_vs_nifty + rs_vs_sensex) * 0.5
        rs_pts = clamp(50.0 + rs_avg * 18.0)
        gap_pts = clamp(50.0 + gap_drift_15d * 95.0) * 0.65 + gap_pos_rate * 0.35
        trend_pts = 20.0
        if c > ema9:
            trend_pts += 25.0
        if ema9 > ema21:
            trend_pts += 25.0
        if c > sma50:
            trend_pts += 20.0
        if ret5 > 0:
            trend_pts += 10.0
        a3 = round(clamp(rs_pts * 0.38 + gap_pts * 0.30 + trend_pts * 0.32), 1)

        # A4: Volatility Compression & Breakout Timing (NR4/NR7 & Squeeze)
        a4 = 38.0
        if brk_20d and clv >= 0.68:
            a4 += 32.0
        elif brk_10d and clv >= 0.62:
            a4 += 22.0
        if is_nr7:
            a4 += 20.0
        elif is_nr4:
            a4 += 14.0
        if prev_day_nr and c > o and clv >= 0.65:
            a4 += 18.0  # Expanding out of yesterday's narrow range!
        if bb_pct_rank <= 25.0:
            a4 += 12.0  # Coiled volatility squeeze
        elif bb_pct_rank >= 90.0:
            a4 -= 10.0  # Over-expanded, prone to chop
        if upper_wick_ratio > 0.42:
            a4 -= 12.0
        if body_ratio >= 0.55 and c > o:
            a4 += 8.0
        a4 = round(clamp(a4), 1)

        # A5: Quant Mean-Reversion Snapback (Connors RSI-2 + Hammer Absorption)
        a5 = 35.0
        in_macro_uptrend = c >= sma50 * 0.96
        if rsi2 <= 10.0 and in_macro_uptrend:
            a5 = 92.0
        elif rsi2 <= 22.0 and in_macro_uptrend:
            a5 = 78.0
        elif rsi2 <= 35.0 and in_macro_uptrend:
            a5 = 62.0
        elif rsi2 >= 92.0:
            a5 = 22.0  # Overbought short-term exhaustion risk for BTST!
        elif rsi2 >= 80.0:
            a5 = 38.0
        else:
            a5 = 52.0 - (rsi2 - 50.0) * 0.35
        # Absorption lower wick bonus on pullbacks
        if rsi2 <= 35.0 and lower_wick_ratio >= 0.35:
            a5 += 12.0
        if ret1 < -0.5 and clv >= 0.45 and in_macro_uptrend:
            a5 += 8.0  # Intraday shakeout absorbed into close
        if not in_macro_uptrend and rsi2 <= 15.0:
            a5 -= 22.0  # Avoid catching falling knives below 50DMA
        a5 = round(clamp(a5), 1)

        # A6: Fundamental Quality & Earnings Profile (static snapshot from latest filings)
        a6 = round(clamp(fundamental_score), 1)

        # A7: News & Catalyst Sentiment (note: applied strongly on latest sessions; neutral baseline for older backtest days to prevent future news leakage!)
        is_recent_for_news = (len(sorted_dates) - 1 - i) <= 2
        if is_recent_for_news:
            a7 = round(clamp(news_score), 1)
        else:
            a7 = 55.0  # Strictly neutral for historical backtest dates so zero future-news leakage!

        # A8: Market Regime & India VIX Filter (causal Nifty/Sensex/VIX on Day T)
        nifty_above_ema20 = nifty_info.get("aboveEma20", True)
        nifty_clv = nifty_info.get("clv", 0.5)
        vix_val = vix_info.get("close", 14.0)
        a8 = 50.0
        if nifty_above_ema20:
            a8 += 18.0
        else:
            a8 -= 15.0
        a8 += (nifty_clv - 0.5) * 28.0
        a8 += clamp(nifty_ret1 * 12.0, -18.0, 18.0)
        if vix_val < 13.5:
            a8 += 12.0
        elif vix_val < 17.5:
            a8 += 4.0
        elif vix_val < 22.0:
            a8 -= 12.0
        else:
            a8 -= 24.0
        a8 = round(clamp(a8), 1)

        # Build next-day outcome bars ONLY for backtesting Day T -> Day T+1
        next_day_info = None
        if i + 1 < len(sorted_dates):
            next_dt = sorted_dates[i + 1]
            nreg = sessions_raw[next_dt]
            # Exact 9:30 AM IST price = Close of the 09:15-09:29 bar (timestamp 09:15 -> completes at 09:30)
            bar_915 = nreg[nreg["hm"] == "09:15"]
            if not bar_915.empty:
                exit_930 = float(bar_915["Close"].iloc[0])
                open_915 = float(bar_915["Open"].iloc[0])
            else:
                exit_930 = float(nreg["Close"].iloc[0])
                open_915 = float(nreg["Open"].iloc[0])

            # Compact 15m OHLC path of Day T+1 so client-side JS can simulate ANY Target/SL/Hybrid exit instantly!
            # Stored as [hm, open, high, low, close]
            bars_t1 = [
                [
                    ts_hm,
                    round(float(bo), 2),
                    round(float(bh), 2),
                    round(float(bl), 2),
                    round(float(bc), 2),
                ]
                for ts_hm, bo, bh, bl, bc in zip(nreg["hm"], nreg["Open"], nreg["High"], nreg["Low"], nreg["Close"])
            ]
            next_day_info = {
                "date": next_dt,
                "open": round(open_915, 2),
                "exit930": round(exit_930, 2),
                "high": round(float(nreg["High"].max()), 2),
                "low": round(float(nreg["Low"].min()), 2),
                "close": round(float(nreg["Close"].iloc[-1]), 2),
                "bars": bars_t1,
            }

        # Reason tags (plain-English institutional cues)
        tags: list[str] = []
        if clv >= 0.78 and late_drift_pct > 0.15:
            tags.append("Strong Close Bid")
        if last30_vol_surge >= 1.35:
            tags.append("3PM Vol Surge")
        if rvol >= 1.45 and clv >= 0.60:
            tags.append(f"RVOL {rvol:.1f}x")
        if brk_20d:
            tags.append("20D Breakout")
        elif brk_10d:
            tags.append("10D Breakout")
        if is_nr7:
            tags.append("NR7 Coil")
        elif is_nr4:
            tags.append("NR4 Coil")
        if prev_day_nr and c > o:
            tags.append("NR Expansion")
        if rsi2 <= 20 and in_macro_uptrend:
            tags.append("RSI-2 Oversold")
        if rs_vs_nifty >= 1.0:
            tags.append("Alpha vs Nifty")
        if vwap_dist_pct >= 0.1 and vwap_dist_pct <= 2.0:
            tags.append("Above VWAP")
        if gap_drift_15d >= 0.12:
            tags.append("+Gap Drift")
        if is_recent_for_news and upcoming_earnings_days is not None and 0 <= upcoming_earnings_days <= 4:
            tags.append(f"Earnings {upcoming_earnings_days}d!")
        if is_recent_for_news and upcoming_exdiv_days is not None and 0 <= upcoming_exdiv_days <= 4:
            tags.append(f"Ex-Div {upcoming_exdiv_days}d")

        # Keep recent 15m intraday close profile for the latest session chart
        mini_bars = None
        if i >= len(sorted_dates) - 2:
            mini_bars = [
                [ts_hm, round(float(bc), 2), int(bv)]
                for ts_hm, bc, bv in zip(reg["hm"], reg["Close"], reg["Volume"])
            ]

        session_records.append({
            "date": dt_str,
            "isComplete": is_complete,
            "open": round(o, 2),
            "high": round(h, 2),
            "low": round(l, 2),
            "close": round(c, 2),
            "volume": int(v),
            "turnoverCr": round(turnover_cr, 1),
            "turnoverAvgCr": round(turnover_avg_cr, 1),
            "ret1": round(ret1, 2),
            "ret5": round(ret5, 2),
            "ret20": round(ret20, 2),
            "vwap": round(vwap, 2),
            "vwapDistPct": round(vwap_dist_pct, 2),
            "clv": round(clv, 3),
            "rvol": round(rvol, 2),
            "last30Share": round(last30_share * 100.0, 1),
            "last30VolSurge": round(last30_vol_surge, 2),
            "lateDriftPct": round(late_drift_pct, 2),
            "upDnVolRatio": round(min(up_dn_vol_ratio, 9.9), 2),
            "accum5Ratio": round(min(accum5_ratio, 9.9), 2),
            "closingBarVolRatio": round(min(closing_bar_vol_ratio, 9.9), 2),
            "blockSpike": round(min(block_spike, 12.0), 2),
            "rsVsNifty": round(rs_vs_nifty, 2),
            "rsVsSensex": round(rs_vs_sensex, 2),
            "gapDrift15d": round(gap_drift_15d, 3),
            "gapPosRate": round(gap_pos_rate, 1),
            "rsi2": round(rsi2, 1),
            "rsi14": round(rsi14, 1),
            "atr14": round(atr14, 2),
            "atrPct": round(atr_pct, 2),
            "bbPctRank": round(bb_pct_rank, 1),
            "ema9": round(ema9, 2),
            "ema21": round(ema21, 2),
            "sma50": round(sma50, 2),
            "isNR4": is_nr4,
            "isNR7": is_nr7,
            "brk10d": brk_10d,
            "brk20d": brk_20d,
            "scores": {
                "a1_closeFlow": a1,
                "a2_volume": a2,
                "a3_momentumRS": a3,
                "a4_volatility": a4,
                "a5_meanRev": a5,
                "a6_fundamental": a6,
                "a7_newsEvent": a7,
                "a8_regime": a8,
            },
            "tags": tags[:6],
            "nextDay": next_day_info,
            "miniBars": mini_bars,
        })

    return session_records


def compute_fundamental_profile(info: dict[str, Any], q_inc: pd.DataFrame | None, sector: str) -> tuple[float, dict[str, Any]]:
    is_financial = sector in {"Banking", "Financials"}
    rev_growth = safe_float(info.get("revenueGrowth"), 4)
    earn_growth = safe_float(info.get("earningsGrowth"), 4)
    profit_margin = safe_float(info.get("profitMargins"), 4)
    op_margin = safe_float(info.get("operatingMargins"), 4)
    roe = safe_float(info.get("returnOnEquity"), 4)
    de = safe_float(info.get("debtToEquity"), 2)
    pe = safe_float(info.get("trailingPE"), 2)
    fpe = safe_float(info.get("forwardPE"), 2)
    pb = safe_float(info.get("priceToBook"), 2)
    mkt_cap = safe_float(info.get("marketCap"), 0)
    div_yield = safe_float(info.get("dividendYield"), 4)

    # Extract quarterly revenue & net income series (last 4 quarters)
    quarters = []
    if q_inc is not None and not q_inc.empty:
        rev_key = next((k for k in ["Total Revenue", "Operating Revenue"] if k in q_inc.index), None)
        pat_key = next((k for k in ["Net Income", "Net Income Common Stockholders"] if k in q_inc.index), None)
        cols = sorted(q_inc.columns, reverse=False)[-4:]
        for col in cols:
            q_label = col.strftime("%b '%y") if hasattr(col, "strftime") else str(col)[:7]
            rev_val = safe_float(q_inc.loc[rev_key, col], 0) if rev_key else None
            pat_val = safe_float(q_inc.loc[pat_key, col], 0) if pat_key else None
            quarters.append({
                "quarter": q_label,
                "revenueCr": round(rev_val / 1e7, 1) if rev_val is not None else None,
                "profitCr": round(pat_val / 1e7, 1) if pat_val is not None else None,
            })

    # Derive QoQ/latest margin fallback if info missed it
    if rev_growth is None and len(quarters) >= 2:
        r0, r1 = quarters[-2].get("revenueCr"), quarters[-1].get("revenueCr")
        if r0 and r1 and r0 > 0:
            rev_growth = round((r1 - r0) / abs(r0), 4)
    if earn_growth is None and len(quarters) >= 2:
        p0, p1 = quarters[-2].get("profitCr"), quarters[-1].get("profitCr")
        if p0 and p1 and p0 > 0:
            earn_growth = round((p1 - p0) / abs(p0), 4)

    # Score fundamentals 0..100
    score = 52.0
    if rev_growth is not None:
        score += clamp(rev_growth * 100.0 * 0.9, -18.0, 18.0)
    if earn_growth is not None:
        score += clamp(earn_growth * 100.0 * 0.55, -20.0, 18.0)
    if profit_margin is not None:
        score += clamp((profit_margin * 100.0 - 8.0) * 0.85, -14.0, 14.0)
    if roe is not None:
        score += clamp((roe * 100.0 - 12.0) * 0.65, -12.0, 14.0)
    if not is_financial and de is not None:
        if de < 40:
            score += 6.0
        elif de > 150:
            score -= 10.0
    if pe is not None:
        if 8 <= pe <= 35:
            score += 5.0
        elif pe > 75:
            score -= 6.0
        elif pe < 0:
            score -= 15.0

    profile = {
        "marketCapCr": round(mkt_cap / 1e7, 0) if mkt_cap else None,
        "pe": pe,
        "forwardPe": fpe,
        "pb": pb,
        "roePct": round(roe * 100.0, 1) if roe is not None else None,
        "debtToEquity": round(de / 100.0, 2) if (de is not None and de > 5) else de,
        "revenueGrowthPct": round(rev_growth * 100.0, 1) if rev_growth is not None else None,
        "earningsGrowthPct": round(earn_growth * 100.0, 1) if earn_growth is not None else None,
        "profitMarginPct": round(profit_margin * 100.0, 1) if profit_margin is not None else None,
        "operatingMarginPct": round(op_margin * 100.0, 1) if op_margin is not None else None,
        "dividendYieldPct": round(div_yield * 100.0, 2) if div_yield is not None else None,
        "quarters": quarters,
        "score": round(clamp(score), 1),
    }
    return profile["score"], profile


def build_benchmark_map(sym: str) -> tuple[dict[str, dict[str, float]], dict[str, Any]]:
    t = yf.Ticker(sym)
    hd = fetch_with_retry(lambda: t.history(period="6mo", interval="1d"))
    if hd is None or hd.empty:
        return {}, {}
    df = hd.copy()
    if df.index.tz is not None:
        df.index = df.index.tz_convert(IST)
    df["date"] = df.index.strftime("%Y-%m-%d")
    df = df.drop_duplicates(subset=["date"], keep="last").set_index("date")[["Open", "High", "Low", "Close", "Volume"]]
    df["ema20"] = df["Close"].ewm(span=20, adjust=False).mean()
    df["ema50"] = df["Close"].ewm(span=50, adjust=False).mean()
    df["ret1"] = df["Close"].pct_change() * 100.0
    df["ret5"] = df["Close"].pct_change(5) * 100.0
    df["ret20"] = df["Close"].pct_change(20) * 100.0
    out: dict[str, dict[str, float]] = {}
    for dt_str, r in df.iterrows():
        rng = max(float(r["High"] - r["Low"]), 1e-6)
        out[str(dt_str)] = {
            "open": round(float(r["Open"]), 2),
            "high": round(float(r["High"]), 2),
            "low": round(float(r["Low"]), 2),
            "close": round(float(r["Close"]), 2),
            "ema20": round(float(r["ema20"]), 2),
            "ema50": round(float(r["ema50"]), 2),
            "ret1": round(float(r["ret1"]), 2) if pd.notna(r["ret1"]) else 0.0,
            "ret5": round(float(r["ret5"]), 2) if pd.notna(r["ret5"]) else 0.0,
            "ret20": round(float(r["ret20"]), 2) if pd.notna(r["ret20"]) else 0.0,
            "clv": round(float((r["Close"] - r["Low"]) / rng), 3),
            "aboveEma20": bool(r["Close"] >= r["ema20"]),
        }
    last_dt = sorted(out.keys())[-1]
    summary = {
        "symbol": sym,
        "lastDate": last_dt,
        **out[last_dt],
        "series": [{"date": d, "close": out[d]["close"], "ret1": out[d]["ret1"]} for d in sorted(out.keys())[-45:]],
    }
    return out, summary


def process_stock(
    meta: dict[str, str],
    nifty_day_map: dict[str, dict[str, float]],
    sensex_day_map: dict[str, dict[str, float]],
    vix_day_map: dict[str, dict[str, float]],
    today_ist: date,
    incomplete_dates: dict[str, bool],
) -> dict[str, Any] | None:
    sym = meta["symbol"]
    nse_sym = f"{sym}.NS"
    bse_sym = f"{sym}.BO"
    try:
        t = yf.Ticker(nse_sym)
        h15 = fetch_with_retry(lambda: t.history(period="60d", interval="15m"), retries=3, delay=1.2, require_nonempty=True)
        intra = normalize_intraday(h15)
        exchange_used = "NSE"
        if len(intra) < 250:
            # Fallback to BSE listing if NSE intraday hiccuped
            tb = yf.Ticker(bse_sym)
            h15b = fetch_with_retry(lambda: tb.history(period="60d", interval="15m"), retries=2, delay=1.2, require_nonempty=True)
            intra_b = normalize_intraday(h15b)
            if len(intra_b) > len(intra):
                intra = intra_b
                exchange_used = "BSE"

        if len(intra) < 250:
            print(f"[SKIP] {sym}: insufficient 15m data ({len(intra)} rows)")
            return None

        hd = fetch_with_retry(lambda: t.history(period="6mo", interval="1d"), retries=2, delay=1.0, require_nonempty=True)

        # Fundamentals & quarterly income stmt
        info = {}
        try:
            info = t.info or {}
        except Exception:
            info = {}
        q_inc = None
        try:
            q_inc = t.quarterly_income_stmt
        except Exception:
            q_inc = None
        fund_score, fundamentals = compute_fundamental_profile(info, q_inc, meta["sector"])

        # Upcoming Events (calendar)
        earnings_date_str = None
        earnings_days = None
        exdiv_date_str = None
        exdiv_days = None
        rev_est_cr = None
        eps_est = None
        try:
            cal = t.calendar or {}
            if isinstance(cal, dict):
                ed = cal.get("Earnings Date")
                if ed:
                    d0 = ed[0] if isinstance(ed, (list, tuple)) else ed
                    if hasattr(d0, "isoformat"):
                        earnings_date_str = d0.isoformat()
                        earnings_days = (d0 - today_ist).days
                xd = cal.get("Ex-Dividend Date")
                if xd and hasattr(xd, "isoformat"):
                    exdiv_date_str = xd.isoformat()
                    exdiv_days = (xd - today_ist).days
                if cal.get("Revenue Average"):
                    rev_est_cr = round(float(cal["Revenue Average"]) / 1e7, 0)
                if cal.get("Earnings Average"):
                    eps_est = round(float(cal["Earnings Average"]), 2)
        except Exception:
            pass

        # News from yfinance + Google News RSS (en-IN)
        news_items: list[dict[str, Any]] = []
        seen_titles: set[str] = set()
        now_ts = time.time()
        try:
            for item in (t.news or [])[:6]:
                content = item.get("content") or {}
                title = (content.get("title") or item.get("title") or "").strip()
                if not title or title.lower() in seen_titles:
                    continue
                seen_titles.add(title.lower())
                summary = (content.get("summary") or "").strip()
                pub_str = content.get("pubDate") or ""
                pub_iso = None
                age_hours = 72.0
                if pub_str:
                    try:
                        dt = datetime.fromisoformat(pub_str.replace("Z", "+00:00"))
                        pub_iso = dt.astimezone(IST).strftime("%Y-%m-%d %H:%M")
                        age_hours = max(0.5, (now_ts - dt.timestamp()) / 3600.0)
                    except Exception:
                        pass
                url_obj = content.get("clickThroughUrl") or content.get("canonicalUrl") or {}
                link = url_obj.get("url") if isinstance(url_obj, dict) else ""
                provider = (content.get("provider") or {}).get("displayName", "Yahoo Finance")
                sent, tags = score_text_sentiment(f"{title}. {summary[:220]}")
                news_items.append({
                    "title": title,
                    "source": provider,
                    "url": link or "",
                    "publishedAt": pub_iso,
                    "ageHours": round(age_hours, 1),
                    "sentiment": sent,
                    "tags": tags,
                    "origin": "yf",
                })
        except Exception:
            pass

        rss_items = fetch_google_news_rss(meta["name"], sym, limit=4)
        for ri in rss_items:
            key = re.sub(r"\W+", "", ri["title"].lower())[:40]
            if not any(re.sub(r"\W+", "", x["title"].lower())[:40] == key for x in news_items):
                news_items.append(ri)

        # Keep top 8 freshest news items
        news_items.sort(key=lambda x: x.get("ageHours", 999))
        news_items = news_items[:8]

        # Recency-weighted news & event score
        weighted_num = 0.0
        weighted_den = 0.0
        for ni in news_items:
            age = ni.get("ageHours", 72.0)
            w = math.exp(-age / 96.0)  # Half-life ~ 2.7 days
            weighted_num += ni["sentiment"] * w
            weighted_den += w
        raw_sent = (weighted_num / weighted_den) if weighted_den > 0 else 0.0
        news_score = 52.0 + raw_sent * 42.0
        # Event-risk caution for imminent earnings (0..3 days) or ex-dividend
        event_risk_flag = None
        if earnings_days is not None and 0 <= earnings_days <= 3:
            news_score -= 10.0
            event_risk_flag = f"Earnings in {earnings_days}d ({earnings_date_str})"
        elif exdiv_days is not None and 0 <= exdiv_days <= 3:
            news_score -= 6.0
            event_risk_flag = f"Ex-Dividend in {exdiv_days}d ({exdiv_date_str})"
        news_score = round(clamp(news_score), 1)

        # Optional BSE latest price cross-check
        bse_last = None
        try:
            tb = yf.Ticker(bse_sym)
            hb = tb.history(period="5d", interval="1d")
            if hb is not None and not hb.empty:
                bse_last = round(float(hb["Close"].iloc[-1]), 2)
        except Exception:
            pass

        sessions = build_daily_session_features(
            intra=intra,
            daily_full=hd,
            nifty_day_map=nifty_day_map,
            sensex_day_map=sensex_day_map,
            vix_day_map=vix_day_map,
            fundamental_score=fund_score,
            news_score=news_score,
            upcoming_earnings_days=earnings_days,
            upcoming_exdiv_days=exdiv_days,
            is_live_incomplete_day=incomplete_dates,
        )
        if not sessions:
            print(f"[SKIP] {sym}: no valid sessions")
            return None

        # Trim to last 40 completed/active sessions (gives full 30 trading days + buffer)
        sessions = sessions[-40:]
        completed = [s for s in sessions if s["isComplete"]]
        if len(completed) < 20:
            print(f"[SKIP] {sym}: too few completed sessions ({len(completed)})")
            return None

        latest_complete = completed[-1]
        latest_any = sessions[-1]

        print(
            f"[OK] {sym:<11} | {len(completed)} full days | Last full: {latest_complete['date']} ₹{latest_complete['close']} | "
            f"RVOL={latest_complete['rvol']} | A1={latest_complete['scores']['a1_closeFlow']} | News={news_score}"
        )

        return {
            "symbol": sym,
            "nseTicker": nse_sym,
            "bseCode": meta["bse"],
            "bseTicker": bse_sym,
            "bseLast": bse_last,
            "name": meta["name"],
            "sector": meta["sector"],
            "exchangeSource": exchange_used,
            "fundamentals": fundamentals,
            "events": {
                "earningsDate": earnings_date_str,
                "earningsDaysAway": earnings_days,
                "exDividendDate": exdiv_date_str,
                "exDividendDaysAway": exdiv_days,
                "revenueEstCr": rev_est_cr,
                "epsEst": eps_est,
                "riskFlag": event_risk_flag,
            },
            "news": {
                "score": news_score,
                "avgSentiment": round(raw_sent, 3),
                "items": news_items,
            },
            "latestCompleteDate": latest_complete["date"],
            "latestActiveDate": latest_any["date"],
            "isLatestSessionIncomplete": not latest_any["isComplete"],
            "sessions": sessions,
        }
    except Exception as e:
        print(f"[ERR] {sym}: {e}")
        return None


def main() -> None:
    out_path = Path(os.environ.get("OUTPUT_JSON", "public/data/market-data.json"))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    now_ist = datetime.now(IST)
    today_ist = now_ist.date()

    # Check if market is currently open / today's candle is incomplete
    incomplete_dates: dict[str, bool] = {}
    if now_ist.weekday() < 5 and (now_ist.hour < 15 or (now_ist.hour == 15 and now_ist.minute < 30)):
        incomplete_dates[today_ist.isoformat()] = True

    print(f"=== BTST NSE/BSE Snapshot Build @ {now_ist.strftime('%Y-%m-%d %H:%M IST')} ===")
    print("Fetching benchmarks (^NSEI, ^BSESN, ^INDIAVIX)...")
    nifty_map, nifty_sum = build_benchmark_map("^NSEI")
    sensex_map, sensex_sum = build_benchmark_map("^BSESN")
    vix_map, vix_sum = build_benchmark_map("^INDIAVIX")

    # Classify overall market regime from latest completed benchmark day
    latest_vix = vix_sum.get("close", 14.0)
    nifty_above = bool(nifty_sum.get("aboveEma20", True))
    nifty_ret5 = nifty_sum.get("ret5", 0.0)
    if latest_vix >= 22:
        regime_label = "HIGH VOLATILITY — DEFENSIVE"
        regime_mult = 0.5
        regime_note = "India VIX above 22 signals elevated overnight gap risk. Cut BTST size in half and tighten stops."
    elif nifty_above and latest_vix < 15.5:
        regime_label = "RISK-ON — BULLISH BTST"
        regime_mult = 1.15
        regime_note = "Nifty 50 above 20 EMA with calm India VIX. Optimal regime for closing-auction momentum & breakouts."
    elif not nifty_above and nifty_ret5 < -1.5:
        regime_label = "PULLBACK — SELECTIVE MEAN-REV"
        regime_mult = 0.7
        regime_note = "Nifty below 20 EMA. Favor oversold RSI-2 snapbacks in quality names over breakout chasing."
    else:
        regime_label = "NEUTRAL — BALANCED"
        regime_mult = 1.0
        regime_note = "Mixed tape. Stick to high-RVOL leaders with clean closing bids and strict Target/SL discipline."

    results: list[dict[str, Any]] = []
    # Moderate thread pool keeps Yahoo Finance polite and avoids throttling
    with ThreadPoolExecutor(max_workers=4) as ex:
        futs = {
            ex.submit(process_stock, meta, nifty_map, sensex_map, vix_map, today_ist, incomplete_dates): meta["symbol"]
            for meta in UNIVERSE
        }
        for fut in as_completed(futs):
            res = fut.result()
            if res is not None:
                results.append(res)

    results.sort(key=lambda x: x["symbol"])

    # Determine common completed trading dates (for backtesting calendar & KPIs)
    date_counts: dict[str, int] = {}
    for st in results:
        for s in st["sessions"]:
            if s["isComplete"]:
                date_counts[s["date"]] = date_counts.get(s["date"], 0) + 1
    common_dates = sorted([d for d, cnt in date_counts.items() if cnt >= max(10, len(results) * 0.6)])
    backtest_dates = [d for d in common_dates[:-1]][-30:]  # Last 30 entry days that have a completed T+1 exit!

    payload = {
        "generatedAtIst": now_ist.strftime("%Y-%m-%d %H:%M IST"),
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "universeCount": len(results),
        "latestCompleteDate": common_dates[-1] if common_dates else None,
        "backtestDates": backtest_dates,
        "allCompleteDates": common_dates,
        "benchmarks": {
            "nifty50": nifty_sum,
            "sensex": sensex_sum,
            "indiaVix": vix_sum,
        },
        "regime": {
            "label": regime_label,
            "multiplier": regime_mult,
            "note": regime_note,
            "vix": latest_vix,
            "niftyAboveEma20": nifty_above,
        },
        "chargesModel": {
            "label": "NSE/BSE Delivery BTST (Discount Broker)",
            "brokeragePctEach": 0.0,
            "sttPctEach": 0.1,
            "exchangeTxnPctEach": 0.00297,
            "stampDutyBuyPct": 0.015,
            "sebiPctEach": 0.0001,
            "gstPctOnFees": 18.0,
            "dpChargeSellInr": 15.93,
            "defaultSlippagePctRoundTrip": 0.05,
        },
        "stocks": results,
    }

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    size_kb = out_path.stat().st_size / 1024
    print(f"=== Saved {len(results)} stocks, {len(backtest_dates)} backtest entry dates -> {out_path} ({size_kb:.1f} KB) ===")


if __name__ == "__main__":
    main()
