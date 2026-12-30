import { useMemo, useState } from 'react';
import { Clock, Download, Target, Zap } from 'lucide-react';
import { exportTradesCsv } from '../engine/btstEngine';
import type { BacktestSummary, ExitMode, MarketDataset, RuleMode, StrategyConfig } from '../types';
import { formatInr, formatPrice, formatShortDate, formatSignedInr, formatSignedPct } from '../utils/format';
import { EquityComparisonChart } from './Charts';

interface BacktestViewProps {
  dataset: MarketDataset;
  cfg: StrategyConfig;
  onUpdateCfg: (patch: Partial<StrategyConfig>) => void;
  btTargetSl: BacktestSummary;
  btTime930: BacktestSummary;
  btHybrid: BacktestSummary;
  onOpenSymbol: (symbol: string) => void;
}

export function BacktestView({
  dataset,
  cfg,
  onUpdateCfg,
  btTargetSl,
  btTime930,
  btHybrid,
  onOpenSymbol,
}: BacktestViewProps) {
  const [symFilter, setSymFilter] = useState('');
  const active = cfg.exitMode === 'time_930' ? btTime930 : cfg.exitMode === 'hybrid_930_tpsl' ? btHybrid : btTargetSl;
  const winSlice = dataset.backtestDates.slice(-cfg.windowDays);

  const visibleTrades = useMemo(() => {
    const q = symFilter.trim().toLowerCase();
    return q ? active.trades.filter((t) => t.symbol.toLowerCase().includes(q)) : active.trades;
  }, [active.trades, symFilter]);

  const cards: { mode: ExitMode; label: string; Icon: typeof Target; s: BacktestSummary }[] = [
    { mode: 'target_sl', label: `Target +${cfg.targetPct}% / SL −${cfg.stopLossPct}%`, Icon: Target, s: btTargetSl },
    { mode: 'time_930', label: '9:30 AM Exit', Icon: Clock, s: btTime930 },
    { mode: 'hybrid_930_tpsl', label: 'Hybrid (9:30 + TP/SL)', Icon: Zap, s: btHybrid },
  ];

  return (
    <div className="panel-stack">
      {/* Side-by-side 3 exit cards */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Backtest · {formatShortDate(winSlice[0])} → {formatShortDate(winSlice[winSlice.length - 1])} ({winSlice.length} trading days)
            </h2>
            <p className="card-desc">
              Net of Indian delivery costs (<strong>0.20% STT</strong>, stamp duty, exchange, GST, ₹15.93 DP &amp; slippage).
              Uses conservative SL-first ordering inside 15-minute candles.
            </p>
          </div>
          <div className="segmented" role="group" aria-label="Backtest window">
            {[
              [30, 'Last 30 Days'],
              [dataset.backtestDates.length, `All ${dataset.backtestDates.length} Days`],
            ].map(([val, lbl]) => (
              <button
                key={String(val)}
                type="button"
                className="seg-btn"
                aria-pressed={cfg.windowDays === val}
                onClick={() => onUpdateCfg({ windowDays: Number(val) })}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="three-col">
          {cards.map(({ mode, label, Icon, s }) => (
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
                <span className={`badge ${s.grossWinRatePct >= 80 ? 'badge-gain' : s.netReturnPct >= 0 ? 'badge-info' : 'badge-loss'}`}>
                  {s.grossWinRatePct}% G · {s.netWinRatePct}% N
                </span>
              </div>
              <div className="compare-metrics">
                <div>
                  <div className="cm-label">Net Win</div>
                  <div className={`cm-val ${s.netWinRatePct >= 70 ? 'tone-gain' : ''}`}>{s.netWinRatePct}%</div>
                </div>
                <div>
                  <div className="cm-label">Net Return</div>
                  <div className={`cm-val ${s.netReturnPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                    {formatSignedPct(s.netReturnPct)}
                  </div>
                </div>
                <div>
                  <div className="cm-label">Prof. Factor</div>
                  <div className="cm-val">{s.profitFactor.toFixed(2)}</div>
                </div>
                <div>
                  <div className="cm-label">Gross Ret</div>
                  <div className="cm-val">{formatSignedPct(s.grossReturnPct)}</div>
                </div>
                <div>
                  <div className="cm-label">Max DD</div>
                  <div className="cm-val tone-loss">−{s.maxDrawdownPct}%</div>
                </div>
                <div>
                  <div className="cm-label">Trades</div>
                  <div className="cm-val">{s.totalTrades}</div>
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Clean compact controls */}
        <div className="filter-row" style={{ marginBlockStart: '1rem' }}>
          <div className="field">
            <label htmlFor="bt-cap">Capital (₹)</label>
            <input
              id="bt-cap"
              type="number"
              className="input input-num"
              step={25000}
              min={25000}
              value={cfg.capitalTotalInr}
              onChange={(e) => onUpdateCfg({ capitalTotalInr: Math.max(25000, Number(e.target.value) || 500000) })}
            />
          </div>
          <div className="field">
            <label htmlFor="bt-tp">Target %</label>
            <input
              id="bt-tp"
              type="number"
              className="input input-num"
              style={{ inlineSize: 82 }}
              step={0.1}
              min={0.5}
              max={5}
              value={cfg.targetPct}
              onChange={(e) => onUpdateCfg({ targetPct: Math.max(0.5, Number(e.target.value) || 1.0) })}
            />
          </div>
          <div className="field">
            <label htmlFor="bt-sl">Stop-Loss %</label>
            <input
              id="bt-sl"
              type="number"
              className="input input-num"
              style={{ inlineSize: 82 }}
              step={0.1}
              min={0.5}
              max={4}
              value={cfg.stopLossPct}
              onChange={(e) => onUpdateCfg({ stopLossPct: Math.max(0.5, Number(e.target.value) || 1.2) })}
            />
          </div>
          <div className="field">
            <label htmlFor="bt-slots">Max Slots</label>
            <select
              id="bt-slots"
              className="select"
              value={cfg.slotDivisor}
              onChange={(e) => onUpdateCfg({ slotDivisor: Number(e.target.value) })}
            >
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} slots
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bt-rule">Strategy Rule</label>
            <select
              id="bt-rule"
              className="select"
              value={cfg.ruleMode}
              onChange={(e) => onUpdateCfg({ ruleMode: e.target.value as RuleMode })}
            >
              <option value="strict_80">Strict Closing-Flush (80%+)</option>
              <option value="balanced_flush">Balanced Flush (More Trades)</option>
              <option value="classic_momentum">Classic Green-Close (Compare)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Clean Equity Curve */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Equity Curve vs Nifty 50</h2>
            <p className="card-desc">
              Charges paid: <strong className="mono">{formatInr(active.totalChargesInr)}</strong> · Avg gross/net trade:{' '}
              <strong className="mono">
                {formatSignedPct(active.avgGrossPct)} / {formatSignedPct(active.avgNetPct)}
              </strong>{' '}
              · Net P&amp;L: <strong className={`mono ${active.netPnlInr >= 0 ? 'tone-gain' : 'tone-loss'}`}>{formatSignedInr(active.netPnlInr)}</strong>
            </p>
          </div>
        </div>
        <EquityComparisonChart
          time930={btTime930}
          targetSl={btTargetSl}
          hybrid={btHybrid}
          initialCapital={cfg.capitalTotalInr}
        />
      </section>

      {/* Trade Ledger */}
      <section className="surface-card">
        <div className="card-header">
          <h2 className="card-title">Trades ({visibleTrades.length})</h2>
          <div className="filter-row">
            <input
              type="search"
              aria-label="Filter trade symbol"
              className="input"
              placeholder="Filter symbol…"
              value={symFilter}
              onChange={(e) => setSymFilter(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => exportTradesCsv(visibleTrades, `btst-trades-${cfg.ruleMode}-${cfg.exitMode}.csv`)}
            >
              <Download size={14} aria-hidden="true" />
              CSV
            </button>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="Backtest trade ledger" className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col">Entry</th>
                <th scope="col">Exit (IST)</th>
                <th scope="col">Reason</th>
                <th scope="col" className="num">Entry ₹</th>
                <th scope="col" className="num">Exit ₹</th>
                <th scope="col" className="num">Gross %</th>
                <th scope="col" className="num">Charges ₹</th>
                <th scope="col" className="num">Net %</th>
                <th scope="col" className="num">Net ₹</th>
              </tr>
            </thead>
            <tbody>
              {visibleTrades.map((t) => (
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
                    <span className={`badge ${t.exitReason === 'Target Hit' ? 'badge-gain' : t.exitReason === 'Stop-Loss Hit' ? 'badge-loss' : 'badge-info'}`}>
                      {t.exitReason}
                    </span>
                  </td>
                  <td className="num mono">{formatPrice(t.entryPrice)}</td>
                  <td className="num mono">{formatPrice(t.exitPrice)}</td>
                  <td className={`num mono ${t.grossPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>{formatSignedPct(t.grossPct)}</td>
                  <td className="num mono tone-warn">{formatInr(t.chargesInr)}</td>
                  <td className={`num mono ${t.netPct >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                    {formatSignedPct(t.netPct)}
                  </td>
                  <td className={`num mono ${t.netInr >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                    {formatSignedInr(t.netInr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
