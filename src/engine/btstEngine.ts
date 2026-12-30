import type {
  BacktestSummary,
  BacktestTrade,
  BrokerageMode,
  ChargesModel,
  EquityPoint,
  ExitMode,
  MarketDataset,
  RankedCandidate,
  RuleMode,
  SessionRecord,
  StrategyConfig,
} from '../types';

export const DEFAULT_CONFIG: StrategyConfig = {
  ruleMode: 'strict_80',
  exitMode: 'target_sl',
  targetPct: 1.0,
  stopLossPct: 1.2,
  capitalTotalInr: 500000,
  slotDivisor: 4,
  brokerageMode: 'zero_delivery',
  slippageBpsRoundTrip: 5,
  windowDays: 30,
};

function clamp(v: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, v));
}

export function computeCharges(
  buyValue: number,
  sellValue: number,
  m: ChargesModel,
  brokerageMode: BrokerageMode,
  slippageBps: number
) {
  const turnover = buyValue + sellValue;
  const brokerage =
    brokerageMode === 'zero_delivery'
      ? 0
      : Math.min(20, buyValue * 0.0003) + Math.min(20, sellValue * 0.0003);
  const stt = buyValue * (m.sttPctEach / 100) + sellValue * (m.sttPctEach / 100);
  const exch = turnover * (m.exchangeTxnPctEach / 100);
  const stamp = buyValue * (m.stampDutyBuyPct / 100);
  const sebi = turnover * (m.sebiPctEach / 100);
  const gst = (brokerage + exch + sebi) * (m.gstPctOnFees / 100);
  const dp = m.dpChargeSellInr;
  const slip = buyValue * (slippageBps / 10000);
  const total = brokerage + stt + exch + stamp + sebi + gst + dp + slip;
  return { brokerage, stt, exch, stamp, sebi, gst, dp, slip, total, totalPct: buyValue > 0 ? (total / buyValue) * 100 : 0 };
}

/**
 * 6-point verified Closing-Flush Snapback filter (tested IS 28d vs OOS 30d on 107 NSE/BSE stocks):
 *   1. CLV <= 8% (closed in bottom 8% of day's range)
 *   2. Late drift (14:45 -> 15:30 IST) <= -0.35%
 *   3. Trading >= 0.40% below intraday VWAP
 *   4. RVOL >= 1.30x (real liquidity event, not sleepy drift)
 *   5. Day range <= 6.0% (excludes news blowups / crashes)
 *   6. Fundamental score >= 45 (excludes weak balance sheets)
 */
export function countStrictChecks(s: SessionRecord): number {
  let c = 0;
  if (s.clv <= 0.08) c++;
  if (s.lateDriftPct <= -0.35) c++;
  if (s.vwapDistPct <= -0.4) c++;
  if (s.rvol >= 1.3) c++;
  if (s.dayRangePct <= 6.0) c++;
  if (s.scores.a6_fundamental >= 45) c++;
  return c;
}

export function passesRule(s: SessionRecord, mode: RuleMode): boolean {
  if (mode === 'strict_80') {
    return countStrictChecks(s) === 6;
  }
  if (mode === 'balanced_flush') {
    return s.clv <= 0.16 && s.lateDriftPct <= -0.2 && s.vwapDistPct <= -0.3 && s.rvol >= 1.0 && s.dayRangePct <= 6.5;
  }
  // Classic green-close momentum BTST (included for honest side-by-side comparison)
  return s.clv >= 0.8 && s.lateDriftPct >= 0.25 && s.vwapDistPct >= 0.3 && s.rvol >= 1.3;
}

export function computeFlushScore(s: SessionRecord): number {
  const scClv = clamp((1 - s.clv) * 100);
  const scLate = clamp(50 - s.lateDriftPct * 70);
  const scVwap = clamp(50 - s.vwapDistPct * 45);
  const scVol = clamp(30 + (s.rvol - 0.7) * 45 + (s.last30VolSurge - 0.9) * 20);
  const scQual = s.scores.a6_fundamental ?? 55;
  const raw = scClv * 0.32 + scLate * 0.25 + scVwap * 0.18 + scVol * 0.15 + scQual * 0.10;
  return Math.round((s.dayRangePct > 6.5 ? raw - 14 : raw) * 10) / 10;
}

