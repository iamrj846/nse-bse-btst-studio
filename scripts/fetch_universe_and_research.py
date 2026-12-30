#!/usr/bin/env python3
"""
Fast batched fetcher for ~110 best liquid NSE & BSE stocks for BTST trading
(Nifty 50 + Nifty Next 50 + top liquid F&O/Midcap movers).
Saves full 60d-calendar intraday research cache for strict IS/OOS testing
AND emits compact public/data/market-data.json for zero-rate-limit browser speed.
"""

from __future__ import annotations

import json
import math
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

# ~108 recommended highly liquid NSE/BSE stocks for BTST (Nifty 50 + Next 50 + liquid F&O leaders)
UNIVERSE: list[dict[str, str]] = [
    # Nifty 50 / Core Mega-Caps
    {"symbol": "RELIANCE", "bse": "500325", "name": "Reliance Industries", "sector": "Energy"},
    {"symbol": "TCS", "bse": "532540", "name": "TCS", "sector": "IT"},
    {"symbol": "HDFCBANK", "bse": "500180", "name": "HDFC Bank", "sector": "Banking"},
    {"symbol": "ICICIBANK", "bse": "532174", "name": "ICICI Bank", "sector": "Banking"},
    {"symbol": "INFY", "bse": "500209", "name": "Infosys", "sector": "IT"},
    {"symbol": "BHARTIARTL", "bse": "532454", "name": "Bharti Airtel", "sector": "Telecom"},
    {"symbol": "SBIN", "bse": "500112", "name": "State Bank of India", "sector": "PSU Bank"},
    {"symbol": "ITC", "bse": "500875", "name": "ITC", "sector": "FMCG"},
    {"symbol": "LT", "bse": "500510", "name": "Larsen & Toubro", "sector": "Infra"},
    {"symbol": "KOTAKBANK", "bse": "500247", "name": "Kotak Mahindra Bank", "sector": "Banking"},
    {"symbol": "HINDUNILVR", "bse": "500696", "name": "Hindustan Unilever", "sector": "FMCG"},
    {"symbol": "AXISBANK", "bse": "532215", "name": "Axis Bank", "sector": "Banking"},
    {"symbol": "BAJFINANCE", "bse": "500034", "name": "Bajaj Finance", "sector": "Financials"},
    {"symbol": "BAJAJFINSV", "bse": "532978", "name": "Bajaj Finserv", "sector": "Financials"},
    {"symbol": "HCLTECH", "bse": "532281", "name": "HCLTech", "sector": "IT"},
    {"symbol": "SUNPHARMA", "bse": "524715", "name": "Sun Pharma", "sector": "Pharma"},
    {"symbol": "MARUTI", "bse": "532500", "name": "Maruti Suzuki", "sector": "Auto"},
    {"symbol": "NTPC", "bse": "532555", "name": "NTPC", "sector": "Power"},
    {"symbol": "M&M", "bse": "500520", "name": "Mahindra & Mahindra", "sector": "Auto"},
    {"symbol": "ULTRACEMCO", "bse": "532538", "name": "UltraTech Cement", "sector": "Cement"},
    {"symbol": "POWERGRID", "bse": "532898", "name": "Power Grid", "sector": "Power"},
    {"symbol": "TITAN", "bse": "500114", "name": "Titan Company", "sector": "Consumer"},
    {"symbol": "ADANIPORTS", "bse": "532921", "name": "Adani Ports", "sector": "Infra"},
    {"symbol": "ADANIENT", "bse": "512599", "name": "Adani Enterprises", "sector": "Infra"},
    {"symbol": "TATASTEEL", "bse": "500470", "name": "Tata Steel", "sector": "Metals"},
    {"symbol": "JSWSTEEL", "bse": "500228", "name": "JSW Steel", "sector": "Metals"},
    {"symbol": "HINDALCO", "bse": "500440", "name": "Hindalco", "sector": "Metals"},
    {"symbol": "COALINDIA", "bse": "533278", "name": "Coal India", "sector": "Metals"},
    {"symbol": "ONGC", "bse": "500312", "name": "ONGC", "sector": "Energy"},
    {"symbol": "BAJAJ-AUTO", "bse": "532977", "name": "Bajaj Auto", "sector": "Auto"},
    {"symbol": "EICHERMOT", "bse": "505200", "name": "Eicher Motors", "sector": "Auto"},
    {"symbol": "HEROMOTOCO", "bse": "500182", "name": "Hero MotoCorp", "sector": "Auto"},
    {"symbol": "WIPRO", "bse": "507685", "name": "Wipro", "sector": "IT"},
    {"symbol": "TECHM", "bse": "532755", "name": "Tech Mahindra", "sector": "IT"},
    {"symbol": "DRREDDY", "bse": "500124", "name": "Dr. Reddy's", "sector": "Pharma"},
    {"symbol": "CIPLA", "bse": "500087", "name": "Cipla", "sector": "Pharma"},
    {"symbol": "APOLLOHOSP", "bse": "508869", "name": "Apollo Hospitals", "sector": "Healthcare"},
    {"symbol": "ASIANPAINT", "bse": "500820", "name": "Asian Paints", "sector": "Consumer"},
    {"symbol": "TRENT", "bse": "500251", "name": "Trent", "sector": "Consumer"},
    {"symbol": "INDUSINDBK", "bse": "532187", "name": "IndusInd Bank", "sector": "Banking"},
    {"symbol": "JIOFIN", "bse": "543940", "name": "Jio Financial", "sector": "Financials"},
    {"symbol": "GRASIM", "bse": "500300", "name": "Grasim", "sector": "Cement"},
    {"symbol": "NESTLEIND", "bse": "500790", "name": "Nestle India", "sector": "FMCG"},
    {"symbol": "BRITANNIA", "bse": "500825", "name": "Britannia", "sector": "FMCG"},
    {"symbol": "TATACONSUM", "bse": "500800", "name": "Tata Consumer", "sector": "FMCG"},
    {"symbol": "SHRIRAMFIN", "bse": "511218", "name": "Shriram Finance", "sector": "Financials"},
    {"symbol": "SBILIFE", "bse": "540719", "name": "SBI Life", "sector": "Insurance"},
    {"symbol": "HDFCLIFE", "bse": "540777", "name": "HDFC Life", "sector": "Insurance"},
    {"symbol": "BPCL", "bse": "500547", "name": "BPCL", "sector": "Energy"},
    {"symbol": "TMPV", "bse": "500570", "name": "Tata Motors PV", "sector": "Auto"},

    # Nifty Next 50 & High-Volume Liquid BTST F&O Leaders
    {"symbol": "HAL", "bse": "541154", "name": "Hindustan Aeronautics", "sector": "Defence"},
    {"symbol": "BEL", "bse": "500049", "name": "Bharat Electronics", "sector": "Defence"},
    {"symbol": "MAZDOCK", "bse": "543237", "name": "Mazagon Dock", "sector": "Defence"},
    {"symbol": "BDL", "bse": "541143", "name": "Bharat Dynamics", "sector": "Defence"},
    {"symbol": "TATAPOWER", "bse": "500400", "name": "Tata Power", "sector": "Power"},
    {"symbol": "ADANIPOWER", "bse": "533096", "name": "Adani Power", "sector": "Power"},
    {"symbol": "ADANIGREEN", "bse": "541450", "name": "Adani Green", "sector": "Power"},
    {"symbol": "PFC", "bse": "532810", "name": "PFC", "sector": "Financials"},
    {"symbol": "RECLTD", "bse": "532955", "name": "REC Ltd", "sector": "Financials"},
    {"symbol": "IRFC", "bse": "543257", "name": "IRFC", "sector": "Railways"},
    {"symbol": "RVNL", "bse": "542649", "name": "RVNL", "sector": "Railways"},
    {"symbol": "IRCTC", "bse": "542830", "name": "IRCTC", "sector": "Railways"},
    {"symbol": "BANKBARODA", "bse": "532134", "name": "Bank of Baroda", "sector": "PSU Bank"},
    {"symbol": "PNB", "bse": "532461", "name": "Punjab National Bank", "sector": "PSU Bank"},
    {"symbol": "CANBK", "bse": "532483", "name": "Canara Bank", "sector": "PSU Bank"},
    {"symbol": "UNIONBANK", "bse": "532477", "name": "Union Bank", "sector": "PSU Bank"},
    {"symbol": "FEDERALBNK", "bse": "500469", "name": "Federal Bank", "sector": "Banking"},
    {"symbol": "IDFCFIRSTB", "bse": "539437", "name": "IDFC First Bank", "sector": "Banking"},
    {"symbol": "CHOLAFIN", "bse": "511243", "name": "Cholamandalam Inv", "sector": "Financials"},
    {"symbol": "MUTHOOTFIN", "bse": "533398", "name": "Muthoot Finance", "sector": "Financials"},
    {"symbol": "LICI", "bse": "543526", "name": "LIC India", "sector": "Insurance"},
    {"symbol": "DLF", "bse": "532868", "name": "DLF", "sector": "Realty"},
    {"symbol": "GODREJPROP", "bse": "533150", "name": "Godrej Properties", "sector": "Realty"},
    {"symbol": "OBEROIRLTY", "bse": "533273", "name": "Oberoi Realty", "sector": "Realty"},
    {"symbol": "SIEMENS", "bse": "500550", "name": "Siemens India", "sector": "CapGoods"},
    {"symbol": "ABB", "bse": "500002", "name": "ABB India", "sector": "CapGoods"},
    {"symbol": "CGPOWER", "bse": "500093", "name": "CG Power", "sector": "CapGoods"},
    {"symbol": "CUMMINSIND", "bse": "500480", "name": "Cummins India", "sector": "CapGoods"},
    {"symbol": "BHEL", "bse": "500103", "name": "BHEL", "sector": "CapGoods"},
    {"symbol": "DIXON", "bse": "540699", "name": "Dixon Tech", "sector": "Electronics"},
    {"symbol": "HAVELLS", "bse": "517354", "name": "Havells", "sector": "Consumer"},
    {"symbol": "VOLTAS", "bse": "500575", "name": "Voltas", "sector": "Consumer"},
    {"symbol": "PIDILITIND", "bse": "500331", "name": "Pidilite", "sector": "Chemicals"},
    {"symbol": "SRF", "bse": "503806", "name": "SRF", "sector": "Chemicals"},
    {"symbol": "DMART", "bse": "540376", "name": "Avenue Supermarts", "sector": "Consumer"},
    {"symbol": "INDIGO", "bse": "539448", "name": "InterGlobe Aviation", "sector": "Aviation"},
    {"symbol": "ETERNAL", "bse": "543320", "name": "Eternal (Zomato)", "sector": "Consumer Tech"},
    {"symbol": "NAUKRI", "bse": "532777", "name": "Info Edge", "sector": "Consumer Tech"},
    {"symbol": "PERSISTENT", "bse": "533179", "name": "Persistent Systems", "sector": "IT"},
    {"symbol": "COFORGE", "bse": "532541", "name": "Coforge", "sector": "IT"},
    {"symbol": "LTIM", "bse": "540005", "name": "LTIMindtree", "sector": "IT"},
    {"symbol": "MPHASIS", "bse": "526299", "name": "Mphasis", "sector": "IT"},
    {"symbol": "DIVISLAB", "bse": "532488", "name": "Divi's Labs", "sector": "Pharma"},
    {"symbol": "LUPIN", "bse": "500257", "name": "Lupin", "sector": "Pharma"},
    {"symbol": "AUROPHARMA", "bse": "524804", "name": "Aurobindo Pharma", "sector": "Pharma"},
    {"symbol": "TORNTPHARM", "bse": "500420", "name": "Torrent Pharma", "sector": "Pharma"},
    {"symbol": "MAXHEALTH", "bse": "543220", "name": "Max Healthcare", "sector": "Healthcare"},
    {"symbol": "VEDL", "bse": "500295", "name": "Vedanta", "sector": "Metals"},
    {"symbol": "JINDALSTEL", "bse": "532286", "name": "Jindal Steel", "sector": "Metals"},
    {"symbol": "NATIONALUM", "bse": "532234", "name": "NALCO", "sector": "Metals"},
    {"symbol": "SAIL", "bse": "500113", "name": "SAIL", "sector": "Metals"},
    {"symbol": "GAIL", "bse": "532155", "name": "GAIL", "sector": "Energy"},
    {"symbol": "IOC", "bse": "530965", "name": "Indian Oil", "sector": "Energy"},
    {"symbol": "TVSMOTOR", "bse": "532343", "name": "TVS Motor", "sector": "Auto"},
    {"symbol": "ASHOKLEY", "bse": "500477", "name": "Ashok Leyland", "sector": "Auto"},
    {"symbol": "AMBUJACEM", "bse": "500425", "name": "Ambuja Cements", "sector": "Cement"},
    {"symbol": "SHREECEM", "bse": "500387", "name": "Shree Cement", "sector": "Cement"},
    {"symbol": "INDHOTEL", "bse": "500850", "name": "Indian Hotels", "sector": "Hospitality"},
]

