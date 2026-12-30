import type {
  AlgoKey,
  AlgoMeta,
  BacktestSummary,
  BacktestTrade,
  BrokerageMode,
  ChargesModel,
  EquityPoint,
  ExitMode,
  MarketDataset,
  RankedCandidate,
  SessionRecord,
  StandaloneAlgoStat,
  StockRecord,
  StrategyConfig,
  TradeChargeBreakdown,
} from '../types';

export const ALGO_META: AlgoMeta[] = [
  {
    key: 'a1_closeFlow',
    shortLabel: 'MOC Flow',
    name: 'Closing Institutional Footprint',
    category: 'Microstructure',
    description:
      'Measures Close Location Value (CLV), 3:00–3:30 PM IST volume surge vs 20D baseline, late-session drift (2:45→3:30 PM), and clean hold above intraday VWAP.',
    institutionalEdge:
      'Institutions benchmark orders to VWAP/close. Unfilled late-session buying pressure routinely spills into next morning’s opening discovery.',
  },
  {
    key: 'a2_volume',
    shortLabel: 'Volume & Accum',
    name: 'Volume Anomaly & Accumulation',
    category: 'Volume',
    description:
      'Combines Relative Volume (RVOL vs 20D median), intraday up-vs-down bar volume ratio, 5-day accumulation imbalance, OBV slope, and closing block-print spikes.',
    institutionalEdge:
      'Volume confirms conviction. High-RVOL closes near day highs signal institutional accumulation; high-RVOL weak closes are penalized as distribution.',
  },
  {
    key: 'a3_momentumRS',
    shortLabel: 'RS & Gap Drift',
    name: 'Overnight Gap-Drift & Alpha',
    category: 'Quantitative',
    description:
      'Tracks rolling 15-day causal overnight gap drift (Open[t] − Close[t−1]), intraday relative strength alpha vs Nifty 50 & Sensex, and EMA9/EMA21/SMA50 alignment.',
    institutionalEdge:
      'Overnight and intraday returns behave differently. Stocks with persistent positive closing-to-open drift and index alpha attract follow-through.',
  },
  {
    key: 'a4_volatility',
    shortLabel: 'NR7 / Squeeze',
    name: 'Volatility Compression Breakout',
    category: 'Price Action',
    description:
      'Identifies NR4/NR7 narrow-range coils, Bollinger Band squeeze percentiles, 10D/20D high breakouts, and expansion bars without heavy upper rejection wicks.',
    institutionalEdge:
      'Volatility clusters. Energy coiled inside tight multi-day ranges releases directionally when institutions push through prior highs into the close.',
  },
  {
    key: 'a5_meanRev',
    shortLabel: 'RSI-2 Snapback',
    name: 'Quant Mean-Reversion Fade',
    category: 'Mean Reversion',
    description:
      'Looks for short-term oversold washouts (RSI-2 < 22) strictly inside intact uptrends (above 50 DMA) showing hammer/absorption lower wicks at the close.',
    institutionalEdge:
      'One of the classic high-Sharpe overnight anomalies: forced afternoon stop-outs in healthy leaders often snap back at the 9:15–9:30 AM open.',
  },
  {
    key: 'a6_fundamental',
    shortLabel: 'Quality & PAT',
    name: 'Fundamentals, Income & Profit',
    category: 'Fundamental',
    description:
      'Evaluates revenue growth, net profit (PAT) expansion, operating/net margins, ROE, debt-to-equity safety (sector-adjusted for banks), and PE sanity.',
    institutionalEdge:
      'Screens out weak operator-driven traps so overnight capital sits in liquid, compounding institutions-owned businesses.',
  },
  {
    key: 'a7_newsEvent',
    shortLabel: 'News & Events',
    name: 'News Sentiment & Event Guard',
    category: 'Catalyst',
    description:
      'Recency-weighted NLP polarity over Yahoo Finance & Google News (en-IN) headlines plus binary risk flags for earnings or ex-dividend dates within 3 days.',
    institutionalEdge:
      'Avoids blind overnight earnings/ex-dividend gap-downs while capturing positive order-win, upgrade, and results catalysts. Neutral on past backtest dates.',
  },
  {
    key: 'a8_regime',
    shortLabel: 'VIX Regime',
    name: 'Market Regime & India VIX Gate',
    category: 'Risk Control',
    description:
      'Classifies Nifty 50 vs 20 EMA, Sensex breadth, intraday index close location, and India VIX fear level to scale deployment size safely.',
    institutionalEdge:
      'Big desks survive by cutting overnight beta when VIX spikes and sizing up only during calm, trend-aligned tapes.',
  },
  {
    key: 'a9_flushReversal',
    shortLabel: 'Closing Flush',
    name: 'Liquidity-Provision Flush Snapback',
    category: 'Stat-Arb / Quant',
    description:
      'Captures liquid large-caps experiencing late-day sell pressure (low CLV, 2:45→3:30 PM drop, discount below VWAP) on elevated volume with solid business quality.',
    institutionalEdge:
      'What quant market-makers actually do: supply liquidity into end-of-day forced selling / ETF rebalances and harvest the overnight 9:30 AM mean-reversion bounce instead of chasing extended green candles.',
  },
];

