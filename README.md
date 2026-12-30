# CloseEdge — NSE & BSE BTST Trading Studio

Fast, zero-rate-limit **Buy Today, Sell Tomorrow (BTST)** web application for liquid **NSE & BSE** stocks (long-only cash equity), hosted free on GitHub Pages.

## Key Features
- **9 Parallel Institutional Algorithms:**
  1. Closing Institutional Footprint (`CLV`, 3:00–3:30 PM IST volume surge, late drift, VWAP hold)
  2. Volume Anomaly & Accumulation (`RVOL`, up/down volume balance, 5-day accumulation, OBV slope, block spikes)
  3. Overnight Gap-Drift & Alpha vs Nifty 50 / Sensex
  4. Volatility Compression Breakout (`NR4`/`NR7`, Bollinger squeeze, 10D/20D high breakout)
  5. Quant Mean-Reversion Snapback (`RSI-2` washout inside uptrends + lower wick absorption)
  6. Fundamentals, Income & Profit Quality (`Revenue`/`PAT` growth, margins, `ROE`, `D/E`, `P/E`)
  7. News Sentiment & Event-Risk Guard (Yahoo Finance + Google News IN + upcoming earnings/ex-div dates)
  8. Market Regime & India VIX Gate
  9. **Liquidity-Provision Closing-Flush Snapback** (market-maker edge buying late-day sell-pressure discounts into the 9:30 AM rebound)
- **Exact Next-Day Exit Rules:** Switch instantly between **9:30 AM IST Exit**, **Target / Stop-Loss**, and **Hybrid (9:30 AM + TP/SL)** — compared side by side on the equity curve.
- **Realistic 30-Trading-Day Backtester:** Walks real 15-minute NSE/BSE intraday bars with SL-first tie-breaking and deducts **Indian delivery statutory charges** (0.1% STT buy + 0.1% STT sell, stamp duty, exchange fees, SEBI fee, 18% GST, DP charge ₹15.93, optional brokerage, and slippage).
- **Zero Rate Limits:** Pre-computed snapshot (`public/data/market-data.json`) runs 100% locally in your browser in milliseconds.

## Refreshing Data Locally
```bash
python3 -m pip install yfinance pandas numpy requests
python3 scripts/fetch_and_score.py
npm run build
```

## Disclaimer
For educational and quantitative research purposes only — not SEBI-registered investment advice.