POSITIVE_WORDS = {
    "beat": 2.2, "beats": 2.2, "surge": 2.0, "surges": 2.0, "rally": 1.8, "soar": 2.0,
    "record": 1.8, "strong": 1.4, "upgrade": 2.4, "upgrades": 2.4, "outperform": 2.0,
    "overweight": 1.8, "buy": 1.2, "order": 1.6, "orders": 1.6, "contract": 1.6, "wins": 1.9,
    "bagged": 2.0, "profit": 1.2, "growth": 1.4, "jump": 1.8, "rise": 1.1, "gain": 1.2,
    "boost": 1.7, "bullish": 2.0, "buyback": 2.2, "dividend": 1.5, "bonus": 1.8,
    "approval": 1.8, "partnership": 1.4, "raised": 1.8, "positive": 1.4, "breakout": 1.7,
    "accumulate": 1.7, "optimistic": 1.5, "launch": 1.2,
}
NEGATIVE_WORDS = {
    "miss": -2.2, "misses": -2.2, "slump": -2.1, "plunge": -2.3, "fall": -1.3, "drop": -1.4,
    "dips": -1.0, "crash": -2.6, "downgrade": -2.4, "downgraded": -2.4, "underperform": -2.0,
    "underweight": -1.8, "sell": -1.4, "loss": -2.0, "weak": -1.6, "penalty": -2.1,
    "fine": -1.9, "probe": -2.2, "investigation": -2.3, "fraud": -3.0, "lawsuit": -2.0,
    "warning": -1.9, "cut": -1.6, "slashed": -2.1, "bearish": -2.0, "resign": -1.9,
    "delay": -1.5, "tariff": -1.2, "decline": -1.5, "slide": -1.6, "default": -2.8,
    "concern": -1.2, "headwind": -1.4, "selloff": -2.2,
}