export interface StrategyPreset {
  id: string;
  label: string;
  tagline: string;
  weights: Record<AlgoKey, number>;
  enabled: Record<AlgoKey, boolean>;
}

const ALL_ON: Record<AlgoKey, boolean> = {
  a1_closeFlow: true,
  a2_volume: true,
  a3_momentumRS: true,
  a4_volatility: true,
  a5_meanRev: true,
  a6_fundamental: true,
  a7_newsEvent: true,
  a8_regime: true,
  a9_flushReversal: true,
};

export const STRATEGY_PRESETS: StrategyPreset[] = [
  {
    id: 'flush_quant',
    label: 'Closing-Flush Quant',
    tagline: 'Empirical winner: buys institutional late-day flush discounts in quality leaders',
    weights: {
      a1_closeFlow: 0,
      a2_volume: 0,
      a3_momentumRS: 0,
      a4_volatility: 0,
      a5_meanRev: 0,
      a6_fundamental: 10,
      a7_newsEvent: 8,
      a8_regime: 4,
      a9_flushReversal: 78,
    },
    enabled: { ...ALL_ON, a1_closeFlow: false, a2_volume: false, a3_momentumRS: false, a4_volatility: false, a5_meanRev: false },
  },
  {
    id: 'balanced',
    label: 'Balanced Hybrid',
    tagline: 'Blends closing flush, mean-reversion, volume, quality & regime',
    weights: {
      a1_closeFlow: 8,
      a2_volume: 14,
      a3_momentumRS: 8,
      a4_volatility: 6,
      a5_meanRev: 16,
      a6_fundamental: 12,
      a7_newsEvent: 6,
      a8_regime: 4,
      a9_flushReversal: 26,
    },
    enabled: { ...ALL_ON },
  },
  {
    id: 'volume_moc',
    label: 'Classic Momentum BTST',
    tagline: 'Textbook green-candle chase (3PM MOC surge, high CLV, RVOL) for comparison',
    weights: {
      a1_closeFlow: 32,
      a2_volume: 30,
      a3_momentumRS: 16,
      a4_volatility: 12,
      a5_meanRev: 0,
      a6_fundamental: 6,
      a7_newsEvent: 2,
      a8_regime: 2,
      a9_flushReversal: 0,
    },
    enabled: { ...ALL_ON, a5_meanRev: false, a9_flushReversal: false },
  },
  {
    id: 'mean_rev',
    label: 'RSI-2 Snapback',
    tagline: 'Buys RSI-2 intraday washouts in quality uptrending leaders',
    weights: {
      a1_closeFlow: 0,
      a2_volume: 10,
      a3_momentumRS: 6,
      a4_volatility: 4,
      a5_meanRev: 40,
      a6_fundamental: 12,
      a7_newsEvent: 4,
      a8_regime: 2,
      a9_flushReversal: 22,
    },
    enabled: { ...ALL_ON, a1_closeFlow: false },
  },
  {
    id: 'breakout',
    label: 'Breakout Coil',
    tagline: 'NR4/NR7 compression, 20D high breakouts & relative strength',
    weights: {
      a1_closeFlow: 18,
      a2_volume: 22,
      a3_momentumRS: 22,
      a4_volatility: 26,
      a5_meanRev: 0,
      a6_fundamental: 8,
      a7_newsEvent: 2,
      a8_regime: 2,
      a9_flushReversal: 0,
    },
    enabled: { ...ALL_ON, a5_meanRev: false, a9_flushReversal: false },
  },
  {
    id: 'quality_catalyst',
    label: 'Quality + Catalyst',
    tagline: 'Higher filter for PAT growth, ROE, news & calm regimes',
    weights: {
      a1_closeFlow: 6,
      a2_volume: 14,
      a3_momentumRS: 8,
      a4_volatility: 4,
      a5_meanRev: 12,
      a6_fundamental: 24,
      a7_newsEvent: 12,
      a8_regime: 4,
      a9_flushReversal: 16,
    },
    enabled: { ...ALL_ON },
  },
];

