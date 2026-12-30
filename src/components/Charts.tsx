import { useMemo, useState } from 'react';
import type { BacktestSummary, QuarterPoint, SessionRecord } from '../types';
import { formatCompactCr, formatInr, formatPrice, formatShortDate, formatSignedPct } from '../utils/format';

interface EquityProps {
  time930: BacktestSummary;
  targetSl: BacktestSummary;
  hybrid: BacktestSummary;
  initialCapital: number;
}

export function EquityComparisonChart({ time930, targetSl, hybrid, initialCapital }: EquityProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const dates = hybrid.equityCurve.map((p) => p.date);

  const chart = useMemo(() => {
    if (dates.length === 0) return null;
    const allVals = [
      initialCapital,
      ...time930.equityCurve.map((p) => p.equity),
      ...targetSl.equityCurve.map((p) => p.equity),
      ...hybrid.equityCurve.map((p) => p.equity),
      ...hybrid.equityCurve.map((p) => p.niftyEquity),
    ];
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const pad = Math.max((rawMax - rawMin) * 0.14, initialCapital * 0.004);
    const minV = rawMin - pad;
    const maxV = rawMax + pad;
    const W = 860;
    const H = 265;
    const m = { top: 18, right: 20, bottom: 32, left: 74 };
    const pw = W - m.left - m.right;
    const ph = H - m.top - m.bottom;

    const xOf = (i: number) => m.left + (dates.length > 1 ? (i / (dates.length - 1)) * pw : pw / 2);
    const yOf = (v: number) => m.top + ((maxV - v) / (maxV - minV || 1)) * ph;

    const makePath = (vals: number[]) =>
      vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minV + t * (maxV - minV));
    const step = Math.max(1, Math.floor(dates.length / 6));
    const xTicks = dates
      .map((d, i) => ({ d, i }))
      .filter((item, idx) => idx === 0 || idx === dates.length - 1 || (item.i % step === 0 && dates.length - 1 - idx >= Math.ceil(step * 0.6)));

    return { W, H, m, pw, ph, xOf, yOf, makePath, yTicks, xTicks, minV, maxV };
  }, [dates, time930, targetSl, hybrid, initialCapital]);

  if (!chart || dates.length === 0) {
    return <p className="tone-muted">Not enough matching trades in this window to render an equity curve.</p>;
  }

  const hi = hoverIdx !== null ? Math.min(Math.max(hoverIdx, 0), dates.length - 1) : dates.length - 1;
  const hTime = time930.equityCurve[hi];
  const hTpSl = targetSl.equityCurve[hi];
  const hHyb = hybrid.equityCurve[hi];

  return (
    <figure style={{ margin: 0 }}>
      <div className="chart-wrap">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.5rem 1.25rem',
            fontSize: '0.79rem',
            marginBlockEnd: '0.45rem',
            padding: '0.42rem 0.65rem',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--surface-subtle)',
            border: '1px solid var(--border)',
          }}
        >
          <span className="mono" style={{ fontWeight: 700 }}>
            {formatShortDate(dates[hi])}
          </span>
          <span>
            <strong style={{ color: 'var(--brand)' }}>Hybrid:</strong>{' '}
            <span className="mono">{formatInr(hHyb?.equity)}</span>
          </span>
          <span>
            <strong style={{ color: 'var(--info)' }}>9:30 AM:</strong>{' '}
            <span className="mono">{formatInr(hTime?.equity)}</span>
          </span>
          <span>
            <strong style={{ color: 'var(--warn)' }}>Target/SL:</strong>{' '}
            <span className="mono">{formatInr(hTpSl?.equity)}</span>
          </span>
          <span>
            <strong className="tone-muted">Nifty 50:</strong>{' '}
            <span className="mono">{formatInr(hHyb?.niftyEquity)}</span>
          </span>
        </div>

        <svg
          role="img"
          aria-label={`30-day equity curve comparing Hybrid (${formatSignedPct(hybrid.netReturnPct)}), 9:30 AM exit (${formatSignedPct(time930.netReturnPct)}), Target/Stop-Loss (${formatSignedPct(targetSl.netReturnPct)}), and Nifty 50 (${formatSignedPct(hybrid.niftyReturnPct)})`}
          viewBox={`0 0 ${chart.W} ${chart.H}`}
          style={{ inlineSize: '100%', blockSize: 'auto', display: 'block', userSelect: 'none' }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * chart.W;
            const idx = Math.round(((relX - chart.m.left) / chart.pw) * (dates.length - 1));
            setHoverIdx(Math.min(Math.max(idx, 0), dates.length - 1));
          }}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <title>30-Day BTST Equity Curve Comparison (Net of Indian Statutory Charges)</title>

          {chart.yTicks.map((val, i) => (
            <g key={i}>
              <line
                x1={chart.m.left}
                x2={chart.W - chart.m.right}
                y1={chart.yOf(val)}
                y2={chart.yOf(val)}
                stroke="var(--border)"
                strokeWidth="1"
              />
              <text
                x={chart.m.left - 8}
                y={chart.yOf(val) + 4}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="11"
                fontFamily="var(--font-mono)"
              >
                {formatInr(val)}
              </text>
            </g>
          ))}

          {/* Baseline initial capital */}
          <line
            x1={chart.m.left}
            x2={chart.W - chart.m.right}
            y1={chart.yOf(initialCapital)}
            y2={chart.yOf(initialCapital)}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {/* X-axis dates */}
          {chart.xTicks.map(({ d, i }) => (
            <text
              key={i}
              x={chart.xOf(i)}
              y={chart.H - 8}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="11"
              fontFamily="var(--font-mono)"
            >
              {formatShortDate(d)}
            </text>
          ))}

          {/* Nifty 50 dashed */}
          <path
            d={chart.makePath(hybrid.equityCurve.map((p) => p.niftyEquity))}
            fill="none"
            stroke="var(--text-soft)"
            strokeWidth="1.8"
            strokeDasharray="5 4"
          />
          {/* Target/SL */}
          <path
            d={chart.makePath(targetSl.equityCurve.map((p) => p.equity))}
            fill="none"
            stroke="var(--warn)"
            strokeWidth="2.2"
          />
          {/* 9:30 AM Exit */}
          <path
            d={chart.makePath(time930.equityCurve.map((p) => p.equity))}
            fill="none"
            stroke="var(--info)"
            strokeWidth="2.2"
          />
          {/* Hybrid */}
          <path
            d={chart.makePath(hybrid.equityCurve.map((p) => p.equity))}
            fill="none"
            stroke="var(--brand)"
            strokeWidth="2.8"
          />

          {/* Hover vertical line & markers */}
          <line
            x1={chart.xOf(hi)}
            x2={chart.xOf(hi)}
            y1={chart.m.top}
            y2={chart.H - chart.m.bottom}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
          {hHyb && (
            <circle cx={chart.xOf(hi)} cy={chart.yOf(hHyb.equity)} r="4" fill="var(--brand)" stroke="var(--surface)" strokeWidth="1.5" />
          )}
          {hTime && (
            <circle cx={chart.xOf(hi)} cy={chart.yOf(hTime.equity)} r="3.5" fill="var(--info)" stroke="var(--surface)" strokeWidth="1.5" />
          )}
          {hTpSl && (
            <circle cx={chart.xOf(hi)} cy={chart.yOf(hTpSl.equity)} r="3.5" fill="var(--warn)" stroke="var(--surface)" strokeWidth="1.5" />
          )}
        </svg>

        <div className="chart-legend">
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: 'var(--brand)' }} />
            Hybrid (9:30 AM + TP/SL)
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: 'var(--info)' }} />
            9:30 AM Next-Day Exit
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: 'var(--warn)' }} />
            Target / Stop-Loss Only
          </span>
          <span className="legend-item">
            <span className="legend-swatch dashed" style={{ borderColor: 'var(--text-soft)' }} />
            Nifty 50 Benchmark (same capital)
          </span>
        </div>
      </div>
      <figcaption className="tone-muted" style={{ fontSize: '0.76rem', marginBlockStart: '0.45rem' }}>
        Equity curves start at {formatInr(initialCapital)} and deduct STT (0.1% buy + 0.1% sell), stamp duty, exchange &amp; SEBI fees,
        18% GST, DP charge (₹15.93/sell), brokerage, and slippage.
      </figcaption>
    </figure>
  );
}

