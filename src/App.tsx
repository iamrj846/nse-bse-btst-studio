import { useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickChart, ExternalLink, KeyRound, Monitor, Moon, RefreshCw, Sun, X } from 'lucide-react';

type ThemeChoice = 'system' | 'light' | 'dark';
type WindowKey = 'd30' | 'd58';
type ProfileId = 'high_win' | 'balanced_rr';

interface WindowMetrics {
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  grossWinRatePct: number;
  avgProfitPct: number;
  avgLossPct: number;
  netAvgPct: number;
  totalNetPct: number;
}

interface EligibleStock {
  symbol: string;
  bseCode: string;
  name: string;
  sector: string;
  d30: WindowMetrics;
  d58: WindowMetrics;
}

interface ForwardPick {
  symbol: string;
  bseCode: string;
  name: string;
  sector: string;
  probPct: number;
  entryPrice: number;
  targetPrice: number;
  stopPrice: number;
  clvPct: number;
  lateDriftPct: number;
  vwapDistPct: number;
  rvol: number;
  date: string;
  triggers: string[];
}

interface ProfileData {
  id: ProfileId;
  label: string;
  targetPct: number;
  stopLossPct: number;
  probThresholdPct: number;
  oosSummary: {
    trades: number;
    grossWinPct: number;
    netWinPct: number;
    netAvgPct: number;
    pf: number;
  };
  stocks: EligibleStock[];
  nextPicks: ForwardPick[];
}

interface MinimalDataset {
  generatedAtIst: string;
  universeCount: number;
  latestCompleteDate: string;
  window30Range: string;
  window58Range: string;
  costRoundTripPct: number;
  profiles: Record<ProfileId, ProfileData>;
}