export const DEFAULT_CONFIG: StrategyConfig = {
  presetId: 'flush_quant',
  weights: { ...STRATEGY_PRESETS[0].weights },
  enabled: { ...STRATEGY_PRESETS[0].enabled },
  exitMode: 'time_930',
  targetMode: 'fixed_pct',
  targetPct: 1.4,
  stopLossPct: 1.0,
  atrTargetMult: 0.8,
  atrStopMult: 0.6,
  topNPerDay: 2,
  minScore: 55,
  maxEarningsRiskDays: 3,
  useRegimeSizing: false,
  capitalTotalInr: 500000,
  brokerageMode: 'zero_delivery',
  slippageBpsRoundTrip: 5,
  windowDays: 30,
};

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, v));
}

export function getAlgoScore(session: SessionRecord, key: AlgoKey): number {
  if (key === 'a9_flushReversal') {
    const scClv = clampScore((1.0 - session.clv) * 100);
    const scLate = clampScore(50 - session.lateDriftPct * 65);
    const scVwap = clampScore(50 - session.vwapDistPct * 45);
    const scVol = clampScore(35 + (session.rvol - 0.7) * 45 + (session.last30VolSurge - 0.9) * 25);
    const scRsi = clampScore(100 - session.rsi2);
    const scQual = session.scores.a6_fundamental ?? 55;
    return Math.round((scClv * 0.30 + scLate * 0.24 + scVwap * 0.18 + scVol * 0.13 + scRsi * 0.07 + scQual * 0.08) * 10) / 10;
  }
  return session.scores[key] ?? 50;
}

export interface MicrostructureDiagnostic {
  sampleSize: number;
  highClvAvg930Pct: number;
  highClvWinPct: number;
  highClvCount: number;
  lowClvAvg930Pct: number;
  lowClvWinPct: number;
  lowClvCount: number;
  lateDumpAvg930Pct: number;
  lateDumpWinPct: number;
  lateDumpCount: number;
  spreadPct: number;
}

export function computeMicrostructureDiagnostic(dataset: MarketDataset, windowDays: number): MicrostructureDiagnostic {
  const dates = new Set(dataset.backtestDates.slice(-windowDays));
  const hi: number[] = [];
  const lo: number[] = [];
  const dump: number[] = [];
  let total = 0;

  for (const st of dataset.stocks) {
    for (const s of st.sessions) {
      if (!dates.has(s.date) || !s.isComplete || !s.nextDay) continue;
      total++;
      const r930 = ((s.nextDay.exit930 - s.close) / s.close) * 100;
      if (s.clv >= 0.78) hi.push(r930);
      if (s.clv <= 0.22) lo.push(r930);
      if (s.lateDriftPct <= -0.35) dump.push(r930);
    }
  }
  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const win = (arr: number[]) => (arr.length ? (arr.filter((x) => x > 0).length / arr.length) * 100 : 0);
  return {
    sampleSize: total,
    highClvAvg930Pct: Math.round(avg(hi) * 100) / 100,
    highClvWinPct: Math.round(win(hi) * 10) / 10,
    highClvCount: hi.length,
    lowClvAvg930Pct: Math.round(avg(lo) * 100) / 100,
    lowClvWinPct: Math.round(win(lo) * 10) / 10,
    lowClvCount: lo.length,
    lateDumpAvg930Pct: Math.round(avg(dump) * 100) / 100,
    lateDumpWinPct: Math.round(win(dump) * 10) / 10,
    lateDumpCount: dump.length,
    spreadPct: Math.round((avg(lo) - avg(hi)) * 100) / 100,
  };
}

