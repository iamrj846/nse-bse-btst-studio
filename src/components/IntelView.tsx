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

  // Highest Volume Anomaly & 3PM Institutional Surge stocks
  const volumeLeaders = useMemo(() => {
    return [...candidates]
      .sort((a, b) => b.session.rvol * 0.6 + b.session.last30VolSurge * 0.4 - (a.session.rvol * 0.6 + a.session.last30VolSurge * 0.4))
      .slice(0, 12);
  }, [candidates]);

  // Upcoming Earnings & Ex-Dividend Events (sorted soonest first)
  const upcomingEvents = useMemo(() => {
    return candidates
      .filter(
        (c) =>
          (c.stock.events.earningsDaysAway !== null && c.stock.events.earningsDaysAway >= 0 && c.stock.events.earningsDaysAway <= 45) ||
          (c.stock.events.exDividendDaysAway !== null && c.stock.events.exDividendDaysAway >= 0 && c.stock.events.exDividendDaysAway <= 45)
      )
      .sort((a, b) => {
        const da = Math.min(
          a.stock.events.earningsDaysAway !== null && a.stock.events.earningsDaysAway >= 0 ? a.stock.events.earningsDaysAway : 999,
          a.stock.events.exDividendDaysAway !== null && a.stock.events.exDividendDaysAway >= 0 ? a.stock.events.exDividendDaysAway : 999
        );
        const db = Math.min(
          b.stock.events.earningsDaysAway !== null && b.stock.events.earningsDaysAway >= 0 ? b.stock.events.earningsDaysAway : 999,
          b.stock.events.exDividendDaysAway !== null && b.stock.events.exDividendDaysAway >= 0 ? b.stock.events.exDividendDaysAway : 999
        );
        return da - db;
      });
  }, [candidates]);

  // Aggregate freshest headlines across the universe
  const allNews = useMemo(() => {
    const flat = candidates.flatMap((c) =>
      c.stock.news.items.slice(0, 2).map((item) => ({
        ...item,
        symbol: c.stock.symbol,
        candidate: c,
      }))
    );
    return flat
      .filter((n) => {
        if (newsFilter === 'POS') return n.sentiment > 0.12;
        if (newsFilter === 'NEG') return n.sentiment < -0.12;
        return true;
      })
      .sort((a, b) => a.ageHours - b.ageHours)
      .slice(0, 28);
  }, [candidates, newsFilter]);

  return (
    <div className="panel-stack">
      {/* Volume Anomaly Radar */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <Flame size={18} aria-hidden="true" style={{ color: 'var(--warn)' }} />
              Volume Surge &amp; 3:00–3:30 PM Institutional Footprint
            </h2>
            <p className="card-desc">
              Top stocks ranked by Relative Volume (RVOL) and closing-window surge. Check CLV ≥ 65% to distinguish institutional accumulation from distribution dumps.
            </p>
          </div>
        </div>
        <div tabIndex={0} role="region" aria-label="Volume surge leaders" className="table-wrapper">
          <table className="data-table" style={{ minInlineSize: 780 }}>
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col" className="num">Close ₹</th>
                <th scope="col" className="num">Day %</th>
                <th scope="col" className="num">RVOL</th>
                <th scope="col" className="num">3PM Surge</th>
                <th scope="col" className="num">3PM Share</th>
                <th scope="col" className="num">CLV</th>
                <th scope="col" className="num">Up/Dn Vol</th>
                <th scope="col" className="num">Turnover</th>
                <th scope="col">Footprint</th>
              </tr>
            </thead>
            <tbody>
              {volumeLeaders.map((c) => {
                const isAccum = c.session.clv >= 0.6 && c.session.lateDriftPct >= 0;
                const isDist = c.session.clv <= 0.35;
                return (
                  <tr key={c.stock.symbol}>
                    <th scope="row">
                      <button type="button" className="stock-trigger" onClick={() => onSelectStock(c)}>
                        <span className="stock-sym">{c.stock.symbol}</span>
                        <span className="stock-sub">{c.stock.sector}</span>
                      </button>
                    </th>
                    <td className="num mono">{formatPrice(c.session.close)}</td>
                    <td className={`num mono ${c.session.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                      {formatSignedPct(c.session.ret1)}
                    </td>
                    <td className="num mono" style={{ fontWeight: 700 }}>{c.session.rvol.toFixed(2)}x</td>
                    <td className="num mono">{c.session.last30VolSurge.toFixed(2)}x</td>
                    <td className="num mono">{c.session.last30Share}%</td>
                    <td className="num mono">{(c.session.clv * 100).toFixed(0)}%</td>
                    <td className="num mono">{c.session.upDnVolRatio.toFixed(2)}x</td>
                    <td className="num mono">{formatCompactCr(c.session.turnoverCr)}</td>
                    <td>
                      <span className={`badge ${isAccum ? 'badge-gain' : isDist ? 'badge-loss' : 'badge-neutral'}`}>
                        {isAccum ? '▲ Accumulation' : isDist ? '▼ Distribution' : '● Mixed'}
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
        {/* Upcoming Earnings & Ex-Dividend Events */}
        <section className="surface-card">
          <div className="card-header">
            <div>
              <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Calendar size={17} aria-hidden="true" />
                Upcoming Corporate Calendar (Next 45 Days)
              </h2>
              <p className="card-desc">
                Earnings and ex-dividend dates cause binary overnight gaps — avoid blind BTST positions within 0–3 days.
              </p>
            </div>
          </div>

          {upcomingEvents.length === 0 ? (
            <p className="tone-muted" style={{ fontSize: '0.84rem' }}>No major upcoming earnings or ex-dividend events inside 45 days.</p>
          ) : (
            <div tabIndex={0} role="region" aria-label="Upcoming earnings and dividend calendar" className="table-wrapper" style={{ maxBlockSize: 440 }}>
              <table className="data-table" style={{ minInlineSize: 440 }}>
                <thead>
                  <tr>
                    <th scope="col">Stock</th>
                    <th scope="col">Earnings Date</th>
                    <th scope="col" className="num">Est. Rev</th>
                    <th scope="col">Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {upcomingEvents.map((c) => (
                    <tr key={c.stock.symbol}>
                      <th scope="row">
                        <button type="button" className="stock-trigger" onClick={() => onSelectStock(c)}>
                          <span className="stock-sym">{c.stock.symbol}</span>
                          <span className="stock-sub">BSE {c.stock.bseCode}</span>
                        </button>
                      </th>
                      <td className="mono" style={{ fontSize: '0.79rem' }}>
                        {c.stock.events.earningsDate ?? '—'}
                        {c.stock.events.earningsDaysAway !== null && c.stock.events.earningsDaysAway >= 0 && (
                          <span className="tone-muted"> ({c.stock.events.earningsDaysAway}d)</span>
                        )}
                      </td>
                      <td className="num mono" style={{ fontSize: '0.79rem' }}>
                        {c.stock.events.revenueEstCr ? formatCompactCr(c.stock.events.revenueEstCr) : '—'}
                      </td>
                      <td>
                        <span className={`badge ${c.hasEventRisk ? 'badge-warn' : 'badge-neutral'}`}>
                          {c.hasEventRisk ? '⚠ Skip / Cut' : 'Watch'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* News & Sentiment Feed */}
        <section className="surface-card">
          <div className="card-header">
            <div>
              <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Newspaper size={17} aria-hidden="true" />
                Snapshot News &amp; Sentiment Feed
              </h2>
              <p className="card-desc">
                Aggregated from Yahoo Finance &amp; Google News India ({dataset.generatedAtIst}).
              </p>
            </div>
            <div className="segmented" role="group" aria-label="Filter news sentiment">
              {(['ALL', 'POS', 'NEG'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className="seg-btn"
                  aria-pressed={newsFilter === f}
                  onClick={() => setNewsFilter(f)}
                  style={{ minBlockSize: 30, padding: '0.25rem 0.6rem', fontSize: '0.76rem' }}
                >
                  {f === 'ALL' ? 'All' : f === 'POS' ? 'Positive' : 'Negative'}
                </button>
              ))}
            </div>
          </div>

          <ul className="feed-list" style={{ maxBlockSize: 440, overflowY: 'auto', paddingInlineEnd: '0.35rem' }}>
            {allNews.map((n, i) => (
              <li key={i} className="feed-item">
                <div className="feed-meta">
                  <button
                    type="button"
                    className="badge badge-info"
                    style={{ cursor: 'pointer' }}
                    onClick={() => onSelectStock(n.candidate)}
                  >
                    {n.symbol}
                  </button>
                  <span
                    className={`badge ${
                      n.sentiment > 0.12 ? 'badge-gain' : n.sentiment < -0.12 ? 'badge-loss' : 'badge-neutral'
                    }`}
                  >
                    {n.sentiment > 0.12 ? '▲ Pos' : n.sentiment < -0.12 ? '▼ Neg' : '● Neu'}
                  </span>
                  <span>{n.source}</span>
                  {n.publishedAt && <span className="mono">{n.publishedAt}</span>}
                </div>
                <div className="feed-title">
                  {n.url ? (
                    <a href={n.url} target="_blank" rel="noopener noreferrer">
                      {n.title}{' '}
                      <ExternalLink size={12} aria-hidden="true" style={{ display: 'inline', verticalAlign: 'middle' }} />
                    </a>
                  ) : (
                    n.title
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
