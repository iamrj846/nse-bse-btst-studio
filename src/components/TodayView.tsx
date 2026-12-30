import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Clock, ShieldCheck, Target, Zap } from 'lucide-react';
import type { BacktestSummary, ExitMode, MarketDataset, RankedCandidate, StrategyConfig } from '../types';
import { formatInr, formatPrice, formatShortDate, formatSignedPct } from '../utils/format';
import { MiniSparkline } from './Charts';

type SortKey = 'flushScore' | 'checksPassed' | 'clv' | 'lateDriftPct' | 'rvol' | 'ret1';

interface TodayViewProps {
  dataset: MarketDataset;
  candidates: RankedCandidate[];
  cfg: StrategyConfig;
  activeBt: BacktestSummary;
  onUpdateCfg: (patch: Partial<StrategyConfig>) => void;
  onSelectStock: (cand: RankedCandidate) => void;
}

export function TodayView({ dataset, candidates, cfg, activeBt, onUpdateCfg, onSelectStock }: TodayViewProps) {
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('checksPassed');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const buyPicks = useMemo(() => candidates.filter((c) => c.signalTier === 'Buy'), [candidates]);
  const watchPicks = useMemo(() => candidates.filter((c) => c.signalTier === 'Watch').slice(0, 6), [candidates]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = showAll || q ? candidates : candidates.filter((c) => c.signalTier !== 'Skip');
    const filtered = base.filter((c) => {
      if (!q) return true;
      return (
        c.stock.symbol.toLowerCase().includes(q) ||
        c.stock.name.toLowerCase().includes(q) ||
        c.stock.bseCode.includes(q) ||
        c.stock.sector.toLowerCase().includes(q)
      );
    });
    const list = [...filtered];
    const f = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const av = sortKey === 'flushScore' || sortKey === 'checksPassed' ? a[sortKey] : a.session[sortKey];
      const bv = sortKey === 'flushScore' || sortKey === 'checksPassed' ? b[sortKey] : b.session[sortKey];
      return (av - bv) * f;
    });
    return list;
  }, [candidates, showAll, search, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortKey(key);
      setSortDir(key === 'clv' || key === 'lateDriftPct' ? 'asc' : 'desc');
    }
  };

  const sortIcon = (key: SortKey) =>
    sortKey !== key ? (
      <ArrowUpDown size={13} aria-hidden="true" opacity={0.45} />
    ) : sortDir === 'asc' ? (
      <ArrowUp size={13} aria-hidden="true" />
    ) : (
      <ArrowDown size={13} aria-hidden="true" />
    );

  const featured = buyPicks.length > 0 ? buyPicks : watchPicks.slice(0, 4);

  return (
    <div className="panel-stack">
      {/* Compact Header Strip */}
      <section className="surface-card">
        <div className="control-bar">
          <div>
            <h2 className="card-title">
              3:20 PM Pre-Close Picks · {formatShortDate(dataset.latestCompleteDate)} Close
            </h2>
            <p className="card-desc">
              Long-only cash signals across <strong>{dataset.universeCount} liquid NSE &amp; BSE stocks</strong>.
              Active rule 30-day win rate:{' '}
              <strong className="mono tone-gain">
                {activeBt.grossWinRatePct}% gross / {activeBt.netWinRatePct}% net
              </strong>{' '}
              ({activeBt.totalTrades} trades).
            </p>
          </div>

          <div className="segmented" role="group" aria-label="Next-day exit mode">
            {(
              [
                ['target_sl', `Target +${cfg.targetPct}% / SL −${cfg.stopLossPct}%`, Target],
                ['time_930', '9:30 AM Exit', Clock],
                ['hybrid_930_tpsl', 'Hybrid', Zap],
              ] as [ExitMode, string, typeof Target][]
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                className="seg-btn"
                aria-pressed={cfg.exitMode === mode}
                onClick={() => onUpdateCfg({ exitMode: mode })}
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Buy Signals or Cash Discipline Banner */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              {buyPicks.length > 0
                ? `${buyPicks.length} High-Conviction Buy Signal${buyPicks.length > 1 ? 's' : ''}`
                : 'Stay in Cash Today — 0 Strict Setups Qualified'}
            </h2>
            <p className="card-desc">
              {buyPicks.length > 0
                ? 'Passed all 6 filters: CLV ≤ 8%, late drop ≤ −0.35%, below VWAP ≥ 0.4%, RVOL ≥ 1.3x, range ≤ 6%, quality ≥ 45.'
                : 'That selectivity is how the strategy stays above 80% win rate. Closest near-matches are listed below as Watchlist.'}
            </p>
          </div>
          {buyPicks.length === 0 && (
            <span className="badge badge-info">
              <ShieldCheck size={13} aria-hidden="true" /> Cash Protected
            </span>
          )}
        </div>

        {featured.length > 0 && (
          <div className="three-col">
            {featured.map((c) => (
              <button
                key={c.stock.symbol}
                type="button"
                className="compare-card"
                onClick={() => onSelectStock(c)}
              >
                <div className="compare-card-top">
                  <div>
                    <div className="mono" style={{ fontSize: '1rem', fontWeight: 700 }}>
                      {c.stock.symbol}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      BSE {c.stock.bseCode} · {c.stock.sector}
                    </div>
                  </div>
                  <span className={`badge ${c.signalTier === 'Buy' ? 'badge-gain' : 'badge-warn'}`}>
                    {c.signalTier === 'Buy' && <CheckCircle2 size={12} aria-hidden="true" />}
                    {c.signalTier} · {c.checksPassed}/6
                  </span>
                </div>

                <div className="compare-metrics">
                  <div>
                    <div className="cm-label">Entry ₹</div>
                    <div className="cm-val">{formatPrice(c.session.close)}</div>
                  </div>
                  <div>
                    <div className="cm-label">Target</div>
                    <div className="cm-val tone-gain">{formatPrice(c.targetPrice)}</div>
                  </div>
                  <div>
                    <div className="cm-label">Stop-Loss</div>
                    <div className="cm-val tone-loss">{formatPrice(c.stopPrice)}</div>
                  </div>
                  <div>
                    <div className="cm-label">Qty</div>
                    <div className="cm-val">{c.suggestedQty}</div>
                  </div>
                  <div>
                    <div className="cm-label">CLV / Late</div>
                    <div className="cm-val">
                      {(c.session.clv * 100).toFixed(0)}% / {formatSignedPct(c.session.lateDriftPct, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="cm-label">RVOL</div>
                    <div className="cm-val">{c.session.rvol.toFixed(2)}x</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Clean Compact Screener */}
      <section className="surface-card">
        <div className="card-header">
          <div className="segmented" role="group" aria-label="Filter universe">
            <button type="button" className="seg-btn" aria-pressed={!showAll} onClick={() => setShowAll(false)}>
              Setups &amp; Watchlist ({candidates.filter((c) => c.signalTier !== 'Skip').length})
            </button>
            <button type="button" className="seg-btn" aria-pressed={showAll} onClick={() => setShowAll(true)}>
              All {dataset.universeCount} Stocks
            </button>
          </div>
          <div className="field">
            <label htmlFor="quick-search" className="visually-hidden">
              Search stock
            </label>
            <input
              id="quick-search"
              type="search"
              className="input"
              placeholder="Search symbol, BSE code, sector…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ minInlineSize: 220 }}
            />
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="NSE and BSE BTST screener" className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Stock (NSE / BSE)</th>
                <th scope="col">Status</th>
                <th scope="col" className="num" aria-sort={sortKey === 'checksPassed' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sort-btn num" onClick={() => handleSort('checksPassed')}>
                    Checks {sortIcon('checksPassed')}
                  </button>
                </th>
                <th scope="col" className="num">Close ₹</th>
                <th scope="col" className="num" aria-sort={sortKey === 'ret1' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sort-btn num" onClick={() => handleSort('ret1')}>
                    Day % {sortIcon('ret1')}
                  </button>
                </th>
                <th scope="col" className="num" aria-sort={sortKey === 'clv' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sort-btn num" onClick={() => handleSort('clv')}>
                    CLV {sortIcon('clv')}
                  </button>
                </th>
                <th scope="col" className="num" aria-sort={sortKey === 'lateDriftPct' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sort-btn num" onClick={() => handleSort('lateDriftPct')}>
                    Late % {sortIcon('lateDriftPct')}
                  </button>
                </th>
                <th scope="col" className="num" aria-sort={sortKey === 'rvol' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sort-btn num" onClick={() => handleSort('rvol')}>
                    RVOL {sortIcon('rvol')}
                  </button>
                </th>
                <th scope="col" className="num">Target / SL</th>
                <th scope="col">15D</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                    No stocks match the current filter. Click <strong>All {dataset.universeCount} Stocks</strong> to browse the full universe.
                  </td>
                </tr>
              ) : (
                rows.map((c) => (
                  <tr key={c.stock.symbol}>
                    <th scope="row">
                      <button type="button" className="stock-trigger" onClick={() => onSelectStock(c)}>
                        <span className="stock-sym">{c.stock.symbol}</span>
                        <span className="stock-sub">
                          {c.stock.bseCode} · {c.stock.sector}
                        </span>
                      </button>
                    </th>
                    <td>
                      <span
                        className={`badge ${
                          c.signalTier === 'Buy'
                            ? 'badge-gain'
                            : c.signalTier === 'Watch'
                            ? 'badge-warn'
                            : 'badge-neutral'
                        }`}
                      >
                        {c.signalTier}
                      </span>
                    </td>
                    <td className="num mono" style={{ fontWeight: 700 }}>{c.checksPassed}/6</td>
                    <td className="num mono">{formatPrice(c.session.close)}</td>
                    <td className={`num mono ${c.session.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                      {formatSignedPct(c.session.ret1)}
                    </td>
                    <td className="num mono" style={{ fontWeight: c.session.clv <= 0.08 ? 700 : 400 }}>
                      {(c.session.clv * 100).toFixed(0)}%
                    </td>
                    <td className={`num mono ${c.session.lateDriftPct <= -0.35 ? 'tone-gain' : 'tone-muted'}`}>
                      {formatSignedPct(c.session.lateDriftPct)}
                    </td>
                    <td className="num mono" style={{ fontWeight: c.session.rvol >= 1.3 ? 700 : 400 }}>
                      {c.session.rvol.toFixed(2)}x
                    </td>
                    <td className="num mono" style={{ fontSize: '0.75rem' }}>
                      <span className="tone-gain">{formatPrice(c.targetPrice)}</span>
                      <span className="tone-muted"> / </span>
                      <span className="tone-loss">{formatPrice(c.stopPrice)}</span>
                    </td>
                    <td>
                      <MiniSparkline sessions={c.stock.sessions} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <p className="card-desc" style={{ fontSize: '0.75rem', marginBlockStart: '0.55rem' }}>
          Position sizing uses {formatInr(cfg.capitalTotalInr)} ÷ {cfg.slotDivisor} slots (
          {formatInr(cfg.capitalTotalInr / cfg.slotDivisor)}/trade). Click any stock for charts, financials &amp; news.
        </p>
      </section>
    </div>
  );
}