export function computeIndianDeliveryCharges(
  buyValue: number,
  sellValue: number,
  chargesModel: ChargesModel,
  brokerageMode: BrokerageMode,
  slippageBpsRoundTrip: number
): TradeChargeBreakdown {
  const turnover = buyValue + sellValue;
  const brokerage =
    brokerageMode === 'zero_delivery'
      ? 0
      : Math.min(20, buyValue * 0.0003) + Math.min(20, sellValue * 0.0003);
  const stt = buyValue * (chargesModel.sttPctEach / 100) + sellValue * (chargesModel.sttPctEach / 100);
  const exchangeTxn = turnover * (chargesModel.exchangeTxnPctEach / 100);
  const stampDuty = buyValue * (chargesModel.stampDutyBuyPct / 100);
  const sebiFees = turnover * (chargesModel.sebiPctEach / 100);
  const gst = (brokerage + exchangeTxn + sebiFees) * (chargesModel.gstPctOnFees / 100);
  const dpCharge = chargesModel.dpChargeSellInr;
  const slippage = buyValue * (slippageBpsRoundTrip / 10000);
  const total = brokerage + stt + exchangeTxn + stampDuty + sebiFees + gst + dpCharge + slippage;
  const totalPct = buyValue > 0 ? (total / buyValue) * 100 : 0;
  return { brokerage, stt, exchangeTxn, stampDuty, sebiFees, gst, dpCharge, slippage, total, totalPct };
}

export function computeCompositeScore(
  session: SessionRecord,
  weights: Record<AlgoKey, number>,
  enabled: Record<AlgoKey, boolean>
): number {
  let num = 0;
  let den = 0;
  for (const meta of ALGO_META) {
    if (!enabled[meta.key]) continue;
    const w = Math.max(0, weights[meta.key] ?? 0);
    if (w <= 0) continue;
    num += getAlgoScore(session, meta.key) * w;
    den += w;
  }
  if (den <= 0) return 50;
  return Math.round((num / den) * 10) / 10;
}

export function computeTargetStop(
  entryPrice: number,
  session: SessionRecord,
  cfg: StrategyConfig
): { targetPrice: number; stopPrice: number; targetPct: number; stopPct: number } {
  const targetPct =
    cfg.targetMode === 'atr_scaled'
      ? Math.max(0.7, Math.min(4.5, session.atrPct * cfg.atrTargetMult))
      : cfg.targetPct;
  const stopPct =
    cfg.targetMode === 'atr_scaled'
      ? Math.max(0.45, Math.min(3.0, session.atrPct * cfg.atrStopMult))
      : cfg.stopLossPct;
  return {
    targetPrice: Math.round(entryPrice * (1 + targetPct / 100) * 100) / 100,
    stopPrice: Math.round(entryPrice * (1 - stopPct / 100) * 100) / 100,
    targetPct: Math.round(targetPct * 100) / 100,
    stopPct: Math.round(stopPct * 100) / 100,
  };
}

