import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  ChevronLeft,
  ChevronRight,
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
  entryTime: string;
  exitTime: string;
  pastTrades: number;
  pastGrossWins: number;
  pastGrossWinPct: number;
  pastNetWins: number;
  pastNetWinPct: number;
  pastNetAvgPct: number;
  inPool: number;
  date: string;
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

interface Dataset {
  generatedAtIst: string;
  universeCount: number;
  latestCompleteDate: string;
  backtestRange: string;
  backtestDays: number;
  entryTime: string;
  exitTime: string;
  poolMode: 'net_80_20' | 'gross_80_20' | 'all';
  poolCount: number;
  net80Count: number;
  gross80Count: number;
  aucNet: number;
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
    loadSnapshot(false).catch((e) => setError(`Could not load market data (${e.message}).`));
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

  // Instant tokenless refresh (re-fetches the latest published snapshot without requiring any token)
  const handleComputeNow = async () => {
    setComputing(true);
    setStatusNote('');
    try {
      const fresh = await loadSnapshot(true);
      setStatusNote(`Refreshed picks from latest snapshot (${fresh.generatedAtIst}).`);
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

  return (
    <div className="app-shell">
      {/* Minimal Header — ONLY Compute Next Picks button */}
      <header className="site-header">
        <div className="container header-inner" style={{ justifyContent: 'flex-end' }}>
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
                    Single highest win-chance stock (net of 0.293% Groww fees) from {data.latestCompleteDate} across {data.poolCount} qualifying stocks (≥20 trades &amp; &gt;80% {data.poolMode === 'net_80_20' ? 'net' : 'gross'} win rate over last 2 years{data.poolMode === 'gross_80_20' ? `; only ${data.net80Count} stock${data.net80Count === 1 ? '' : 's'} cleared >80% net, so min-5 pool uses >80% gross` : ''}).
                  </p>
                </div>
              </div>

              <div tabIndex={0} role="region" aria-labelledby="picks-title" className="table-wrapper">
                <table className="data-table" style={{ minInlineSize: 680 }}>
                  <thead>
                    <tr>
                      <th scope="col">Stock (NSE / BSE)</th>
                      <th scope="col" className="num">Win Chance</th>
                      <th scope="col" className="num">2-Year Past Win Rate</th>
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
                        <div className="cell-stack" style={{ alignItems: 'flex-end' }}>
                          <span className="cell-main mono tone-gain">
                            {pick.pastGrossWinPct.toFixed(1)}% gross · {pick.pastNetWinPct.toFixed(1)}% net
                          </span>
                          <span className="cell-sub mono">
                            {pick.pastNetWins}/{pick.pastTrades} net · {pick.pastGrossWins}/{pick.pastTrades} gross wins
                          </span>
                        </div>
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
              <p className="card-desc" style={{ marginBlockStart: '0.65rem', fontSize: '0.75rem' }}>
                NSE Pre-Open rule (effective Sept 7, 2026): place a <strong>LIMIT</strong> sell order between 9:06–9:07:30 AM IST (market orders are rejected after 9:05 AM). Matched orders execute at the official opening price.
              </p>
            </section>

            {/* PANEL 2: Check Any Past Date (Single Best Pick Only, NO 4 summary panels) */}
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
                    Pick any date from the last 2 years ({data.backtestRange}) to see that day’s single best pick and its next-morning pre-open profit or loss.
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
                      <th scope="col" className="num">Buy Price (3:25–3:28 PM)</th>
                      <th scope="col" className="num">Sold Price (9:06–9:07:30 AM)</th>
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
                          {fmtPct(replayRow.netPct)}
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

            {/* PANEL 3: Groww-Only BTST Charges Calculator */}
            <section className="surface-card" aria-labelledby="calc-title">
              <div className="card-header">
                <div>
                  <div className="section-heading-row">
                    <span className="step-badge" aria-hidden="true">3</span>
                    <h2 id="calc-title" className="card-title">
                      <Calculator size={16} aria-hidden="true" style={{ display: 'inline', marginInlineEnd: 6, verticalAlign: '-2px' }} />
                      Groww BTST Charges Calculator
                    </h2>
                  </div>
                  <p className="card-desc">
                    Exact end-to-end buy + sell Groww equity delivery charges (excluding profit or loss).
                  </p>
                </div>
              </div>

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
                      <option value="male">Male (Groww ₹16.50 + CDSL ₹3.50 + 18% GST = ₹23.60)</option>
                      <option value="female">Female (Groww ₹16.50 + CDSL ₹3.25 + 18% GST = ₹23.31)</option>
                    </select>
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

                  {amountPerStock > 0 && amountPerStock <= 25000 && (
                    <div className="notice warn" style={{ fontSize: '0.78rem' }}>
                      Tip: Flat Groww DP fee ({inr.format(charges.dpTotalInclGst / Math.max(1, numStocks))}/stock) and min ₹5 brokerage make small orders costlier in % ({charges.chargePct.toFixed(2)}% here vs ~0.29% at ₹1,00,000).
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
                        Break-even move: +{charges.breakevenPct.toFixed(2)}%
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
            Updated <strong className="mono">{data?.generatedAtIst ?? '—'}</strong> · Auto-scheduled Mon–Fri ahead of 3:25 PM IST
          </span>
          <span>Educational research only, not SEBI advice.</span>
        </div>
      </footer>
    </div>
  );
}
export default App;
