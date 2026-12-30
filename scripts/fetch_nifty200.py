#!/usr/bin/env python3
"""
Ultra-fast direct Yahoo v8 chart JSON fetcher for ~200 liquid Indian NSE & BSE stocks
(Nifty 50 + Nifty Next 50 + top Nifty Midcap 100 / F&O stocks).
Zero cookie/crumb timeouts — fetches 60d 15m intraday + 1y 1d daily for robust multi-round
recursive indicator testing & IS/OOS validation.
"""

from __future__ import annotations

import json
import math
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests

IST = timezone(timedelta(hours=5, minutes=30))
HEADERS = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"}

# ~195 top liquid NSE/BSE stocks (Nifty 50 + Next 50 + liquid F&O Midcap 100 leaders)
STOCKS: list[dict[str, str]] = [
    # Nifty 50 / Mega-caps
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
    # Nifty Next 50 & Liquid F&O
    {"symbol": "HAL", "bse": "541154", "name": "HAL", "sector": "Defence"},
    {"symbol": "BEL", "bse": "500049", "name": "BEL", "sector": "Defence"},
    {"symbol": "MAZDOCK", "bse": "543237", "name": "Mazagon Dock", "sector": "Defence"},
    {"symbol": "BDL", "bse": "541143", "name": "Bharat Dynamics", "sector": "Defence"},
    {"symbol": "COCHINSHIP", "bse": "540678", "name": "Cochin Shipyard", "sector": "Defence"},
    {"symbol": "TATAPOWER", "bse": "500400", "name": "Tata Power", "sector": "Power"},
    {"symbol": "ADANIPOWER", "bse": "533096", "name": "Adani Power", "sector": "Power"},
    {"symbol": "ADANIGREEN", "bse": "541450", "name": "Adani Green", "sector": "Power"},
    {"symbol": "ADANIENSOL", "bse": "539254", "name": "Adani Energy Sol", "sector": "Power"},
    {"symbol": "JSWENERGY", "bse": "533148", "name": "JSW Energy", "sector": "Power"},
    {"symbol": "NHPC", "bse": "533098", "name": "NHPC", "sector": "Power"},
    {"symbol": "SJVN", "bse": "533206", "name": "SJVN", "sector": "Power"},
    {"symbol": "TORNTPOWER", "bse": "532779", "name": "Torrent Power", "sector": "Power"},
    {"symbol": "PFC", "bse": "532810", "name": "PFC", "sector": "Financials"},
    {"symbol": "RECLTD", "bse": "532955", "name": "REC", "sector": "Financials"},
    {"symbol": "IREDA", "bse": "544026", "name": "IREDA", "sector": "Financials"},
    {"symbol": "IRFC", "bse": "543257", "name": "IRFC", "sector": "Railways"},
    {"symbol": "RVNL", "bse": "542649", "name": "RVNL", "sector": "Railways"},
    {"symbol": "IRCTC", "bse": "542830", "name": "IRCTC", "sector": "Railways"},
    {"symbol": "CONCOR", "bse": "531344", "name": "CONCOR", "sector": "Logistics"},
    {"symbol": "BANKBARODA", "bse": "532134", "name": "Bank of Baroda", "sector": "PSU Bank"},
    {"symbol": "PNB", "bse": "532461", "name": "PNB", "sector": "PSU Bank"},
    {"symbol": "CANBK", "bse": "532483", "name": "Canara Bank", "sector": "PSU Bank"},
    {"symbol": "UNIONBANK", "bse": "532477", "name": "Union Bank", "sector": "PSU Bank"},
    {"symbol": "INDIANB", "bse": "532814", "name": "Indian Bank", "sector": "PSU Bank"},
    {"symbol": "BANKINDIA", "bse": "532149", "name": "Bank of India", "sector": "PSU Bank"},
    {"symbol": "FEDERALBNK", "bse": "500469", "name": "Federal Bank", "sector": "Banking"},
    {"symbol": "IDFCFIRSTB", "bse": "539437", "name": "IDFC First Bank", "sector": "Banking"},
    {"symbol": "BANDHANBNK", "bse": "541153", "name": "Bandhan Bank", "sector": "Banking"},
    {"symbol": "AUBANK", "bse": "540611", "name": "AU Small Finance", "sector": "Banking"},
    {"symbol": "YESBANK", "bse": "532648", "name": "Yes Bank", "sector": "Banking"},
    {"symbol": "RBLBANK", "bse": "540065", "name": "RBL Bank", "sector": "Banking"},
    {"symbol": "CHOLAFIN", "bse": "511243", "name": "Cholamandalam Inv", "sector": "Financials"},
    {"symbol": "MUTHOOTFIN", "bse": "533398", "name": "Muthoot Finance", "sector": "Financials"},
    {"symbol": "MANAPPURAM", "bse": "531213", "name": "Manappuram Fin", "sector": "Financials"},
    {"symbol": "LICHSGFIN", "bse": "500253", "name": "LIC Housing Fin", "sector": "Financials"},
    {"symbol": "SBICARD", "bse": "543066", "name": "SBI Card", "sector": "Financials"},
    {"symbol": "BAJAJHLDNG", "bse": "500490", "name": "Bajaj Holdings", "sector": "Financials"},
    {"symbol": "MFSL", "bse": "500271", "name": "Max Financial", "sector": "Insurance"},
    {"symbol": "ICICIPRULI", "bse": "540133", "name": "ICICI Pru Life", "sector": "Insurance"},
    {"symbol": "ICICIGI", "bse": "540716", "name": "ICICI Lombard", "sector": "Insurance"},
    {"symbol": "HDFCAMC", "bse": "541729", "name": "HDFC AMC", "sector": "Financials"},
    {"symbol": "LICI", "bse": "543526", "name": "LIC India", "sector": "Insurance"},
    {"symbol": "BSE", "bse": "000000", "name": "BSE Ltd", "sector": "Financials"},
    {"symbol": "CDSL", "bse": "000000", "name": "CDSL", "sector": "Financials"},
    {"symbol": "MCX", "bse": "534091", "name": "MCX", "sector": "Financials"},
    {"symbol": "ANGELONE", "bse": "543235", "name": "Angel One", "sector": "Financials"},
    {"symbol": "DLF", "bse": "532868", "name": "DLF", "sector": "Realty"},
    {"symbol": "GODREJPROP", "bse": "533150", "name": "Godrej Properties", "sector": "Realty"},
    {"symbol": "OBEROIRLTY", "bse": "533273", "name": "Oberoi Realty", "sector": "Realty"},
    {"symbol": "PRESTIGE", "bse": "533274", "name": "Prestige Estates", "sector": "Realty"},
    {"symbol": "LODHA", "bse": "543287", "name": "Macrotech (Lodha)", "sector": "Realty"},
    {"symbol": "PHOENIXLTD", "bse": "503100", "name": "Phoenix Mills", "sector": "Realty"},
    {"symbol": "SIEMENS", "bse": "500550", "name": "Siemens", "sector": "CapGoods"},
    {"symbol": "ABB", "bse": "500002", "name": "ABB India", "sector": "CapGoods"},
    {"symbol": "CGPOWER", "bse": "500093", "name": "CG Power", "sector": "CapGoods"},
    {"symbol": "CUMMINSIND", "bse": "500480", "name": "Cummins India", "sector": "CapGoods"},
    {"symbol": "BHEL", "bse": "500103", "name": "BHEL", "sector": "CapGoods"},
    {"symbol": "THERMAX", "bse": "500411", "name": "Thermax", "sector": "CapGoods"},
    {"symbol": "BHARATFORG", "bse": "500493", "name": "Bharat Forge", "sector": "CapGoods"},
    {"symbol": "SUZLON", "bse": "532667", "name": "Suzlon Energy", "sector": "Power"},
    {"symbol": "DIXON", "bse": "540699", "name": "Dixon Tech", "sector": "Electronics"},
    {"symbol": "POLYCAB", "bse": "542652", "name": "Polycab India", "sector": "CapGoods"},
    {"symbol": "KEI", "bse": "517569", "name": "KEI Industries", "sector": "CapGoods"},
    {"symbol": "HAVELLS", "bse": "517354", "name": "Havells", "sector": "Consumer"},
    {"symbol": "VOLTAS", "bse": "500575", "name": "Voltas", "sector": "Consumer"},
    {"symbol": "BLUESTARCO", "bse": "500067", "name": "Blue Star", "sector": "Consumer"},
    {"symbol": "CROMPTON", "bse": "539876", "name": "Crompton Consumer", "sector": "Consumer"},
    {"symbol": "PIDILITIND", "bse": "500331", "name": "Pidilite", "sector": "Chemicals"},
    {"symbol": "SRF", "bse": "503806", "name": "SRF", "sector": "Chemicals"},
    {"symbol": "UPL", "bse": "512070", "name": "UPL", "sector": "Chemicals"},
    {"symbol": "PIIND", "bse": "523642", "name": "PI Industries", "sector": "Chemicals"},
    {"symbol": "DEEPAKNTR", "bse": "506401", "name": "Deepak Nitrite", "sector": "Chemicals"},
    {"symbol": "AARTIIND", "bse": "524208", "name": "Aarti Industries", "sector": "Chemicals"},
    {"symbol": "BERGEPAINT", "bse": "509480", "name": "Berger Paints", "sector": "Consumer"},
    {"symbol": "DMART", "bse": "540376", "name": "DMart", "sector": "Consumer"},
    {"symbol": "PAGEIND", "bse": "532827", "name": "Page Industries", "sector": "Consumer"},
    {"symbol": "COLPAL", "bse": "500830", "name": "Colgate India", "sector": "FMCG"},
    {"symbol": "DABUR", "bse": "500096", "name": "Dabur", "sector": "FMCG"},
    {"symbol": "MARICO", "bse": "531642", "name": "Marico", "sector": "FMCG"},
    {"symbol": "GODREJCP", "bse": "532424", "name": "Godrej Consumer", "sector": "FMCG"},
    {"symbol": "VBL", "bse": "540180", "name": "Varun Beverages", "sector": "FMCG"},
    {"symbol": "UNITDSPR", "bse": "532432", "name": "United Spirits", "sector": "FMCG"},
    {"symbol": "JUBLFOOD", "bse": "533155", "name": "Jubilant FoodWorks", "sector": "Consumer"},
    {"symbol": "INDIGO", "bse": "539448", "name": "IndiGo", "sector": "Aviation"},
    {"symbol": "ETERNAL", "bse": "543320", "name": "Eternal (Zomato)", "sector": "Tech"},
    {"symbol": "NAUKRI", "bse": "532777", "name": "Info Edge", "sector": "Tech"},
    {"symbol": "PAYTM", "bse": "543396", "name": "Paytm", "sector": "Tech"},
    {"symbol": "POLICYBZR", "bse": "543390", "name": "PB Fintech", "sector": "Tech"},
    {"symbol": "NYKAA", "bse": "543384", "name": "Nykaa", "sector": "Tech"},
    {"symbol": "DELHIVERY", "bse": "543529", "name": "Delhivery", "sector": "Logistics"},
    {"symbol": "GMRAIRPORT", "bse": "532754", "name": "GMR Airports", "sector": "Infra"},
    {"symbol": "PERSISTENT", "bse": "533179", "name": "Persistent Systems", "sector": "IT"},
    {"symbol": "COFORGE", "bse": "532541", "name": "Coforge", "sector": "IT"},
    {"symbol": "MPHASIS", "bse": "526299", "name": "Mphasis", "sector": "IT"},
    {"symbol": "OFSS", "bse": "532466", "name": "Oracle Fin Serv", "sector": "IT"},
    {"symbol": "LTTS", "bse": "540115", "name": "L&T Tech Services", "sector": "IT"},
    {"symbol": "KPITTECH", "bse": "542651", "name": "KPIT Tech", "sector": "IT"},
    {"symbol": "TATAELXSI", "bse": "500408", "name": "Tata Elxsi", "sector": "IT"},
    {"symbol": "TATACOMM", "bse": "500483", "name": "Tata Comm", "sector": "Telecom"},
    {"symbol": "INDUSTOWER", "bse": "534816", "name": "Indus Towers", "sector": "Telecom"},
    {"symbol": "IDEA", "bse": "532822", "name": "Vodafone Idea", "sector": "Telecom"},
    {"symbol": "DIVISLAB", "bse": "532488", "name": "Divi's Labs", "sector": "Pharma"},
    {"symbol": "LUPIN", "bse": "500257", "name": "Lupin", "sector": "Pharma"},
    {"symbol": "AUROPHARMA", "bse": "524804", "name": "Aurobindo Pharma", "sector": "Pharma"},
    {"symbol": "TORNTPHARM", "bse": "500420", "name": "Torrent Pharma", "sector": "Pharma"},
    {"symbol": "ALKEM", "bse": "539523", "name": "Alkem Labs", "sector": "Pharma"},
    {"symbol": "BIOCON", "bse": "532523", "name": "Biocon", "sector": "Pharma"},
    {"symbol": "ZYDUSLIFE", "bse": "532321", "name": "Zydus Lifesciences", "sector": "Pharma"},
    {"symbol": "GLENMARK", "bse": "532296", "name": "Glenmark Pharma", "sector": "Pharma"},
    {"symbol": "LAURUSLABS", "bse": "540222", "name": "Laurus Labs", "sector": "Pharma"},
    {"symbol": "MAXHEALTH", "bse": "543220", "name": "Max Healthcare", "sector": "Healthcare"},
    {"symbol": "FORTIS", "bse": "532843", "name": "Fortis Healthcare", "sector": "Healthcare"},
    {"symbol": "VEDL", "bse": "500295", "name": "Vedanta", "sector": "Metals"},
    {"symbol": "JINDALSTEL", "bse": "532286", "name": "Jindal Steel", "sector": "Metals"},
    {"symbol": "NATIONALUM", "bse": "532234", "name": "NALCO", "sector": "Metals"},
    {"symbol": "SAIL", "bse": "500113", "name": "SAIL", "sector": "Metals"},
    {"symbol": "NMDC", "bse": "526371", "name": "NMDC", "sector": "Metals"},
    {"symbol": "HINDCOPPER", "bse": "513599", "name": "Hindustan Copper", "sector": "Metals"},
    {"symbol": "APLAPOLLO", "bse": "533758", "name": "APL Apollo Tubes", "sector": "Metals"},
    {"symbol": "GAIL", "bse": "532155", "name": "GAIL", "sector": "Energy"},
    {"symbol": "IOC", "bse": "530965", "name": "Indian Oil", "sector": "Energy"},
    {"symbol": "HINDPETRO", "bse": "500104", "name": "HPCL", "sector": "Energy"},
    {"symbol": "PETRONET", "bse": "532522", "name": "Petronet LNG", "sector": "Energy"},
    {"symbol": "IGL", "bse": "532514", "name": "IGL", "sector": "Energy"},
    {"symbol": "MGL", "bse": "539957", "name": "Mahanagar Gas", "sector": "Energy"},
    {"symbol": "OIL", "bse": "533106", "name": "Oil India", "sector": "Energy"},
    {"symbol": "TVSMOTOR", "bse": "532343", "name": "TVS Motor", "sector": "Auto"},
    {"symbol": "ASHOKLEY", "bse": "500477", "name": "Ashok Leyland", "sector": "Auto"},
    {"symbol": "MOTHERSON", "bse": "517334", "name": "Samvardhana Motherson", "sector": "Auto"},
    {"symbol": "BOSCHLTD", "bse": "500530", "name": "Bosch", "sector": "Auto"},
    {"symbol": "BALKRISIND", "bse": "502355", "name": "Balkrishna Ind", "sector": "Auto"},
    {"symbol": "MRF", "bse": "500290", "name": "MRF", "sector": "Auto"},
    {"symbol": "APOLLOTYRE", "bse": "500877", "name": "Apollo Tyres", "sector": "Auto"},
    {"symbol": "AMBUJACEM", "bse": "500425", "name": "Ambuja Cements", "sector": "Cement"},
    {"symbol": "SHREECEM", "bse": "500387", "name": "Shree Cement", "sector": "Cement"},
    {"symbol": "ACC", "bse": "500410", "name": "ACC", "sector": "Cement"},
    {"symbol": "DALBHARAT", "bse": "542216", "name": "Dalmia Bharat", "sector": "Cement"},
    {"symbol": "INDHOTEL", "bse": "500850", "name": "Indian Hotels", "sector": "Hospitality"},
    {"symbol": "ASTRAL", "bse": "532830", "name": "Astral", "sector": "CapGoods"},
    {"symbol": "SUPREMEIND", "bse": "509930", "name": "Supreme Ind", "sector": "CapGoods"},
    {"symbol": "SOLARINDS", "bse": "532725", "name": "Solar Industries", "sector": "Defence"},
    {"symbol": "ESCORTS", "bse": "500495", "name": "Escorts Kubota", "sector": "Auto"},
    {"symbol": "CUMMINSIND", "bse": "500480", "name": "Cummins India", "sector": "CapGoods"},
]

