import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
} from 'lucide-react';
import {
  BseRateSchedule,
  calculateBtstCharges,
  computeTradeCharges,
  DematGender,
  ExchangeChoice,
} from './lib/charges';

interface BestPick {
  symbol: string;
  bseCode: string;
  name: string;
  sector: string;
  probPct: number;
  entryPrice: number;
  atrPct?: number;
  entryTime: string;
  exitTime: string;
  pastTrades: number;
  pastGrossWins: number;
  pastGrossWinPct: number;
  pastNetWins: number;
  pastNetWinPct: number;
  pastNetAvgPct: number;
  date: string;
  isLivePrice?: boolean;
}

interface ReplayPick {
  s: string;
  b: string;
  n: string;
  p: number;
  ep: number;
  xp: number;
  nd: string;
}

interface PeriodStats {
  days: number;
  wins: number;
  losses: number;
  grossWinPct: number;
  netWinPct: number;
  avgProfitPct: number;
  avgLossPct: number;
  totalNetPct: number;
  profitFactor: number;
  maxDdPct: number;
  range: string;
}

interface Dataset {
  generatedAtIst: string;
  generatedIso?: string;
  universeCount: number;
  latestCompleteDate: string;
  forwardDate?: string;
  isLiveSession?: boolean;
  backtestRange: string;
  backtestDays: number;
  entryTime: string;
  exitTime: string;
  aucNet: number;
  stats60d: PeriodStats;
  stats2y: PeriodStats;
  bestPick: BestPick;
  replayDates: string[];
  backdatePicks: Record<string, ReplayPick>;
}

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
const fmtSignedPct = (v: number, digits = 2) => {
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  return `${sign}${Math.abs(v).toFixed(digits)}%`;
};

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

  // Past Date Checker state
  const [selectedDate, setSelectedDate] = useState<string>('');

  // Groww-only Charges Calculator state
  const [amountPerStock, setAmountPerStock] = useState<number>(100000);
  const [numStocks, setNumStocks] = useState<number>(1);
  const [exchange, setExchange] = useState<ExchangeChoice>('NSE');
  const [bseSchedule, setBseSchedule] = useState<BseRateSchedule>('2026');
  const [gender, setGender] = useState<DematGender>('male');

  // Refresh button state
  const [computing, setComputing] = useState(false);
  const [statusNote, setStatusNote] = useState('');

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
    loadSnapshot(false).catch((e) => setError(`Could not load picks (${e.message}).`));
  }, []);

  // Single Best Pick for the selected past date
  const replayIdx = useMemo(() => {
    if (!data || !selectedDate) return -1;
    return data.replayDates.indexOf(selectedDate);
  }, [data, selectedDate]);

  const replayRow = useMemo(() => {
    if (!data || !selectedDate) return null;
    const item = data.backdatePicks[selectedDate];
    if (!item) return null;
    const amt = Math.max(100, Number.isFinite(amountPerStock) ? amountPerStock : 100000);
    const qty = Math.max(1, Math.floor(amt / Math.max(item.ep, 0.01)));
    const buyVal = qty * item.ep;
    const sellVal = qty * item.xp;
    const charges = computeTradeCharges(buyVal, sellVal, 'groww', exchange, gender);
    const netInr = sellVal - buyVal - charges;
    const netPct = buyVal > 0 ? (netInr / buyVal) * 100 : 0;
    return { ...item, qty, charges, netInr, netPct };
  }, [data, selectedDate, amountPerStock, exchange, gender]);

  // Groww-only end-to-end charges calculator (excluding P&L)
  const charges = useMemo(
    () =>
      calculateBtstCharges({
        amountPerStock,
        numStocks,
        broker: 'groww',
        exchange,
        bseSchedule,
        gender,
        customBrokPct: 0.1,
        customBrokCap: 20,
        customBrokMin: 5,
        customDpPreGst: 20,
      }),
    [amountPerStock, numStocks, exchange, bseSchedule, gender]
  );

  // Instant tokenless refresh (re-fetches the latest published snapshot with zero login/token prompt)
  const handleComputeNow = async () => {
    setComputing(true);
    setStatusNote('');
    try {
      const fresh = await loadSnapshot(true);
      setStatusNote(`Latest picks loaded (${fresh.generatedAtIst}).`);
    } catch (e) {
      setStatusNote(e instanceof Error ? e.message : 'Could not refresh picks.');
    } finally {
      setComputing(false);
    }
  };

  const jumpDate = (delta: number) => {
    if (!data || replayIdx < 0) return;
    const nextIdx = replayIdx - delta;
    if (nextIdx >= 0 && nextIdx < data.replayDates.length) {
      setSelectedDate(data.replayDates[nextIdx]);
    }
  };

  const pick = data?.bestPick ?? null;
  const s60 = data?.stats60d ?? null;

  return (
    <div className="app-shell">
      {/* Compact Menu Bar: Last Refreshed + 60-Day Profit/Loss + Compute Next Picks */}
      <header className="site-header">
        <div className="container header-compact">
          <div className="header-info" aria-label="Refresh time and last 60 days summary">
            <span className="header-pill">
              <Clock size={13} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
              <span className="header-pill-lbl">Refreshed</span>
              <span className="header-pill-val">{data?.generatedAtIst ?? '—'}</span>
            </span>

            {s60 && (
              <>
                <span className="header-divider" aria-hidden="true">Last 60 Days</span>
                <span className="header-pill">
                  <span className="header-pill-lbl">Avg Profit</span>
                  <span className="header-pill-val tone-gain">{fmtSignedPct(s60.avgProfitPct, 2)}</span>
                </span>
                <span className="header-pill">
                  <span className="header-pill-lbl">Avg Loss</span>
                  <span className="header-pill-val tone-loss">{fmtSignedPct(s60.avgLossPct, 2)}</span>
                </span>
                <span className="header-pill">
                  <span className="header-pill-lbl">Total P/L</span>
                  <span className={`header-pill-val ${s60.totalNetPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                    {fmtSignedPct(s60.totalNetPct, 1)}
                  </span>
                </span>
              </>
            )}
          </div>

          <button type="button" className="btn btn-primary" onClick={handleComputeNow} disabled={computing}>
            <RefreshCw size={15} aria-hidden="true" className={computing ? 'spin' : ''} />
            {computing ? 'Updating…' : 'Compute Next Picks'}
          </button>
        </div>
      </header>

      <main className="container" id="main-heading" tabIndex={-1}>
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
            Loading latest pick…
          </div>
        )}

        {data && pick && (
          <div className="panel-stack">
            {/* PANEL 1: Single Best Pick for Next Trading Day */}
            <section className="surface-card" aria-labelledby="picks-title">
              <div className="card-header">
                <div>
                  <div className="section-heading-row">
                    <span className="step-badge" aria-hidden="true">1</span>
                    <h2 id="picks-title" className="card-title">
                      Best Pick for Next Trading Day
                    </h2>
                  </div>
                  <p className="card-desc">
                    Top stock to buy at 3:25–3:28 PM and sell next morning at 9:06–9:07:30 AM.
                  </p>
                </div>
              </div>

              <div tabIndex={0} role="region" aria-labelledby="picks-title" className="table-wrapper">
                <table className="data-table" style={{ minInlineSize: 660 }}>
                  <thead>
                    <tr>
                      <th scope="col">Stock (NSE / BSE)</th>
                      <th scope="col" className="num">Win Chance</th>
                      <th scope="col" className="num">2-Year Win Rate</th>
                      <th scope="col" className="num">Buy Time &amp; Price</th>
                      <th scope="col" className="num">Next-Day Sell Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">
                        <div className="stock-sym" style={{ fontSize: '1.05rem' }}>{pick.symbol}</div>
                        <div className="stock-sub">
                          {pick.name} · BSE {pick.bseCode}
                        </div>
                      </th>
                      <td className="num">
                        <div className="score-cell" style={{ justifyContent: 'flex-end' }}>
                          <div className="score-bar-track" aria-hidden="true">
                            <div
                              className={`score-bar-fill ${pick.probPct >= 55 ? 'high' : pick.probPct >= 42 ? 'mid' : 'low'}`}
                              style={{ inlineSize: `${Math.min(100, Math.max(8, pick.probPct))}%` }}
                            />
                          </div>
                          <span
                            className={`badge mono ${
                              pick.probPct >= 55 ? 'badge-gain' : pick.probPct >= 42 ? 'badge-info' : 'badge-neutral'
                            }`}
                          >
                            {pick.probPct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="num">
                        {pick.pastTrades > 0 ? (
                          <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
                            <span className="cell-main mono tone-gain">
                              {pick.pastNetWinPct.toFixed(1)}% net · {pick.pastGrossWinPct.toFixed(1)}% gross
                            </span>
                            <span className="cell-sub mono">
                              {pick.pastNetWins}/{pick.pastTrades} net wins
                            </span>
                          </div>
                        ) : (
                          <span className="cell-sub">New top pick</span>
                        )}
                      </td>
                      <td className="num">
                        <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
                          <span className="cell-main mono">{inr.format(pick.entryPrice)}</span>
                          <span className="cell-sub">{pick.entryTime}</span>
                        </div>
                      </td>
                      <td className="num">
                        <span className="badge badge-neutral mono">{pick.exitTime}</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="card-desc" style={{ marginBlockStart: '0.6rem', fontSize: '0.76rem' }}>
                Place a <strong>LIMIT</strong> sell order between 9:06–9:07:30 AM (market orders aren&apos;t allowed after 9:05 AM).
              </p>
            </section>

            {/* PANEL 2: Check Any Past Date */}
            <section className="surface-card" aria-labelledby="replay-title">
              <div className="card-header">
                <div>
                  <div className="section-heading-row">
                    <span className="step-badge" aria-hidden="true">2</span>
                    <h2 id="replay-title" className="card-title">
                      Check Any Past Date
                    </h2>
                  </div>
                  <p className="card-desc">
                    See our past daily pick and next-morning profit or loss after Groww fees.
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
                    <label htmlFor="replay-amt">Amount (₹)</label>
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

              <div tabIndex={0} role="region" aria-labelledby="replay-title" className="table-wrapper">
                <table className="data-table" style={{ minInlineSize: 720 }}>
                  <thead>
                    <tr>
                      <th scope="col">Stock (NSE / BSE)</th>
                      <th scope="col" className="num">Win Chance</th>
                      <th scope="col" className="num">Buy Price</th>
                      <th scope="col" className="num">Sold Price</th>
                      <th scope="col" className="num">Groww Charges</th>
                      <th scope="col" className="num">Net Return %</th>
                      <th scope="col" className="num">Net Profit / Loss</th>
                    </tr>
                  </thead>
                  <tbody>
                    {replayRow ? (
                      <tr>
                        <th scope="row">
                          <div className="stock-sym">{replayRow.s}</div>
                          <div className="stock-sub">
                            {replayRow.n} · {replayRow.qty} qty
                          </div>
                        </th>
                        <td className="num">
                          <span className={`badge mono ${replayRow.p >= 55 ? 'badge-gain' : replayRow.p >= 42 ? 'badge-info' : 'badge-neutral'}`}>
                            {replayRow.p.toFixed(1)}%
                          </span>
                        </td>
                        <td className="num mono">{inr.format(replayRow.ep)}</td>
                        <td className="num">
                          <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
                            <span className="cell-main mono">{inr.format(replayRow.xp)}</span>
                            <span className="cell-sub">{fmtDate(replayRow.nd)}</span>
                          </div>
                        </td>
                        <td className="num mono tone-muted">−{inr.format(replayRow.charges)}</td>
                        <td className={`num mono ${replayRow.netPct >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                          {fmtSignedPct(replayRow.netPct, 2)}
                        </td>
                        <td className={`num mono ${replayRow.netInr >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                          {replayRow.netInr >= 0 ? '+' : '−'}{inr.format(Math.abs(replayRow.netInr))}
                        </td>
                      </tr>
                    ) : (
                      <tr>
                        <td colSpan={7} style={{ textAlign: 'center', padding: '1.2rem', color: 'var(--text-muted)' }}>
                          No pick data for this date.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* PANEL 3: Groww BTST Charges Calculator — Minimized by default */}
            <details className="surface-card calc-details">
              <summary className="calc-summary">
                <div>
                  <div className="section-heading-row">
                    <span className="step-badge" aria-hidden="true">3</span>
                    <h2 id="calc-title" className="card-title">
                      <Calculator size={16} aria-hidden="true" style={{ display: 'inline', marginInlineEnd: 6, verticalAlign: '-2px' }} />
                      Groww BTST Charges Calculator
                    </h2>
                  </div>
                  <p className="card-desc">
                    Estimate total Groww buy and sell charges for any amount.
                  </p>
                </div>
                <span className="calc-toggle-pill">
                  <span className="lbl-open">Open</span>
                  <span className="lbl-close">Hide</span>
                  <ChevronDown size={14} aria-hidden="true" className="calc-chevron" />
                </span>
              </summary>

              <div className="calc-body">
                <div className="calc-grid">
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
                        <label htmlFor="calc-exch">Exchange</label>
                        <select id="calc-exch" className="select" value={exchange} onChange={(e) => setExchange(e.target.value as ExchangeChoice)}>
                          <option value="NSE">NSE (0.00297% + IPFT)</option>
                          <option value="BSE">BSE ({bseSchedule === '2027' ? '0.00300%' : '0.00375%'})</option>
                        </select>
                      </div>
                    </div>

                    <div className="field">
                      <label htmlFor="calc-gender">Demat Holder (CDSL DP Fee)</label>
                      <select id="calc-gender" className="select" value={gender} onChange={(e) => setGender(e.target.value as DematGender)}>
                        <option value="male">Male (₹23.60 incl. GST)</option>
                        <option value="female">Female (₹23.31 incl. GST)</option>
                      </select>
                    </div>

                    {exchange === 'BSE' && (
                      <div className="field">
                        <label htmlFor="calc-bse-sch">BSE Rate Schedule</label>
                        <select id="calc-bse-sch" className="select" value={bseSchedule} onChange={(e) => setBseSchedule(e.target.value as BseRateSchedule)}>
                          <option value="2026">2026 Rate (0.00375%)</option>
                          <option value="2027">2027 Rate (0.00300%)</option>
                        </select>
                      </div>
                    )}

                    {amountPerStock > 0 && amountPerStock <= 25000 && (
                      <div className="notice warn" style={{ fontSize: '0.78rem' }}>
                        Small orders cost more in % ({charges.chargePct.toFixed(2)}% here vs ~0.29% at ₹1,00,000) because of flat DP fees.
                      </div>
                    )}
                  </div>

                  <div className="receipt-card" aria-live="polite">
                    <div className="receipt-hero">
                      <div>
                        <div className="day-stat-lbl">Total Groww Charges</div>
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
                          Break-even: +{charges.breakevenPct.toFixed(2)}%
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
                            Groww Brokerage <span className="receipt-sub-note">(Buy {inr.format(charges.brokerageBuy)} + Sell {inr.format(charges.brokerageSell)})</span>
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
                            Stamp Duty <span className="receipt-sub-note">(0.015% Buy)</span>
                          </th>
                          <td className="num">{inr.format(charges.stampDuty)}</td>
                        </tr>
                        <tr>
                          <th>
                            Exchange Fee <span className="receipt-sub-note">({exchange} {charges.exchangeRatePct.toFixed(5)}%)</span>
                          </th>
                          <td className="num">{inr.format(charges.exchangeTxn)}</td>
                        </tr>
                        <tr>
                          <th>
                            SEBI Fee <span className="receipt-sub-note">(0.0001% both sides)</span>
                          </th>
                          <td className="num">{inr.format(charges.sebiFee)}</td>
                        </tr>
                        <tr>
                          <th>
                            IPFT <span className="receipt-sub-note">({exchange === 'NSE' ? 'NSE 0.0001%' : 'Not on BSE'})</span>
                          </th>
                          <td className="num">{inr.format(charges.ipftFee)}</td>
                        </tr>
                        <tr>
                          <th>
                            DP Charge <span className="receipt-sub-note">(Sell only · {numStocks} stock{numStocks > 1 ? 's' : ''})</span>
                          </th>
                          <td className="num">{inr.format(charges.dpPreGst)}</td>
                        </tr>
                        <tr>
                          <th>
                            GST (18%) <span className="receipt-sub-note">(On Brokerage, Fees &amp; DP)</span>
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
                      <span>Sell leg: <strong className="mono">{inr.format(charges.sellLegTotal)}</strong></span>
                    </div>
                  </div>
                </div>
              </div>
            </details>
          </div>
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>Educational research only — not SEBI advice.</span>
        </div>
      </footer>
    </div>
  );
}
export default App;
