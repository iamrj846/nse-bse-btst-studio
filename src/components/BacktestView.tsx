import { useMemo, useState } from 'react';
import { AlertCircle, Clock, Download, Target, Zap } from 'lucide-react';
import { computeMicrostructureDiagnostic, exportTradesCsv } from '../engine/btstEngine';
import type { BacktestSummary, ExitMode, MarketDataset, StrategyConfig } from '../types';
import {
  formatInr,
  formatPrice,
  formatShortDate,
  formatSignedInr,
  formatSignedPct,
} from '../utils/format';
import { EquityComparisonChart } from './Charts';

interface BacktestViewProps {
  dataset: MarketDataset;
  cfg: StrategyConfig;
  onUpdateCfg: (patch: Partial<StrategyConfig>) => void;
  btTime930: BacktestSummary;
  btTargetSl: BacktestSummary;
  btHybrid: BacktestSummary;
  onOpenSymbol: (symbol: string) => void;
}

export function BacktestView({
  dataset,
  cfg,
  onUpdateCfg,
  btTime930,
  btTargetSl,
  btHybrid,
  onOpenSymbol,
}: BacktestViewProps) {
  const [reasonFilter, setReasonFilter] = useState('ALL');
  const [symbolFilter, setSymbolFilter] = useState('');

  const active =
    cfg.exitMode === 'time_930' ? btTime930 : cfg.exitMode === 'target_sl' ? btTargetSl : btHybrid;

  const modes: { mode: ExitMode; label: string; Icon: typeof Clock; summary: BacktestSummary; hint: string }[] = [
    {
      mode: 'hybrid_930_tpsl',
      label: 'Hybrid (9:30 + TP/SL)',
      Icon: Zap,
      summary: btHybrid,
      hint: 'Hits TP/SL in 9:15–9:30 bar, else exits 9:30 AM',
    },
    {
      mode: 'time_930',
      label: '9:30 AM Exit',
      Icon: Clock,
      summary: btTime930,
      hint: 'Pure overnight close → 9:30 AM IST next day',
    },
    {
      mode: 'target_sl',
      label: 'Target / Stop-Loss',
      Icon: Target,
      summary: btTargetSl,
      hint: 'Walks every 15m candle till TP, SL, or 3:30 PM',
    },
  ];

  const windowSlice = dataset.backtestDates.slice(-cfg.windowDays);
  const diag = useMemo(
    () => computeMicrostructureDiagnostic(dataset, cfg.windowDays),
    [dataset, cfg.windowDays]
  );

  const visibleTrades = useMemo(() => {
    const q = symbolFilter.trim().toLowerCase();
    return active.trades.filter((t) => {
      if (reasonFilter !== 'ALL' && t.exitReason !== reasonFilter) return false;
      if (q && !t.symbol.toLowerCase().includes(q) && !t.sector.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [active.trades, reasonFilter, symbolFilter]);

  return (
    <div className="panel-stack">
      {/* Side-by-side comparison cards */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Last {windowSlice.length} Trading Days Backtest Comparison ({formatShortDate(windowSlice[0])} →{' '}
              {formatShortDate(windowSlice[windowSlice.length - 1])})
            </h2>
            <p className="card-desc">
              Click any exit rule below to inspect its exact trade ledger. Every simulation uses{' '}
              <strong>real 15-minute NSE/BSE bars</strong>, strictly causal Day-T signals, SL-first tie-breaking inside
              candles, and deducts <strong>STT (0.2%), stamp duty, exchange fees, GST, DP ₹15.93 &amp; slippage</strong>.
            </p>
          </div>
        </div>

        <div className="three-col">
          {modes.map(({ mode, label, Icon, summary, hint }) => (
            <button
              key={mode}
              type="button"
              className="compare-card"
              aria-pressed={cfg.exitMode === mode}
              onClick={() => onUpdateCfg({ exitMode: mode })}
            >
              <div className="compare-card-top">
                <h3 className="compare-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Icon size={15} aria-hidden="true" />
                  {label}
                </h3>
                <span className={`badge ${summary.netReturnPct >= 0 ? 'badge-gain' : 'badge-loss'}`}>
                  {summary.netReturnPct >= 0 ? '▲' : '▼'} {formatSignedPct(summary.netReturnPct)}
                </span>
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{hint}</div>
              <div className="compare-metrics">
                <div>
                  <div className="cm-label">Net P&amp;L</div>
                  <div className={`cm-val ${summary.netPnlInr >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                    {formatSignedInr(summary.netPnlInr)}
                  </div>
                </div>
                <div>
                  <div className="cm-label">Win Rate</div>
                  <div className="cm-val">{summary.winRatePct}%</div>
                </div>
                <div>
                  <div className="cm-label">Prof. Factor</div>
                  <div className="cm-val">{summary.profitFactor.toFixed(2)}</div>
                </div>
                <div>
                  <div className="cm-label">Gross %</div>
                  <div className="cm-val">{formatSignedPct(summary.grossReturnPct)}</div>
                </div>
                <div>
                  <div className="cm-label">Max DD</div>
                  <div className="cm-val tone-loss">−{summary.maxDrawdownPct}%</div>
                </div>
                <div>
                  <div className="cm-label">Trades</div>
                  <div className="cm-val">{summary.totalTrades}</div>
                </div>
              </div>
            </button>
          ))}
        </div>

        <div className="notice info" style={{ marginBlockStart: '0.9rem' }}>
          <AlertCircle size={17} aria-hidden="true" style={{ flex: 'none', marginBlockStart: 2 }} />
          <div>
            <strong>Empirical Discovery ({diag.sampleSize} stock-days in window):</strong> Retail-style extended green
            closes (<strong>CLV ≥ 78%</strong>, n={diag.highClvCount}) averaged{' '}
            <strong className={diag.highClvAvg930Pct >= 0 ? 'tone-gain mono' : 'tone-loss mono'}>
              {formatSignedPct(diag.highClvAvg930Pct)}
            </strong>{' '}
            ({diag.highClvWinPct}% win) by 9:30 AM. Institutional liquidity-provision flushes (<strong>CLV ≤ 22%</strong>,
            n={diag.lowClvCount}) averaged{' '}
            <strong className={diag.lowClvAvg930Pct >= 0 ? 'tone-gain mono' : 'tone-loss mono'}>
              {formatSignedPct(diag.lowClvAvg930Pct)}
            </strong>{' '}
            ({diag.lowClvWinPct}% win), while late 2:45→3:30 PM drops (≤ −0.35%, n={diag.lateDumpCount}) averaged{' '}
            <strong className={diag.lateDumpAvg930Pct >= 0 ? 'tone-gain mono' : 'tone-loss mono'}>
              {formatSignedPct(diag.lateDumpAvg930Pct)}
            </strong>{' '}
            ({diag.lateDumpWinPct}% win) — a <strong className="mono">{formatSignedPct(diag.spreadPct)}</strong> gross edge
            before India’s ~0.29% delivery STT + slippage hurdle.
          </div>
        </div>
      </section>

      {/* Live Backtest Parameter Controls */}
      <section className="surface-card">
        <h2 className="card-title" style={{ marginBlockEnd: '0.75rem' }}>
          Instant Backtest Controls (Recomputes in &lt;5ms locally)
        </h2>
        <div className="filter-row">
          <div className="field">
            <label htmlFor="bt-capital">Total Capital (₹)</label>
            <input
              id="bt-capital"
              type="number"
              className="input input-num"
              min={25000}
              max={50000000}
              step={25000}
              value={cfg.capitalTotalInr}
              onChange={(e) => onUpdateCfg({ capitalTotalInr: Math.max(25000, Number(e.target.value) || 500000) })}
            />
          </div>

          <div className="field">
            <label htmlFor="bt-topn">Max Picks / Day</label>
            <select
              id="bt-topn"
              className="select"
              value={cfg.topNPerDay}
              onChange={(e) => onUpdateCfg({ topNPerDay: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                <option key={n} value={n}>
                  Top {n}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="bt-minscore">Min Consensus Score</label>
            <input
              id="bt-minscore"
              type="number"
              className="input input-num"
              min={0}
              max={85}
              step={2}
              value={cfg.minScore}
              onChange={(e) => onUpdateCfg({ minScore: Math.max(0, Math.min(85, Number(e.target.value) || 0)) })}
            />
          </div>

          <div className="field">
            <label htmlFor="bt-tmode">Target / SL Mode</label>
            <select
              id="bt-tmode"
              className="select"
              value={cfg.targetMode}
              onChange={(e) => onUpdateCfg({ targetMode: e.target.value as 'fixed_pct' | 'atr_scaled' })}
            >
              <option value="fixed_pct">Fixed %</option>
              <option value="atr_scaled">ATR(14)-Scaled</option>
            </select>
          </div>

          {cfg.targetMode === 'fixed_pct' ? (
            <>
              <div className="field">
                <label htmlFor="bt-tp">Target %</label>
                <input
                  id="bt-tp"
                  type="number"
                  className="input input-num"
                  style={{ inlineSize: 82 }}
                  min={0.5}
                  max={6}
                  step={0.1}
                  value={cfg.targetPct}
                  onChange={(e) => onUpdateCfg({ targetPct: Math.max(0.4, Number(e.target.value) || 1.6) })}
                />
              </div>
              <div className="field">
                <label htmlFor="bt-sl">Stop-Loss %</label>
                <input
                  id="bt-sl"
                  type="number"
                  className="input input-num"
                  style={{ inlineSize: 82 }}
                  min={0.3}
                  max={4}
                  step={0.1}
                  value={cfg.stopLossPct}
                  onChange={(e) => onUpdateCfg({ stopLossPct: Math.max(0.3, Number(e.target.value) || 1.0) })}
                />
              </div>
            </>
          ) : (
            <>
              <div className="field">
                <label htmlFor="bt-atrtp">Target ATR×</label>
                <input
                  id="bt-atrtp"
                  type="number"
                  className="input input-num"
                  style={{ inlineSize: 82 }}
                  min={0.4}
                  max={2.5}
                  step={0.1}
                  value={cfg.atrTargetMult}
                  onChange={(e) => onUpdateCfg({ atrTargetMult: Math.max(0.3, Number(e.target.value) || 0.9) })}
                />
              </div>
              <div className="field">
                <label htmlFor="bt-atrsl">Stop ATR×</label>
                <input
                  id="bt-atrsl"
                  type="number"
                  className="input input-num"
                  style={{ inlineSize: 82 }}
                  min={0.2}
                  max={2.0}
                  step={0.1}
                  value={cfg.atrStopMult}
                  onChange={(e) => onUpdateCfg({ atrStopMult: Math.max(0.2, Number(e.target.value) || 0.6) })}
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="bt-brok">Brokerage Model</label>
            <select
              id="bt-brok"
              className="select"
              value={cfg.brokerageMode}
              onChange={(e) => onUpdateCfg({ brokerageMode: e.target.value as 'zero_delivery' | 'flat_20' })}
            >
              <option value="zero_delivery">₹0 Delivery (Zerodha/Groww)</option>
              <option value="flat_20">₹20 Flat / 0.03% Cap</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="bt-slip">Slippage (bps)</label>
            <input
              id="bt-slip"
              type="number"
              className="input input-num"
              style={{ inlineSize: 78 }}
              min={0}
              max={40}
              step={1}
              value={cfg.slippageBpsRoundTrip}
              onChange={(e) => onUpdateCfg({ slippageBpsRoundTrip: Math.max(0, Number(e.target.value) || 0) })}
            />
          </div>

          <div className="field">
            <label htmlFor="bt-window">Lookback Window</label>
            <select
              id="bt-window"
              className="select"
              value={cfg.windowDays}
              onChange={(e) => onUpdateCfg({ windowDays: Number(e.target.value) })}
            >
              <option value={30}>Last 30 Trading Days</option>
              <option value={21}>Last 21 Trading Days (~30 Cal Days)</option>
              <option value={15}>Last 15 Trading Days</option>
              <option value={10}>Last 10 Trading Days</option>
            </select>
          </div>

          <label className="checkbox-label" htmlFor="chk-regime">
            <input
              id="chk-regime"
              type="checkbox"
              checked={cfg.useRegimeSizing}
              onChange={(e) => onUpdateCfg({ useRegimeSizing: e.target.checked })}
            />
            Regime sizing (VIX gate)
          </label>
        </div>
      </section>

      {/* Equity Curve + Active Mode Stats */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Equity Curve Overlay vs Nifty 50 Benchmark</h2>
            <p className="card-desc">Hover or drag across the chart to inspect exact daily net portfolio value across all 3 exit strategies.</p>
          </div>
        </div>
        <EquityComparisonChart
          time930={btTime930}
          targetSl={btTargetSl}
          hybrid={btHybrid}
          initialCapital={cfg.capitalTotalInr}
        />

        <div className="kpi-grid" style={{ marginBlockStart: '1rem' }}>
          <div className="kpi-box">
            <span className="kpi-label">Active Net Return</span>
            <span className={`kpi-value ${active.netReturnPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>
              {formatSignedPct(active.netReturnPct)}
            </span>
            <span className="kpi-sub">Alpha vs Nifty: {formatSignedPct(active.alphaPct)}</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Avg Gross / Net Trade</span>
            <span className="kpi-value">
              {formatSignedPct(active.avgGrossPct)} / {formatSignedPct(active.avgNetPct)}
            </span>
            <span className="kpi-sub">Expectancy: {formatSignedPct(active.expectancyPct)} / trade</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Total Charges &amp; Slip</span>
            <span className="kpi-value tone-warn">{formatInr(active.totalChargesInr)}</span>
            <span className="kpi-sub">Across {active.totalTrades} round-trip BTST trades</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Sharpe (Ann.)</span>
            <span className="kpi-value">{active.sharpeAnnualized.toFixed(2)}</span>
            <span className="kpi-sub">
              Avg Win {formatSignedPct(active.avgWinPct)} · Avg Loss {formatSignedPct(active.avgLossPct)}
            </span>
          </div>
        </div>

        {Object.keys(active.exitReasonCounts).length > 0 && (
          <div className="tag-row" style={{ marginBlockStart: '0.85rem' }}>
            <span className="badge badge-neutral">Exit Breakdown:</span>
            {Object.entries(active.exitReasonCounts).map(([reason, cnt]) => (
              <span key={reason} className="badge badge-info">
                {reason}: {cnt}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Trade-by-Trade Ledger */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Trade-by-Trade Ledger ({visibleTrades.length})</h2>
            <p className="card-desc">Every executed trade under the currently selected exit rule. Click a ticker to inspect its session chart.</p>
          </div>
          <div className="filter-row">
            <div className="field">
              <label htmlFor="ledger-sym">Filter Symbol</label>
              <input
                id="ledger-sym"
                className="input"
                type="search"
                value={symbolFilter}
                onChange={(e) => setSymbolFilter(e.target.value)}
                placeholder="e.g. TCS, Banking"
              />
            </div>
            <div className="field">
              <label htmlFor="ledger-reason">Exit Reason</label>
              <select
                id="ledger-reason"
                className="select"
                value={reasonFilter}
                onChange={(e) => setReasonFilter(e.target.value)}
              >
                <option value="ALL">All Reasons</option>
                <option value="9:30 AM Exit">9:30 AM Exit</option>
                <option value="Target Hit">Target Hit</option>
                <option value="Stop-Loss Hit">Stop-Loss Hit</option>
                <option value="EOD Close (3:30 PM)">EOD Close (3:30 PM)</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                exportTradesCsv(
                  visibleTrades,
                  `btst-backtest-${cfg.exitMode}-${cfg.windowDays}d.csv`
                )
              }
            >
              <Download size={14} aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="30-day backtest trade ledger" className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col">Entry Day</th>
                <th scope="col">Exit (IST)</th>
                <th scope="col">Reason</th>
                <th scope="col" className="num">Score</th>
                <th scope="col" className="num">Entry ₹</th>
                <th scope="col" className="num">Exit ₹</th>
                <th scope="col" className="num">Qty</th>
                <th scope="col" className="num">Gross %</th>
                <th scope="col" className="num">Charges ₹</th>
                <th scope="col" className="num">Net %</th>
                <th scope="col" className="num">Net ₹</th>
              </tr>
            </thead>
            <tbody>
              {visibleTrades.length === 0 ? (
                <tr>
                  <td colSpan={12} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                    No trades matched your score threshold or filters. Try lowering Min Consensus Score.
                  </td>
                </tr>
              ) : (
                visibleTrades.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">
                      <button type="button" className="stock-trigger" onClick={() => onOpenSymbol(t.symbol)}>
                        <span className="stock-sym">{t.symbol}</span>
                        <span className="stock-sub">BSE {t.bseCode}</span>
                      </button>
                    </th>
                    <td className="mono">{formatShortDate(t.entryDate)}</td>
                    <td className="mono">
                      {formatShortDate(t.exitDate)} {t.exitTimeIst}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          t.exitReason === 'Target Hit'
                            ? 'badge-gain'
                            : t.exitReason === 'Stop-Loss Hit'
                            ? 'badge-loss'
                            : 'badge-info'
                        }`}
                      >
                        {t.exitReason}
                      </span>
                    </td>
                    <td className="num mono">{t.score.toFixed(1)}</td>
                    <td className="num mono">{formatPrice(t.entryPrice)}</td>
                    <td className="num mono">{formatPrice(t.exitPrice)}</td>
                    <td className="num mono">{t.qty}</td>
                    <td className={`num mono ${t.grossPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                      {formatSignedPct(t.grossPct)}
                    </td>
                    <td className="num mono tone-warn">{formatInr(t.chargesInr)}</td>
                    <td className={`num mono ${t.netPct >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                      {formatSignedPct(t.netPct)}
                    </td>
                    <td className={`num mono ${t.netInr >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                      {formatSignedInr(t.netInr)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