# Deduplicate by symbol
_seen = set()
UNIQUE_STOCKS = []
for _s in STOCKS:
    if _s["symbol"] not in _seen:
        _seen.add(_s["symbol"])
        UNIQUE_STOCKS.append(_s)


def fetch_v8(sym: str, rng: str, interval: str) -> pd.DataFrame | None:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}"
    for attempt in range(2):
        try:
            r = requests.get(url, params={"range": rng, "interval": interval}, headers=HEADERS, timeout=12)
            if r.status_code != 200:
                time.sleep(0.3)
                continue
            j = r.json()
            res = j.get("chart", {}).get("result")
            if not res:
                return None
            ts = res[0].get("timestamp")
            q = res[0].get("indicators", {}).get("quote", [{}])[0]
            if not ts or not q.get("close"):
                return None
            idx = pd.to_datetime(ts, unit="s", utc=True).tz_convert(IST)
            df = pd.DataFrame(
                {
                    "Open": q.get("open"),
                    "High": q.get("high"),
                    "Low": q.get("low"),
                    "Close": q.get("close"),
                    "Volume": q.get("volume"),
                },
                index=idx,
            ).dropna(subset=["Open", "High", "Low", "Close"])
            df["Volume"] = df["Volume"].fillna(0)
            df["date"] = df.index.strftime("%Y-%m-%d")
            df["hm"] = df.index.strftime("%H:%M")
            return df
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    return None


