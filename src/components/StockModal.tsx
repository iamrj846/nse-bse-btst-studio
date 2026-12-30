import { useEffect, useRef } from 'react';
import { AlertTriangle, Calendar, ExternalLink, X } from 'lucide-react';
import { ALGO_META, getAlgoScore } from '../engine/btstEngine';
import type { BacktestTrade, RankedCandidate } from '../types';
import {
  formatCompactCr,
  formatInr,
  formatPrice,
  formatShortDate,
  formatSignedInr,
  formatSignedPct,
  scoreTone,
} from '../utils/format';
import { IntradayCurveChart, PriceVolumeChart, QuarterlyFinancialsChart } from './Charts';

interface StockModalProps {
  candidate: RankedCandidate | null;
  stockTrades: BacktestTrade[];
  onClose: () => void;
}

export function StockModal({ candidate, stockTrades, onClose }: StockModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (candidate) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [candidate]);

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dlg.close();
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, []);

  if (!candidate) {
    return <dialog ref={dialogRef} className="stock-dialog" aria-labelledby="stock-dialog-title" onClose={onClose} />;
  }

  const { stock, session } = candidate;
  const f = stock.fundamentals;
  const ev = stock.events;
  const tone = scoreTone(candidate.compositeScore);
  const wins = stockTrades.filter((t) => t.netInr > 0).length;

  return (
    <dialog
      ref={dialogRef}
      className="stock-dialog"
      aria-labelledby="stock-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <div>
          <h1 id="stock-dialog-title" className="dialog-title">
            <span className="mono">{stock.symbol}</span>
            <span className="badge badge-neutral">NSE · BSE {stock.bseCode}</span>
            <span className={`badge ${tone === 'high' ? 'badge-gain' : tone === 'mid' ? 'badge-warn' : 'badge-loss'}`}>
              {candidate.signalTier} · {candidate.compositeScore.toFixed(1)}
            </span>
          </h1>
          <p className="card-desc" style={{ marginBlockStart: '0.25rem' }}>
            {stock.name} · {stock.sector} · Latest full close ({formatShortDate(session.date)}):{' '}
            <strong className="mono">{formatPrice(session.close)}</strong>{' '}
            <span className={session.ret1 >= 0 ? 'tone-gain mono' : 'tone-loss mono'}>
              ({formatSignedPct(session.ret1)})
            </span>
            {stock.bseLast !== null && (
              <>
                {' '}
                · BSE ref: <span className="mono">{formatPrice(stock.bseLast)}</span>
              </>
            )}
          </p>
        </div>
        <button type="button" className="close-btn" aria-label="Close stock details" onClick={() => dialogRef.current?.close()}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="dialog-body">
        {ev.riskFlag && (
          <div className="notice warn">
            <AlertTriangle size={17} aria-hidden="true" style={{ flex: 'none', marginBlockStart: 2 }} />
            <div>
              <strong>Event-Risk Caution:</strong> {ev.riskFlag}. Overnight gap volatility can override technical stops —
              consider reducing size or skipping until after the event.
            </div>
          </div>
        )}

        {/* Quick Trade Plan Strip */}
        <div className="kpi-grid">
          <div className="kpi-box">
            <span className="kpi-label">3:25 PM Entry Ref</span>
            <span className="kpi-value">{formatPrice(session.close)}</span>
            <span className="kpi-sub">Qty: {candidate.suggestedQty} ({formatInr(candidate.suggestedAllocInr)})</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Target (+{candidate.targetPct}%)</span>
            <span className="kpi-value tone-gain">{formatPrice(candidate.targetPrice)}</span>
            <span className="kpi-sub">R:R {candidate.riskReward}:1 vs Stop</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Stop-Loss (−{candidate.stopPct}%)</span>
            <span className="kpi-value tone-loss">{formatPrice(candidate.stopPrice)}</span>
            <span className="kpi-sub">Est. Max Risk: {formatInr(candidate.maxRiskInr)}</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Round-Trip Costs</span>
            <span className="kpi-value">{candidate.estChargesPct.toFixed(2)}%</span>
            <span className="kpi-sub">Break-even ≈ {formatInr(candidate.estChargesInr)}</span>
          </div>
        </div>

        {/* Charts */}
        <div className="two-col">
          <div className="surface-card" style={{ padding: '0.9rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.92rem', marginBlockEnd: '0.4rem' }}>
              30-Day Price &amp; Volume Trend
            </h2>
            <PriceVolumeChart sessions={stock.sessions} />
          </div>
          <div className="surface-card" style={{ padding: '0.9rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.92rem', marginBlockEnd: '0.4rem' }}>
              Intraday 15m vs VWAP ({formatShortDate(session.date)})
            </h2>
            <IntradayCurveChart session={session} />
            <p className="card-desc" style={{ fontSize: '0.75rem', marginBlockStart: '0.35rem' }}>
              Highlighted bars mark the 3:00–3:30 PM IST institutional closing window ({session.last30Share}% of day volume,{' '}
              {session.last30VolSurge}x baseline).
            </p>
          </div>
        </div>

        {/* 9-Algorithm Breakdown */}
        <section>
          <h2 className="card-title" style={{ marginBlockEnd: '0.6rem' }}>
            Parallel 9-Algorithm Score Breakdown
          </h2>
          <div className="breakdown-grid">
            {ALGO_META.map((meta) => {
              const sc = getAlgoScore(session, meta.key);
              const scTone = scoreTone(sc);
              return (
                <div className="breakdown-row" key={meta.key}>
                  <div className="breakdown-head">
                    <span>
                      <strong>{meta.shortLabel}</strong> <span className="tone-muted">({meta.category})</span>
                    </span>
                    <span className={`mono ${scTone === 'high' ? 'tone-gain' : scTone === 'mid' ? 'tone-warn' : 'tone-loss'}`}>
                      {sc.toFixed(1)}
                    </span>
                  </div>
                  <div className="bar-track" aria-hidden="true">
                    <div
                      className={`bar-fill score-bar-fill ${scTone}`}
                      style={{ inlineSize: `${Math.min(100, Math.max(0, sc))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="tag-row" style={{ marginBlockStart: '0.75rem' }}>
            <span className="badge badge-neutral">RVOL: {session.rvol}x</span>
            <span className="badge badge-neutral">CLV: {(session.clv * 100).toFixed(0)}%</span>
            <span className="badge badge-neutral">Late Drift: {formatSignedPct(session.lateDriftPct)}</span>
            <span className="badge badge-neutral">VWAP Dist: {formatSignedPct(session.vwapDistPct)}</span>
            <span className="badge badge-neutral">Up/Dn Vol: {session.upDnVolRatio}x</span>
            <span className="badge badge-neutral">Alpha vs Nifty: {formatSignedPct(session.rsVsNifty)}</span>
            <span className="badge badge-neutral">15D Gap Drift: {formatSignedPct(session.gapDrift15d, 3)}</span>
            <span className="badge badge-neutral">RSI-2: {session.rsi2}</span>
            <span className="badge badge-neutral">ATR(14): {session.atrPct}%</span>
            <span className="badge badge-neutral">Turnover: {formatCompactCr(session.turnoverCr)}</span>
          </div>
        </section>

        {/* Fundamentals & Events */}
        <div className="two-col">
          <div className="surface-card" style={{ padding: '0.9rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.94rem', marginBlockEnd: '0.5rem' }}>
              Income, Profit &amp; Quality
            </h2>
            <QuarterlyFinancialsChart quarters={f.quarters} />
            <div className="compare-metrics" style={{ marginBlockStart: '0.75rem' }}>
              <div>
                <div className="cm-label">P/E</div>
                <div className="cm-val">{f.pe !== null ? f.pe.toFixed(1) : '—'}</div>
              </div>
              <div>
                <div className="cm-label">ROE</div>
                <div className="cm-val">{f.roePct !== null ? `${f.roePct}%` : '—'}</div>
              </div>
              <div>
                <div className="cm-label">Net Margin</div>
                <div className="cm-val">{f.profitMarginPct !== null ? `${f.profitMarginPct}%` : '—'}</div>
              </div>
              <div>
                <div className="cm-label">Rev Growth</div>
                <div className="cm-val">{f.revenueGrowthPct !== null ? formatSignedPct(f.revenueGrowthPct, 1) : '—'}</div>
              </div>
              <div>
                <div className="cm-label">PAT Growth</div>
                <div className="cm-val">{f.earningsGrowthPct !== null ? formatSignedPct(f.earningsGrowthPct, 1) : '—'}</div>
              </div>
              <div>
                <div className="cm-label">Debt/Eq</div>
                <div className="cm-val">{f.debtToEquity !== null ? f.debtToEquity.toFixed(2) : '—'}</div>
              </div>
            </div>
          </div>

          <div className="surface-card" style={{ padding: '0.9rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.94rem', marginBlockEnd: '0.5rem' }}>
              Upcoming Events &amp; News ({stock.news.items.length})
            </h2>
            <div className="tag-row" style={{ marginBlockEnd: '0.6rem' }}>
              <span className="badge badge-info">
                <Calendar size={12} aria-hidden="true" />
                Earnings: {ev.earningsDate ?? 'TBA'}
                {ev.earningsDaysAway !== null && ev.earningsDaysAway >= 0 ? ` (${ev.earningsDaysAway}d)` : ''}
              </span>
              {ev.exDividendDate && (
                <span className="badge badge-neutral">
                  Ex-Div: {ev.exDividendDate}
                  {ev.exDividendDaysAway !== null && ev.exDividendDaysAway >= 0 ? ` (${ev.exDividendDaysAway}d)` : ''}
                </span>
              )}
            </div>
            {stock.news.items.length === 0 ? (
              <p className="tone-muted" style={{ fontSize: '0.82rem' }}>No recent headlines captured in snapshot.</p>
            ) : (
              <ul className="feed-list">
                {stock.news.items.slice(0, 5).map((ni, idx) => (
                  <li className="feed-item" key={idx} style={{ paddingBlock: '0.5rem' }}>
                    <div className="feed-meta">
                      <span
                        className={`badge ${
                          ni.sentiment > 0.15 ? 'badge-gain' : ni.sentiment < -0.15 ? 'badge-loss' : 'badge-neutral'
                        }`}
                      >
                        {ni.sentiment > 0.15 ? '▲ Positive' : ni.sentiment < -0.15 ? '▼ Negative' : '● Neutral'}
                      </span>
                      <span>{ni.source}</span>
                      {ni.publishedAt && <span className="mono">{ni.publishedAt}</span>}
                    </div>
                    <div className="feed-title" style={{ fontSize: '0.82rem' }}>
                      {ni.url ? (
                        <a href={ni.url} target="_blank" rel="noopener noreferrer">
                          {ni.title} <ExternalLink size={11} aria-hidden="true" style={{ display: 'inline', verticalAlign: 'middle' }} />
                        </a>
                      ) : (
                        ni.title
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Last 30-day backtest trades for this stock */}
        {stockTrades.length > 0 && (
          <section>
            <h2 className="card-title" style={{ marginBlockEnd: '0.5rem' }}>
              30-Day Backtest Appearances ({stockTrades.length} trades · {wins} wins)
            </h2>
            <div tabIndex={0} role="region" aria-label={`Backtest trades for ${stock.symbol}`} className="table-wrapper" style={{ maxBlockSize: 220 }}>
              <table className="data-table" style={{ minInlineSize: 600 }}>
                <thead>
                  <tr>
                    <th scope="col">Entry</th>
                    <th scope="col">Exit</th>
                    <th scope="col" className="num">Entry ₹</th>
                    <th scope="col" className="num">Exit ₹</th>
                    <th scope="col">Reason</th>
                    <th scope="col" className="num">Net %</th>
                    <th scope="col" className="num">Net ₹</th>
                  </tr>
                </thead>
                <tbody>
                  {stockTrades.map((t) => (
                    <tr key={t.id}>
                      <th scope="row" className="mono">{formatShortDate(t.entryDate)}</th>
                      <td className="mono">{formatShortDate(t.exitDate)} {t.exitTimeIst}</td>
                      <td className="num mono">{formatPrice(t.entryPrice)}</td>
                      <td className="num mono">{formatPrice(t.exitPrice)}</td>
                      <td>{t.exitReason}</td>
                      <td className={`num mono ${t.netPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                        {formatSignedPct(t.netPct)}
                      </td>
                      <td className={`num mono ${t.netInr >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                        {formatSignedInr(t.netInr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </dialog>
  );
}