function simulateExit(
  session: SessionRecord,
  exitMode: ExitMode,
  targetPrice: number,
  stopPrice: number
): {
  exitPrice: number;
  exitTimeIst: string;
  exitReason: BacktestTrade['exitReason'];
} {
  const nd = session.nextDay!;
  if (exitMode === 'time_930') {
    return {
      exitPrice: nd.exit930,
      exitTimeIst: '09:30',
      exitReason: '9:30 AM Exit',
    };
  }

  const barsToWalk =
    exitMode === 'hybrid_930_tpsl'
      ? nd.bars.filter((b) => b[0] <= '09:15')
      : nd.bars;

  const activeBars = barsToWalk.length > 0 ? barsToWalk : nd.bars.slice(0, 1);

  for (let i = 0; i < activeBars.length; i++) {
    const [hm, bOpen, bHigh, bLow] = activeBars[i];
    // Gap fill check at bar open (especially important at 09:15 IST opening bell!)
    if (bOpen <= stopPrice) {
      return { exitPrice: bOpen, exitTimeIst: hm, exitReason: 'Stop-Loss Hit' };
    }
    if (bOpen >= targetPrice) {
      return { exitPrice: bOpen, exitTimeIst: hm, exitReason: 'Target Hit' };
    }
    // Conservative tie-breaker: check Stop-Loss BEFORE Target if both inside same 15m candle
    if (bLow <= stopPrice) {
      return { exitPrice: stopPrice, exitTimeIst: hm, exitReason: 'Stop-Loss Hit' };
    }
    if (bHigh >= targetPrice) {
      return { exitPrice: targetPrice, exitTimeIst: hm, exitReason: 'Target Hit' };
    }
  }

  if (exitMode === 'hybrid_930_tpsl') {
    return { exitPrice: nd.exit930, exitTimeIst: '09:30', exitReason: '9:30 AM Exit' };
  }
  return { exitPrice: nd.close, exitTimeIst: '15:30', exitReason: 'EOD Close (3:30 PM)' };
}

export function getRankedCandidatesForLatest(
  dataset: MarketDataset,
  cfg: StrategyConfig
): RankedCandidate[] {
  const regimeScale = cfg.useRegimeSizing ? dataset.regime.multiplier : 1.0;
  const effectivePerSlot = (cfg.capitalTotalInr * Math.min(1.0, regimeScale)) / Math.max(1, cfg.topNPerDay);
  const candidates: RankedCandidate[] = [];

  for (const stock of dataset.stocks) {
    const completed = stock.sessions.filter((s) => s.isComplete);
    if (completed.length === 0) continue;
    const session = completed[completed.length - 1];
    const compositeScore = computeCompositeScore(session, cfg.weights, cfg.enabled);
    const { targetPrice, stopPrice, targetPct, stopPct } = computeTargetStop(session.close, session, cfg);

    // Count how many enabled algorithms have conviction >= 65
    let convictionsPassed = 0;
    for (const meta of ALGO_META) {
      if (cfg.enabled[meta.key] && getAlgoScore(session, meta.key) >= 65) convictionsPassed++;
    }

    const eDays = stock.events.earningsDaysAway;
    const xDays = stock.events.exDividendDaysAway;
    const hasEventRisk =
      (eDays !== null && eDays >= 0 && eDays <= 3) || (xDays !== null && xDays >= 0 && xDays <= 3);

    const qty = Math.max(1, Math.floor(effectivePerSlot / session.close));
    const allocInr = qty * session.close;
    const estCharges = computeIndianDeliveryCharges(
      allocInr,
      allocInr,
      dataset.chargesModel,
      cfg.brokerageMode,
      cfg.slippageBpsRoundTrip
    );

    let signalTier: RankedCandidate['signalTier'] = 'Watch';
    if (compositeScore >= Math.max(66, cfg.minScore + 8) && convictionsPassed >= 3 && !hasEventRisk) {
      signalTier = 'Strong Buy';
    } else if (compositeScore >= cfg.minScore && !hasEventRisk) {
      signalTier = 'Buy';
    } else if (compositeScore < 46 || session.rvol < 0.35) {
      signalTier = 'Avoid';
    }

    candidates.push({
      stock,
      session,
      compositeScore,
      convictionsPassed,
      signalTier,
      targetPrice,
      stopPrice,
      targetPct,
      stopPct,
      riskReward: stopPct > 0 ? Math.round((targetPct / stopPct) * 100) / 100 : 1.5,
      suggestedQty: qty,
      suggestedAllocInr: Math.round(allocInr),
      maxRiskInr: Math.round(allocInr * (stopPct / 100) + estCharges.total),
      estChargesInr: Math.round(estCharges.total),
      estChargesPct: Math.round(estCharges.totalPct * 100) / 100,
      breakEvenPct: Math.round(estCharges.totalPct * 100) / 100,
      hasEventRisk,
    });
  }

  candidates.sort((a, b) => b.compositeScore - a.compositeScore);
  return candidates;
}

