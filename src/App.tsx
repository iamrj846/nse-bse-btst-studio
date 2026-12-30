import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CandlestickChart, Flame, Monitor, Moon, Sun, TrendingUp } from 'lucide-react';
import { BacktestView } from './components/BacktestView';
import { IntelView } from './components/IntelView';
import { StockModal } from './components/StockModal';
import { TodayView } from './components/TodayView';
import { DEFAULT_CONFIG, getRankedCandidates, runBacktest } from './engine/btstEngine';
import type { MarketDataset, StrategyConfig } from './types';
import { formatShortDate, formatSignedPct } from './utils/format';

type TabId = 'today' | 'backtest' | 'intel';
type ThemeChoice = 'system' | 'light' | 'dark';

const TABS: { id: TabId; label: string; Icon: typeof TrendingUp }[] = [
  { id: 'today', label: "Today's Picks", Icon: TrendingUp },
  { id: 'backtest', label: 'Backtest', Icon: BarChart3 },
  { id: 'intel', label: 'Volume & News', Icon: Flame },
];

const CONFIG_KEY = 'closeedge-btst-config-v3';

declare global {
  interface Window {
    __CLOSEEDGE_DATA__?: MarketDataset;
  }
}

function loadCfg(): StrategyConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<StrategyConfig>) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function App() {
  const [dataset, setDataset] = useState<MarketDataset | null>(() => window.__CLOSEEDGE_DATA__ ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('today');
  const [cfg, setCfg] = useState<StrategyConfig>(loadCfg);
  const [selectedSym, setSelectedSym] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeChoice>(() => {
    try {
      const v = localStorage.getItem('color-scheme');
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch {
      return 'system';
    }
  });
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({ today: null, backtest: null, intel: null });

  useEffect(() => {
    if (window.__CLOSEEDGE_DATA__) return;
    let active = true;
    fetch('./data/market-data.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<MarketDataset>;
      })
      .then((d) => active && setDataset(d))
      .catch((e) => active && setErr(`Could not load market data (${e.message}).`));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
    } catch {
      // ignore
    }
  }, [cfg]);

  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', theme === 'system' ? 'light dark' : theme);
    try {
      if (theme === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const candidates = useMemo(() => (dataset ? getRankedCandidates(dataset, cfg) : []), [dataset, cfg]);
  const btTargetSl = useMemo(() => (dataset ? runBacktest(dataset, cfg, 'target_sl') : null), [dataset, cfg]);
  const btTime930 = useMemo(() => (dataset ? runBacktest(dataset, cfg, 'time_930') : null), [dataset, cfg]);
  const btHybrid = useMemo(() => (dataset ? runBacktest(dataset, cfg, 'hybrid_930_tpsl') : null), [dataset, cfg]);
  const activeBt = cfg.exitMode === 'time_930' ? btTime930 : cfg.exitMode === 'hybrid_930_tpsl' ? btHybrid : btTargetSl;

  const selectedCand = useMemo(
    () => (selectedSym ? candidates.find((c) => c.stock.symbol === selectedSym) ?? null : null),
    [candidates, selectedSym]
  );
  const selectedTrades = useMemo(
    () => (selectedSym && activeBt ? activeBt.trades.filter((t) => t.symbol === selectedSym) : []),
    [selectedSym, activeBt]
  );

  const onUpdateCfg = (patch: Partial<StrategyConfig>) => setCfg((p) => ({ ...p, ...patch }));

  const onKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = TABS[(idx + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length];
    setTab(next.id);
    tabRefs.current[next.id]?.focus();
  };

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="container header-inner">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <CandlestickChart size={20} />
            </div>
            <div>
              <h1 id="main-heading" tabIndex={-1} className="brand-title">
                CloseEdge · NSE &amp; BSE BTST
              </h1>
              <p className="brand-subtitle">
                {dataset
                  ? `${dataset.universeCount} liquid stocks · ${formatShortDate(dataset.latestCompleteDate)} close`
                  : 'Loading market snapshot…'}
              </p>
            </div>
          </div>

          <div className="header-meta">
            <div className="theme-control" role="group" aria-label="Color theme">
              {([['system', Monitor, 'System'], ['light', Sun, 'Light'], ['dark', Moon, 'Dark']] as const).map(
                ([val, Icon, label]) => (
                  <button
                    key={val}
                    type="button"
                    className="theme-btn"
                    aria-label={`${label} theme`}
                    aria-pressed={theme === val}
                    onClick={() => setTheme(val)}
                  >
                    <Icon size={14} aria-hidden="true" />
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </header>

      {dataset && (
        <div className="market-strip" aria-label="Benchmarks">
          <div className="container market-strip-inner">
            <div className="bench-item">
              <span className="bench-label">Nifty 50</span>
              <span className="bench-val">{dataset.benchmarks.nifty50.close.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</span>
              <span className={`mono ${dataset.benchmarks.nifty50.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                {formatSignedPct(dataset.benchmarks.nifty50.ret1)}
              </span>
            </div>
            <div className="bench-item">
              <span className="bench-label">Sensex</span>
              <span className="bench-val">{dataset.benchmarks.sensex.close.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</span>
              <span className={`mono ${dataset.benchmarks.sensex.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                {formatSignedPct(dataset.benchmarks.sensex.ret1)}
              </span>
            </div>
            <div className="bench-item">
              <span className="bench-label">India VIX</span>
              <span className="bench-val">{dataset.benchmarks.indiaVix.close.toFixed(2)}</span>
            </div>
            <div className="regime-inline">
              <span className="badge badge-info">{dataset.regime.label}</span>
            </div>
          </div>
        </div>
      )}

      <nav className="tabs-bar" aria-label="Views">
        <div className="container">
          <div role="tablist" aria-label="BTST views" className="tablist">
            {TABS.map((t, idx) => {
              const Icon = t.Icon;
              const sel = tab === t.id;
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={sel}
                  tabIndex={sel ? 0 : -1}
                  className="tab-btn"
                  onClick={() => setTab(t.id)}
                  onKeyDown={(e) => onKey(e, idx)}
                >
                  <Icon size={16} aria-hidden="true" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <main className="container">
        {err && <div className="notice warn" role="alert">{err}</div>}
        {!dataset && !err && (
          <div className="surface-card" style={{ textAlign: 'center', padding: '2rem' }}>
            Loading pre-computed NSE &amp; BSE snapshot…
          </div>
        )}
        {dataset && btTargetSl && btTime930 && btHybrid && activeBt && (
          <>
            <div role="tabpanel" aria-labelledby="tab-today" hidden={tab !== 'today'}>
              <TodayView
                dataset={dataset}
                candidates={candidates}
                cfg={cfg}
                activeBt={activeBt}
                onUpdateCfg={onUpdateCfg}
                onSelectStock={(c) => setSelectedSym(c.stock.symbol)}
              />
            </div>
            <div role="tabpanel" aria-labelledby="tab-backtest" hidden={tab !== 'backtest'}>
              <BacktestView
                dataset={dataset}
                cfg={cfg}
                onUpdateCfg={onUpdateCfg}
                btTargetSl={btTargetSl}
                btTime930={btTime930}
                btHybrid={btHybrid}
                onOpenSymbol={(sym) => setSelectedSym(sym)}
              />
            </div>
            <div role="tabpanel" aria-labelledby="tab-intel" hidden={tab !== 'intel'}>
              <IntelView
                dataset={dataset}
                candidates={candidates}
                onSelectStock={(c) => setSelectedSym(c.stock.symbol)}
              />
            </div>
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>CloseEdge · Snapshot <strong className="mono">{dataset?.generatedAtIst ?? '—'}</strong> · Static zero-rate-limit app</span>
          <span>Educational research only — not SEBI-registered investment advice.</span>
        </div>
      </footer>

      <StockModal candidate={selectedCand} stockTrades={selectedTrades} onClose={() => setSelectedSym(null)} />
    </div>
  );
}
export default App;