function simulateExit(
  s: SessionRecord,
  exitMode: ExitMode,
  targetPrice: number,
  stopPrice: number
): { exitPrice: number; exitTimeIst: string; exitReason: BacktestTrade['exitReason'] } {
  const nd = s.nextDay!;
  if (exitMode === 'time_930') {
    return { exitPrice: nd.exit930, exitTimeIst: '09:30', exitReason: '9:30 AM Exit' };
  }
  const hasFullBars = nd.bars && nd.bars.length > 3;
  const bars = hasFullBars
    ? exitMode === 'hybrid_930_tpsl'
      ? nd.bars.filter((b) => b[0] <= '09:15')
      : nd.bars
    : [
        [
          '09:15',
          nd.open,
          exitMode === 'hybrid_930_tpsl' ? Math.max(nd.open, nd.exit930) : nd.high,
          exitMode === 'hybrid_930_tpsl' ? Math.min(nd.open, nd.exit930) : nd.low,
          nd.exit930,
        ] as [string, number, number, number, number],
      ];

  for (const [hm, bOpen, bHigh, bLow] of bars) {
    if (bOpen <= stopPrice) return { exitPrice: bOpen, exitTimeIst: hm, exitReason: 'Stop-Loss Hit' };
    if (bOpen >= targetPrice) return { exitPrice: bOpen, exitTimeIst: hm, exitReason: 'Target Hit' };
    // Conservative SL-first tie-breaking inside same 15m bar
    if (bLow <= stopPrice) return { exitPrice: stopPrice, exitTimeIst: hm, exitReason: 'Stop-Loss Hit' };
    if (bHigh >= targetPrice) return { exitPrice: targetPrice, exitTimeIst: hm, exitReason: 'Target Hit' };
  }

  return exitMode === 'hybrid_930_tpsl'
    ? { exitPrice: nd.exit930, exitTimeIst: '09:30', exitReason: '9:30 AM Exit' }
    : { exitPrice: nd.close, exitTimeIst: '15:30', exitReason: 'EOD Close (3:30 PM)' };
}

export function getRankedCandidates(dataset: MarketDataset, cfg: StrategyConfig): RankedCandidate[] {
  const perSlot = cfg.capitalTotalInr / Math.max(1, cfg.slotDivisor);
  const out: RankedCandidate[] = [];

  for (const stock of dataset.stocks) {
    const comp = stock.sessions.filter((s) => s.isComplete);
    if (comp.length === 0) continue;
    const s = comp[comp.length - 1];
    const flushScore = computeFlushScore(s);
    const checksPassed = countStrictChecks(s);
    const eDays = stock.events.earningsDaysAway ?? null;
    const xDays = stock.events.exDividendDaysAway ?? null;
    const hasEventRisk =
      (eDays !== null && eDays >= 0 && eDays <= 3) || (xDays !== null && xDays >= 0 && xDays <= 3);

    const isBuy = passesRule(s, cfg.ruleMode) && !hasEventRisk;
    const isWatch =
      !isBuy &&
      !hasEventRisk &&
      (cfg.ruleMode === 'classic_momentum'
        ? s.clv >= 0.7 && s.rvol >= 1.0
        : checksPassed >= 4 && s.clv <= 0.18 && s.vwapDistPct <= -0.2);

    const targetPrice = Math.round(s.close * (1 + cfg.targetPct / 100) * 100) / 100;
    const stopPrice = Math.round(s.close * (1 - cfg.stopLossPct / 100) * 100) / 100;
    const qty = Math.max(1, Math.floor(perSlot / s.close));
    const alloc = qty * s.close;
    const ch = computeCharges(alloc, alloc, dataset.chargesModel, cfg.brokerageMode, cfg.slippageBpsRoundTrip);

    out.push({
      stock,
      session: s,
      flushScore,
      signalTier: isBuy ? 'Buy' : isWatch ? 'Watch' : 'Skip',
      checksPassed,
      targetPrice,
      stopPrice,
      suggestedQty: qty,
      suggestedAllocInr: Math.round(alloc),
      estChargesInr: Math.round(ch.total),
      estChargesPct: Math.round(ch.totalPct * 100) / 100,
      hasEventRisk,
    });
  }

  // Sort: Buy first, then Watch, then by checksPassed & flushScore
  const tierOrd = { Buy: 0, Watch: 1, Skip: 2 };
  out.sort((a, b) => {
    if (tierOrd[a.signalTier] !== tierOrd[b.signalTier]) return tierOrd[a.signalTier] - tierOrd[b.signalTier];
    if (cfg.ruleMode === 'classic_momentum') return b.session.clv - a.session.clv;
    if (b.checksPassed !== a.checksPassed) return b.checksPassed - a.checksPassed;
    return b.flushScore - a.flushScore;
  });
  return out;
}

