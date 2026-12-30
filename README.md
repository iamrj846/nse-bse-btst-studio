# CloseEdge — NSE & BSE BTST Trading

Fast, simple, zero-rate-limit **Buy Today, Sell Tomorrow (BTST)** web app for **107 liquid Indian NSE & BSE stocks** (long-only cash equity).

## Verified Strategy (Strict Closing-Flush Snapback)
Tested chronologically across **107 liquid NSE/BSE stocks × 58 completed trading days (`2026-10-01` → `2026-12-28`)** with conservative SL-first ordering inside 15-minute candles and full Indian delivery costs (**0.20% STT**, stamp duty, exchange & SEBI fees, 18% GST, ₹15.93 DP/sell, and 5 bps slippage):
1. **CLV ≤ 8%** (closed in bottom 8% of day's range)
2. **Late drop (14:45 → 15:30 IST) ≤ −0.35%**
3. **Below intraday VWAP ≥ 0.40%**
4. **RVOL ≥ 1.30x**
5. **Day range ≤ 6.0%** (avoids news blowups)
6. **Fundamental score ≥ 45**

- **Target +1.0% / Stop-Loss −1.2%:** `85.0%` gross / `82.5%` net win rate over last 30 trading days (n=40, PF `3.03`), `81.8%` gross / `80.5%` net over full 58 days (n=77, PF `2.30`).
- **9:30 AM Exit:** `77.5%` gross / `70.0%` net win rate over last 30 trading days (PF `3.80`).
- **Hybrid (9:30 AM + TP/SL):** `82.5%` gross / `77.5%` net win rate over last 30 trading days (PF `3.10`).

*(Also lets you switch to **Balanced Flush** or **Classic Green-Close Momentum** for side-by-side comparison.)*

## Disclaimer
Educational and quantitative research only — not SEBI-registered investment advice.
