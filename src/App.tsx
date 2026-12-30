import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CandlestickChart,
  Database,
  Flame,
  Monitor,
  Moon,
  Sliders,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { AlgoLabView } from './components/AlgoLabView';
import { BacktestView } from './components/BacktestView';
import { IntelView } from './components/IntelView';
import { StockModal } from './components/StockModal';
import { TodayView } from './components/TodayView';
import { WorkflowView } from './components/WorkflowView';
import {
  DEFAULT_CONFIG,
  getRankedCandidatesForLatest,
  getTradesForStock,
  runBacktest,
  runStandaloneLeaderboard,
} from './engine/btstEngine';
import type { MarketDataset, RankedCandidate, StrategyConfig } from './types';
import { formatShortDate, formatSignedPct } from './utils/format';

type TabId = 'today' | 'backtest' | 'algos' | 'intel' | 'workflow';
type ThemeChoice = 'system' | 'light' | 'dark';

const TABS: { id: TabId; label: string; Icon: typeof TrendingUp }[] = [
  { id: 'today', label: "Today's Picks", Icon: TrendingUp },
  { id: 'backtest', label: '30-Day Backtest', Icon: BarChart3 },
  { id: 'algos', label: 'Algorithm Lab', Icon: Sliders },
  { id: 'intel', label: 'Volume, News & Events', Icon: Flame },
  { id: 'workflow', label: 'Workflow & Costs', Icon: BookOpen },
];

const CONFIG_STORAGE_KEY = 'closeedge-btst-config-v2';

declare global {
  interface Window {
    __CLOSEEDGE_DATA__?: MarketDataset;
  }
}

function loadInitialConfig(): StrategyConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<StrategyConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      weights: { ...DEFAULT_CONFIG.weights, ...(parsed.weights ?? {}) },
      enabled: { ...DEFAULT_CONFIG.enabled, ...(parsed.enabled ?? {}) },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function getInitialTheme(): ThemeChoice {
  try {
    const val = localStorage.getItem('color-scheme');
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // ignore storage restriction
  }
  return 'system';
}