export function PriceVolumeChart({ sessions }: { sessions: SessionRecord[] }) {
  const completed = sessions.filter((s) => s.isComplete).slice(-30);
  if (completed.length < 3) return null;

  const W = 720;
  const H = 216;
  const m = { top: 16, right: 18, bottom: 28, left: 78 };
  const pw = W - m.left - m.right;
  const ph = H - m.top - m.bottom;

  const prices = completed.map((s) => s.close);
  const minP = Math.min(...completed.map((s) => s.low));
  const maxP = Math.max(...completed.map((s) => s.high));
  const pad = Math.max((maxP - minP) * 0.08, 1);
  const maxVol = Math.max(...completed.map((s) => s.volume), 1);

  const xOf = (i: number) => m.left + (i / (completed.length - 1)) * pw;
  const yOf = (p: number) => m.top + ((maxP + pad - p) / (maxP - minP + 2 * pad)) * (ph * 0.72);
  const volBase = m.top + ph;
  const barW = Math.max(4, pw / completed.length - 3);

  const linePath = prices.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p).toFixed(1)}`).join(' ');
  const isUp = prices[prices.length - 1] >= prices[0];
  const color = isUp ? 'var(--gain)' : 'var(--loss)';

  return (
    <svg
      role="img"
      aria-label={`Last 30 trading sessions closing price and volume chart. Latest close ${formatPrice(prices[prices.length - 1])}.`}
      viewBox={`0 0 ${W} ${H}`}
      style={{ inlineSize: '100%', blockSize: 'auto' }}
    >
      <title>30-Day Closing Price and Volume History</title>
      <line x1={m.left} x2={W - m.right} y1={yOf(maxP)} y2={yOf(maxP)} stroke="var(--border)" strokeDasharray="3 3" />
      <line x1={m.left} x2={W - m.right} y1={yOf(minP)} y2={yOf(minP)} stroke="var(--border)" strokeDasharray="3 3" />
      <text x={m.left - 8} y={yOf(maxP) + 4} textAnchor="end" fill="var(--text)" fontSize="12" fontFamily="var(--font-mono)">
        {formatPrice(maxP)}
      </text>
      <text x={m.left - 8} y={yOf(minP) + 4} textAnchor="end" fill="var(--text)" fontSize="12" fontFamily="var(--font-mono)">
        {formatPrice(minP)}
      </text>

      {completed.map((s, i) => {
        const vh = (s.volume / maxVol) * (ph * 0.25);
        const barColor = s.ret1 >= 0 ? 'var(--gain)' : 'var(--loss)';
        return (
          <rect
            key={s.date}
            x={xOf(i) - barW / 2}
            y={volBase - vh}
            width={barW}
            height={vh}
            fill={barColor}
            opacity="0.42"
            rx="1"
          />
        );
      })}

      <path d={linePath} fill="none" stroke={color} strokeWidth="2.4" />
      <circle cx={xOf(completed.length - 1)} cy={yOf(prices[prices.length - 1])} r="4" fill={color} />

      <text x={m.left} y={H - 6} textAnchor="start" fill="var(--text)" fontSize="12" fontFamily="var(--font-mono)">
        {formatShortDate(completed[0].date)}
      </text>
      <text
        x={xOf(Math.floor(completed.length / 2))}
        y={H - 6}
        textAnchor="middle"
        fill="var(--text)"
        fontSize="12"
        fontFamily="var(--font-mono)"
      >
        {formatShortDate(completed[Math.floor(completed.length / 2)].date)}
      </text>
      <text x={W - m.right} y={H - 6} textAnchor="end" fill="var(--text)" fontSize="12" fontFamily="var(--font-mono)">
        {formatShortDate(completed[completed.length - 1].date)}
      </text>
    </svg>
  );
}

export function IntradayCurveChart({ session }: { session: SessionRecord }) {
  const bars = session.miniBars;
  if (!bars || bars.length < 4) return null;

  const W = 720;
  const H = 188;
  const m = { top: 16, right: 18, bottom: 28, left: 78 };
  const pw = W - m.left - m.right;
  const ph = H - m.top - m.bottom;

  const closes = bars.map((b) => b[1]);
  const allVals = [...closes, session.vwap];
  const minP = Math.min(...allVals);
  const maxP = Math.max(...allVals);
  const pad = Math.max((maxP - minP) * 0.12, 0.5);
  const maxV = Math.max(...bars.map((b) => b[2]), 1);

  const xOf = (i: number) => m.left + (i / (bars.length - 1)) * pw;
  const yOf = (p: number) => m.top + ((maxP + pad - p) / (maxP - minP + 2 * pad)) * (ph * 0.72);
  const volBase = m.top + ph;
  const barW = Math.max(5, pw / bars.length - 3);
  const linePath = closes.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p).toFixed(1)}`).join(' ');

  return (
    <svg
      role="img"
      aria-label={`Intraday 15-minute price vs VWAP for ${session.date}. Closing price ${formatPrice(session.close)}, VWAP ${formatPrice(session.vwap)}.`}
      viewBox={`0 0 ${W} ${H}`}
      style={{ inlineSize: '100%', blockSize: 'auto' }}
    >
      <title>Intraday 15-Minute Session Curve and Closing 30m Volume</title>
      {/* Highlight 3:00–3:30 PM closing window */}
      {bars.map(([hm, , vol], i) => {
        const isClosing = hm >= '15:00';
        const vh = (vol / maxV) * (ph * 0.28);
        return (
          <rect
            key={hm}
            x={xOf(i) - barW / 2}
            y={volBase - vh}
            width={barW}
            height={vh}
            fill={isClosing ? 'var(--brand)' : 'var(--border-strong)'}
            opacity={isClosing ? 0.85 : 0.45}
            rx="1"
          />
        );
      })}
      {/* VWAP dashed reference */}
      <line
        x1={m.left}
        x2={W - m.right}
        y1={yOf(session.vwap)}
        y2={yOf(session.vwap)}
        stroke="var(--warn)"
        strokeWidth="1.6"
        strokeDasharray="4 3"
      />
      <text x={m.left - 8} y={yOf(session.vwap) + 4} textAnchor="end" fill="var(--warn)" fontSize="12" fontWeight="700" fontFamily="var(--font-mono)">
        VWAP
      </text>
      <path d={linePath} fill="none" stroke="var(--brand)" strokeWidth="2.3" />
      <text x={m.left} y={H - 6} textAnchor="start" fill="var(--text)" fontSize="12" fontFamily="var(--font-mono)">
        {bars[0][0]}
      </text>
      <text x={xOf(Math.floor(bars.length / 2))} y={H - 6} textAnchor="middle" fill="var(--text)" fontSize="12" fontFamily="var(--font-mono)">
        {bars[Math.floor(bars.length / 2)][0]}
      </text>
      <text x={W - m.right} y={H - 6} textAnchor="end" fill="var(--brand)" fontSize="12" fontWeight="700" fontFamily="var(--font-mono)">
        {bars[bars.length - 1][0]} IST
      </text>
    </svg>
  );
}

