import { useMemo, useState } from 'react';
import { Calendar, ExternalLink, Flame, Newspaper } from 'lucide-react';
import type { MarketDataset, RankedCandidate } from '../types';
import { formatCompactCr, formatPrice, formatSignedPct } from '../utils/format';

interface IntelViewProps {
  dataset: MarketDataset;
  candidates: RankedCandidate[];
  onSelectStock: (c: RankedCandidate) => void;
}

export function IntelView({ dataset, candidates, onSelectStock }: IntelViewProps) {
  const [newsFilter, setNewsFilter] = useState<'ALL' | 'POS' | 'NEG'>('ALL');

  const volumeLeaders = useMemo(() => {
    return [...candidates]
      .sort((a, b) => b.session.rvol * 0.65 + b.session.last30VolSurge * 0.35 - (a.session.rvol * 0.65 + a.session.last30VolSurge * 0.35))
      .slice(0, 15);
  }, [candidates]);

  const upcomingEvents = useMemo(() => {
    const soonest = (c: RankedCandidate) => {
      const e = c.stock.events.earningsDaysAway;
      const x = c.stock.events.exDividendDaysAway;
      const ev = typeof e === 'number' && e >= 0 ? e : 999;
      const xv = typeof x === 'number' && x >= 0 ? x : 999;
      return Math.min(ev, xv);
    };
    return candidates
      .filter((c) => soonest(c) <= 40)
      .sort((a, b) => soonest(a) - soonest(b))
      .slice(0, 25);
  }, [candidates]);

  const headlines = useMemo(() => {
    return candidates
      .flatMap((c) => c.stock.news.items.slice(0, 1).map((item) => ({ ...item, symbol: c.stock.symbol, cand: c })))
      .filter((n) => (newsFilter === 'POS' ? n.sentiment > 0.12 : newsFilter === 'NEG' ? n.sentiment < -0.12 : true))
      .sort((a, b) => a.ageHours - b.ageHours)
      .slice(0, 24);
  }, [candidates, newsFilter]);

  return (
    <div className="panel-stack">
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Flame size={17} aria-hidden="true" style={{ color: 'var(--warn)' }} />
              Top Volume Surges ({dataset.universeCount} stocks)
            </h2>
            <p className="card-desc">Stocks with the strongest relative volume and 3:00–3:30 PM closing activity.</p>
          </div>
        </div>
        <div tabIndex={0} role="region" aria-label="Volume surges" className="table-wrapper">
          <table className="data-table" style={{ minInlineSize: 700 }}>
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col" className="num">Close ₹</th>
                <th scope="col" className="num">Day %</th>
                <th scope="col" className="num">RVOL</th>
                <th scope="col" className="num">3PM Surge</th>
                <th scope="col" className="num">CLV</th>
                <th scope="col" className="num">Turnover</th>
                <th scope="col">Type</th>
              </tr>
            </thead>
            <tbody>
              {volumeLeaders.map((c) => {
                const isFlush = c.session.clv <= 0.15;
                const isAccum = c.session.clv >= 0.7;
                return (
                  <tr key={c.stock.symbol}>
                    <th scope="row">
                      <button type="button" className="stock-trigger" onClick={() => onSelectStock(c)}>
                        <span className="stock-sym">{c.stock.symbol}</span>
                        <span className="stock-sub">BSE {c.stock.bseCode} · {c.stock.sector}</span>
                      </button>
                    </th>
                    <td className="num mono">{formatPrice(c.session.close)}</td>
                    <td className={`num mono ${c.session.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>{formatSignedPct(c.session.ret1)}</td>
                    <td className="num mono" style={{ fontWeight: 700 }}>{c.session.rvol.toFixed(2)}x</td>
                    <td className="num mono">{c.session.last30VolSurge.toFixed(2)}x</td>
                    <td className="num mono">{(c.session.clv * 100).toFixed(0)}%</td>
                    <td className="num mono">{formatCompactCr(c.session.turnoverCr)}</td>
                    <td>
                      <span className={`badge ${isFlush ? 'badge-gain' : isAccum ? 'badge-info' : 'badge-neutral'}`}>
                        {isFlush ? 'Flush Dip' : isAccum ? 'High Close' : 'Mixed'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="two-col">
        <section className="surface-card">
          <div className="card-header">
            <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Calendar size={16} aria-hidden="true" />
              Upcoming Earnings / Ex-Div
            </h2>
          </div>
          <div tabIndex={0} role="region" aria-label="Upcoming events" className="table-wrapper" style={{ maxBlockSize: 420 }}>
            <table className="data-table" style={{ minInlineSize: 400 }}>
              <thead>
                <tr>
                  <th scope="col">Stock</th>
                  <th scope="col">Earnings</th>
                  <th scope="col">Risk</th>
                </tr>
              </thead>
              <tbody>
                {upcomingEvents.map((c) => {
                  const ed = c.stock.events.earningsDaysAway;
                  return (
                    <tr key={c.stock.symbol}>
                      <th scope="row">
                        <button type="button" className="stock-trigger" onClick={() => onSelectStock(c)}>
                          <span className="stock-sym">{c.stock.symbol}</span>
                          <span className="stock-sub">BSE {c.stock.bseCode}</span>
                        </button>
                      </th>
                      <td className="mono" style={{ fontSize: '0.79rem' }}>
                        {c.stock.events.earningsDate ?? '—'}
                        {typeof ed === 'number' && ed >= 0 ? ` (${ed}d)` : ''}
                      </td>
                      <td>
                        <span className={`badge ${c.hasEventRisk ? 'badge-warn' : 'badge-neutral'}`}>
                          {c.hasEventRisk ? 'Skip' : 'Watch'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="surface-card">
          <div className="card-header">
            <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Newspaper size={16} aria-hidden="true" />
              Latest News
            </h2>
            <div className="segmented" role="group" aria-label="Filter news">
              {(['ALL', 'POS', 'NEG'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className="seg-btn"
                  aria-pressed={newsFilter === f}
                  onClick={() => setNewsFilter(f)}
                  style={{ minBlockSize: 28, padding: '0.2rem 0.55rem', fontSize: '0.74rem' }}
                >
                  {f === 'ALL' ? 'All' : f === 'POS' ? 'Pos' : 'Neg'}
                </button>
              ))}
            </div>
          </div>
          <ul className="feed-list" style={{ maxBlockSize: 420, overflowY: 'auto' }}>
            {headlines.map((n, i) => (
              <li key={i} className="feed-item">
                <div className="feed-meta">
                  <button type="button" className="badge badge-info" style={{ cursor: 'pointer' }} onClick={() => onSelectStock(n.cand)}>
                    {n.symbol}
                  </button>
                  <span className={`badge ${n.sentiment > 0.12 ? 'badge-gain' : n.sentiment < -0.12 ? 'badge-loss' : 'badge-neutral'}`}>
                    {n.sentiment > 0.12 ? 'Pos' : n.sentiment < -0.12 ? 'Neg' : 'Neu'}
                  </span>
                  <span>{n.source}</span>
                </div>
                <div className="feed-title" style={{ fontSize: '0.82rem' }}>
                  {n.url ? (
                    <a href={n.url} target="_blank" rel="noopener noreferrer">
                      {n.title} <ExternalLink size={11} aria-hidden="true" style={{ display: 'inline' }} />
                    </a>
                  ) : n.title}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
