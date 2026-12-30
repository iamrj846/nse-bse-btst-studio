# CloseEdge BTST — Simple NSE & BSE Next-Day Picks

Free, fast, zero-rate-limit static web app for long-only Indian cash-equity **BTST (Buy Today, Sell Tomorrow)** trading — exit strictly in the **next-morning `9:30–10:00 AM IST` window** (no target, no stop-loss, no short selling).

Live app: **https://iamrj846.github.io/nse-bse-btst-studio/**

## What's on the Website
1. **Best Picks for Next Trading Day** — ranked by calibrated win chance from our top 2-year performing stocks (or all 189 scanned NSE/BSE stocks), showing **Win Chance**, **2-Year Past Win Rate (with trade count)**, **Probable Buy Time & Price (`3:15–3:29 PM IST`)**, and **Next-Day Sell Time (`9:30–10:00 AM IST`)**.
2. **Check Any Past Date (2-Year Replay)** — pick any of the **486 out-of-sample trading days (`2025-01 → 2026-12`)** to replay that evening's picks and inspect exact next-morning gross return, broker charges, and net profit/loss (₹ and %).
3. **BTST Charges Calculator** — exact 2026 end-to-end buy + sell charge calculator (**Groww**, **Zerodha**, or **Custom** brokerage, NSE/BSE, Male/Female CDSL DP fee, STT, stamp duty, exchange fee, SEBI fee, IPFT, and 18% GST — excluding profit or loss).

## Model & 2-Year Out-of-Sample Validation
- **Data:** 189 clean liquid NSE/BSE stocks × 721 trading days (`2024-01-15 → 2026-12-29`, latest session `2026-12-30`; split-mismatched stocks like `BOSCHLTD` filtered automatically). Uses exact `15m` `9:30–10:00 AM` average where available (~60d) and `1h` `HLC3` morning proxy (`corr = 0.9749`) for older 2-year dates.
- **Model (`ENS3` Multi-Layer Super-Ensemble):**
  - 35% `BASE-28` (28 sign-consistent 2024/2025/2026 microstructure, cross-sectional Z, sector-relative, and Nifty close-divergence features) Market-Neutral Excess-Return Ridge + Logistic + L2 Logistic
  - 25% `FULL-58` (adds candlestick lower/upper wick, body ratio, multi-day returns, volume trend, Amihud shock, Nifty/VIX regime, causal 60d flush-bounce history) Linear Excess-Return + L2 Logistic
  - 20% Regularized `HistGradientBoostingClassifier` (`max_depth=4`, `min_samples_leaf=300`, `l2=50`)
  - 20% Regularized `HistGradientBoostingRegressor` (excess return, Platt-calibrated)
- **Strictly causal expanding quarterly walk-forward (`2025-01 → 2026-12`, 91,404 unseen stock-days, after Groww ₹1L `0.293%` round-trip cost):**
  - Baseline (all stocks): `50.7%` gross / `37.1%` net (`−0.258%`/trade, PF `0.55`)
  - `P ≥ 54%` (`n=878`, `277d`): **`68.8%` gross / `58.5%` net (`+0.313%`/trade, PF `1.67`)**
  - `P ≥ 58%` (`n=286`, `128d`): **`69.2%` gross / `61.2%` net (`+0.551%`/trade, PF `2.24`)**
  - `P ≥ 62%` (`n=96`, `49d`): **`75.0%` gross / `68.8%` net (`+0.761%`/trade, PF `3.34`)**

## Refreshing Data
GitHub Actions runs `scripts/fetch_2y_data.py` and `scripts/build_minimal_data.py` automatically on weekdays (`15:18 IST` & `16:05 IST`) and on demand via the header **Compute Next Picks** button (`workflow_dispatch`).

*Educational research only — not SEBI-registered investment advice. Overnight equity trades carry unbounded gap risk.*