def compute_rsi(s: pd.Series, p: int) -> pd.Series:
    d = s.diff()
    g = d.clip(lower=0).ewm(alpha=1.0 / p, adjust=False, min_periods=p).mean()
    l = (-d.clip(upper=0)).ewm(alpha=1.0 / p, adjust=False, min_periods=p).mean()
    return (100.0 - 100.0 / (1.0 + g / l.replace(0, np.nan))).fillna(50.0)


def compute_features(
    meta: dict[str, str],
    intra: pd.DataFrame,
    daily: pd.DataFrame | None,
    nifty_map: dict[str, dict[str, float]],
    vix_map: dict[str, dict[str, float]],
    inc_dates: set[str],
) -> list[dict[str, Any]]:
    sessions: dict[str, pd.DataFrame] = {}
    for dt, g in intra.groupby("date", sort=True):
        gs = g.sort_index()
        reg = gs[(gs["hm"] >= "09:15") & (gs["hm"] <= "15:29")]
        if len(reg) >= 12:
            sessions[str(dt)] = reg
    dates = sorted(sessions.keys())
    if len(dates) < 35:
        return []

    rows = []
    for dt in dates:
        reg = sessions[dt]
        rows.append({
            "date": dt,
            "Open": float(reg["Open"].iloc[0]),
            "High": float(reg["High"].max()),
            "Low": float(reg["Low"].min()),
            "Close": float(reg["Close"].iloc[-1]),
            "Volume": float(reg["Volume"].sum()),
        })
    di = pd.DataFrame(rows).set_index("date")
    if daily is not None and not daily.empty:
        dd = daily.drop_duplicates("date", keep="last").set_index("date")[["Open", "High", "Low", "Close", "Volume"]]
        earlier = dd[~dd.index.isin(di.index)]
        df = pd.concat([earlier, di]).sort_index()
        for dt in di.index:
            if df.loc[dt, "Volume"] <= 0 and dt in dd.index and dd.loc[dt, "Volume"] > 0:
                df.loc[dt, "Volume"] = dd.loc[dt, "Volume"]
        df["offClose"] = dd["Close"].reindex(df.index)
    else:
        df = di.copy()
        df["offClose"] = df["Close"]

    # Rich institutional indicators (ALL strictly causal up to Day T 15:30!)
    df["rsi2"] = compute_rsi(df["Close"], 2)
    df["rsi5"] = compute_rsi(df["Close"], 5)
    df["rsi14"] = compute_rsi(df["Close"], 14)
    df["sma20"] = df["Close"].rolling(20, min_periods=10).mean()
    df["std20"] = df["Close"].rolling(20, min_periods=10).std()
    df["ema9"] = df["Close"].ewm(span=9, adjust=False).mean()
    df["ema21"] = df["Close"].ewm(span=21, adjust=False).mean()
    df["sma50"] = df["Close"].rolling(50, min_periods=20).mean()
    df["bb_low"] = df["sma20"] - 2.0 * df["std20"]
    df["bb_up"] = df["sma20"] + 2.0 * df["std20"]
    df["bb_pctb"] = (df["Close"] - df["bb_low"]) / (df["bb_up"] - df["bb_low"]).replace(0, np.nan)
    df["zscore20"] = (df["Close"] - df["sma20"]) / df["std20"].replace(0, np.nan)
    # Stochastic %K (14) & Williams %R (14)
    ll14 = df["Low"].rolling(14, min_periods=7).min()
    hh14 = df["High"].rolling(14, min_periods=7).max()
    df["stoch_k"] = ((df["Close"] - ll14) / (hh14 - ll14).replace(0, np.nan)) * 100.0
    df["will_r"] = ((hh14 - df["Close"]) / (hh14 - ll14).replace(0, np.nan)) * -100.0
    # MFI / CCI proxy (TP zscore 14)
    tp = (df["High"] + df["Low"] + df["Close"]) / 3.0
    tp_ma = tp.rolling(14, min_periods=7).mean()
    tp_mad = tp.rolling(14, min_periods=7).apply(lambda x: float(np.mean(np.abs(x - np.mean(x)))), raw=True)
    df["cci14"] = (tp - tp_ma) / (0.015 * tp_mad.replace(0, np.nan))
    # ATR 14
    pc = df["Close"].shift(1)
    tr = pd.concat([(df["High"] - df["Low"]), (df["High"] - pc).abs(), (df["Low"] - pc).abs()], axis=1).max(axis=1)
    df["atr14"] = tr.ewm(alpha=1.0 / 14.0, adjust=False, min_periods=1).mean()
    df["atr_pct"] = (df["atr14"] / df["Close"]) * 100.0
    # Returns
    df["ret1"] = df["Close"].pct_change() * 100.0
    df["ret2"] = df["Close"].pct_change(2) * 100.0
    df["ret3"] = df["Close"].pct_change(3) * 100.0
    df["ret5"] = df["Close"].pct_change(5) * 100.0
    df["vol_med20"] = df["Volume"].shift(1).rolling(20, min_periods=10).median()
    # Overnight gap & causal 15D drift
    df["gap_in"] = ((df["Open"] - df["Close"].shift(1)) / df["Close"].shift(1)) * 100.0
    df["gap_drift15"] = df["gap_in"].rolling(15, min_periods=8).mean()
    # Rolling 20D historical flush bounce rate? (skip to avoid any leakage)

    out = []
    l30_hist: list[float] = []
    for i, dt in enumerate(dates):
        reg = sessions[dt]
        is_comp = reg["hm"].iloc[-1] >= "15:00" and dt not in inc_dates
        r = df.loc[dt]
        o, h, l, c, v = float(r["Open"]), float(r["High"]), float(r["Low"]), float(r["Close"]), float(r["Volume"])
        rng = max(h - l, 1e-6)
        typ = (reg["High"] + reg["Low"] + reg["Close"]) / 3.0
        vsum = float(reg["Volume"].sum())
        vwap = float((typ * reg["Volume"]).sum() / vsum) if vsum > 0 else float(typ.mean())
        vwap_d = (c - vwap) / vwap * 100.0
        clv = (c - l) / rng
        day_rng_pct = rng / max(c, 1e-6) * 100.0
        body_pct = (c - o) / max(o, 1e-6) * 100.0

        # Intraday closing buckets
        last30 = reg[reg["hm"] >= "15:00"]
        v30 = float(last30["Volume"].sum()) if not last30.empty else 0.0
        s30 = v30 / vsum if vsum > 0 else 0.08
        avg_s30 = float(np.mean(l30_hist[-20:])) if len(l30_hist) >= 5 else 0.14
        surge30 = s30 / max(avg_s30, 0.04)
        if is_comp:
            l30_hist.append(s30)

        p1400 = float(reg[reg["hm"] <= "14:00"]["Close"].iloc[-1]) if not reg[reg["hm"] <= "14:00"].empty else o
        p1445 = float(reg[reg["hm"] <= "14:45"]["Close"].iloc[-1]) if not reg[reg["hm"] <= "14:45"].empty else o
        p1500 = float(reg[reg["hm"] <= "15:00"]["Close"].iloc[-1]) if not reg[reg["hm"] <= "15:00"].empty else p1445
        drift_90m = (c - p1400) / p1400 * 100.0
        drift_45m = (c - p1445) / p1445 * 100.0
        drift_30m = (c - p1500) / p1500 * 100.0

        # Intraday RSI-6 proxy over 15m bars & bar-level down pressure
        bchg = reg["Close"] - reg["Open"]
        up_v = float(reg.loc[bchg >= 0, "Volume"].sum())
        dn_v = float(reg.loc[bchg < 0, "Volume"].sum())
        dn_vol_share = dn_v / max(up_v + dn_v, 1.0)
        consec_dn = 0
        for x in reversed(bchg.tolist()):
            if x < 0:
                consec_dn += 1
            else:
                break
        # Closing bar volume vs median bar volume
        v15 = float(reg["Volume"].iloc[-1])
        med_bv = float(reg["Volume"].median()) if len(reg) > 3 else 1.0
        close_bv_r = v15 / max(med_bv, 1.0)
        # Drop relative to ATR
        atr_pct = float(r["atr_pct"]) if pd.notna(r["atr_pct"]) else 2.0
        late_atr = drift_45m / max(atr_pct, 0.5)
        vwap_atr = vwap_d / max(atr_pct, 0.5)

        vmed = float(r["vol_med20"]) if pd.notna(r["vol_med20"]) and r["vol_med20"] > 0 else v
        rvol = min(v / max(vmed, 1.0), 8.0)

        # Benchmarks
        nm = nifty_map.get(dt, {})
        vm = vix_map.get(dt, {})
        n_ret1 = nm.get("ret1", 0.0)
        n_clv = nm.get("clv", 0.5)
        vix = vm.get("close", 14.0)
        ret1 = float(r["ret1"]) if pd.notna(r["ret1"]) else 0.0
        off_c = float(r["offClose"]) if pd.notna(r["offClose"]) else c

        # Next day outcome
        nd = None
        if i + 1 < len(dates):
            ndt = dates[i + 1]
            nreg = sessions[ndt]
            b915 = nreg[nreg["hm"] == "09:15"]
            ex930 = float(b915["Close"].iloc[0]) if not b915.empty else float(nreg["Close"].iloc[0])
            op915 = float(b915["Open"].iloc[0]) if not b915.empty else float(nreg["Open"].iloc[0])
            bars = [[hm, round(float(bo), 2), round(float(bh), 2), round(float(bl), 2), round(float(bc), 2)] for hm, bo, bh, bl, bc in zip(nreg["hm"], nreg["Open"], nreg["High"], nreg["Low"], nreg["Close"])]
            nd = {
                "date": ndt,
                "open": round(op915, 2),
                "exit930": round(ex930, 2),
                "high": round(float(nreg["High"].max()), 2),
                "low": round(float(nreg["Low"].min()), 2),
                "close": round(float(nreg["Close"].iloc[-1]), 2),
                "bars": bars,
            }

        out.append({
            "date": dt,
            "isComplete": is_comp,
            "open": round(o, 2),
            "high": round(h, 2),
            "low": round(l, 2),
            "close": round(c, 2),
            "offClose": round(off_c, 2),
            "volume": int(v),
            "turnoverCr": round(c * v / 1e7, 1),
            "clv": round(clv, 4),
            "dayRngPct": round(day_rng_pct, 2),
            "bodyPct": round(body_pct, 2),
            "vwap": round(vwap, 2),
            "vwapD": round(vwap_d, 3),
            "vwapAtr": round(vwap_atr, 3),
            "drift90": round(drift_90m, 3),
            "drift45": round(drift_45m, 3),
            "drift30": round(drift_30m, 3),
            "lateAtr": round(late_atr, 3),
            "rvol": round(rvol, 3),
            "surge30": round(surge30, 3),
            "closeBvR": round(min(close_bv_r, 12.0), 2),
            "dnVolShare": round(dn_vol_share, 3),
            "consecDn": consec_dn,
            "ret1": round(ret1, 2),
            "ret2": round(float(r["ret2"]) if pd.notna(r["ret2"]) else 0.0, 2),
            "ret3": round(float(r["ret3"]) if pd.notna(r["ret3"]) else 0.0, 2),
            "ret5": round(float(r["ret5"]) if pd.notna(r["ret5"]) else 0.0, 2),
            "rsi2": round(float(r["rsi2"]), 1),
            "rsi5": round(float(r["rsi5"]), 1),
            "rsi14": round(float(r["rsi14"]), 1),
            "bbPctB": round(float(r["bb_pctb"]) if pd.notna(r["bb_pctb"]) else 0.5, 3),
            "z20": round(float(r["zscore20"]) if pd.notna(r["zscore20"]) else 0.0, 2),
            "stochK": round(float(r["stoch_k"]) if pd.notna(r["stoch_k"]) else 50.0, 1),
            "willR": round(float(r["will_r"]) if pd.notna(r["will_r"]) else -50.0, 1),
            "cci14": round(float(r["cci14"]) if pd.notna(r["cci14"]) else 0.0, 1),
            "atrPct": round(atr_pct, 2),
            "aboveSma50": int(pd.notna(r["sma50"]) and c >= float(r["sma50"])),
            "aboveEma21": int(c >= float(r["ema21"])),
            "gapDrift15": round(float(r["gap_drift15"]) if pd.notna(r["gap_drift15"]) else 0.0, 3),
            "rsNifty": round(ret1 - n_ret1, 2),
            "nRet1": round(n_ret1, 2),
            "nClv": round(n_clv, 3),
            "vix": round(vix, 2),
            "nextDay": nd,
        })
    return out