def clamp(v: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, v))


def safe_float(val: Any, digits: int = 4) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
        return None if (math.isnan(f) or math.isinf(f)) else round(f, digits)
    except Exception:
        return None


def score_sentiment(text: str) -> float:
    tokens = re.findall(r"[a-zA-Z\-]+", text.lower())
    s = 0.0
    for tok in tokens:
        s += POSITIVE_WORDS.get(tok, 0.0) + NEGATIVE_WORDS.get(tok, 0.0)
    return round(math.tanh(s / 3.5), 3)


def compute_rsi(series: pd.Series, period: int = 2) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0).ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    rs = gain / loss.replace(0, np.nan)
    return (100.0 - (100.0 / (1.0 + rs))).fillna(50.0)


def compute_atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    pc = df["Close"].shift(1)
    tr = pd.concat([(df["High"] - df["Low"]), (df["High"] - pc).abs(), (df["Low"] - pc).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1.0 / period, adjust=False, min_periods=1).mean()


def batch_download(tickers: list[str], period: str, interval: str, chunk_size: int = 28) -> dict[str, pd.DataFrame]:
    del chunk_size
    out: dict[str, pd.DataFrame] = {}

    def fetch_one(tk: str) -> tuple[str, pd.DataFrame | None]:
        for attempt in range(2):
            try:
                sub = yf.Ticker(tk).history(period=period, interval=interval, timeout=12, auto_adjust=False)
                if sub is not None and not sub.empty:
                    sub = sub.dropna(subset=["Open", "High", "Low", "Close"]).copy()
                    if not sub.empty:
                        return tk, sub
            except Exception:
                pass
            time.sleep(0.5 * (attempt + 1))
        return tk, None

    done = 0
    with ThreadPoolExecutor(max_workers=5) as ex:
        futs = {ex.submit(fetch_one, tk): tk for tk in tickers}
        for fut in as_completed(futs):
            tk, df = fut.result()
            done += 1
            if df is not None:
                out[tk] = df
            if done % 15 == 0 or done == len(tickers):
                print(f"    {period} {interval}: {done}/{len(tickers)} done ({len(out)} ok)")
    return out


def normalize_df(df: pd.DataFrame) -> pd.DataFrame:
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


def fetch_stock_meta(meta: dict[str, str], today_ist: date) -> tuple[str, dict[str, Any]]:
    sym = meta["symbol"]
    ns = f"{sym}.NS"
    info: dict[str, Any] = {}
    q_inc = None
    cal: dict[str, Any] = {}
    news_items: list[dict[str, Any]] = []
    try:
        t = yf.Ticker(ns)
        try:
            info = t.info or {}
        except Exception:
            pass
        try:
            cal = t.calendar or {}
        except Exception:
            pass
        try:
            q_inc = t.quarterly_income_stmt
        except Exception:
            pass
        now_ts = time.time()
        try:
            for item in (t.news or [])[:4]:
                content = item.get("content") or {}
                title = (content.get("title") or item.get("title") or "").strip()
                if not title:
                    continue
                pub_str = content.get("pubDate") or ""
                pub_iso = None
                age_h = 72.0
                if pub_str:
                    try:
                        dt = datetime.fromisoformat(pub_str.replace("Z", "+00:00"))
                        pub_iso = dt.astimezone(IST).strftime("%Y-%m-%d %H:%M")
                        age_h = max(0.5, (now_ts - dt.timestamp()) / 3600.0)
                    except Exception:
                        pass
                uobj = content.get("clickThroughUrl") or content.get("canonicalUrl") or {}
                link = uobj.get("url") if isinstance(uobj, dict) else ""
                provider = (content.get("provider") or {}).get("displayName", "Yahoo Finance")
                summary = (content.get("summary") or "")[:180]
                news_items.append({
                    "title": title,
                    "source": provider,
                    "url": link or "",
                    "publishedAt": pub_iso,
                    "ageHours": round(age_h, 1),
                    "sentiment": score_sentiment(f"{title} {summary}"),
                    "tags": [],
                    "origin": "yf",
                })
        except Exception:
            pass
    except Exception:
        pass

    # Fundamentals
    is_fin = meta["sector"] in {"Banking", "PSU Bank", "Financials", "Insurance"}
    rev_g = safe_float(info.get("revenueGrowth"), 4)
    earn_g = safe_float(info.get("earningsGrowth"), 4)
    pm = safe_float(info.get("profitMargins"), 4)
    om = safe_float(info.get("operatingMargins"), 4)
    roe = safe_float(info.get("returnOnEquity"), 4)
    de = safe_float(info.get("debtToEquity"), 2)
    pe = safe_float(info.get("trailingPE"), 2)
    pb = safe_float(info.get("priceToBook"), 2)
    mcap = safe_float(info.get("marketCap"), 0)

    quarters = []
    if q_inc is not None and not q_inc.empty:
        rev_k = next((k for k in ["Total Revenue", "Operating Revenue"] if k in q_inc.index), None)
        pat_k = next((k for k in ["Net Income", "Net Income Common Stockholders"] if k in q_inc.index), None)
        for col in sorted(q_inc.columns)[-4:]:
            ql = col.strftime("%b '%y") if hasattr(col, "strftime") else str(col)[:7]
            rv = safe_float(q_inc.loc[rev_k, col], 0) if rev_k else None
            pv = safe_float(q_inc.loc[pat_k, col], 0) if pat_k else None
            quarters.append({
                "quarter": ql,
                "revenueCr": round(rv / 1e7, 1) if rv is not None else None,
                "profitCr": round(pv / 1e7, 1) if pv is not None else None,
            })

    fscore = 52.0
    if rev_g is not None:
        fscore += clamp(rev_g * 90.0, -18, 18)
    if earn_g is not None:
        fscore += clamp(earn_g * 55.0, -20, 18)
    if pm is not None:
        fscore += clamp((pm * 100 - 8) * 0.85, -14, 14)
    if roe is not None:
        fscore += clamp((roe * 100 - 12) * 0.65, -12, 14)
    if not is_fin and de is not None:
        fscore += 6 if de < 40 else (-10 if de > 150 else 0)
    if pe is not None:
        fscore += 5 if 8 <= pe <= 35 else (-6 if pe > 75 else 0)

    # Events
    ed_str = None
    ed_days = None
    xd_str = None
    xd_days = None
    rev_est = None
    if isinstance(cal, dict):
        ed = cal.get("Earnings Date")
        if ed:
            d0 = ed[0] if isinstance(ed, (list, tuple)) else ed
            if hasattr(d0, "isoformat"):
                ed_str = d0.isoformat()
                ed_days = (d0 - today_ist).days
        xd = cal.get("Ex-Dividend Date")
        if xd and hasattr(xd, "isoformat"):
            xd_str = xd.isoformat()
            xd_days = (xd - today_ist).days
        if cal.get("Revenue Average"):
            rev_est = round(float(cal["Revenue Average"]) / 1e7, 0)

    # News score
    wn, wd = 0.0, 0.0
    for ni in news_items:
        w = math.exp(-ni["ageHours"] / 96.0)
        wn += ni["sentiment"] * w
        wd += w
    avg_s = (wn / wd) if wd > 0 else 0.0
    nscore = 52.0 + avg_s * 42.0
    risk_flag = None
    if ed_days is not None and 0 <= ed_days <= 3:
        nscore -= 10
        risk_flag = f"Earnings in {ed_days}d ({ed_str})"
    elif xd_days is not None and 0 <= xd_days <= 3:
        nscore -= 6
        risk_flag = f"Ex-Div in {xd_days}d ({xd_str})"

    return sym, {
        "fundamentals": {
            "marketCapCr": round(mcap / 1e7, 0) if mcap else None,
            "pe": pe,
            "forwardPe": safe_float(info.get("forwardPE"), 2),
            "pb": pb,
            "roePct": round(roe * 100, 1) if roe is not None else None,
            "debtToEquity": round(de / 100, 2) if (de is not None and de > 5) else de,
            "revenueGrowthPct": round(rev_g * 100, 1) if rev_g is not None else None,
            "earningsGrowthPct": round(earn_g * 100, 1) if earn_g is not None else None,
            "profitMarginPct": round(pm * 100, 1) if pm is not None else None,
            "operatingMarginPct": round(om * 100, 1) if om is not None else None,
            "dividendYieldPct": round(safe_float(info.get("dividendYield"), 4) * 100, 2) if safe_float(info.get("dividendYield"), 4) is not None else None,
            "quarters": quarters,
            "score": round(clamp(fscore), 1),
        },
        "events": {
            "earningsDate": ed_str,
            "earningsDaysAway": ed_days,
            "exDividendDate": xd_str,
            "exDividendDaysAway": xd_days,
            "revenueEstCr": rev_est,
            "epsEst": safe_float(cal.get("Earnings Average") if isinstance(cal, dict) else None, 2),
            "riskFlag": risk_flag,
        },
        "news": {
            "score": round(clamp(nscore), 1),
            "avgSentiment": round(avg_s, 3),
            "items": news_items,
        },
    }


def build_benchmark_map(df: pd.DataFrame, sym: str) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    d = normalize_df(df)
    d = d.drop_duplicates("date", keep="last").set_index("date")[["Open", "High", "Low", "Close", "Volume"]]
    d["ema20"] = d["Close"].ewm(span=20, adjust=False).mean()
    d["ema50"] = d["Close"].ewm(span=50, adjust=False).mean()
    d["ret1"] = d["Close"].pct_change() * 100.0
    d["ret5"] = d["Close"].pct_change(5) * 100.0
    d["ret20"] = d["Close"].pct_change(20) * 100.0
    out: dict[str, dict[str, Any]] = {}
    for dt_s, r in d.iterrows():
        rng = max(float(r["High"] - r["Low"]), 1e-6)
        out[str(dt_s)] = {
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
        "series": [{"date": dt, "close": out[dt]["close"], "ret1": out[dt]["ret1"]} for dt in sorted(out.keys())[-75:]],
    }
    return out, summary


def build_sessions_for_stock(
    intra: pd.DataFrame,
    daily_full: pd.DataFrame | None,
    nifty_map: dict[str, dict[str, Any]],
    sensex_map: dict[str, dict[str, Any]],
    vix_map: dict[str, dict[str, Any]],
    fund_score: float,
    news_score: float,
    ed_days: int | None,
    xd_days: int | None,
    incomplete_dates: dict[str, bool],
) -> list[dict[str, Any]]:
    sessions_raw: dict[str, pd.DataFrame] = {}
    for dt_s, grp in intra.groupby("date", sort=True):
        gs = grp.sort_index()
        reg = gs[(gs["hm"] >= "09:15") & (gs["hm"] <= "15:29")]
        if len(reg) >= 12:
            sessions_raw[str(dt_s)] = reg
    sorted_dates = sorted(sessions_raw.keys())
    if len(sorted_dates) < 32:
        return []

    # Build combined daily dataframe (6mo daily + intraday accurate window)
    rows = []
    for dt_s in sorted_dates:
        reg = sessions_raw[dt_s]
        rows.append({
            "date": dt_s,
            "Open": float(reg["Open"].iloc[0]),
            "High": float(reg["High"].max()),
            "Low": float(reg["Low"].min()),
            "Close": float(reg["Close"].iloc[-1]),
            "Volume": float(reg["Volume"].sum()),
        })
    ddf_i = pd.DataFrame(rows).set_index("date")
    if daily_full is not None and not daily_full.empty:
        dfd = normalize_df(daily_full).drop_duplicates("date", keep="last").set_index("date")[["Open", "High", "Low", "Close", "Volume"]]
        earlier = dfd[~dfd.index.isin(ddf_i.index)]
        ddf = pd.concat([earlier, ddf_i]).sort_index()
        for dt_s in ddf_i.index:
            if ddf.loc[dt_s, "Volume"] <= 0 and dt_s in dfd.index and dfd.loc[dt_s, "Volume"] > 0:
                ddf.loc[dt_s, "Volume"] = dfd.loc[dt_s, "Volume"]
        # Store official NSE 1d close too for research cross-checking!
        ddf["officialClose"] = dfd["Close"].reindex(ddf.index)
    else:
        ddf = ddf_i
        ddf["officialClose"] = ddf["Close"]

    ddf["ema9"] = ddf["Close"].ewm(span=9, adjust=False).mean()
    ddf["ema21"] = ddf["Close"].ewm(span=21, adjust=False).mean()
    ddf["sma50"] = ddf["Close"].rolling(50, min_periods=20).mean()
    ddf["sma20"] = ddf["Close"].rolling(20, min_periods=10).mean()
    ddf["std20"] = ddf["Close"].rolling(20, min_periods=10).std()
    ddf["rsi2"] = compute_rsi(ddf["Close"], 2)
    ddf["rsi5"] = compute_rsi(ddf["Close"], 5)
    ddf["rsi14"] = compute_rsi(ddf["Close"], 14)
    ddf["atr14"] = compute_atr(ddf, 14)
    ddf["atr_pct"] = (ddf["atr14"] / ddf["Close"]) * 100.0
    ddf["ret1"] = ddf["Close"].pct_change() * 100.0
    ddf["ret2"] = ddf["Close"].pct_change(2) * 100.0
    ddf["ret3"] = ddf["Close"].pct_change(3) * 100.0
    ddf["ret5"] = ddf["Close"].pct_change(5) * 100.0
    ddf["ret20"] = ddf["Close"].pct_change(20) * 100.0
    ddf["zscore20"] = (ddf["Close"] - ddf["sma20"]) / ddf["std20"].replace(0, np.nan)
    ddf["range"] = ddf["High"] - ddf["Low"]
    ddf["range_min4"] = ddf["range"].rolling(4, min_periods=4).min()
    ddf["range_min7"] = ddf["range"].rolling(7, min_periods=7).min()
    ddf["high10_prev"] = ddf["High"].shift(1).rolling(10, min_periods=5).max()
    ddf["high20_prev"] = ddf["High"].shift(1).rolling(20, min_periods=10).max()
    ddf["low5_prev"] = ddf["Low"].shift(1).rolling(5, min_periods=3).min()
    ddf["vol_med20_prev"] = ddf["Volume"].shift(1).rolling(20, min_periods=10).median()
    ddf["turnover_avg20_prev"] = (ddf["Close"] * ddf["Volume"]).shift(1).rolling(20, min_periods=10).mean()
    ddf["bb_width"] = ((4.0 * ddf["std20"]) / ddf["sma20"].replace(0, np.nan)) * 100.0
    ddf["bb_pct_rank"] = ddf["bb_width"].rolling(60, min_periods=15).apply(lambda x: float((x <= x.iloc[-1]).mean() * 100.0), raw=False)
    obv = (np.sign(ddf["Close"].diff().fillna(0)) * ddf["Volume"]).cumsum()
    ddf["obv_chg5"] = (obv - obv.shift(5)) / (ddf["vol_med20_prev"] * 5.0 + 1e-9)
    ddf["gap_in"] = ((ddf["Open"] - ddf["Close"].shift(1)) / ddf["Close"].shift(1)) * 100.0
    ddf["gap_drift_15d"] = ddf["gap_in"].rolling(15, min_periods=8).mean()
    ddf["gap_pos_rate_15d"] = ddf["gap_in"].rolling(15, min_periods=8).apply(lambda x: float((x > 0).mean() * 100.0), raw=False)

    last30_shares: list[float] = []
    out: list[dict[str, Any]] = []

    for i, dt_s in enumerate(sorted_dates):
        reg = sessions_raw[dt_s]
        last_hm = reg["hm"].iloc[-1]
        is_complete = last_hm >= "15:00" and not incomplete_dates.get(dt_s, False)
        r = ddf.loc[dt_s]
        o, h, l, c, v = float(r["Open"]), float(r["High"]), float(r["Low"]), float(r["Close"]), float(r["Volume"])
        rng = max(h - l, 1e-6)
        typ = (reg["High"] + reg["Low"] + reg["Close"]) / 3.0
        vsum = float(reg["Volume"].sum())
        vwap = float((typ * reg["Volume"]).sum() / vsum) if vsum > 0 else float(typ.mean())
        vwap_d = ((c - vwap) / vwap) * 100.0
        clv = (c - l) / rng
        day_range_pct = (rng / max(c, 1e-6)) * 100.0
        upper_wick = (h - max(o, c)) / rng
        lower_wick = (min(o, c) - l) / rng
        body_ratio = abs(c - o) / rng

        last30 = reg[reg["hm"] >= "15:00"]
        v30 = float(last30["Volume"].sum()) if not last30.empty else 0.0
        v15 = float(reg["Volume"].iloc[-1])
        s30 = (v30 / vsum) if vsum > 0 else 0.08
        avg_s30 = float(np.mean(last30_shares[-20:])) if len(last30_shares) >= 5 else 0.14
        last30_surge = s30 / max(avg_s30, 0.04)
        if is_complete:
            last30_shares.append(s30)

        pre_1445 = reg[reg["hm"] <= "14:45"]
        p_1445 = float(pre_1445["Close"].iloc[-1]) if not pre_1445.empty else o
        late_drift = ((c - p_1445) / p_1445) * 100.0

        pre_1500 = reg[reg["hm"] <= "15:00"]
        p_1500 = float(pre_1500["Close"].iloc[-1]) if not pre_1500.empty else p_1445
        last15_drift = ((c - p_1500) / p_1500) * 100.0

        b_chg = reg["Close"] - reg["Open"]
        up_v = float(reg.loc[b_chg >= 0, "Volume"].sum())
        dn_v = float(reg.loc[b_chg < 0, "Volume"].sum())
        up_dn = (up_v + 1.0) / (dn_v + 1.0)
        med_bv = float(reg["Volume"].median()) if len(reg) > 3 else 1.0
        close_bv_ratio = float(v15 / max(med_bv, 1.0)) if med_bv > 0 else 1.0

        # Consecutive down 15m bars into close
        consec_dn = 0
        for bv_diff in reversed((reg["Close"] - reg["Open"]).tolist()):
            if bv_diff < 0:
                consec_dn += 1
            else:
                break

        # Consecutive red days up to T
        pos = ddf.index.get_loc(dt_s)
        if isinstance(pos, slice):
            pos = pos.stop - 1
        consec_red_days = 0
        for back in range(pos, max(-1, pos - 7), -1):
            rr = ddf.iloc[back]
            if float(rr["Close"]) < float(rr["Open"]):
                consec_red_days += 1
            else:
                break

        vmed = float(r["vol_med20_prev"]) if pd.notna(r["vol_med20_prev"]) and r["vol_med20_prev"] > 0 else v
        rvol = min(v / max(vmed, 1.0), 8.0)
        t_cr = (c * v) / 1e7
        t_avg_cr = (float(r["turnover_avg20_prev"]) / 1e7) if pd.notna(r["turnover_avg20_prev"]) else t_cr

        ret1 = float(r["ret1"]) if pd.notna(r["ret1"]) else 0.0
        ret2 = float(r["ret2"]) if pd.notna(r["ret2"]) else 0.0
        ret3 = float(r["ret3"]) if pd.notna(r["ret3"]) else 0.0
        ret5 = float(r["ret5"]) if pd.notna(r["ret5"]) else 0.0
        ret20 = float(r["ret20"]) if pd.notna(r["ret20"]) else 0.0
        z20 = float(r["zscore20"]) if pd.notna(r["zscore20"]) else 0.0

        ni = nifty_map.get(dt_s, {})
        si = sensex_map.get(dt_s, {})
        vi = vix_map.get(dt_s, {})
        n_ret1 = ni.get("ret1", 0.0)
        rs_nifty = ret1 - n_ret1
        rs_sensex = ret1 - si.get("ret1", 0.0)

        ema9 = float(r["ema9"])
        ema21 = float(r["ema21"])
        sma50 = float(r["sma50"]) if pd.notna(r["sma50"]) else ema21
        rsi2 = float(r["rsi2"])
        rsi14 = float(r["rsi14"])
        atr14 = float(r["atr14"])
        atr_pct = float(r["atr_pct"]) if pd.notna(r["atr_pct"]) else 1.8
        bb_rank = float(r["bb_pct_rank"]) if pd.notna(r["bb_pct_rank"]) else 50.0
        obv_c5 = float(r["obv_chg5"]) if pd.notna(r["obv_chg5"]) else 0.0
        gap_d15 = float(r["gap_drift_15d"]) if pd.notna(r["gap_drift_15d"]) else 0.0
        gap_pr = float(r["gap_pos_rate_15d"]) if pd.notna(r["gap_pos_rate_15d"]) else 50.0
        is_nr4 = bool(pd.notna(r["range_min4"]) and abs(float(r["range"]) - float(r["range_min4"])) < 1e-6)
        is_nr7 = bool(pd.notna(r["range_min7"]) and abs(float(r["range"]) - float(r["range_min7"])) < 1e-6)
        brk10 = bool(pd.notna(r["high10_prev"]) and c > float(r["high10_prev"]))
        brk20 = bool(pd.notna(r["high20_prev"]) and c > float(r["high20_prev"]))
        broke_low5 = bool(pd.notna(r["low5_prev"]) and l < float(r["low5_prev"]))
        off_c = float(r["officialClose"]) if pd.notna(r["officialClose"]) else c

        # Classic Momentum/Flow Scores (kept for comparison)
        a1 = clamp(clv * 36 + clamp(50 + (last30_surge - 1) * 35) * 0.24 + clamp(50 + late_drift * 38) * 0.22 + (clamp(55 + vwap_d * 22) if vwap_d < 0 else clamp(90 - abs(vwap_d - 0.8) * 14)) * 0.18 - (12 if upper_wick > 0.45 else 0))
        a2 = clamp(clamp((rvol - 0.6) / 1.8 * 85 + 15) * 0.34 + clamp(25 + math.log(max(up_dn, 0.2)) * 34 + 25) * 0.28 + clamp(50 + obv_c5 * 35) * 0.18 + clamp((close_bv_ratio - 0.8) * 30 + 30) * 0.20)
        a3 = clamp(clamp(50 + (rs_nifty + rs_sensex) * 9) * 0.38 + (clamp(50 + gap_d15 * 95) * 0.65 + gap_pr * 0.35) * 0.3 + (20 + (25 if c > ema9 else 0) + (25 if ema9 > ema21 else 0) + (20 if c > sma50 else 0) + (10 if ret5 > 0 else 0)) * 0.32)
        a4 = clamp(38 + (32 if brk20 and clv >= 0.68 else (22 if brk10 and clv >= 0.62 else 0)) + (20 if is_nr7 else (14 if is_nr4 else 0)) + (12 if bb_rank <= 25 else (-10 if bb_rank >= 90 else 0)) + (8 if body_ratio >= 0.55 and c > o else 0) - (12 if upper_wick > 0.42 else 0))
        in_up = c >= sma50 * 0.96
        a5 = (92 if rsi2 <= 10 and in_up else 78 if rsi2 <= 22 and in_up else 62 if rsi2 <= 35 and in_up else 22 if rsi2 >= 92 else 38 if rsi2 >= 80 else 52 - (rsi2 - 50) * 0.35) + (12 if rsi2 <= 35 and lower_wick >= 0.35 else 0) - (22 if not in_up and rsi2 <= 15 else 0)
        a5 = clamp(a5)
        a6 = clamp(fund_score)
        is_recent = (len(sorted_dates) - 1 - i) <= 2
        a7 = clamp(news_score) if is_recent else 55.0
        vix_val = vi.get("close", 14.0)
        a8 = clamp(50 + (18 if ni.get("aboveEma20", True) else -15) + (ni.get("clv", 0.5) - 0.5) * 28 + clamp(n_ret1 * 12, -18, 18) + (12 if vix_val < 13.5 else 4 if vix_val < 17.5 else -12 if vix_val < 22 else -24))

        next_day = None
        if i + 1 < len(sorted_dates):
            ndt = sorted_dates[i + 1]
            nreg = sessions_raw[ndt]
            b915 = nreg[nreg["hm"] == "09:15"]
            ex930 = float(b915["Close"].iloc[0]) if not b915.empty else float(nreg["Close"].iloc[0])
            op915 = float(b915["Open"].iloc[0]) if not b915.empty else float(nreg["Open"].iloc[0])
            bars_t1 = [[hm, round(float(bo), 2), round(float(bh), 2), round(float(bl), 2), round(float(bc), 2)] for hm, bo, bh, bl, bc in zip(nreg["hm"], nreg["Open"], nreg["High"], nreg["Low"], nreg["Close"])]
            next_day = {
                "date": ndt,
                "open": round(op915, 2),
                "exit930": round(ex930, 2),
                "high": round(float(nreg["High"].max()), 2),
                "low": round(float(nreg["Low"].min()), 2),
                "close": round(float(nreg["Close"].iloc[-1]), 2),
                "bars": bars_t1,
            }

        tags: list[str] = []
        if clv <= 0.22 and late_drift <= -0.15:
            tags.append("Late Flush")
        elif clv <= 0.22:
            tags.append("Near Day Low")
        if vwap_d <= -0.4:
            tags.append("Below VWAP")
        if last30_surge >= 1.35:
            tags.append("3PM Surge")
        if rvol >= 1.4:
            tags.append(f"RVOL {rvol:.1f}x")
        if rsi2 <= 20:
            tags.append("RSI-2 Oversold")
        if brk20:
            tags.append("20D High")
        if is_recent and ed_days is not None and 0 <= ed_days <= 4:
            tags.append(f"Earnings {ed_days}d")

        mini_bars = None
        if i >= len(sorted_dates) - 2:
            mini_bars = [[hm, round(float(bc), 2), int(bv)] for hm, bc, bv in zip(reg["hm"], reg["Close"], reg["Volume"])]

        out.append({
            "date": dt_s,
            "isComplete": is_complete,
            "open": round(o, 2),
            "high": round(h, 2),
            "low": round(l, 2),
            "close": round(c, 2),
            "officialClose": round(off_c, 2),
            "volume": int(v),
            "turnoverCr": round(t_cr, 1),
            "ret1": round(ret1, 2),
            "ret2": round(ret2, 2),
            "ret3": round(ret3, 2),
            "ret5": round(ret5, 2),
            "ret20": round(ret20, 2),
            "zscore20": round(z20, 2),
            "vwap": round(vwap, 2),
            "vwapDistPct": round(vwap_d, 2),
            "clv": round(clv, 3),
            "dayRangePct": round(day_range_pct, 2),
            "lowerWick": round(lower_wick, 2),
            "upperWick": round(upper_wick, 2),
            "rvol": round(rvol, 2),
            "last30Share": round(s30 * 100, 1),
            "last30VolSurge": round(last30_surge, 2),
            "lateDriftPct": round(late_drift, 2),
            "last15DriftPct": round(last15_drift, 2),
            "consecDnBars": consec_dn,
            "consecRedDays": consec_red_days,
            "brokeLow5": broke_low5,
            "upDnVolRatio": round(min(up_dn, 9.9), 2),
            "rsVsNifty": round(rs_nifty, 2),
            "niftyRet1": round(n_ret1, 2),
            "niftyClv": round(float(ni.get("clv", 0.5)), 3),
            "vix": round(float(vix_val), 2),
            "gapDrift15d": round(gap_d15, 3),
            "rsi2": round(rsi2, 1),
            "rsi14": round(rsi14, 1),
            "atr14": round(atr14, 2),
            "atrPct": round(atr_pct, 2),
            "aboveSma50": bool(c >= sma50),
            "scores": {
                "a1_closeFlow": round(a1, 1),
                "a2_volume": round(a2, 1),
                "a3_momentumRS": round(a3, 1),
                "a4_volatility": round(a4, 1),
                "a5_meanRev": round(a5, 1),
                "a6_fundamental": round(a6, 1),
                "a7_newsEvent": round(a7, 1),
                "a8_regime": round(a8, 1),
            },
            "tags": tags[:4],
            "nextDay": next_day,
            "miniBars": mini_bars,
        })
    return out


def main() -> None:
    now_ist = datetime.now(IST)
    today_ist = now_ist.date()
    incomplete: dict[str, bool] = {}
    if now_ist.weekday() < 5 and (now_ist.hour < 15 or (now_ist.hour == 15 and now_ist.minute < 30)):
        incomplete[today_ist.isoformat()] = True

    print(f"=== Fetching {len(UNIVERSE)} liquid NSE/BSE BTST stocks @ {now_ist.strftime('%Y-%m-%d %H:%M IST')} ===")
    bench_raw = batch_download(["^NSEI", "^BSESN", "^INDIAVIX"], "6mo", "1d", chunk_size=3)
    nifty_map, nifty_sum = build_benchmark_map(bench_raw["^NSEI"], "^NSEI")
    sensex_map, sensex_sum = build_benchmark_map(bench_raw["^BSESN"], "^BSESN")
    vix_map, vix_sum = build_benchmark_map(bench_raw["^INDIAVIX"], "^INDIAVIX")

    ns_tickers = [f"{m['symbol']}.NS" for m in UNIVERSE]
    print("Batch downloading 60d 15m intraday bars...")
    intra_map = batch_download(ns_tickers, "60d", "15m", chunk_size=22)
    print(f"Got 15m data for {len(intra_map)}/{len(ns_tickers)} tickers.")

    print("Batch downloading 6mo 1d bars...")
    daily_map = batch_download(ns_tickers, "6mo", "1d", chunk_size=30)
    print(f"Got 1d data for {len(daily_map)}/{len(ns_tickers)} tickers.")

    print("Fetching fundamentals, upcoming events, and news concurrently...")
    meta_by_sym: dict[str, dict[str, Any]] = {}
    meta_targets = [m for m in UNIVERSE if f"{m['symbol']}.NS" in intra_map]
    m_done = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(fetch_stock_meta, m, today_ist): m["symbol"] for m in meta_targets}
        for fut in as_completed(futs):
            sym, md = fut.result()
            meta_by_sym[sym] = md
            m_done += 1
            if m_done % 20 == 0 or m_done == len(meta_targets):
                print(f"    metadata: {m_done}/{len(meta_targets)} done")
    print(f"Fetched metadata for {len(meta_by_sym)} stocks.")

    stocks_full: list[dict[str, Any]] = []
    for m in UNIVERSE:
        tk = f"{m['symbol']}.NS"
        if tk not in intra_map:
            continue
        intra = normalize_df(intra_map[tk])
        md = meta_by_sym.get(m["symbol"], {"fundamentals": {"score": 55, "quarters": []}, "events": {"riskFlag": None, "earningsDaysAway": None, "exDividendDaysAway": None}, "news": {"score": 52, "avgSentiment": 0, "items": []}})
        sess = build_sessions_for_stock(
            intra=intra,
            daily_full=daily_map.get(tk),
            nifty_map=nifty_map,
            sensex_map=sensex_map,
            vix_map=vix_map,
            fund_score=md["fundamentals"]["score"],
            news_score=md["news"]["score"],
            ed_days=md["events"].get("earningsDaysAway"),
            xd_days=md["events"].get("exDividendDaysAway"),
            incomplete_dates=incomplete,
        )
        completed = [s for s in sess if s["isComplete"]]
        if len(completed) < 30:
            continue
        stocks_full.append({
            "symbol": m["symbol"],
            "nseTicker": tk,
            "bseCode": m["bse"],
            "bseTicker": f"{m['symbol']}.BO",
            "bseLast": None,
            "name": m["name"],
            "sector": m["sector"],
            "exchangeSource": "NSE",
            **md,
            "latestCompleteDate": completed[-1]["date"],
            "latestActiveDate": sess[-1]["date"],
            "isLatestSessionIncomplete": not sess[-1]["isComplete"],
            "sessions": sess,
        })

    stocks_full.sort(key=lambda x: x["symbol"])
    date_counts: dict[str, int] = {}
    for st in stocks_full:
        for s in st["sessions"]:
            if s["isComplete"]:
                date_counts[s["date"]] = date_counts.get(s["date"], 0) + 1
    common_dates = sorted([dt for dt, cnt in date_counts.items() if cnt >= max(20, len(stocks_full) * 0.75)])
    bt_all = common_dates[:-1]  # Every completed Day T that has a completed T+1 outcome!

    vix_now = vix_sum.get("close", 14.0)
    n_above = bool(nifty_sum.get("aboveEma20", True))
    if vix_now >= 22:
        r_label, r_mult, r_note = "HIGH VOLATILITY", 0.5, "India VIX above 22 — cut position size in half."
    elif n_above and vix_now < 15.5:
        r_label, r_mult, r_note = "BULLISH / CALM", 1.0, "Nifty above 20 EMA with calm VIX."
    elif not n_above and nifty_sum.get("ret5", 0) < -1.5:
        r_label, r_mult, r_note = "PULLBACK — SELECTIVE", 0.75, "Nifty below 20 EMA — stick only to top flushes."
    else:
        r_label, r_mult, r_note = "NEUTRAL — SELECTIVE", 1.0, "Mixed tape — favor selective late-day flushes."

    cache_path = Path("scripts/research_cache.json")
    cache_payload = {
        "generatedAtIst": now_ist.strftime("%Y-%m-%d %H:%M IST"),
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "universeCount": len(stocks_full),
        "latestCompleteDate": common_dates[-1] if common_dates else None,
        "allCompleteDates": common_dates,
        "backtestDates": bt_all,
        "benchmarks": {"nifty50": nifty_sum, "sensex": sensex_sum, "indiaVix": vix_sum},
        "regime": {"label": r_label, "multiplier": r_mult, "note": r_note, "vix": vix_now, "niftyAboveEma20": n_above},
        "stocks": stocks_full,
    }
    cache_path.write_text(json.dumps(cache_payload, separators=(",", ":")))
    print(f"=== Saved research cache: {len(stocks_full)} stocks, {len(bt_all)} completed T->T+1 days ({bt_all[0]} -> {bt_all[-1]}) | {cache_path.stat().st_size/1024:.1f} KB ===")


if __name__ == "__main__":
    main()
