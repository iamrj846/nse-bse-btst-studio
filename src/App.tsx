import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Calendar,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  KeyRound,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import {
  BrokerPreset,
  BseRateSchedule,
  calculateBtstCharges,
  computeTradeCharges,
  DematGender,
  ExchangeChoice,
} from './lib/charges';

type ThemeChoice = 'system' | 'light' | 'dark';
type PickScope = 'best2y' | 'all';
type ReplayFilter = 'signals' | 'best2y' | 'all';

interface StatsBlock {
  trades: number;
  grossWinPct: number;
  netWinPct: number;
  netAvgPct: number;
  avgWinPct: number;
  avgLossPct: number;
  pf: number;
  days: number;
}

interface NextPick {
  symbol: string;
  bseCode: string;
  name: string;
  sector: string;
  probPct: number;
  entryPrice: number;
  entryTime: string;
  exitTime: string;
  pastWinRatePct: number;
  pastGrossWinPct: number;
  pastWins: number;
  pastTrades: number;
  pastNetAvgPct: number;
  isBest2Y: number;
  date: string;
}

interface ReplayPickRaw {
  s: string;
  b: string;
  n: string;
  p: number;
  ep: number;
  xp: number;
  ex: number; // 1 = exact 15m (9:30-10:00 AM avg), 0 = 1h HLC3 proxy (corr 0.975)
  sg: number;
  el: number;
}

interface Dataset {
  generatedAtIst: string;
  universeCount: number;
  latestCompleteDate: string;
  backtestRange: string;
  backtestDays: number;
  totalStockDaysTested: number;
  costRoundTripPct: number;
  entryTime: string;
  exitTime: string;
  sigProbThrPct: number;
  best2YCount: number;
  best2YMinWrPct: number;
  modelInfo: {
    name: string;
    featuresCount: number;
    aucNet: number;
    aucBeatsMarket: number;
    baseline: StatsBlock;
    signalStats: StatsBlock;
    highConvStats: StatsBlock;
  };
  nextPicks: NextPick[];
  replayDates: string[];
  backdatePicks: Record<string, { nd: string; pk: ReplayPickRaw[] }>;
}

