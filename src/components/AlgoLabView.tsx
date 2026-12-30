import { AlertTriangle, RotateCcw, Sliders } from 'lucide-react';
import { ALGO_META, STRATEGY_PRESETS } from '../engine/btstEngine';
import type { AlgoKey, BacktestSummary, StandaloneAlgoStat, StrategyConfig } from '../types';
import { formatSignedPct } from '../utils/format';

interface AlgoLabViewProps {
  cfg: StrategyConfig;
  onUpdateCfg: (patch: Partial<StrategyConfig>) => void;
  standaloneStats: StandaloneAlgoStat[];
  activeBacktest: BacktestSummary;
}

export function AlgoLabView({ cfg, onUpdateCfg, standaloneStats, activeBacktest }: AlgoLabViewProps) {
  const totalWeight = ALGO_META.reduce(
    (sum, m) => sum + (cfg.enabled[m.key] ? Math.max(0, cfg.weights[m.key]) : 0),
    0
  );

  const applyPreset = (presetId: string) => {
    const p = STRATEGY_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    onUpdateCfg({
      presetId: p.id,
      weights: { ...p.weights },
      enabled: { ...p.enabled },
    });
  };

  const toggleAlgo = (key: AlgoKey) => {
    onUpdateCfg({
      presetId: 'custom',
      enabled: { ...cfg.enabled, [key]: !cfg.enabled[key] },
    });
  };

  const setWeight = (key: AlgoKey, val: number) => {
    onUpdateCfg({
      presetId: 'custom',
      weights: { ...cfg.weights, [key]: val },
    });
  };

  return (
    <div className="panel-stack">
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">9-Parallel Institutional Ensemble Studio</h2>
            <p className="card-desc">
              Toggle individual algorithms on/off or tune their weights — compare <strong>Closing-Flush Quant</strong>{' '}
              against <strong>Classic Momentum BTST</strong> instantly across all 41 stocks.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <span className="badge badge-info">
              <Sliders size={12} aria-hidden="true" />
              Active Net: {formatSignedPct(activeBacktest.netReturnPct)} ({activeBacktest.winRatePct}% win)
            </span>
            <button type="button" className="btn btn-sm" onClick={() => applyPreset('flush_quant')}>
              <RotateCcw size={13} aria-hidden="true" />
              Reset Recommended
            </button>
          </div>
        </div>

        <div className="tag-row" style={{ gap: '0.5rem' }}>
          {STRATEGY_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`seg-btn ${cfg.presetId === p.id ? 'is-active' : ''}`}
              aria-pressed={cfg.presetId === p.id}
              style={{
                border: '1px solid var(--border-strong)',
                background: cfg.presetId === p.id ? 'var(--brand-soft)' : 'var(--surface)',
                color: cfg.presetId === p.id ? 'var(--brand)' : 'var(--text)',
              }}
              onClick={() => applyPreset(p.id)}
              title={p.tagline}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="notice warn" style={{ marginBlockStart: '0.9rem' }}>
          <AlertTriangle size={17} aria-hidden="true" style={{ flex: 'none', marginBlockStart: 2 }} />
          <div>
            <strong>Overfitting Guardrail:</strong> Tuning weights aggressively to maximize a single 30-day window usually
            curve-fits noise. Prefer diversified ensembles where multiple independent edges (MOC flow + Volume +
            Mean-Reversion + Quality) agree.
          </div>
        </div>
      </section>

      {/* Standalone 30-day hit-rate leaderboard */}
      <section className="surface-card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Standalone Algorithm Leaderboard (Last {cfg.windowDays} Trading Days)</h2>
            <p className="card-desc">
              Each sub-algorithm tested solo (100% weight, Top {cfg.topNPerDay}/day, same exit rule &amp; Indian charges) to
              show which signals actually carried overnight edge recently.
            </p>
          </div>
        </div>
        <div tabIndex={0} role="region" aria-label="Standalone algorithm performance leaderboard" className="table-wrapper">
          <table className="data-table" style={{ minInlineSize: 680 }}>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Algorithm</th>
                <th scope="col" className="num">Win Rate</th>
                <th scope="col" className="num">Net Return</th>
                <th scope="col" className="num">Avg Trade</th>
                <th scope="col" className="num">Profit Factor</th>
                <th scope="col" className="num">Sharpe</th>
                <th scope="col" className="num">Trades</th>
              </tr>
            </thead>
            <tbody>
              {standaloneStats.map((st, idx) => (
                <tr key={st.key}>
                  <td className="mono">#{idx + 1}</td>
                  <th scope="row">
                    <div>
                      <div style={{ fontWeight: 700 }}>{st.shortLabel}</div>
                      <div className="stock-sub" style={{ maxInlineSize: 280 }}>{st.name}</div>
                    </div>
                  </th>
                  <td className="num mono">{st.winRatePct}%</td>
                  <td className={`num mono ${st.netReturnPct >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontWeight: 700 }}>
                    {formatSignedPct(st.netReturnPct)}
                  </td>
                  <td className={`num mono ${st.avgNetPct >= 0 ? 'tone-gain' : 'tone-loss'}`}>
                    {formatSignedPct(st.avgNetPct)}
                  </td>
                  <td className="num mono">{st.profitFactor.toFixed(2)}</td>
                  <td className="num mono">{st.sharpe.toFixed(2)}</td>
                  <td className="num mono">{st.totalTrades}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Weight Sliders & Institutional "Hidden Edge" Cards */}
      <div className="algo-list">
        {ALGO_META.map((meta) => {
          const isOn = cfg.enabled[meta.key];
          const w = cfg.weights[meta.key];
          const effPct = isOn && totalWeight > 0 ? Math.round((w / totalWeight) * 100) : 0;
          const solo = standaloneStats.find((s) => s.key === meta.key);

          return (
            <article key={meta.key} className={`algo-card ${!isOn ? 'is-disabled' : ''}`}>
              <div className="algo-top">
                <div>
                  <span className="badge badge-neutral" style={{ marginBlockEnd: '0.25rem' }}>
                    {meta.category}
                  </span>
                  <h3 className="algo-name">{meta.name}</h3>
                </div>
                <label className="checkbox-label" htmlFor={`toggle-${meta.key}`}>
                  <input
                    id={`toggle-${meta.key}`}
                    type="checkbox"
                    checked={isOn}
                    onChange={() => toggleAlgo(meta.key)}
                  />
                  On
                </label>
              </div>

              <p className="algo-desc">{meta.description}</p>
              <p className="algo-edge">
                <strong>Institutional Edge:</strong> {meta.institutionalEdge}
              </p>

              <div className="slider-row">
                <label htmlFor={`weight-${meta.key}`} className="mono" style={{ fontSize: '0.78rem', minInlineSize: '6.5ch' }}>
                  Wt: {effPct}%
                </label>
                <input
                  id={`weight-${meta.key}`}
                  type="range"
                  min={0}
                  max={50}
                  step={2}
                  disabled={!isOn}
                  value={w}
                  onChange={(e) => setWeight(meta.key, Number(e.target.value))}
                />
                {solo && (
                  <span className={`mono ${solo.netReturnPct >= 0 ? 'tone-gain' : 'tone-loss'}`} style={{ fontSize: '0.76rem', whiteSpace: 'nowrap' }}>
                    Solo: {formatSignedPct(solo.netReturnPct)}
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