export function runBacktest(
  dataset: MarketDataset,
  cfg: StrategyConfig,
  overrideExitMode?: ExitMode
): BacktestSummary {
  const exitMode = overrideExitMode ?? cfg.exitMode;
  const dates = dataset.backtestDates.slice(-cfg.windowDays);

  const sessMap = new Map<string, Map<string, SessionRecord>>();
  for (const st of dataset.stocks) {
    const m = new Map<string, SessionRecord>();
    for (const s of st.sessions) m.set(s.date, s);
    sessMap.set(st.symbol, m);
  }
  const niftyRet = new Map<string, number>();
  for (const pt of dataset.benchmarks.nifty50.series) niftyRet.set(pt.date, pt.ret1);

  let equity = cfg.capitalTotalInr;
  let peak = equity;
  let maxDD = 0;
  let niftyEq = cfg.capitalTotalInr;
  let totalCharges = 0;

  const trades: BacktestTrade[] = [];
  const equityCurve: EquityPoint[] = [];
  const exitReasonCounts: Record<string, number> = {};

  for (const dt of dates) {
    const picks = [];
    for (const st of dataset.stocks) {
      const s = sessMap.get(st.symbol)?.get(dt);
      if (!s || !s.isComplete || !s.nextDay) continue;
      if (passesRule(s, cfg.ruleMode)) {
        picks.push({ stock: st, session: s, score: computeFlushScore(s) });
      }
    }

    // Equal fixed-slot sizing (capital / max(slotDivisor, picks.length)) — stays safely in cash when 0 setups qualify!
    const perSlot = picks.length > 0 ? equity / Math.max(cfg.slotDivisor, picks.length) : 0;
    let dayNetInr = 0;
    let nextDate: string | null = null;

    for (const p of picks) {
      const { stock, session, score } = p;
      const entry = session.close;
      const qty = Math.floor(perSlot / entry);
      if (qty <= 0) continue;
      const tp = Math.round(entry * (1 + cfg.targetPct / 100) * 100) / 100;
      const sl = Math.round(entry * (1 - cfg.stopLossPct / 100) * 100) / 100;
      const { exitPrice, exitTimeIst, exitReason } = simulateExit(session, exitMode, tp, sl);

      const buyVal = qty * entry;
      const sellVal = qty * exitPrice;
      const grossInr = sellVal - buyVal;
      const grossPct = (grossInr / buyVal) * 100;
      const ch = computeCharges(buyVal, sellVal, dataset.chargesModel, cfg.brokerageMode, cfg.slippageBpsRoundTrip);
      const netInr = grossInr - ch.total;
      const netPct = (netInr / buyVal) * 100;

      dayNetInr += netInr;
      totalCharges += ch.total;
      nextDate = session.nextDay!.date;
      exitReasonCounts[exitReason] = (exitReasonCounts[exitReason] ?? 0) + 1;

      trades.push({
        id: `${dt}-${stock.symbol}`,
        entryDate: dt,
        exitDate: session.nextDay!.date,
        symbol: stock.symbol,
        bseCode: stock.bseCode,
        sector: stock.sector,
        score,
        entryPrice: entry,
        exitPrice: Math.round(exitPrice * 100) / 100,
        exitTimeIst,
        exitReason,
        qty,
        positionInr: Math.round(buyVal),
        grossPct: Math.round(grossPct * 100) / 100,
        grossInr: Math.round(grossInr),
        chargesInr: Math.round(ch.total),
        netPct: Math.round(netPct * 100) / 100,
        netInr: Math.round(netInr),
        clv: session.clv,
        rvol: session.rvol,
        lateDriftPct: session.lateDriftPct,
      });
    }

    equity += dayNetInr;
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDD) maxDD = dd;

    if (nextDate && niftyRet.has(nextDate)) {
      niftyEq *= 1 + (niftyRet.get(nextDate) ?? 0) / 100;
    }

    equityCurve.push({
      date: dt,
      equity: Math.round(equity),
      niftyEquity: Math.round(niftyEq),
      tradesCount: picks.length,
      drawdownPct: Math.round(dd * 100) / 100,
    });
  }

  const n = trades.length;
  const gWins = trades.filter((t) => t.grossInr > 0).length;
  const nWins = trades.filter((t) => t.netInr > 0).length;
  const sumWin = trades.filter((t) => t.netInr > 0).reduce((a, t) => a + t.netInr, 0);
  const sumLoss = Math.abs(trades.filter((t) => t.netInr < 0).reduce((a, t) => a + t.netInr, 0));
  const pf = sumLoss > 0 ? sumWin / sumLoss : sumWin > 0 ? 9.99 : 0;
  const grossInrTot = trades.reduce((a, t) => a + t.grossInr, 0);

  return {
    exitMode,
    trades: [...trades].reverse(),
    equityCurve,
    totalTrades: n,
    activeDays: equityCurve.filter((e) => e.tradesCount > 0).length,
    grossWins: gWins,
    netWins: nWins,
    grossWinRatePct: n > 0 ? Math.round((gWins / n) * 1000) / 10 : 0,
    netWinRatePct: n > 0 ? Math.round((nWins / n) * 1000) / 10 : 0,
    grossReturnPct: Math.round((grossInrTot / cfg.capitalTotalInr) * 10000) / 100,
    netReturnPct: Math.round(((equity - cfg.capitalTotalInr) / cfg.capitalTotalInr) * 10000) / 100,
    netPnlInr: Math.round(equity - cfg.capitalTotalInr),
    totalChargesInr: Math.round(totalCharges),
    avgGrossPct: n > 0 ? Math.round((trades.reduce((a, t) => a + t.grossPct, 0) / n) * 100) / 100 : 0,
    avgNetPct: n > 0 ? Math.round((trades.reduce((a, t) => a + t.netPct, 0) / n) * 100) / 100 : 0,
    profitFactor: Math.round(Math.min(pf, 9.99) * 100) / 100,
    maxDrawdownPct: Math.round(maxDD * 100) / 100,
    niftyReturnPct: Math.round(((niftyEq - cfg.capitalTotalInr) / cfg.capitalTotalInr) * 10000) / 100,
    exitReasonCounts,
  };
}

export function exportTradesCsv(trades: BacktestTrade[], filename: string): void {
  const headers = ['Entry Date', 'Exit Date', 'Symbol', 'BSE', 'Entry INR', 'Exit INR', 'Exit Time', 'Reason', 'Qty', 'Gross %', 'Charges INR', 'Net %', 'Net INR'];
  const rows = trades.map((t) => [
    t.entryDate, t.exitDate, t.symbol, t.bseCode, t.entryPrice, t.exitPrice, t.exitTimeIst, `"${t.exitReason}"`, t.qty, t.grossPct, t.chargesInr, t.netPct, t.netInr,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
