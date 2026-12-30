import { useEffect, useRef } from 'react';
import { AlertTriangle, Calendar, ExternalLink, X } from 'lucide-react';
import type { BacktestTrade, RankedCandidate } from '../types';
import { formatCompactCr, formatInr, formatPrice, formatShortDate, formatSignedInr, formatSignedPct } from '../utils/format';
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
    if (candidate && !dlg.open) dlg.showModal();
    else if (!candidate && dlg.open) dlg.close();
  }, [candidate]);

  if (!candidate) {
    return <dialog ref={dialogRef} className="stock-dialog" aria-labelledby="stock-dialog-title" onClose={onClose} />;
  }

  const { stock, session } = candidate;
  const f = stock.fundamentals;
  const ev = stock.events;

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
            <span className={`badge ${candidate.signalTier === 'Buy' ? 'badge-gain' : candidate.signalTier === 'Watch' ? 'badge-warn' : 'badge-neutral'}`}>
              {candidate.signalTier} · {candidate.checksPassed}/6
            </span>
          </h1>
          <p className="card-desc" style={{ marginBlockStart: '0.2rem' }}>
            {stock.name} · {stock.sector} · Close ({formatShortDate(session.date)}):{' '}
            <strong className="mono">{formatPrice(session.close)}</strong>{' '}
            <span className={session.ret1 >= 0 ? 'tone-gain mono' : 'tone-loss mono'}>
              ({formatSignedPct(session.ret1)})
            </span>
          </p>
        </div>
        <button type="button" className="close-btn" aria-label="Close stock details" onClick={() => dialogRef.current?.close()}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="dialog-body">
        {ev.riskFlag && (
          <div className="notice warn">
            <AlertTriangle size={16} aria-hidden="true" style={{ flex: 'none', marginBlockStart: 2 }} />
            <div><strong>Event Risk:</strong> {ev.riskFlag}</div>
          </div>
        )}

        <div className="kpi-grid">
          <div className="kpi-box">
            <span className="kpi-label">Entry Ref</span>
            <span className="kpi-value">{formatPrice(session.close)}</span>
            <span className="kpi-sub">Qty: {candidate.suggestedQty} ({formatInr(candidate.suggestedAllocInr)})</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Target</span>
            <span className="kpi-value tone-gain">{formatPrice(candidate.targetPrice)}</span>
            <span className="kpi-sub">Est. Costs: {candidate.estChargesPct}%</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">Stop-Loss</span>
            <span className="kpi-value tone-loss">{formatPrice(candidate.stopPrice)}</span>
            <span className="kpi-sub">Break-even ≈ {formatInr(candidate.estChargesInr)}</span>
          </div>
          <div className="kpi-box">
            <span className="kpi-label">6-Point Checklist</span>
            <span className="kpi-value">{candidate.checksPassed}/6</span>
            <span className="kpi-sub">
              CLV {(session.clv * 100).toFixed(0)}% · RVOL {session.rvol}x
            </span>
          </div>
        </div>

        <div className="two-col">
          <div className="surface-card" style={{ padding: '0.85rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.92rem', marginBlockEnd: '0.4rem' }}>
              30-Day Price &amp; Volume
            </h2>
            <PriceVolumeChart sessions={stock.sessions} />
          </div>
          <div className="surface-card" style={{ padding: '0.85rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.92rem', marginBlockEnd: '0.4rem' }}>
              Intraday 15m vs VWAP ({formatShortDate(session.date)})
            </h2>
            <IntradayCurveChart session={session} />
          </div>
        </div>

        <div className="two-col">
          <div className="surface-card" style={{ padding: '0.85rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.92rem', marginBlockEnd: '0.45rem' }}>
              Revenue &amp; Net Profit
            </h2>
            <QuarterlyFinancialsChart quarters={f.quarters} />
            <div className="compare-metrics" style={{ marginBlockStart: '0.65rem' }}>
              <div><div className="cm-label">P/E</div><div className="cm-val">{f.pe ? f.pe.toFixed(1) : '—'}</div></div>
              <div><div className="cm-label">ROE</div><div className="cm-val">{f.roePct ? `${f.roePct}%` : '—'}</div></div>
              <div><div className="cm-label">PAT Growth</div><div className="cm-val">{f.earningsGrowthPct != null ? formatSignedPct(f.earningsGrowthPct, 1) : '—'}</div></div>
            </div>
          </div>

          <div className="surface-card" style={{ padding: '0.85rem' }}>
            <h2 className="card-title" style={{ fontSize: '0.92rem', marginBlockEnd: '0.45rem' }}>
              Events &amp; Headlines
            </h2>
            <div className="tag-row" style={{ marginBlockEnd: '0.55rem' }}>
              <span className="badge badge-info">
                <Calendar size={12} aria-hidden="true" /> Earnings: {ev.earningsDate ?? 'TBA'}
              </span>
              {ev.exDividendDate && <span className="badge badge-neutral">Ex-Div: {ev.exDividendDate}</span>}
            </div>
            {stock.news.items.length === 0 ? (
              <p className="tone-muted" style={{ fontSize: '0.8rem' }}>No recent headlines captured.</p>
            ) : (
              <ul className="feed-list">
                {stock.news.items.slice(0, 4).map((ni, idx) => (
                  <li className="feed-item" key={idx} style={{ paddingBlock: '0.45rem' }}>
                    <div className="feed-meta">
                      <span className={`badge ${ni.sentiment > 0.12 ? 'badge-gain' : ni.sentiment < -0.12 ? 'badge-loss' : 'badge-neutral'}`}>
                        {ni.sentiment > 0.12 ? 'Pos' : ni.sentiment < -0.12 ? 'Neg' : 'Neu'}
                      </span>
                      <span>{ni.source}</span>
                    </div>
                    <div className="feed-title" style={{ fontSize: '0.8rem' }}>
                      {ni.url ? (
                        <a href={ni.url} target="_blank" rel="noopener noreferrer">
                          {ni.title} <ExternalLink size={11} aria-hidden="true" style={{ display: 'inline' }} />
                        </a>
                      ) : ni.title}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {stockTrades.length > 0 && (
          <section>
            <h2 className="card-title" style={{ marginBlockEnd: '0.45rem' }}>
              Recent Backtest Trades ({stockTrades.length})
            </h2>
            <div tabIndex={0} role="region" aria-label={`Backtest trades for ${stock.symbol}`} className="table-wrapper" style={{ maxBlockSize: 200 }}>
              <table className="data-table" style={{ minInlineSize: 520 }}>
                <thead>
                  <tr>
                    <th scope="col">Entry</th>
                    <th scope="col">Exit</th>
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
                      <td>{t.exitReason}</td>
                      <td className={`num mono ${t.netPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>{formatSignedPct(t.netPct)}</td>
                      <td className={`num mono ${t.netInr >= 0 ? 'tone-gain' : 'tone-loss'}`}>{formatSignedInr(t.netInr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <p className="tone-muted" style={{ fontSize: '0.73rem', margin: 0 }}>
          Turnover: {formatCompactCr(session.turnoverCr)} · VWAP: {formatPrice(session.vwap)} ({formatSignedPct(session.vwapDistPct)})
        </p>
      </div>
    </dialog>
  );
}