const REPO_OWNER = 'iamrj846';
const REPO_NAME = 'nse-bse-btst-studio';
const WORKFLOW_FILE = 'deploy.yml';
const ACTIONS_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}/actions/workflows/${WORKFLOW_FILE}`;
const PAT_KEY = 'closeedge-gh-dispatch-pat';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const inrWhole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const fmtPct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;

function fmtDate(iso: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const QUICK_AMOUNTS = [10000, 25000, 50000, 100000, 200000];

export function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Section 1: Best Picks controls
  const [pickScope, setPickScope] = useState<PickScope>('best2y');

  // Section 2: Past Date Checker controls
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [replayFilter, setReplayFilter] = useState<ReplayFilter>('signals');

  // Shared amount / Charges Calculator controls
  const [amountPerStock, setAmountPerStock] = useState<number>(100000);
  const [numStocks, setNumStocks] = useState<number>(1);
  const [broker, setBroker] = useState<BrokerPreset>('groww');
  const [exchange, setExchange] = useState<ExchangeChoice>('NSE');
  const [bseSchedule, setBseSchedule] = useState<BseRateSchedule>('2026');
  const [gender, setGender] = useState<DematGender>('male');
  const [customBrokPct, setCustomBrokPct] = useState<number>(0.1);
  const [customBrokCap, setCustomBrokCap] = useState<number>(20);
  const [customBrokMin, setCustomBrokMin] = useState<number>(0);
  const [customDpPreGst, setCustomDpPreGst] = useState<number>(20);

  // Compute Next Picks modal
  const [computing, setComputing] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [ghPat, setGhPat] = useState<string>(() => {
    try { return localStorage.getItem(PAT_KEY) ?? ''; } catch { return ''; }
  });
  const [theme, setTheme] = useState<ThemeChoice>(() => {
    try {
      const v = localStorage.getItem('color-scheme');
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch { return 'system'; }
  });
  const dlgRef = useRef<HTMLDialogElement>(null);

  const loadSnapshot = async (cacheBust = false) => {
    const url = cacheBust ? `./data/minimal-btst.json?t=${Date.now()}` : './data/minimal-btst.json';
    const res = await fetch(url, { cache: cacheBust ? 'no-store' : 'default' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as Dataset;
    setData(json);
    setSelectedDate((prev) => (prev && json.backdatePicks[prev] ? prev : json.replayDates[0] ?? ''));
    setError(null);
    return json;
  };

  useEffect(() => {
    loadSnapshot(false).catch((e) => setError(`Could not load market data (${e.message}).`));
  }, []);

  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', theme === 'system' ? 'light dark' : theme);
    try {
      if (theme === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', theme);
    } catch { /* ignore */ }
  }, [theme]);

  // Section 1: Best Picks for Next Trading Day (no Signals column, no separate Eligible table)
  const visiblePicks = useMemo(() => {
    if (!data) return [];
    const list = pickScope === 'best2y'
      ? data.nextPicks.filter((p) => p.isBest2Y === 1)
      : data.nextPicks;
    return list.slice(0, 20);
  }, [data, pickScope]);

  // Section 2: Past Date Checker (2-Year Replay)
  const replayIdx = useMemo(() => {
    if (!data || !selectedDate) return -1;
    return data.replayDates.indexOf(selectedDate);
  }, [data, selectedDate]);

  const replayDayObj = data && selectedDate ? data.backdatePicks[selectedDate] : null;

  const replayRows = useMemo(() => {
    if (!replayDayObj) return [];
    const amt = Math.max(100, Number.isFinite(amountPerStock) ? amountPerStock : 100000);
    const filtered = replayDayObj.pk.filter((item) => {
      if (replayFilter === 'signals') return item.sg === 1;
      if (replayFilter === 'best2y') return item.el === 1;
      return true;
    });
    const listToShow = filtered.length > 0 ? filtered : [];
    return listToShow.map((item) => {
      const qty = Math.max(1, Math.floor(amt / Math.max(item.ep, 0.01)));
      const buyVal = qty * item.ep;
      const sellVal = qty * item.xp;
      const charges = computeTradeCharges(buyVal, sellVal, broker, exchange, gender);
      const grossInr = sellVal - buyVal;
      const netInr = grossInr - charges;
      const grossPct = ((item.xp - item.ep) / item.ep) * 100;
      const netPct = buyVal > 0 ? (netInr / buyVal) * 100 : 0;
      return { ...item, qty, buyVal, sellVal, charges, grossInr, netInr, grossPct, netPct };
    });
  }, [replayDayObj, replayFilter, amountPerStock, broker, exchange, gender]);

  const replaySummary = useMemo(() => {
    if (replayRows.length === 0) {
      return { count: 0, wins: 0, avgNetPct: 0, totalNetInr: 0, totalCharges: 0 };
    }
    const wins = replayRows.filter((r) => r.netInr > 0).length;
    const avgNetPct = replayRows.reduce((a, r) => a + r.netPct, 0) / replayRows.length;
    const totalNetInr = replayRows.reduce((a, r) => a + r.netInr, 0);
    const totalCharges = replayRows.reduce((a, r) => a + r.charges, 0);
    return { count: replayRows.length, wins, avgNetPct, totalNetInr, totalCharges };
  }, [replayRows]);

  // Section 3: Exact End-to-End Charges Calculator (excluding P&L)
  const charges = useMemo(
    () =>
      calculateBtstCharges({
        amountPerStock,
        numStocks,
        broker,
        exchange,
        bseSchedule,
        gender,
        customBrokPct,
        customBrokCap,
        customBrokMin,
        customDpPreGst,
      }),
    [amountPerStock, numStocks, broker, exchange, bseSchedule, gender, customBrokPct, customBrokCap, customBrokMin, customDpPreGst]
  );

  // On-demand Compute Next Picks handler
  const handleComputeNow = async () => {
    setComputing(true);
    setStatusNote('');
    try {
      const token = ghPat.trim();
      if (token) {
        const resp = await fetch(
          `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
          {
            method: 'POST',
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ref: 'main' }),
          }
        );
        if (!resp.ok) throw new Error(`GitHub returned HTTP ${resp.status}. Make sure the token has Actions: write access.`);
        setStatusNote('Started a fresh market scan on GitHub Actions. Reload in ~90 seconds to see updated picks.');
      } else {
        const fresh = await loadSnapshot(true);
        setStatusNote(`Loaded the latest saved picks (${fresh.generatedAtIst}). Use the popup to run a fresh live market scan.`);
        dlgRef.current?.showModal();
      }
    } catch (e) {
      setStatusNote(e instanceof Error ? e.message : 'Could not trigger refresh.');
    } finally {
      setComputing(false);
    }
  };

  const savePat = (val: string) => {
    setGhPat(val);
    try {
      if (val.trim()) localStorage.setItem(PAT_KEY, val.trim());
      else localStorage.removeItem(PAT_KEY);
    } catch { /* ignore */ }
  };

  const jumpDate = (delta: number) => {
    // replayDates is newest-first: delta -1 goes older, +1 goes newer
    if (!data || replayIdx < 0) return;
    const nextIdx = replayIdx - delta;
    if (nextIdx >= 0 && nextIdx < data.replayDates.length) {
      setSelectedDate(data.replayDates[nextIdx]);
    }
  };

  return (
    <div className="app-shell">
      {/* Clean Minimal Header */}
      <header className="site-header">
        <div className="container header-inner">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <CandlestickChart size={20} />
            </div>
            <div>
              <h1 id="main-heading" tabIndex={-1} className="brand-title">
                CloseEdge BTST
              </h1>
              <p className="brand-subtitle">
                Buy near 3:30 PM today · Sell next morning between 9:30–10:00 AM
              </p>
            </div>
          </div>

          <div className="header-meta">
            <button type="button" className="btn btn-primary" onClick={handleComputeNow} disabled={computing}>
              <RefreshCw size={15} aria-hidden="true" className={computing ? 'spin' : ''} />
              {computing ? 'Updating…' : 'Compute Next Picks'}
            </button>

            <div className="theme-control" role="group" aria-label="Color theme">
              {([['system', Monitor, 'System'], ['light', Sun, 'Light'], ['dark', Moon, 'Dark']] as const).map(([val, Icon, lbl]) => (
                <button
                  key={val}
                  type="button"
                  className="theme-btn"
                  aria-label={`${lbl} theme`}
                  aria-pressed={theme === val}
                  onClick={() => setTheme(val)}
                >
                  <Icon size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="container">
        {statusNote && (
          <div className="notice info" role="status" style={{ marginBlockEnd: '1rem' }}>
            {statusNote}
          </div>
        )}
        {error && (
          <div className="notice warn" role="alert" style={{ marginBlockEnd: '1rem' }}>
            {error}
          </div>
        )}
        {!data && !error && (
          <div className="surface-card" style={{ textAlign: 'center', padding: '2.5rem' }}>
            Loading latest NSE/BSE picks…
          </div>
        )}

        {data && (
          <div className="panel-stack">
            {/* At-a-glance Plain-English Overview */}
            <div className="summary-strip" aria-label="Strategy overview">
              <div className="summary-tile">
                <span className="summary-label">Latest Market Data</span>
                <span className="summary-value">{fmtDate(data.latestCompleteDate)}</span>
                <span className="summary-sub">{data.universeCount} liquid NSE/BSE stocks scanned</span>
              </div>
              <div className="summary-tile">
                <span className="summary-label">2-Year Backtest Win Rate</span>
                <span className="summary-value tone-gain">
                  {data.modelInfo.highConvStats.grossWinPct.toFixed(1)}% <span className="receipt-sub-note">at 62%+ chance</span>
                </span>
                <span className="summary-sub">
                  {data.modelInfo.highConvStats.netWinPct.toFixed(1)}% net (PF {data.modelInfo.highConvStats.pf}) · {data.modelInfo.signalStats.netWinPct.toFixed(1)}% net at 54%+ ({data.backtestDays}d)
                </span>
              </div>
              <div className="summary-tile">
                <span className="summary-label">Buy &amp; Sell Rule</span>
                <span className="summary-value">9:30–10:00 AM</span>
                <span className="summary-sub">Morning exit only · No target or stop-loss</span>
              </div>
            </div>

            {/* SECTION 1: Best Picks for Next Trading Day (No separate Eligible table, No Signals column!) */}
            <section className="surface-card" aria-labelledby="picks-title">
              <div className="card-header">
                <div>
                  <div className="section-heading-row">
                    <span className="step-badge" aria-hidden="true">1</span>
                    <h2 id="picks-title" className="card-title">
                      Best Picks for Next Trading Day
                    </h2>
                  </div>
                  <p className="card-desc">
                    Top picks ranked by chance of closing in profit after charges next morning.
                    {pickScope === 'best2y'
                      ? ` Showing only our top ${data.best2YCount} performing stocks over the last 2 years (min 4 trades, ≥${data.best2YMinWrPct.toFixed(0)}% net win rate).`
                      : ` Showing the top 20 picks across all ${data.universeCount} scanned NSE/BSE stocks.`}
                  </p>
                </div>

                <div className="segmented" role="group" aria-label="Pick list filter">
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={pickScope === 'best2y'}
                    onClick={() => setPickScope('best2y')}
                  >
                    Best 2-Year Stocks
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={pickScope === 'all'}
                    onClick={() => setPickScope('all')}
                  >
                    All Stocks
                  </button>
                </div>
              </div>

              <div tabIndex={0} role="region" aria-labelledby="picks-title" className="table-wrapper" style={{ maxBlockSize: 540 }}>
                <table className="data-table" style={{ minInlineSize: 690 }}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ inlineSize: 38 }}>#</th>
                      <th scope="col">Stock (NSE / BSE)</th>
                      <th scope="col" className="num">Win Chance</th>
                      <th scope="col" className="num">2-Year Past Win Rate</th>
                      <th scope="col" className="num">Buy Time &amp; Price</th>
                      <th scope="col" className="num">Next-Day Sell Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePicks.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                          No stocks matched this filter right now. Switch to “All Stocks”.
                        </td>
                      </tr>
                    ) : (
                      visiblePicks.map((p, idx) => (
                        <tr key={p.symbol}>
                          <td className="mono tone-muted">{idx + 1}</td>
                          <th scope="row">
                            <div className="stock-sym">{p.symbol}</div>
                            <div className="stock-sub">
                              {p.name} · BSE {p.bseCode}
                            </div>
                          </th>
                          <td className="num">
                            <div className="score-cell" style={{ justifyContent: 'flex-end' }}>
                              <div className="score-bar-track" aria-hidden="true">
                                <div
                                  className={`score-bar-fill ${p.probPct >= 56 ? 'high' : p.probPct >= 48 ? 'mid' : 'low'}`}
                                  style={{ inlineSize: `${Math.min(100, Math.max(8, p.probPct))}%` }}
                                />
                              </div>
                              <span
                                className={`badge mono ${
                                  p.probPct >= 56 ? 'badge-gain' : p.probPct >= 48 ? 'badge-info' : 'badge-neutral'
                                }`}
                              >
                                {p.probPct.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="num">
                            <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
                              <span className={`cell-main mono ${p.pastWinRatePct >= 50 ? 'tone-gain' : 'tone-muted'}`}>
                                {p.pastTrades > 0 ? `${p.pastWinRatePct.toFixed(1)}%` : '—'}
                              </span>
                              <span className="cell-sub mono">
                                {p.pastTrades > 0 ? `${p.pastWins} of ${p.pastTrades} trades` : 'Few signals in 2Y'}
                              </span>
                            </div>
                          </td>
                          <td className="num">
                            <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
                              <span className="cell-main mono">{inr.format(p.entryPrice)}</span>
                              <span className="cell-sub">{p.entryTime}</span>
                            </div>
                          </td>
                          <td className="num">
                            <span className="badge badge-neutral mono">{p.exitTime}</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* SECTION 2: Past Date Checker (2-Year Replay) */}
            <section className="surface-card" aria-labelledby="replay-title">
              <div className="card-header">
                <div>
                  <div className="section-heading-row">
                    <span className="step-badge" aria-hidden="true">2</span>
                    <h2 id="replay-title" className="card-title">
                      Check Any Past Date (2-Year Profit / Loss Replay)
                    </h2>
                  </div>
                  <p className="card-desc">
                    Select any trading date from the last 2 years ({data.backtestRange}) to see what our model suggested that evening — and the actual profit or loss when sold next morning between 9:30–10:00 AM.
                  </p>
                </div>

                <div className="filter-row">
                  <div className="field">
                    <label htmlFor="replay-date">
                      <Calendar size={12} aria-hidden="true" style={{ display: 'inline', marginInlineEnd: 4, verticalAlign: '-1px' }} />
                      Pick a Date
                    </label>
                    <div className="date-nav-group">
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Previous trading day"
                        disabled={replayIdx < 0 || replayIdx >= data.replayDates.length - 1}
                        onClick={() => jumpDate(-1)}
                      >
                        <ChevronLeft size={14} aria-hidden="true" />
                      </button>
                      <select
                        id="replay-date"
                        className="select mono"
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                      >
                        {data.replayDates.map((d) => (
                          <option key={d} value={d}>
                            {fmtDate(d)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Next trading day"
                        disabled={replayIdx <= 0}
                        onClick={() => jumpDate(1)}
                      >
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="replay-filter">Show Picks</label>
                    <select
                      id="replay-filter"
                      className="select"
                      value={replayFilter}
                      onChange={(e) => setReplayFilter(e.target.value as ReplayFilter)}
                    >
                      <option value="signals">Signal Picks ({data.sigProbThrPct}%+ chance)</option>
                      <option value="best2y">Best 2-Year Stocks</option>
                      <option value="all">Top Ranked That Day</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="replay-amt">Amount / Stock (₹)</label>
                    <input
                      id="replay-amt"
                      type="number"
                      min={500}
                      step={5000}
                      className="input input-num"
                      value={amountPerStock}
                      onChange={(e) => setAmountPerStock(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </div>
                </div>
              </div>

              {/* Day Result Summary */}
              <div className="day-summary-grid">
                <div className="day-stat">
                  <span className="day-stat-lbl">Next-Day Exit Date</span>
                  <span className="day-stat-val" style={{ fontSize: '0.88rem' }}>
                    {replayDayObj ? fmtDate(replayDayObj.nd) : '—'}
                  </span>
                </div>
                <div className="day-stat">
                  <span className="day-stat-lbl">Winning Picks</span>
                  <span className="day-stat-val">
                    {replaySummary.wins} / {replaySummary.count}
                  </span>
                </div>
                <div className="day-stat">
                  <span className="day-stat-lbl">Avg Return (After Fees)</span>
                  <span className={`day-stat-val ${replaySummary.count === 0 ? '' : replaySummary.avgNetPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                    {replaySummary.count > 0 ? fmtPct(replaySummary.avgNetPct) : '—'}
                  </span>
                </div>
                <div className="day-stat">
                  <span className="day-stat-lbl">Total Net Profit / Loss</span>
                  <span className={`day-stat-val ${replaySummary.count === 0 ? '' : replaySummary.totalNetInr >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                    {replaySummary.count > 0
                      ? `${replaySummary.totalNetInr >= 0 ? '+' : '−'}${inr.format(Math.abs(replaySummary.totalNetInr))}`
                      : '—'}
                  </span>
                </div>
              </div>

              <div tabIndex={0} role="region" aria-labelledby="replay-title" className="table-wrapper" style={{ maxBlockSize: 420 }}>
                <table className="data-table" style={{ minInlineSize: 740 }}>
                  <thead>
                    <tr>
                      <th scope="col">Stock (NSE / BSE)</th>
                      <th scope="col" className="num">Win Chance</th>
                      <th scope="col" className="num">Buy Price (3:15–3:29 PM)</th>
                      <th scope="col" className="num">Sold Price (9:30–10:00 AM)</th>
                      <th scope="col" className="num">Charges ({broker === 'zerodha' ? 'Zerodha' : broker === 'groww' ? 'Groww' : 'Custom'})</th>
                      <th scope="col" className="num">Net Return %</th>
                      <th scope="col" className="num">Net Profit / Loss</th>
                    </tr>
                  </thead>
                  <tbody>
                    {replayRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ textAlign: 'center', padding: '1.35rem', color: 'var(--text-muted)' }}>
                          No stocks met the “{replayFilter === 'signals' ? `${data.sigProbThrPct}%+ signal` : 'Best 2-Year'}” filter on this date. Change “Show Picks” to “Top Ranked That Day” to view the top 5 picks.
                        </td>
                      </tr>
                    ) : (
                      replayRows.map((r) => (
                        <tr key={r.s}>
                          <th scope="row">
                            <div className="stock-sym">{r.s}</div>
                            <div className="stock-sub">
                              {r.n} · {r.qty} qty
                            </div>
                          </th>
                          <td className="num">
                            <span className={`badge mono ${r.p >= 56 ? 'badge-gain' : r.p >= 48 ? 'badge-info' : 'badge-neutral'}`}>
                              {r.p.toFixed(1)}%
                            </span>
                          </td>
                          <td className="num mono">{inr.format(r.ep)}</td>
                          <td className="num">
                            <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
                              <span className="cell-main mono">{inr.format(r.xp)}</span>
                              <span className="cell-sub">{r.ex === 1 ? 'Exact 15m avg' : '1h morning avg'}</span>
                            </div>
                          </td>
                          <td className="num mono tone-muted">−{inr.format(r.charges)}</td>
                          <td className={`num mono ${r.netPct >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                            {fmtPct(r.netPct)}
                          </td>
                          <td className={`num mono ${r.netInr >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                            {r.netInr >= 0 ? '+' : '−'}{inr.format(Math.abs(r.netInr))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <p className="card-desc" style={{ marginBlockStart: '0.65rem', fontSize: '0.75rem' }}>
                Past-date charges automatically match your broker, exchange, and demat settings from the calculator below.
              </p>
            </section>

            {/* SECTION 3: End-to-End BTST Charges Calculator (Groww / Zerodha / Custom) */}
            <section className="surface-card" aria-labelledby="calc-title">
              <div className="card-header">
                <div>
                  <div className="section-heading-row">
                    <span className="step-badge" aria-hidden="true">3</span>
                    <h2 id="calc-title" className="card-title">
                      <Calculator size={16} aria-hidden="true" style={{ display: 'inline', marginInlineEnd: 6, verticalAlign: '-2px' }} />
                      BTST Charges Calculator (Buy + Sell, Excl. Profit / Loss)
                    </h2>
                  </div>
                  <p className="card-desc">
                    Enter your trade amount to see every single charge from buying today to selling tomorrow — including brokerage, DP charge, STT, stamp duty, exchange fees, SEBI fee, IPFT, and 18% GST.
                  </p>
                </div>
              </div>

              <div className="calc-grid">
                {/* Left: Simple Inputs */}
                <div className="calc-inputs">
                  <div className="field">
                    <label htmlFor="calc-amt">Amount per Stock (₹)</label>
                    <input
                      id="calc-amt"
                      type="number"
                      min={100}
                      step={1000}
                      className="input mono"
                      style={{ fontSize: '1.05rem', fontWeight: 700, paddingBlock: '0.55rem' }}
                      value={amountPerStock}
                      onChange={(e) => setAmountPerStock(Math.max(0, Number(e.target.value) || 0))}
                    />
                    <div className="chip-row" style={{ marginBlockStart: '0.35rem' }}>
                      {QUICK_AMOUNTS.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          className="chip-btn"
                          aria-pressed={amountPerStock === amt}
                          onClick={() => setAmountPerStock(amt)}
                        >
                          {inrWhole.format(amt)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="two-col" style={{ gap: '0.75rem', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                    <div className="field">
                      <label htmlFor="calc-stocks">Number of Stocks</label>
                      <input
                        id="calc-stocks"
                        type="number"
                        min={1}
                        max={50}
                        className="input mono"
                        value={numStocks}
                        onChange={(e) => setNumStocks(Math.max(1, Math.min(50, Math.floor(Number(e.target.value) || 1))))}
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="calc-broker">Broker</label>
                      <select id="calc-broker" className="select" value={broker} onChange={(e) => setBroker(e.target.value as BrokerPreset)}>
                        <option value="groww">Groww (0.1% or ₹20, min ₹5)</option>
                        <option value="zerodha">Zerodha (₹0 delivery brokerage)</option>
                        <option value="custom">Custom Broker</option>
                      </select>
                    </div>
                  </div>

                  <div className="two-col" style={{ gap: '0.75rem', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                    <div className="field">
                      <label htmlFor="calc-exch">Exchange</label>
                      <select id="calc-exch" className="select" value={exchange} onChange={(e) => setExchange(e.target.value as ExchangeChoice)}>
                        <option value="NSE">NSE (0.00297% + IPFT)</option>
                        <option value="BSE">BSE ({bseSchedule === '2027' ? '0.00300%' : '0.00375%'})</option>
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="calc-gender">Demat Holder (CDSL DP Fee)</label>
                      <select id="calc-gender" className="select" value={gender} onChange={(e) => setGender(e.target.value as DematGender)}>
                        <option value="male">Male (CDSL ₹3.50 + GST)</option>
                        <option value="female">Female (CDSL ₹3.25 + GST)</option>
                      </select>
                    </div>
                  </div>

                  {exchange === 'BSE' && (
                    <div className="field">
                      <label htmlFor="calc-bse-sch">BSE Rate Schedule</label>
                      <select id="calc-bse-sch" className="select" value={bseSchedule} onChange={(e) => setBseSchedule(e.target.value as BseRateSchedule)}>
                        <option value="2026">2026 Rate (0.00375% — thru 31 Dec 2026)</option>
                        <option value="2027">2027 Rate (0.00300% — effective 1 Jan 2027)</option>
                      </select>
                    </div>
                  )}

                  {broker === 'custom' && (
                    <div className="two-col" style={{ gap: '0.65rem', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                      <div className="field">
                        <label htmlFor="c-pct">Brokerage % / order</label>
                        <input id="c-pct" type="number" step={0.01} min={0} className="input mono" value={customBrokPct} onChange={(e) => setCustomBrokPct(Number(e.target.value) || 0)} />
                      </div>
                      <div className="field">
                        <label htmlFor="c-cap">Max ₹ / order (0 = no cap)</label>
                        <input id="c-cap" type="number" step={1} min={0} className="input mono" value={customBrokCap} onChange={(e) => setCustomBrokCap(Number(e.target.value) || 0)} />
                      </div>
                      <div className="field">
                        <label htmlFor="c-min">Min ₹ / order</label>
                        <input id="c-min" type="number" step={1} min={0} className="input mono" value={customBrokMin} onChange={(e) => setCustomBrokMin(Number(e.target.value) || 0)} />
                      </div>
                      <div className="field">
                        <label htmlFor="c-dp">DP Fee / stock (before GST)</label>
                        <input id="c-dp" type="number" step={0.5} min={0} className="input mono" value={customDpPreGst} onChange={(e) => setCustomDpPreGst(Number(e.target.value) || 0)} />
                      </div>
                    </div>
                  )}

                  {broker === 'groww' && amountPerStock > 0 && amountPerStock <= 25000 && (
                    <div className="notice warn" style={{ fontSize: '0.78rem' }}>
                      Tip: Flat Groww DP fee ({inr.format(charges.dpTotalInclGst / Math.max(1, numStocks))}/stock) and min ₹5 brokerage make small orders much costlier in % ({charges.chargePct.toFixed(2)}% here vs ~0.29% at ₹1,00,000).
                    </div>
                  )}
                </div>

                {/* Right: Crystal-Clear Receipt */}
                <div className="receipt-card" aria-live="polite">
                  <div className="receipt-hero">
                    <div>
                      <div className="day-stat-lbl">Total Round-Trip Charges</div>
                      <div className="summary-value tone-loss" style={{ fontSize: '1.38rem' }}>
                        {inr.format(charges.totalCharges)}
                      </div>
                      <div className="receipt-sub-note">
                        {numStocks > 1 ? `${inr.format(charges.perStockCharges)} per stock · ` : ''}
                        On {inrWhole.format(charges.totalInvestment)} invested
                      </div>
                    </div>
                    <div>
                      <div className="day-stat-lbl">Total Cost %</div>
                      <div className="summary-value" style={{ fontSize: '1.38rem' }}>
                        {charges.chargePct.toFixed(3)}%
                      </div>
                      <div className="receipt-sub-note">
                        Move needed to break even: +{charges.breakevenPct.toFixed(2)}%
                      </div>
                    </div>
                  </div>

                  <table className="receipt-table">
                    <thead>
                      <tr>
                        <th scope="col">Charge Item (Buy + Sell)</th>
                        <th scope="col" className="num">Amount ₹</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th>
                          Brokerage <span className="receipt-sub-note">(Buy {inr.format(charges.brokerageBuy)} + Sell {inr.format(charges.brokerageSell)})</span>
                        </th>
                        <td className="num">{inr.format(charges.brokerageTotal)}</td>
                      </tr>
                      <tr>
                        <th>
                          STT <span className="receipt-sub-note">(0.1% Buy + 0.1% Sell)</span>
                        </th>
                        <td className="num">{inr.format(charges.sttTotal)}</td>
                      </tr>
                      <tr>
                        <th>
                          Stamp Duty <span className="receipt-sub-note">(0.015% Buy only)</span>
                        </th>
                        <td className="num">{inr.format(charges.stampDuty)}</td>
                      </tr>
                      <tr>
                        <th>
                          Exchange Txn Charge <span className="receipt-sub-note">({exchange} {charges.exchangeRatePct.toFixed(5)}%)</span>
                        </th>
                        <td className="num">{inr.format(charges.exchangeTxn)}</td>
                      </tr>
                      <tr>
                        <th>
                          SEBI Turnover Fee <span className="receipt-sub-note">(0.0001% both sides)</span>
                        </th>
                        <td className="num">{inr.format(charges.sebiFee)}</td>
                      </tr>
                      <tr>
                        <th>
                          IPFT <span className="receipt-sub-note">({exchange === 'NSE' ? 'NSE 0.0001%' : 'Not charged on BSE'})</span>
                        </th>
                        <td className="num">{inr.format(charges.ipftFee)}</td>
                      </tr>
                      <tr>
                        <th>
                          DP Charge <span className="receipt-sub-note">(Sell only · {numStocks} stock{numStocks > 1 ? 's' : ''}, excl. GST)</span>
                        </th>
                        <td className="num">{inr.format(charges.dpPreGst)}</td>
                      </tr>
                      <tr>
                        <th>
                          GST (18%) <span className="receipt-sub-note">(On Brokerage, Exch, SEBI, IPFT &amp; DP)</span>
                        </th>
                        <td className="num">{inr.format(charges.gstTotal)}</td>
                      </tr>
                      <tr className="receipt-total">
                        <th>Total Charges (Excl. P&amp;L)</th>
                        <td className="num tone-loss">{inr.format(charges.totalCharges)}</td>
                      </tr>
                    </tbody>
                  </table>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: 'var(--text-muted)', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <span>Buy leg: <strong className="mono">{inr.format(charges.buyLegTotal)}</strong></span>
                    <span>Sell leg (incl. DP): <strong className="mono">{inr.format(charges.sellLegTotal)}</strong></span>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            Updated <strong className="mono">{data?.generatedAtIst ?? '—'}</strong> · Backtest:{' '}
            <strong>{data ? `${data.backtestDays} days (${data.totalStockDaysTested.toLocaleString('en-IN')} stock-days)` : '—'}</strong> · Free static site
          </span>
          <span>
            2Y Baseline (all stocks): {data?.modelInfo.baseline.netWinPct ?? '—'}% net → Model: {data?.modelInfo.signalStats.netWinPct ?? '—'}% net ({data?.modelInfo.signalStats.grossWinPct ?? '—'}% gross). Educational only, not SEBI advice.
          </span>
        </div>
      </footer>

      {/* On-Demand GitHub Actions Live Compute Modal */}
      <dialog ref={dlgRef} className="stock-dialog" aria-labelledby="compute-dlg-title" style={{ maxInlineSize: 520 }}>
        <div className="dialog-header">
          <h1 id="compute-dlg-title" className="dialog-title" style={{ fontSize: '1.08rem' }}>
            <KeyRound size={17} aria-hidden="true" />
            Run Fresh Market Scan
          </h1>
          <button type="button" className="close-btn" aria-label="Close" onClick={() => dlgRef.current?.close()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="dialog-body" style={{ fontSize: '0.84rem' }}>
          <p style={{ margin: 0 }}>
            Already loaded the latest saved snapshot. To fetch fresh NSE/BSE prices and recompute next-day picks on GitHub Actions (~90 seconds):
          </p>
          <a
            href={ACTIONS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
            style={{ textDecoration: 'none', alignSelf: 'flex-start' }}
          >
            Run Live Compute on GitHub <ExternalLink size={14} aria-hidden="true" />
          </a>

          <div className="field" style={{ borderBlockStart: '1px solid var(--border)', paddingBlockStart: '0.85rem' }}>
            <label htmlFor="gh-pat">Optional: One-click button token (GitHub PAT)</label>
            <input
              id="gh-pat"
              type="password"
              className="input"
              placeholder="github_pat_… (Actions: Read & Write)"
              value={ghPat}
              onChange={(e) => savePat(e.target.value)}
            />
            <span className="tone-muted" style={{ fontSize: '0.75rem' }}>
              Saved only in this browser’s localStorage — never sent anywhere except GitHub’s dispatch API.
            </span>
          </div>
        </div>
      </dialog>
    </div>
  );
}
export default App;