export function App() {
  const [dataset, setDataset] = useState<MarketDataset | null>(() => window.__CLOSEEDGE_DATA__ ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [cfg, setCfg] = useState<StrategyConfig>(loadInitialConfig);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(getInitialTheme);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    today: null,
    backtest: null,
    algos: null,
    intel: null,
    workflow: null,
  });

  // Load static snapshot bundled inline (artifact) or right next to the site (GitHub Pages) — zero rate limits!
  useEffect(() => {
    if (window.__CLOSEEDGE_DATA__) {
      setDataset(window.__CLOSEEDGE_DATA__);
      return;
    }
    let active = true;
    fetch('./data/market-data.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<MarketDataset>;
      })
      .then((data) => {
        if (active) setDataset(data);
      })
      .catch((err) => {
        if (active) setLoadError(`Could not load market snapshot (${err.message}).`);
      });
    return () => {
      active = false;
    };
  }, []);

  // Persist config locally
  useEffect(() => {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // ignore
    }
  }, [cfg]);

  // Apply color-scheme meta & cross-tab sync
  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const apply = (choice: ThemeChoice) => {
      if (meta) {
        meta.setAttribute('content', choice === 'system' ? 'light dark' : choice);
      }
    };
    apply(themeChoice);
    try {
      if (themeChoice === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', themeChoice);
    } catch {
      // ignore
    }
  }, [themeChoice]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const next: ThemeChoice =
          e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system';
        setThemeChoice(next);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Update document title dynamically per tab
  useEffect(() => {
    const tabTitle = TABS.find((t) => t.id === activeTab)?.label ?? 'Studio';
    document.title = `${tabTitle} | CloseEdge NSE & BSE BTST`;
  }, [activeTab]);

  const onUpdateCfg = (patch: Partial<StrategyConfig>) => {
    setCfg((prev) => ({ ...prev, ...patch }));
  };

  // Memoized quant engine calculations (<5ms in browser!)
  const candidates = useMemo(
    () => (dataset ? getRankedCandidatesForLatest(dataset, cfg) : []),
    [dataset, cfg]
  );

  const btTime930 = useMemo(
    () => (dataset ? runBacktest(dataset, cfg, 'time_930') : null),
    [dataset, cfg]
  );
  const btTargetSl = useMemo(
    () => (dataset ? runBacktest(dataset, cfg, 'target_sl') : null),
    [dataset, cfg]
  );
  const btHybrid = useMemo(
    () => (dataset ? runBacktest(dataset, cfg, 'hybrid_930_tpsl') : null),
    [dataset, cfg]
  );
  const standaloneStats = useMemo(
    () => (dataset ? runStandaloneLeaderboard(dataset, cfg) : []),
    [dataset, cfg]
  );

  const activeBacktest =
    cfg.exitMode === 'time_930' ? btTime930 : cfg.exitMode === 'target_sl' ? btTargetSl : btHybrid;

  const selectedCandidate: RankedCandidate | null = useMemo(() => {
    if (!selectedSymbol) return null;
    return candidates.find((c) => c.stock.symbol === selectedSymbol) ?? null;
  }, [candidates, selectedSymbol]);

  const selectedStockTrades = useMemo(() => {
    if (!selectedSymbol || !activeBacktest) return [];
    return getTradesForStock(activeBacktest.trades, selectedSymbol);
  }, [selectedSymbol, activeBacktest]);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    if (e.key === 'Home') nextIdx = 0;
    if (e.key === 'End') nextIdx = TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = TABS[nextIdx];
      setActiveTab(targetTab.id);
      tabRefs.current[targetTab.id]?.focus();
    }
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
                CloseEdge · NSE &amp; BSE BTST Studio
              </h1>
              <p className="brand-subtitle">
                Long-only overnight ensemble · Pre-close entry → 9:30 AM or Target/SL exit
              </p>
            </div>
          </div>

          <div className="header-meta">
            {dataset && (
              <span className="freshness-note" title="Pre-computed static snapshot — zero API rate limits">
                <Database size={13} aria-hidden="true" />
                Snapshot: <strong className="mono">{formatShortDate(dataset.latestCompleteDate)}</strong> close ({dataset.universeCount} stocks)
              </span>
            )}

            <div className="theme-control" role="group" aria-label="Color theme">
              <button
                type="button"
                className="theme-btn"
                aria-label="Follow system theme"
                aria-pressed={themeChoice === 'system'}
                onClick={() => setThemeChoice('system')}
                title="System"
              >
                <Monitor size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="theme-btn"
                aria-label="Light theme"
                aria-pressed={themeChoice === 'light'}
                onClick={() => setThemeChoice('light')}
                title="Light"
              >
                <Sun size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="theme-btn"
                aria-label="Dark theme"
                aria-pressed={themeChoice === 'dark'}
                onClick={() => setThemeChoice('dark')}
                title="Dark"
              >
                <Moon size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Benchmarks & Regime Strip */}
      {dataset && (
        <div className="market-strip" aria-label="Indian market benchmarks">
          <div className="container market-strip-inner">
            <div className="bench-item">
              <span className="bench-label">Nifty 50</span>
              <span className="bench-val">
                {dataset.benchmarks.nifty50.close.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
              </span>
              <span className={`mono ${dataset.benchmarks.nifty50.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                {formatSignedPct(dataset.benchmarks.nifty50.ret1)}
              </span>
            </div>
            <div className="bench-item">
              <span className="bench-label">Sensex</span>
              <span className="bench-val">
                {dataset.benchmarks.sensex.close.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
              </span>
              <span className={`mono ${dataset.benchmarks.sensex.ret1 >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                {formatSignedPct(dataset.benchmarks.sensex.ret1)}
              </span>
            </div>
            <div className="bench-item">
              <span className="bench-label">India VIX</span>
              <span className="bench-val">{dataset.benchmarks.indiaVix.close.toFixed(2)}</span>
              <span className="tone-muted" style={{ fontSize: '0.75rem' }}>
                {dataset.benchmarks.indiaVix.close < 15 ? '(Calm)' : dataset.benchmarks.indiaVix.close < 21 ? '(Normal)' : '(Elevated)'}
              </span>
            </div>
            <div className="regime-inline">
              <span
                className={`badge ${
                  dataset.regime.multiplier >= 1.1
                    ? 'badge-gain'
                    : dataset.regime.multiplier <= 0.7
                    ? 'badge-warn'
                    : 'badge-info'
                }`}
              >
                {dataset.regime.label} ({dataset.regime.multiplier}x)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Primary Tab Navigation */}
      <nav className="tabs-bar" aria-label="Workspace views">
        <div className="container">
          <div role="tablist" aria-label="BTST Studio sections" className="tablist">
            {TABS.map((t, idx) => {
              const Icon = t.Icon;
              const selected = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className="tab-btn"
                  onClick={() => setActiveTab(t.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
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
        {loadError && (
          <div className="notice warn" role="alert">
            {loadError}
          </div>
        )}

        {!dataset && !loadError && (
          <div className="surface-card" style={{ textAlign: 'center', padding: '2.5rem' }}>
            <p style={{ margin: 0, fontWeight: 600 }}>Loading pre-computed NSE &amp; BSE market snapshot…</p>
            <p className="tone-muted" style={{ margin: '0.35rem 0 0', fontSize: '0.84rem' }}>
              Everything runs locally inside your browser once loaded — zero rate limits.
            </p>
          </div>
        )}

        {dataset && btTime930 && btTargetSl && btHybrid && activeBacktest && (
          <>
            <div role="tabpanel" aria-labelledby="tab-today" hidden={activeTab !== 'today'}>
              <TodayView
                dataset={dataset}
                candidates={candidates}
                cfg={cfg}
                onUpdateCfg={onUpdateCfg}
                onSelectStock={(cand) => setSelectedSymbol(cand.stock.symbol)}
              />
            </div>

            <div role="tabpanel" aria-labelledby="tab-backtest" hidden={activeTab !== 'backtest'}>
              <BacktestView
                dataset={dataset}
                cfg={cfg}
                onUpdateCfg={onUpdateCfg}
                btTime930={btTime930}
                btTargetSl={btTargetSl}
                btHybrid={btHybrid}
                onOpenSymbol={(sym) => setSelectedSymbol(sym)}
              />
            </div>

            <div role="tabpanel" aria-labelledby="tab-algos" hidden={activeTab !== 'algos'}>
              <AlgoLabView
                cfg={cfg}
                onUpdateCfg={onUpdateCfg}
                standaloneStats={standaloneStats}
                activeBacktest={activeBacktest}
              />
            </div>

            <div role="tabpanel" aria-labelledby="tab-intel" hidden={activeTab !== 'intel'}>
              <IntelView
                dataset={dataset}
                candidates={candidates}
                onSelectStock={(cand) => setSelectedSymbol(cand.stock.symbol)}
              />
            </div>

            <div role="tabpanel" aria-labelledby="tab-workflow" hidden={activeTab !== 'workflow'}>
              <WorkflowView dataset={dataset} cfg={cfg} />
            </div>
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            CloseEdge NSE &amp; BSE BTST Studio · Snapshot generated{' '}
            <strong className="mono">{dataset?.generatedAtIst ?? '—'}</strong> · Static zero-rate-limit build
          </span>
          <span>
            For educational &amp; quantitative research only — not SEBI-registered investment advice.
          </span>
        </div>
      </footer>

      <StockModal
        candidate={selectedCandidate}
        stockTrades={selectedStockTrades}
        onClose={() => setSelectedSymbol(null)}
      />
    </div>
  );
}
export default App;
