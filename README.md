# CloseEdge BTST

Ultra-minimal, zero-rate-limit **NSE & BSE BTST** web app covering **192 liquid Indian stocks**.

## Only 2 Sections
1. **Eligible Stocks (≥80% Net Win Rate)** — Table of stocks that achieved ≥80% net win rate over the last 30 or 58 trading days after Indian delivery costs (**0.20% STT**, stamp duty, exchange & SEBI fees, 18% GST, ₹15.93 DP/sell, 5 bps slippage), showing **Win Rate**, **Wins / Trades**, **Avg Profit (Win Days)**, **Avg Loss (Loss Days)**, and **Net Avg / Trade**.
2. **Best Picks for Next Trading Day** — Ranked strictly from Section 1's eligible stocks by out-of-sample calibrated win probability, with **Entry Price**, **Target Exit**, **Stop-Loss**, and key signals.

Includes a **Compute Next Picks** button (plus automated Mon–Fri `15:18 IST` & `16:05 IST` GitHub Actions refreshes).

## Recursive Optimization Summary (Strict IS 28d → OOS 30d, 11,136 Stock-Days)
- Model: Regularized L2 Logistic Regression over 29 indicators & interactions (ATR-normalized late flush, VWAP distance, CLV, Nifty closing divergence, RVOL, consecutive red 15m bars, RSI-2, Bollinger %B, India VIX, etc.).
- `TP +0.7% / SL −2.0%` @ `P ≥ 0.74`: **81.8% gross / 80.7% net win** (`n=545`, PF `1.58`).
- `TP +0.7% / SL −2.0%` @ `P ≥ 0.80`: **87.9% gross / 87.9% net win** (`n=140`, PF `2.66`, `+0.406%` net/trade).

Educational research only — not SEBI-registered investment advice.
