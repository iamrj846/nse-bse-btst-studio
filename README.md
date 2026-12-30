# BTST Next-Day Pick — 3:25 PM to 9:07 AM IST

Free, fast static web app for long-only Indian cash-equity **BTST (Buy Today, Sell Tomorrow)** trading — buy **`3:25–3:28 PM IST`**, sell next morning in the **NSE Pre-Open Auction (`9:06–9:07:30 AM IST`, LIMIT sell order matching at official `Open` price)**. No target, no stop-loss, no short selling.

Live app: **https://iamrj846.github.io/nse-bse-btst-studio/**

> **NSE Pre-Open rule (Sept 7, 2026):** Between `9:05–9:10 AM IST`, only **LIMIT** orders are accepted (market orders are rejected after `9:05 AM`). Matched orders execute at the official opening price (`offOpen`).

## What's on the Website
- **Menu Bar:** Last refreshed time, **Last 60 Days** net **Avg Profit**, **Avg Loss**, **Total P/L**, and **`Compute Next Picks`**.
1. **Best Pick for Next Trading Day** — single highest-ranked stock (`3:25–3:28 PM IST` buy → `9:06–9:07:30 AM IST` LIMIT sell), with calibrated win chance and 2-year past win rate.
2. **Check Any Past Date** — single daily pick replay across **486 unseen days (`2025-01-01 → 2026-12-29`)** after Groww charges.
3. **Groww BTST Charges Calculator** — collapsed by default; expand to estimate exact Groww end-to-end buy + sell charges (excl. P&L).

## Model & 2-Year Out-of-Sample Results (`ENS5`)
- **5 Equal-Weight (20% each) Orthogonal Families**, blended via daily cross-sectional z-scores (`atrPct ≤ 4.0%` tail-risk guard), using **split-adjusted official `1d` overnight drift** (`offOpen / offClose.shift(1)`) and **162 causal features** (including `residD15`, `amihudSigned15`, `div15XnClv`, `resid15Xvol`, Lou-Polk-Skouras overnight persistence, calendar/SIP/expiry):
  - `20%` `LR-365` (recency-weighted L2 Logistic, `hl=365d`, `SUPER-162`)
  - `20%` `LR-RankXS` (recency-weighted L2 Logistic, `hl=180d`, `RANK-135`, excess `>0.20%`)
  - `20%` `XS-Ridge` (unweighted L2 Excess-Return Ridge, `RANK-135`)
  - `20%` `MLP-3` (3-seed bagged `(32,16)` Neural Network, `SUPER-162`)
  - `20%` `HGB-3` (3-seed bagged shallow `HistGradientBoostingClassifier`, `depth=3`, `hl=270d`)
- **Strictly causal expanding quarterly walk-forward (`2025-01-01 → 2026-12-29`, 486 unseen days, net of Groww ₹1L `0.293%` fees):**
  - `AUC (net > 0.293%)`: **`0.6339`** (up from `0.6163`)
  - **2 Years:** **`79.4%` gross / `66.0%` net** (`321/486`), Avg Profit **`+0.71%`**, Avg Loss **`−0.72%`**, Total **`+107.5%`**, PF **`1.90`**, Max DD **`−9.2%`**
  - **2025:** **`69.1%` net**, **`+67.8%`**, PF **`2.41`** | **2026:** **`62.9%` net**, **`+39.8%`**, PF **`1.56`**
  - **Last 60 Days:** **`63.3%` net** (`38/60`), Avg Profit **`+0.74%`**, Avg Loss **`−0.55%`**, Total **`+15.9%`**, PF **`2.32`**

## Automated Refresh
GitHub Actions runs `scripts/fetch_2y_data.py` (with live Yahoo `regularMarketPrice`/`volume` for today's `forwardDate`) and `scripts/build_minimal_data.py` Mon–Fri at **`15:10`, `15:17`, `15:23`, and `15:35 IST`**.

*Educational research only — not SEBI-registered investment advice. Overnight equity positions carry unbounded gap risk.*
