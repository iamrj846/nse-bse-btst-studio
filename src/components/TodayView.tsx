import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Download,
  ShieldCheck,
  Target,
  Zap,
} from 'lucide-react';
import type { ExitMode, MarketDataset, RankedCandidate, StrategyConfig } from '../types';
import {
  formatInr,
  formatPrice,
  formatShortDate,
  formatSignedPct,
  scoreTone,
} from '../utils/format';
import { MiniSparkline } from './Charts';

type SortKey = 'compositeScore' | 'rvol' | 'last30VolSurge' | 'clv' | 'ret1' | 'rsVsNifty' | 'targetPct';

interface TodayViewProps {
  dataset: MarketDataset;
  candidates: RankedCandidate[];
  cfg: StrategyConfig;
  onUpdateCfg: (patch: Partial<StrategyConfig>) => void;
  onSelectStock: (cand: RankedCandidate) => void;
}

export function TodayView({ dataset, candidates, cfg, onUpdateCfg, onSelectStock }: TodayViewProps) {
  const [search, setSearch] = useState('');
  const [sector, setSector] = useState('ALL');
  const [onlyActionable, setOnlyActionable] = useState(false);
  const [hideEventRisk, setHideEventRisk] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('compositeScore');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [statusMsg, setStatusMsg] = useState('');

  const sectors = useMemo(() => {
    const s = new Set(candidates.map((c) => c.stock.sector));
    return ['ALL', ...Array.from(s).sort()];
  }, [candidates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = candidates.filter((c) => {
      if (sector !== 'ALL' && c.stock.sector !== sector) return false;
      if (onlyActionable && c.signalTier !== 'Strong Buy' && c.signalTier !== 'Buy') return false;
      if (hideEventRisk && c.hasEventRisk) return false;
      if (q) {
        const hit =
          c.stock.symbol.toLowerCase().includes(q) ||
          c.stock.name.toLowerCase().includes(q) ||
          c.stock.bseCode.includes(q) ||
          c.stock.sector.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const av =
        sortKey === 'compositeScore'
          ? a.compositeScore
          : sortKey === 'targetPct'
          ? a.targetPct
          : a.session[sortKey];
      const bv =
        sortKey === 'compositeScore'
          ? b.compositeScore
          : sortKey === 'targetPct'
          ? b.targetPct
          : b.session[sortKey];
      return (av - bv) * factor;
    });
    return list;
  }, [candidates, search, sector, onlyActionable, hideEventRisk, sortKey, sortDir]);

  const topPicks = useMemo(
    () => candidates.filter((c) => !hideEventRisk || !c.hasEventRisk).slice(0, cfg.topNPerDay),
    [candidates, cfg.topNPerDay, hideEventRisk]
  );

  const handleSort = (key: SortKey, label: string) => {
    const nextDir = sortKey === key && sortDir === 'desc' ? 'asc' : 'desc';
    setSortKey(key);
    setSortDir(nextDir);
    setStatusMsg(`Sorted by ${label}, ${nextDir === 'asc' ? 'ascending' : 'descending'}, ${filtered.length} stocks`);
  };

  const exportPlanCsv = () => {
    const headers = ['Rank', 'Symbol', 'BSE Code', 'Tier', 'Score', 'Entry Ref INR', 'Target INR', 'Stop-Loss INR', 'Qty', 'Allocation INR', 'Est Charges INR', 'RVOL', 'CLV'];
    const rows = topPicks.map((c, idx) => [
      idx + 1,
      c.stock.symbol,
      c.stock.bseCode,
      `"${c.signalTier}"`,
      c.compositeScore,
      c.session.close,
      c.targetPrice,
      c.stopPrice,
      c.suggestedQty,
      c.suggestedAllocInr,
      c.estChargesInr,
      c.session.rvol,
      c.session.clv,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `btst-action-plan-${dataset.latestCompleteDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={13} aria-hidden="true" opacity={0.5} />;
    return sortDir === 'asc' ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" />;
  };

  const strongCount = candidates.filter((c) => c.signalTier === 'Strong Buy').length;
  const buyCount = candidates.filter((c) => c.signalTier === 'Buy').length;
  const avgRvolTop =
    topPicks.length > 0 ? topPicks.reduce((s, c) => s + c.session.rvol, 0) / topPicks.length : 0;

  return (
    <div className="panel-stack">
      <p role="status" className="visually-hidden">
        {statusMsg}
      </p>

      {/* Top Regime & Exit Selector */}
      <section className="surface-card">
        <div className="control-bar">
          <div>
            <h2 className="card-title">
              Pre-Close BTST Action Desk · {formatShortDate(dataset.latestCompleteDate)} Close
            </h2>
            <p className="card-desc">
              <strong>Long-only cash equity signals</strong> ranked by 9 parallel algorithms (including institutional{' '}
              <em>Closing-Flush Snapback</em>) for entry at <strong>3:15–3:29 PM IST</strong> and next-day exit. Click any stock for charts, financials &amp; news.
            </p>
          </div>

          <div className="segmented" role="group" aria-label="Next-day exit rule">
            {(
              [
                ['time_930', '9:30 AM Exit', Clock],
                ['target_sl', 'Target / Stop-Loss', Target],
                ['hybrid_930_tpsl', 'Hybrid (9:30 + TP/SL)', Zap],
              ] as [ExitMode, string, typeof Clock][]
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

        <div className="notice info" style={{ marginBlockStart: '0.9rem' }}>
          <ShieldCheck size={18} aria-hidden="true" style={{ flex: 'none', marginBlockStart: 2 }} />
          <div>
            <strong>Market Regime: {dataset.regime.label}</strong> (India VIX:{' '}
            <span className="mono">{dataset.regime.vix}</span> · Size Multiplier:{' '}
            <span className="mono">{dataset.regime.multiplier}x</span>) — {dataset.regime.note}
          </div>
        </div>
      </section>

      {/* Snapshot KPIs */}
      <div className="kpi-grid">
        <div className="kpi-box">
          <span className="kpi-label">Universe Scanned</span>
          <span className="kpi-value">{dataset.universeCount}</span>
          <span className="kpi-sub">NSE + BSE liquid leaders</span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Actionable Signals</span>
          <span className="kpi-value tone-gain" style={{ fontSize: '1.15rem' }}>
            {strongCount} Strong · {buyCount} Buy
          </span>
          <span className="kpi-sub">Min consensus score ≥ {cfg.minScore}</span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Top {cfg.topNPerDay} Avg RVOL</span>
          <span className="kpi-value">{avgRvolTop.toFixed(2)}x</span>
          <span className="kpi-sub">vs 20-day median volume</span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Per-Slot Capital</span>
          <span className="kpi-value">
            {formatInr(
              (cfg.capitalTotalInr * Math.min(1, cfg.useRegimeSizing ? dataset.regime.multiplier : 1)) /
                Math.max(1, cfg.topNPerDay)
            )}
          </span>
          <span className="kpi-sub">
            Total: {formatInr(cfg.capitalTotalInr)} ÷ {cfg.topNPerDay} slots
          </span>
        </div>
      </div>

      {/* Top N Pre-Close Action Cards */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Top {cfg.topNPerDay} Pre-Close BTST Candidates</h2>
            <p className="card-desc">
              {cfg.exitMode === 'time_930'
                ? 'Active Exit: Sell all positions at 9:30 AM IST next trading day (Target/SL shown below as risk guardrails).'
                : cfg.exitMode === 'target_sl'
                ? `Active Exit: Target +${cfg.targetPct}% / Stop-Loss −${cfg.stopLossPct}% (${cfg.targetMode === 'atr_scaled' ? 'ATR-scaled' : 'fixed'}), else 3:30 PM close.`
                : 'Active Exit: Take Target or Stop-Loss if hit before 9:30 AM IST, otherwise exit cleanly at 9:30 AM IST.'}
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={exportPlanCsv}>
            <Download size={14} aria-hidden="true" />
            Export Plan CSV
          </button>
        </div>

        <div className="three-col">
          {topPicks.map((c, idx) => {
            const tone = scoreTone(c.compositeScore);
            return (
              <button
                key={c.stock.symbol}
                type="button"
                className="compare-card"
                onClick={() => onSelectStock(c)}
                style={{ cursor: 'pointer' }}
              >
                <div className="compare-card-top">
                  <div>
                    <div className="mono" style={{ fontSize: '1rem', fontWeight: 700 }}>
                      #{idx + 1} {c.stock.symbol}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      BSE {c.stock.bseCode} · {c.stock.sector}
                    </div>
                  </div>
                  <span
                    className={`badge ${
                      tone === 'high' ? 'badge-gain' : tone === 'mid' ? 'badge-warn' : 'badge-loss'
                    }`}
                  >
                    {c.compositeScore.toFixed(1)}
                  </span>
                </div>

                <div className="compare-metrics">
                  <div>
                    <div className="cm-label">Entry Ref</div>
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
                    <div className="cm-label">RVOL</div>
                    <div className="cm-val">{c.session.rvol}x</div>
                  </div>
                  <div>
                    <div className="cm-label">Break-even</div>
                    <div className="cm-val">{c.breakEvenPct.toFixed(2)}%</div>
                  </div>
                </div>

                <div className="tag-row">
                  {c.hasEventRisk && (
                    <span className="badge badge-warn">
                      <AlertTriangle size={11} aria-hidden="true" /> Event Risk
                    </span>
                  )}
                  {c.session.tags.slice(0, 3).map((t) => (
                    <span key={t} className="badge badge-neutral">
                      {t}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Full Screener Table */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">All {dataset.universeCount} NSE &amp; BSE Stocks Ranked</h2>
            <p className="card-desc">
              Instant local filtering with zero API calls. Sort by composite score, RVOL, 3PM volume surge, or close location.
            </p>
          </div>
          <div className="filter-row">
            <div className="field">
              <label htmlFor="search-stock">Search ticker / BSE code</label>
              <input
                id="search-stock"
                className="input"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="e.g. RELIANCE, 532540"
              />
            </div>
            <div className="field">
              <label htmlFor="filter-sector">Sector</label>
              <select
                id="filter-sector"
                className="select"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
              >
                {sectors.map((s) => (
                  <option key={s} value={s}>
                    {s === 'ALL' ? 'All Sectors' : s}
                  </option>
                ))}
              </select>
            </div>
            <label className="checkbox-label" htmlFor="chk-actionable">
              <input
                id="chk-actionable"
                type="checkbox"
                checked={onlyActionable}
                onChange={(e) => setOnlyActionable(e.target.checked)}
              />
              Buy / Strong Buy only
            </label>
            <label className="checkbox-label" htmlFor="chk-evrisk">
              <input
                id="chk-evrisk"
                type="checkbox"
                checked={hideEventRisk}
                onChange={(e) => setHideEventRisk(e.target.checked)}
              />
              Hide 3-day event risks
            </label>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="screener-caption"
          className="table-wrapper"
        >
          <table className="data-table">
            <caption id="screener-caption">
              Showing {filtered.length} of {candidates.length} NSE &amp; BSE stocks scored from {dataset.latestCompleteDate} closing 15m data
            </caption>
            <thead>
              <tr>
                <th scope="col">Stock (NSE / BSE)</th>
                <th scope="col">Signal</th>
                <th
                  scope="col"
                  className="num"
                  aria-sort={sortKey === 'compositeScore' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button
                    type="button"
                    className="sort-btn num"
                    aria-description="Sortable"
                    onClick={() => handleSort('compositeScore', 'Score')}
                  >
                    Score {renderSortIcon('compositeScore')}
                  </button>
                </th>
                <th scope="col" className="num">Close ₹</th>
                <th
                  scope="col"
                  className="num"
                  aria-sort={sortKey === 'ret1' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button
                    type="button"
                    className="sort-btn num"
                    aria-description="Sortable"
                    onClick={() => handleSort('ret1', 'Day Return')}
                  >
                    Day % {renderSortIcon('ret1')}
                  </button>
                </th>
                <th
                  scope="col"
                  className="num"
                  aria-sort={sortKey === 'rvol' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button
                    type="button"
                    className="sort-btn num"
                    aria-description="Sortable"
                    onClick={() => handleSort('rvol', 'RVOL')}
                  >
                    RVOL {renderSortIcon('rvol')}
                  </button>
                </th>
                <th
                  scope="col"
                  className="num"
                  aria-sort={sortKey === 'last30VolSurge' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button
                    type="button"
                    className="sort-btn num"
                    aria-description="Sortable"
                    onClick={() => handleSort('last30VolSurge', '3PM Surge')}
                  >
                    3PM {renderSortIcon('last30VolSurge')}
                  </button>
                </th>
                <th
                  scope="col"
                  className="num"
                  aria-sort={sortKey === 'clv' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button
                    type="button"
                    className="sort-btn num"
                    aria-description="Sortable"
                    onClick={() => handleSort('clv', 'Close Location')}
                  >
                    CLV {renderSortIcon('clv')}
                  </button>
                </th>
                <th
                  scope="col"
                  className="num"
                  aria-sort={sortKey === 'rsVsNifty' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button
                    type="button"
                    className="sort-btn num"
                    aria-description="Sortable"
                    onClick={() => handleSort('rsVsNifty', 'Alpha vs Nifty')}
                  >
                    α Nifty {renderSortIcon('rsVsNifty')}
                  </button>
                </th>
                <th scope="col" className="num">Target / SL</th>
                <th scope="col">15D</th>
                <th scope="col">Cue</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const tone = scoreTone(c.compositeScore);
                return (
                  <tr key={c.stock.symbol}>
                    <th scope="row">
                      <button
                        type="button"
                        className="stock-trigger"
                        onClick={() => onSelectStock(c)}
                      >
                        <span className="stock-sym">{c.stock.symbol}</span>
                        <span className="stock-sub">
                          {c.stock.bseCode} · {c.stock.sector}
                        </span>
                      </button>
                    </th>
                    <td>
                      <span
                        className={`badge ${
                          c.signalTier === 'Strong Buy'
                            ? 'badge-gain'
                            : c.signalTier === 'Buy'
                            ? 'badge-info'
                            : c.signalTier === 'Avoid'
                            ? 'badge-loss'
                            : 'badge-neutral'
                        }`}
                      >
                        {c.signalTier === 'Strong Buy' && <CheckCircle2 size={12} aria-hidden="true" />}
                        {c.signalTier}
                      </span>
                    </td>
                    <td className="num">
                      <div className="score-cell" style={{ justifyContent: 'flex-end' }}>
                        <span className="score-bar-track" style={{ inlineSize: 34 }} aria-hidden="true">
                          <span
                            className={`score-bar-fill ${tone}`}
                            style={{ inlineSize: `${Math.min(100, c.compositeScore)}%`, display: 'block' }}
                          />
                        </span>
                        <span className="mono" style={{ fontWeight: 700, minInlineSize: '3ch' }}>
                          {c.compositeScore.toFixed(1)}
                        </span>
                      </div>
                    </td>
                    <td className="num mono">{formatPrice(c.session.close)}</td>
                    <td className={`num mono ${c.session.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                      {formatSignedPct(c.session.ret1)}
                    </td>
                    <td className="num mono" style={{ fontWeight: c.session.rvol >= 1.3 ? 700 : 400 }}>
                      {c.session.rvol.toFixed(2)}x
                    </td>
                    <td className="num mono" style={{ fontWeight: c.session.last30VolSurge >= 1.3 ? 700 : 400 }}>
                      {c.session.last30VolSurge.toFixed(2)}x
                    </td>
                    <td className="num mono">{(c.session.clv * 100).toFixed(0)}%</td>
                    <td className={`num mono ${c.session.rsVsNifty >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                      {formatSignedPct(c.session.rsVsNifty)}
                    </td>
                    <td className="num mono" style={{ fontSize: '0.74rem' }}>
                      <span className="tone-gain">{formatPrice(c.targetPrice)}</span>
                      <span className="tone-muted"> / </span>
                      <span className="tone-loss">{formatPrice(c.stopPrice)}</span>
                    </td>
                    <td>
                      <MiniSparkline sessions={c.stock.sessions} />
                    </td>
                    <td>
                      <div className="tag-row" style={{ flexWrap: 'nowrap' }}>
                        {c.hasEventRisk ? (
                          <span className="badge badge-warn">
                            <AlertTriangle size={11} aria-hidden="true" /> Event
                          </span>
                        ) : c.session.clv <= 0.25 ? (
                          <span className="badge badge-gain">Flush</span>
                        ) : c.session.tags[0] ? (
                          <span className="badge badge-neutral">{c.session.tags[0]}</span>
                        ) : (
                          <span className="tone-muted" style={{ fontSize: '0.75rem' }}>—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