export function runBacktest(
  dataset: MarketDataset,
  cfg: StrategyConfig,
  overrideExitMode?: ExitMode,
  overrideWeights?: Record<AlgoKey, number>,
  overrideEnabled?: Record<AlgoKey, boolean>,
  overrideMinScore?: number
): BacktestSummary {
  const exitMode = overrideExitMode ?? cfg.exitMode;
  const weights = overrideWeights ?? cfg.weights;
  const enabled = overrideEnabled ?? cfg.enabled;
  const minScore = overrideMinScore ?? cfg.minScore;
  const windowDates = dataset.backtestDates.slice(-cfg.windowDays);

  // Build quick lookup: stock -> date -> session
  const stockSessionMap = new Map<string, Map<string, SessionRecord>>();
  for (const st of dataset.stocks) {
    const m = new Map<string, SessionRecord>();
    for (const s of st.sessions) m.set(s.date, s);
    stockSessionMap.set(st.symbol, m);
  }

  // Nifty 50 daily return map for benchmark equity curve comparison
  const niftyRetMap = new Map<string, number>();
  for (const pt of dataset.benchmarks.nifty50.series) {
    niftyRetMap.set(pt.date, pt.ret1);
  }

  let equity = cfg.capitalTotalInr;
  let peakEquity = equity;
  let maxDrawdownPct = 0;
  let niftyEquity = cfg.capitalTotalInr;
  let totalChargesInr = 0;

  const trades: BacktestTrade[] = [];
  const equityCurve: EquityPoint[] = [];
  const dailyReturns: number[] = [];
  const exitReasonCounts: Record<string, number> = {};

  for (const entryDate of windowDates) {
    // Score every stock with strictly Day-T data that also has a valid Day T+1 outcome
    const scoredDay: { stock: StockRecord; session: SessionRecord; score: number }[] = [];
    for (const st of dataset.stocks) {
      const s = stockSessionMap.get(st.symbol)?.get(entryDate);
      if (!s || !s.isComplete || !s.nextDay) continue;
      // Optional event-risk filter on current window note: strictly skip only if user disables earnings days
      const sc = computeCompositeScore(s, weights, enabled);
      if (sc >= minScore) {
        scoredDay.push({ stock: st, session: s, score: sc });
      }
    }

    scoredDay.sort((a, b) => b.score - a.score);
    const picks = scoredDay.slice(0, cfg.topNPerDay);

    // Causal regime multiplier based on Day T's A8 score (no future peek!)
    let dayRegimeMult = 1.0;
    if (cfg.useRegimeSizing && picks.length > 0) {
      const a8 = picks[0].session.scores.a8_regime;
      if (a8 >= 68) dayRegimeMult = 1.0;
      else if (a8 >= 50) dayRegimeMult = 0.85;
      else if (a8 >= 35) dayRegimeMult = 0.6;
      else dayRegimeMult = 0.35;
    }

    const deployCapital = equity * dayRegimeMult;
    const perSlotCapital = picks.length > 0 ? deployCapital / cfg.topNPerDay : 0;

    let dailyNetInr = 0;
    let nextDateForNifty: string | null = null;

    for (const pick of picks) {
      const { stock, session, score } = pick;
      const entryPrice = session.close;
      const { targetPrice, stopPrice } = computeTargetStop(entryPrice, session, cfg);
      const qty = Math.floor(perSlotCapital / entryPrice);
      if (qty <= 0) continue;

      const buyVal = qty * entryPrice;
      const { exitPrice, exitTimeIst, exitReason } = simulateExit(
        session,
        exitMode,
        targetPrice,
        stopPrice
      );
      const sellVal = qty * exitPrice;
      const grossInr = sellVal - buyVal;
      const grossPct = (grossInr / buyVal) * 100;

      const charges = computeIndianDeliveryCharges(
        buyVal,
        sellVal,
        dataset.chargesModel,
        cfg.brokerageMode,
        cfg.slippageBpsRoundTrip
      );
      const netInr = grossInr - charges.total;
      const netPct = (netInr / buyVal) * 100;

      dailyNetInr += netInr;
      totalChargesInr += charges.total;
      nextDateForNifty = session.nextDay!.date;
      exitReasonCounts[exitReason] = (exitReasonCounts[exitReason] ?? 0) + 1;

      trades.push({
        id: `${entryDate}-${stock.symbol}`,
        entryDate,
        exitDate: session.nextDay!.date,
        symbol: stock.symbol,
        bseCode: stock.bseCode,
        sector: stock.sector,
        score,
        entryPrice: Math.round(entryPrice * 100) / 100,
        exitPrice: Math.round(exitPrice * 100) / 100,
        exitTimeIst,
        exitReason,
        targetPrice,
        stopPrice,
        qty,
        positionInr: Math.round(buyVal),
        grossPct: Math.round(grossPct * 100) / 100,
        grossInr: Math.round(grossInr),
        chargesInr: Math.round(charges.total),
        chargesPct: Math.round(charges.totalPct * 100) / 100,
        netPct: Math.round(netPct * 100) / 100,
        netInr: Math.round(netInr),
        rvol: session.rvol,
        clv: session.clv,
        lateDriftPct: session.lateDriftPct,
        tags: session.tags,
        algoScores: session.scores,
      });
    }

    const dailyNetPct = equity > 0 ? (dailyNetInr / equity) * 100 : 0;
    equity += dailyNetInr;
    if (equity > peakEquity) peakEquity = equity;
    const ddPct = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    dailyReturns.push(dailyNetPct);

    // Advance Nifty 50 benchmark using Day T+1 return
    if (nextDateForNifty && niftyRetMap.has(nextDateForNifty)) {
      niftyEquity *= 1 + (niftyRetMap.get(nextDateForNifty) ?? 0) / 100;
    }

    equityCurve.push({
      date: entryDate,
      equity: Math.round(equity),
      dailyNetPct: Math.round(dailyNetPct * 100) / 100,
      dailyNetInr: Math.round(dailyNetInr),
      tradesCount: picks.length,
      drawdownPct: Math.round(ddPct * 100) / 100,
      niftyEquity: Math.round(niftyEquity),
    });
  }

  const totalTrades = trades.length;
  const wins = trades.filter((t) => t.netInr > 0).length;
  const losses = trades.filter((t) => t.netInr <= 0).length;
  const winRatePct = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
  const sumWinInr = trades.filter((t) => t.netInr > 0).reduce((s, t) => s + t.netInr, 0);
  const sumLossInr = Math.abs(trades.filter((t) => t.netInr < 0).reduce((s, t) => s + t.netInr, 0));
  const profitFactor = sumLossInr > 0 ? sumWinInr / sumLossInr : sumWinInr > 0 ? 9.99 : 0;
  const avgGrossPct = totalTrades > 0 ? trades.reduce((s, t) => s + t.grossPct, 0) / totalTrades : 0;
  const avgNetPct = totalTrades > 0 ? trades.reduce((s, t) => s + t.netPct, 0) / totalTrades : 0;
  const avgWinPct =
    wins > 0 ? trades.filter((t) => t.netInr > 0).reduce((s, t) => s + t.netPct, 0) / wins : 0;
  const avgLossPct =
    losses > 0 ? trades.filter((t) => t.netInr <= 0).reduce((s, t) => s + t.netPct, 0) / losses : 0;
  const expectancyPct =
    totalTrades > 0 ? (winRatePct / 100) * avgWinPct + (1 - winRatePct / 100) * avgLossPct : 0;
  const grossPnlInr = trades.reduce((s, t) => s + t.grossInr, 0);
  const netPnlInr = equity - cfg.capitalTotalInr;
  const netReturnPct = (netPnlInr / cfg.capitalTotalInr) * 100;
  const grossReturnPct = (grossPnlInr / cfg.capitalTotalInr) * 100;
  const niftyReturnPct = ((niftyEquity - cfg.capitalTotalInr) / cfg.capitalTotalInr) * 100;

  // Annualized daily Sharpe ratio (sqrt(252))
  const meanDaily =
    dailyReturns.length > 0 ? dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length : 0;
  const variance =
    dailyReturns.length > 1
      ? dailyReturns.reduce((a, b) => a + (b - meanDaily) ** 2, 0) / (dailyReturns.length - 1)
      : 0;
  const stdDaily = Math.sqrt(variance);
  const sharpeAnnualized = stdDaily > 0.0001 ? (meanDaily / stdDaily) * Math.sqrt(252) : 0;

  return {
    exitMode,
    trades: [...trades].reverse(),
    equityCurve,
    totalTrades,
    activeDays: equityCurve.filter((e) => e.tradesCount > 0).length,
    wins,
    losses,
    winRatePct: Math.round(winRatePct * 10) / 10,
    grossReturnPct: Math.round(grossReturnPct * 100) / 100,
    netReturnPct: Math.round(netReturnPct * 100) / 100,
    netPnlInr: Math.round(netPnlInr),
    totalChargesInr: Math.round(totalChargesInr),
    avgGrossPct: Math.round(avgGrossPct * 100) / 100,
    avgNetPct: Math.round(avgNetPct * 100) / 100,
    avgWinPct: Math.round(avgWinPct * 100) / 100,
    avgLossPct: Math.round(avgLossPct * 100) / 100,
    expectancyPct: Math.round(expectancyPct * 100) / 100,
    profitFactor: Math.round(Math.min(profitFactor, 9.99) * 100) / 100,
    maxDrawdownPct: Math.round(maxDrawdownPct * 100) / 100,
    sharpeAnnualized: Math.round(sharpeAnnualized * 100) / 100,
    niftyReturnPct: Math.round(niftyReturnPct * 100) / 100,
    alphaPct: Math.round((netReturnPct - niftyReturnPct) * 100) / 100,
    exitReasonCounts,
  };
}