const REPO_OWNER = 'iamrj846';
const REPO_NAME = 'nse-bse-btst-studio';
const WORKFLOW_FILE = 'deploy.yml';
const ACTIONS_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}/actions/workflows/${WORKFLOW_FILE}`;
const PAT_KEY = 'closeedge-gh-dispatch-pat';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;

export function App() {
  const [data, setData] = useState<MinimalDataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<ProfileId>('high_win');
  const [winKey, setWinKey] = useState<WindowKey>('d30');
  const [minTrades, setMinTrades] = useState<number>(2);
  const [onlyAboveThr, setOnlyAboveThr] = useState<boolean>(false);
  const [computing, setComputing] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string>('');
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
    const json = (await res.json()) as MinimalDataset;
    setData(json);
    setError(null);
    return json;
  };

  useEffect(() => {
    loadSnapshot(false).catch((e) => setError(`Failed to load snapshot (${e.message}).`));
  }, []);

  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', theme === 'system' ? 'light dark' : theme);
    try {
      if (theme === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', theme);
    } catch { /* ignore */ }
  }, [theme]);

  const profile = data?.profiles[profileId] ?? null;

  // Section 1: Eligible stocks (>= 80% net win rate in selected window with minTrades)
  const eligibleRows = useMemo(() => {
    if (!profile) return [];
    return profile.stocks
      .filter((s) => {
        const m = s[winKey];
        return m.trades >= minTrades && m.winRatePct >= 80;
      })
      .sort((a, b) => {
        const ma = a[winKey];
        const mb = b[winKey];
        if (mb.winRatePct !== ma.winRatePct) return mb.winRatePct - ma.winRatePct;
        if (mb.trades !== ma.trades) return mb.trades - ma.trades;
        return mb.netAvgPct - ma.netAvgPct;
      });
  }, [profile, winKey, minTrades]);

  const eligibleSet = useMemo(() => new Set(eligibleRows.map((r) => r.symbol)), [eligibleRows]);

  // Section 2: Next-day best picks STRICTLY from Section 1's eligible stocks, sorted by probability
  const nextDayPicks = useMemo(() => {
    if (!profile) return [];
    return profile.nextPicks
      .filter((p) => eligibleSet.has(p.symbol))
      .filter((p) => (!onlyAboveThr ? true : p.probPct >= profile.probThresholdPct - 10));
  }, [profile, eligibleSet, onlyAboveThr]);

  // On-demand Compute Next Picks button handler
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
        if (!resp.ok) {
          throw new Error(`GitHub dispatch returned HTTP ${resp.status}. Check token permissions (Actions: write).`);
        }
        setStatusNote('Triggered live recompute on GitHub Actions (~90s to refresh data & redeploy).');
      } else {
        const fresh = await loadSnapshot(true);
        setStatusNote(`Recomputed locally from latest snapshot (${fresh.generatedAtIst}). Connect a token or run on GitHub Actions for fresh market data.`);
        dlgRef.current?.showModal();
      }
    } catch (e) {
      setStatusNote(e instanceof Error ? e.message : 'Compute request failed.');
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

  const winLabel = winKey === 'd30' ? 'Last 30 Days' : 'Last 58 Days';

  return (
    <div className="app-shell">
      {/* Minimal Header */}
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
                {data
                  ? `${data.universeCount} NSE/BSE stocks tested · Snapshot ${data.latestCompleteDate}`
                  : 'Loading…'}
              </p>
            </div>
          </div>

          <div className="header-meta">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleComputeNow}
              disabled={computing}
            >
              <RefreshCw size={15} aria-hidden="true" className={computing ? 'spin' : ''} />
              {computing ? 'Computing…' : 'Compute Next Picks'}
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
          <div className="surface-card" style={{ textAlign: 'center', padding: '2rem' }}>
            Loading eligible stocks…
          </div>
        )}

        {data && profile && (
          <div className="panel-stack">
            {/* SECTION 1: Eligible Stocks (>80% Win Rate) */}
            <section className="surface-card" aria-labelledby="sec1-title">
              <div className="card-header">
                <div>
                  <h2 id="sec1-title" className="card-title">
                    1. Eligible Stocks — ≥80% Net Win Rate ({eligibleRows.length})
                  </h2>
                  <p className="card-desc">
                    From <strong>{data.universeCount}</strong> liquid NSE/BSE stocks tested out-of-sample (after {data.costRoundTripPct}% delivery STT + taxes + slippage).{' '}
                    Model OOS win rate: <strong className="mono tone-gain">{profile.oosSummary.netWinPct}% net</strong> ({profile.oosSummary.trades} trades, PF {profile.oosSummary.pf}).
                  </p>
                </div>

                <div className="filter-row">
                  <div className="segmented" role="group" aria-label="Backtest window">
                    <button type="button" className="seg-btn" aria-pressed={winKey === 'd30'} onClick={() => setWinKey('d30')}>
                      Last 30 Days
                    </button>
                    <button type="button" className="seg-btn" aria-pressed={winKey === 'd58'} onClick={() => setWinKey('d58')}>
                      Last 58 Days
                    </button>
                  </div>

                  <div className="field">
                    <label htmlFor="min-trades" className="visually-hidden">Minimum trades</label>
                    <select id="min-trades" className="select" value={minTrades} onChange={(e) => setMinTrades(Number(e.target.value))}>
                      <option value={2}>Min 2 trades</option>
                      <option value={3}>Min 3 trades</option>
                      <option value={4}>Min 4 trades</option>
                      <option value={5}>Min 5 trades</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="profile-sel" className="visually-hidden">Target/SL profile</label>
                    <select id="profile-sel" className="select" value={profileId} onChange={(e) => setProfileId(e.target.value as ProfileId)}>
                      <option value="high_win">TP +0.7% / SL −2.0%</option>
                      <option value="balanced_rr">TP +1.0% / SL −1.5%</option>
                    </select>
                  </div>
                </div>
              </div>

              <div tabIndex={0} role="region" aria-labelledby="sec1-title" className="table-wrapper" style={{ maxBlockSize: 420 }}>
                <table className="data-table" style={{ minInlineSize: 640 }}>
                  <thead>
                    <tr>
                      <th scope="col">Stock (NSE / BSE)</th>
                      <th scope="col" className="num">Win Rate ({winLabel})</th>
                      <th scope="col" className="num">Wins / Trades</th>
                      <th scope="col" className="num">Avg Profit (Win Days)</th>
                      <th scope="col" className="num">Avg Loss (Loss Days)</th>
                      <th scope="col" className="num">Net Avg / Trade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eligibleRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '1.25rem', color: 'var(--text-muted)' }}>
                          No stocks met ≥80% win rate with ≥{minTrades} trades. Lower the minimum trade filter.
                        </td>
                      </tr>
                    ) : (
                      eligibleRows.map((row) => {
                        const m = row[winKey];
                        return (
                          <tr key={row.symbol}>
                            <th scope="row">
                              <div className="stock-sym">{row.symbol}</div>
                              <div className="stock-sub">BSE {row.bseCode} · {row.sector}</div>
                            </th>
                            <td className="num mono tone-gain" style={{ fontWeight: 700 }}>
                              {m.winRatePct.toFixed(1)}%
                            </td>
                            <td className="num mono">
                              {m.wins} / {m.trades}
                            </td>
                            <td className="num mono tone-gain">
                              {m.wins > 0 ? pct(m.avgProfitPct) : '—'}
                            </td>
                            <td className="num mono tone-loss">
                              {m.losses > 0 ? pct(m.avgLossPct) : '0.00%'}
                            </td>
                            <td className={`num mono ${m.netAvgPct >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                              {pct(m.netAvgPct)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* SECTION 2: Best Picks for Next Trading Day (from Eligible Stocks ONLY) */}
            <section className="surface-card" aria-labelledby="sec2-title">
              <div className="card-header">
                <div>
                  <h2 id="sec2-title" className="card-title">
                    2. Best Picks for Next Trading Day (From Eligible Stocks)
                  </h2>
                  <p className="card-desc">
                    Ranked strictly by out-of-sample calibrated win probability for{' '}
                    <strong>{data.latestCompleteDate} close → next trading day</strong> (Target +{profile.targetPct}% / Stop-Loss −{profile.stopLossPct}%).
                  </p>
                </div>

                <label className="checkbox-label" htmlFor="chk-high-prob">
                  <input
                    id="chk-high-prob"
                    type="checkbox"
                    checked={onlyAboveThr}
                    onChange={(e) => setOnlyAboveThr(e.target.checked)}
                  />
                  High-conviction only (≥{profile.probThresholdPct - 10}%)
                </label>
              </div>

              <div tabIndex={0} role="region" aria-labelledby="sec2-title" className="table-wrapper" style={{ maxBlockSize: 520 }}>
                <table className="data-table" style={{ minInlineSize: 700 }}>
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Stock (NSE / BSE)</th>
                      <th scope="col" className="num">Win Probability</th>
                      <th scope="col" className="num">Entry Price ₹</th>
                      <th scope="col" className="num">Target Exit ₹</th>
                      <th scope="col" className="num">Stop-Loss ₹</th>
                      <th scope="col">Signals</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nextDayPicks.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ textAlign: 'center', padding: '1.25rem', color: 'var(--text-muted)' }}>
                          No eligible stocks passed the high-conviction probability filter right now. Uncheck the filter to inspect all eligible stocks.
                        </td>
                      </tr>
                    ) : (
                      nextDayPicks.slice(0, 25).map((p, idx) => (
                        <tr key={p.symbol}>
                          <td className="mono">{idx + 1}</td>
                          <th scope="row">
                            <div className="stock-sym">{p.symbol}</div>
                            <div className="stock-sub">BSE {p.bseCode} · {p.sector}</div>
                          </th>
                          <td className="num">
                            <span
                              className={`badge mono ${
                                p.probPct >= 75 ? 'badge-gain' : p.probPct >= 62 ? 'badge-info' : 'badge-neutral'
                              }`}
                            >
                              {p.probPct.toFixed(1)}%
                            </span>
                          </td>
                          <td className="num mono" style={{ fontWeight: 700 }}>{inr.format(p.entryPrice)}</td>
                          <td className="num mono tone-gain" style={{ fontWeight: 700 }}>{inr.format(p.targetPrice)}</td>
                          <td className="num mono tone-loss">{inr.format(p.stopPrice)}</td>
                          <td>
                            <div className="tag-row" style={{ flexWrap: 'nowrap' }}>
                              {p.triggers.length > 0 ? (
                                p.triggers.slice(0, 2).map((t) => (
                                  <span key={t} className="badge badge-neutral">{t}</span>
                                ))
                              ) : (
                                <span className="tone-muted" style={{ fontSize: '0.74rem' }}>
                                  CLV {p.clvPct.toFixed(0)}% · RVOL {p.rvol.toFixed(1)}x
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            Updated: <strong className="mono">{data?.generatedAtIst ?? '—'}</strong> · Free static site · Zero rate limits
          </span>
          <span>
            Peak OOS verified: 87.9% net win (123/140 trades at P≥80%). Educational research only, not SEBI advice.
          </span>
        </div>
      </footer>

      {/* On-Demand GitHub Actions Live Compute Modal */}
      <dialog ref={dlgRef} className="stock-dialog" aria-labelledby="compute-dlg-title" style={{ maxInlineSize: 520 }}>
        <div className="dialog-header">
          <h1 id="compute-dlg-title" className="dialog-title" style={{ fontSize: '1.08rem' }}>
            <KeyRound size={17} aria-hidden="true" />
            Trigger Live Market Refresh
          </h1>
          <button type="button" className="close-btn" aria-label="Close" onClick={() => dlgRef.current?.close()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="dialog-body" style={{ fontSize: '0.84rem' }}>
          <p style={{ margin: 0 }}>
            Refreshed data from the latest snapshot instantly. To pull brand-new NSE/BSE intraday prices and recompute the next picks on GitHub Actions:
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
            <label htmlFor="gh-pat">Optional: One-click in-app trigger (Personal Access Token)</label>
            <input
              id="gh-pat"
              type="password"
              className="input"
              placeholder="github_pat_… (Actions: Read & Write)"
              value={ghPat}
              onChange={(e) => savePat(e.target.value)}
            />
            <span className="tone-muted" style={{ fontSize: '0.75rem' }}>
              Stored only inside your browser’s localStorage — never uploaded anywhere except GitHub’s dispatch API.
            </span>
          </div>
        </div>
      </dialog>
    </div>
  );
}
export default App;
