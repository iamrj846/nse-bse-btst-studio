# BTST Next-Day Pick — 3:25 PM to 9:07 AM IST

Free, fast, zero-rate-limit static web app for long-only Indian cash-equity **BTST (Buy Today, Sell Tomorrow)** trading — buy **`3:25–3:28 PM IST`**, exit in the next-morning **NSE Pre-Open Auction (`9:06–9:07:30 AM IST`, LIMIT sell order matching at official `Open` equilibrium price)**. No target, no stop-loss, no short selling.

Live app: **https://iamrj846.github.io/nse-bse-btst-studio/**

> **Important NSE Pre-Open rule (effective Sept 7, 2026):** Between `9:05–9:10 AM IST` (random close `9:08–9:10 AM`), **only LIMIT orders are accepted** — market orders are rejected after `9:05 AM`. Matched orders execute at the official opening price (`offOpen`).

## What's on the Website
- **Menu Bar:** Single **`Compute Next Picks`** button (no logo, no theme switcher, no token prompt — reloads the latest published snapshot).
1. **Best Pick for Next Trading Day** — **1 single stock** with the highest net-of-fees win chance from the qualifying 2-year pool (`≥20 trades` & `>80%` win rate; requires `≥5` stocks in the net pool so a lone outlier cannot force a weak daily pick), showing **Win Chance**, **2-Year Past Win Rate** (gross & net with exact trade counts), **Buy Time & Price (`3:25–3:28 PM IST`)**, and **Next-Day Sell Time (`9:06–9:07:30 AM IST`)**.
2. **Check Any Past Date** — single best pick replay across **486 out-of-sample trading days (`2025-01-01 → 2026-12-29`)** with exact official NSE `Open` exit price, Groww charges, net return %, and net ₹ profit/loss.
3. **Groww BTST Charges Calculator** — Groww-only exact 2026 end-to-end buy + sell delivery charges (brokerage, STT, stamp duty, exchange txn, SEBI, IPFT, Male/Female CDSL DP fee, and 18% GST — excluding profit or loss).

## Model & 2-Year Validation
- **Data:** 189 clean liquid NSE/BSE stocks × 721 trading days (`2024-01-15 → 2026-12-29`, latest session `2026-12-30`; split-mismatched tickers like `BOSCHLTD` filtered automatically). Exit prices use official NSE `1d` Open (`offOpen`).
- **Model (`ENS4` Multi-Layer Pre-Open Super-Ensemble):**
  - 25% `BASE-28` Market-Neutral Excess-Return Ridge + Logistic + L2 Logistic
  - 30% `FULL-62` (candlestick anatomy, volume trend, Nifty/VIX regime, flush breadth, causal 60d flush-bounce mean) Linear Stack
  - 25% Regularized `HistGradientBoostingClassifier` (`max_depth=4`, `min_samples_leaf=250`, `l2=40`)
  - 20% Regularized `HistGradientBoostingRegressor` (Platt-calibrated)
- **Expanding quarterly walk-forward (`2025-01-01 → 2026-12-29`, 486 unseen days, after Groww ₹1L `0.293%` round-trip cost):**
  - `AUC (net > 0.293%)`: **`0.6174`** (Baseline: `55.6%` gross / `32.8%` net, `−0.213%`/trade)
  - Qualifying stocks (`≥20` trades & `>80%` win rate): **`1` stock net** (`MRF`, `87.5%`, `n=24`) / **`26` stocks gross** (so the min-5 guard selects from the 26-stock `gross_80_20` pool)
  - Daily `#1` Pick (`All 189 stocks`, strictly causal): **`76.7%` gross / `64.8%` net (`+0.188%`/trade)** (`2025 NW: 68.3%`, `2026 NW: 61.3%`)
  - Daily `#1` Pick (`gross_80_20`, 26 stocks): **`84.2%` gross / `61.9%` net (`+0.234%`/trade)** *(note: 26-stock pool membership is measured over the full 2Y window)*

## Automated Schedule
GitHub Actions runs `scripts/fetch_2y_data.py` and `scripts/build_minimal_data.py` on weekdays at **`15:10 IST`**, **`15:17 IST`**, and **`15:35 IST`** (`40 9`, `47 9`, `5 10` UTC) ahead of the `3:25 PM IST` entry window.

*Educational research only — not SEBI-registered investment advice. Overnight equity trades carry unbounded gap risk.*