export function runStandaloneLeaderboard(
  dataset: MarketDataset,
  cfg: StrategyConfig
): StandaloneAlgoStat[] {
  const stats: StandaloneAlgoStat[] = [];
  for (const meta of ALGO_META) {
    const soloWeights: Record<AlgoKey, number> = {
      a1_closeFlow: 0,
      a2_volume: 0,
      a3_momentumRS: 0,
      a4_volatility: 0,
      a5_meanRev: 0,
      a6_fundamental: 0,
      a7_newsEvent: 0,
      a8_regime: 0,
      a9_flushReversal: 0,
    };
    const soloEnabled: Record<AlgoKey, boolean> = {
      a1_closeFlow: false,
      a2_volume: false,
      a3_momentumRS: false,
      a4_volatility: false,
      a5_meanRev: false,
      a6_fundamental: false,
      a7_newsEvent: false,
      a8_regime: false,
      a9_flushReversal: false,
    };
    soloWeights[meta.key] = 100;
    soloEnabled[meta.key] = true;
    const summary = runBacktest(dataset, cfg, cfg.exitMode, soloWeights, soloEnabled, 0);
    stats.push({
      key: meta.key,
      shortLabel: meta.shortLabel,
      name: meta.name,
      winRatePct: summary.winRatePct,
      netReturnPct: summary.netReturnPct,
      avgNetPct: summary.avgNetPct,
      profitFactor: summary.profitFactor,
      sharpe: summary.sharpeAnnualized,
      totalTrades: summary.totalTrades,
    });
  }
  return stats.sort((a, b) => b.netReturnPct - a.netReturnPct);
}

export function getTradesForStock(
  trades: BacktestTrade[],
  symbol: string
): BacktestTrade[] {
  return trades.filter((t) => t.symbol === symbol);
}

export function exportTradesCsv(trades: BacktestTrade[], filename: string): void {
  const headers = [
    'Entry Date',
    'Exit Date',
    'Symbol',
    'BSE Code',
    'Sector',
    'Score',
    'Entry INR',
    'Exit INR',
    'Exit Time IST',
    'Exit Reason',
    'Target INR',
    'SL INR',
    'Qty',
    'Position INR',
    'Gross %',
    'Charges INR',
    'Net %',
    'Net INR',
    'RVOL',
    'CLV',
  ];
  const rows = trades.map((t) => [
    t.entryDate,
    t.exitDate,
    t.symbol,
    t.bseCode,
    `"${t.sector}"`,
    t.score,
    t.entryPrice,
    t.exitPrice,
    t.exitTimeIst,
    `"${t.exitReason}"`,
    t.targetPrice,
    t.stopPrice,
    t.qty,
    t.positionInr,
    t.grossPct,
    t.chargesInr,
    t.netPct,
    t.netInr,
    t.rvol,
    t.clv,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