export function QuarterlyFinancialsChart({ quarters }: { quarters: QuarterPoint[] }) {
  const valid = quarters.filter((q) => q.revenueCr !== null || q.profitCr !== null);
  if (valid.length === 0) {
    return <p className="tone-muted" style={{ fontSize: '0.82rem' }}>Quarterly income breakdown unavailable for this symbol.</p>;
  }

  const maxVal = Math.max(
    ...valid.flatMap((q) => [Math.abs(q.revenueCr ?? 0), Math.abs(q.profitCr ?? 0)]),
    1
  );
  const W = 520;
  const H = 170;
  const m = { top: 20, right: 16, bottom: 28, left: 16 };
  const pw = W - m.left - m.right;
  const ph = H - m.top - m.bottom;
  const slotW = pw / valid.length;
  const barW = Math.min(28, slotW * 0.28);

  return (
    <svg
      role="img"
      aria-label={`Quarterly revenue and net profit chart across ${valid.length} quarters`}
      viewBox={`0 0 ${W} ${H}`}
      style={{ inlineSize: '100%', blockSize: 'auto' }}
    >
      <title>Quarterly Revenue and Net Profit (INR Crore)</title>
      <line x1={m.left} x2={W - m.right} y1={m.top + ph} y2={m.top + ph} stroke="var(--border-strong)" />
      {valid.map((q, i) => {
        const cx = m.left + slotW * i + slotW / 2;
        const revH = ((q.revenueCr ?? 0) / maxVal) * (ph - 12);
        const patRaw = q.profitCr ?? 0;
        const patH = (Math.abs(patRaw) / maxVal) * (ph - 12);
        return (
          <g key={q.quarter}>
            <rect
              x={cx - barW - 3}
              y={m.top + ph - Math.max(revH, 2)}
              width={barW}
              height={Math.max(revH, 2)}
              fill="var(--info)"
              opacity="0.85"
              rx="3"
            />
            <rect
              x={cx + 3}
              y={m.top + ph - Math.max(patH, 2)}
              width={barW}
              height={Math.max(patH, 2)}
              fill={patRaw >= 0 ? 'var(--gain)' : 'var(--loss)'}
              rx="3"
            />
            <text
              x={cx - barW / 2 - 3}
              y={m.top + ph - Math.max(revH, 2) - 4}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="8.5"
              fontFamily="var(--font-mono)"
            >
              {q.revenueCr !== null ? `${Math.round(q.revenueCr / 1000)}k` : ''}
            </text>
            <text x={cx} y={H - 8} textAnchor="middle" fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">
              {q.quarter}
            </text>
          </g>
        );
      })}
      <text x={m.left} y={12} fill="var(--info)" fontSize="10" fontWeight="600">
        ■ Revenue ({formatCompactCr(valid[valid.length - 1].revenueCr)})
      </text>
      <text x={m.left + 195} y={12} fill="var(--gain)" fontSize="10" fontWeight="600">
        ■ Net Profit ({formatCompactCr(valid[valid.length - 1].profitCr)})
      </text>
    </svg>
  );
}

export function MiniSparkline({ sessions }: { sessions: SessionRecord[] }) {
  const pts = sessions.filter((s) => s.isComplete).slice(-16).map((s) => s.close);
  if (pts.length < 2) return null;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const W = 58;
  const H = 22;
  const path = pts
    .map((p, i) => {
      const x = (i / (pts.length - 1)) * (W - 4) + 2;
      const y = H - 3 - ((p - min) / (max - min || 1)) * (H - 6);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const up = pts[pts.length - 1] >= pts[0];
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${W} ${H}`}
      style={{ inlineSize: 58, blockSize: 22, flex: 'none' }}
    >
      <path d={path} fill="none" stroke={up ? 'var(--gain)' : 'var(--loss)'} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
