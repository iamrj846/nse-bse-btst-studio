import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { computeIndianDeliveryCharges } from '../engine/btstEngine';
import type { MarketDataset, StrategyConfig } from '../types';
import { formatInr } from '../utils/format';

interface WorkflowViewProps {
  dataset: MarketDataset;
  cfg: StrategyConfig;
}

export function WorkflowView({ dataset, cfg }: WorkflowViewProps) {
  const [sampleSize, setSampleSize] = useState(100000);
  const breakdown = computeIndianDeliveryCharges(
    sampleSize,
    sampleSize,
    dataset.chargesModel,
    cfg.brokerageMode,
    cfg.slippageBpsRoundTrip
  );

  return (
    <div className="panel-stack">
      <div className="two-col">
        {/* Daily Repeatable SOP */}
        <section className="surface-card">
          <h2 className="card-title" style={{ marginBlockEnd: '0.25rem' }}>
            Daily Repeatable BTST Execution SOP (IST)
          </h2>
          <p className="card-desc" style={{ marginBlockEnd: '0.9rem' }}>
            Long-only CNC / Delivery workflow — strictly follows NSE &amp; BSE cash rules.
          </p>
          <ol className="checklist">
            <li className="check-step">
              <span className="step-time">15:05 IST</span>
              <div>
                <strong>Check Market Regime &amp; India VIX:</strong> Confirm Nifty 50 isn’t breaking down hard and check
                whether the Regime Gate recommends 1.0x full size or reduced deployment.
              </div>
            </li>
            <li className="check-step">
              <span className="step-time">15:10 IST</span>
              <div>
                <strong>Review Top Candidates &amp; Event Risks:</strong> Open <em>Today’s Picks</em>, exclude any stock
                with earnings/results or ex-dividend inside 0–3 days, and check latest news headlines.
              </div>
            </li>
            <li className="check-step">
              <span className="step-time">15:18 IST</span>
              <div>
                <strong>Verify Intraday Volume &amp; Close Bid:</strong> Only enter stocks holding near day highs (CLV
                ≥ 60%), above VWAP, with confirming late-session volume — avoid illiquid spikes.
              </div>
            </li>
            <li className="check-step">
              <span className="step-time">15:22–15:29</span>
              <div>
                <strong>Place CNC Delivery Buy Orders:</strong> Split capital evenly across Top {cfg.topNPerDay} picks
                using Limit orders near ask (avoid blind Market orders at 15:29 if spreads widen).
              </div>
            </li>
            <li className="check-step">
              <span className="step-time">Next 09:15</span>
              <div>
                <strong>Opening Bell Check (Hybrid / TP-SL):</strong> Pre-set GTT / Limit target &amp; stop-loss
                alerts. Watch for gap-downs below SL or gap-ups right past target.
              </div>
            </li>
            <li className="check-step">
              <span className="step-time">Next 09:30</span>
              <div>
                <strong>Timed Exit Rule:</strong> Under <em>9:30 AM Exit</em> or <em>Hybrid</em> mode, close remaining
                positions around 9:30 AM IST — avoiding midday chop and freeing margin for the next cycle.
              </div>
            </li>
          </ol>
        </section>

        {/* Indian Fee & Break-Even Calculator */}
        <section className="surface-card">
          <h2 className="card-title" style={{ marginBlockEnd: '0.25rem' }}>
            Indian BTST Statutory Cost Calculator
          </h2>
          <p className="card-desc" style={{ marginBlockEnd: '0.85rem' }}>
            Why most naive BTST backtests lie: delivery equity incurs <strong>0.1% STT on BOTH buy &amp; sell</strong>{' '}
            (0.2% total), plus stamp duty, GST &amp; DP charges.
          </p>

          <div className="field" style={{ marginBlockEnd: '0.9rem' }}>
            <label htmlFor="fee-size">Position Size per Trade (₹)</label>
            <input
              id="fee-size"
              type="number"
              className="input input-num"
              style={{ inlineSize: 160 }}
              min={10000}
              max={5000000}
              step={10000}
              value={sampleSize}
              onChange={(e) => setSampleSize(Math.max(10000, Number(e.target.value) || 100000))}
            />
          </div>

          <div tabIndex={0} role="region" aria-label="Round-trip Indian BTST charge breakdown" className="table-wrapper">
            <table className="data-table" style={{ minInlineSize: 340 }}>
              <thead>
                <tr>
                  <th scope="col">Charge Component</th>
                  <th scope="col" className="num">Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Brokerage ({cfg.brokerageMode === 'zero_delivery' ? '₹0 Delivery' : '₹20/order cap'})</td>
                  <td className="num mono">{breakdown.brokerage.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>STT (0.1% Buy + 0.1% Sell)</td>
                  <td className="num mono">{breakdown.stt.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>Exchange Txn (NSE ~0.00297% each side)</td>
                  <td className="num mono">{breakdown.exchangeTxn.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>Stamp Duty (0.015% Buy side)</td>
                  <td className="num mono">{breakdown.stampDuty.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>SEBI Turnover Fees</td>
                  <td className="num mono">{breakdown.sebiFees.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>GST (18% on brokerage + exch + SEBI)</td>
                  <td className="num mono">{breakdown.gst.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>DP Charge (on Sell, approx.)</td>
                  <td className="num mono">{breakdown.dpCharge.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>Est. Slippage ({cfg.slippageBpsRoundTrip} bps round-trip)</td>
                  <td className="num mono">{breakdown.slippage.toFixed(2)}</td>
                </tr>
                <tr style={{ background: 'var(--surface-subtle)', fontWeight: 700 }}>
                  <th scope="row">Total Break-Even Move</th>
                  <td className="num mono tone-warn">
                    {formatInr(breakdown.total)} ({breakdown.totalPct.toFixed(3)}%)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Zero-Rate-Limit Architecture & Disclosures */}
      <section className="surface-card">
        <h2 className="card-title" style={{ marginBlockEnd: '0.5rem' }}>
          Zero-Rate-Limit Architecture &amp; Important Disclaimers
        </h2>
        <div className="two-col" style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          <div>
            <h3 style={{ margin: '0 0 0.35rem', fontSize: '0.9rem', color: 'var(--text)' }}>
              How this stays fast &amp; free forever
            </h3>
            <p style={{ margin: '0 0 0.55rem' }}>
              Instead of hammering third-party APIs from your browser (which causes rate limits, CORS errors, and slow
              loads), CloseEdge ships a pre-computed static market snapshot (<code>market-data.json</code>) containing real
              NSE/BSE 15-minute intraday bars, 6-month daily indicators, quarterly financials, upcoming earnings dates, and
              news. All ranking, weight tuning, and 30-day backtests execute locally in your browser in milliseconds.
            </p>
            <p style={{ margin: 0 }}>
              <strong>Auto-refresh pipeline:</strong> Includes <code>scripts/fetch_and_score.py</code> and a GitHub
              Actions workflow that can automatically refresh the static JSON and redeploy GitHub Pages every weekday for
              ₹0.
            </p>
          </div>

          <div className="notice warn">
            <ShieldAlert size={18} aria-hidden="true" style={{ flex: 'none', marginBlockStart: 2 }} />
            <div>
              <strong>Educational &amp; Research Disclaimer:</strong> CloseEdge is an analytical software tool — not
              SEBI-registered investment advice. Stock trading involves substantial risk of capital loss, including
              overnight gap-down risk beyond stop-loss prices. Historical backtest results (especially over a short
              30-day window) do not guarantee future performance. Always verify live quotes, broker BTST/MTF rules, and
              corporate filings before placing real orders.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