def main() -> None:
    now_ist = datetime.now(IST)
    inc_dates = set()
    if now_ist.weekday() < 5 and (now_ist.hour < 15 or (now_ist.hour == 15 and now_ist.minute < 30)):
        inc_dates.add(now_ist.date().isoformat())

    print(f"=== Fast v8 fetch for {len(UNIQUE_STOCKS)} liquid NSE/BSE stocks @ {now_ist.strftime('%Y-%m-%d %H:%M IST')} ===")
    nifty_df = fetch_v8("^NSEI", "1y", "1d")
    vix_df = fetch_v8("^INDIAVIX", "1y", "1d")
    nifty_map = {}
    if nifty_df is not None:
        nd = nifty_df.drop_duplicates("date", keep="last").set_index("date")
        nd["ret1"] = nd["Close"].pct_change() * 100.0
        for dt, r in nd.iterrows():
            rng = max(float(r["High"] - r["Low"]), 1e-6)
            nifty_map[str(dt)] = {
                "ret1": float(r["ret1"]) if pd.notna(r["ret1"]) else 0.0,
                "clv": float((r["Close"] - r["Low"]) / rng),
                "close": float(r["Close"]),
            }
    vix_map = {}
    if vix_df is not None:
        vd = vix_df.drop_duplicates("date", keep="last").set_index("date")
        for dt, r in vd.iterrows():
            vix_map[str(dt)] = {"close": float(r["Close"])}

    def work(m: dict[str, str]):
        tk = f"{m['symbol']}.NS"
        intra = fetch_v8(tk, "60d", "15m")
        if intra is None or len(intra) < 400:
            return None
        daily = fetch_v8(tk, "1y", "1d")
        sess = compute_features(m, intra, daily, nifty_map, vix_map, inc_dates)
        if not sess:
            return None
        comp = [s for s in sess if s["isComplete"]]
        if len(comp) < 35:
            return None
        return {
            "symbol": m["symbol"],
            "bseCode": m["bse"],
            "name": m["name"],
            "sector": m["sector"],
            "latestCompleteDate": comp[-1]["date"],
            "sessions": sess,
        }

    results = []
    done = 0
    with ThreadPoolExecutor(max_workers=10) as ex:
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
    for st in results:
        for s in st["sessions"]:
            if s["isComplete"]:
                dc[s["date"]] = dc.get(s["date"], 0) + 1
    common = sorted([d for d, cnt in dc.items() if cnt >= len(results) * 0.75])
    bt_dates = common[:-1]

    out = Path("scripts/nifty200_cache.json")
    payload = {
        "generatedAtIst": now_ist.strftime("%Y-%m-%d %H:%M IST"),
        "universeCount": len(results),
        "latestCompleteDate": common[-1],
        "backtestDates": bt_dates,
        "stocks": results,
    }
    out.write_text(json.dumps(payload, separators=(",", ":")))
    print(f"=== SAVED {len(results)} stocks × {len(bt_dates)} trading days ({bt_dates[0]} → {bt_dates[-1]}) | {out.stat().st_size/1024:.0f} KB ===")


if __name__ == "__main__":
    main()
