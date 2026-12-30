export type AlgoKey =
  | 'a1_closeFlow'
  | 'a2_volume'
  | 'a3_momentumRS'
  | 'a4_volatility'
  | 'a5_meanRev'
  | 'a6_fundamental'
  | 'a7_newsEvent'
  | 'a8_regime'
  | 'a9_flushReversal';

export type AlgoScores = Record<AlgoKey, number>;

export interface NextDayData {
  date: string;
  open: number;
  exit930: number;
  high: number;
  low: number;
  close: number;
  /** Compact 15m OHLC bars: [hh:mm IST, open, high, low, close] */
  bars: [string, number, number, number, number][];
}

export interface SessionRecord {
  date: string;
  isComplete: boolean;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnoverCr: number;
  turnoverAvgCr: number;
  ret1: number;
  ret5: number;
  ret20: number;
  vwap: number;
  vwapDistPct: number;
  clv: number;
  rvol: number;
  last30Share: number;
  last30VolSurge: number;
  lateDriftPct: number;
  upDnVolRatio: number;
  accum5Ratio: number;
  closingBarVolRatio: number;
  blockSpike: number;
  rsVsNifty: number;
  rsVsSensex: number;
  gapDrift15d: number;
  gapPosRate: number;
  rsi2: number;
  rsi14: number;
  atr14: number;
  atrPct: number;
  bbPctRank: number;
  ema9: number;
  ema21: number;
  sma50: number;
  isNR4: boolean;
  isNR7: boolean;
  brk10d: boolean;
  brk20d: boolean;
  scores: AlgoScores;
  tags: string[];
  nextDay: NextDayData | null;
  miniBars: [string, number, number][] | null;
}

export interface QuarterPoint {
  quarter: string;
  revenueCr: number | null;
  profitCr: number | null;
}

export interface Fundamentals {
  marketCapCr: number | null;
  pe: number | null;
  forwardPe: number | null;
  pb: number | null;
  roePct: number | null;
  debtToEquity: number | null;
  revenueGrowthPct: number | null;
  earningsGrowthPct: number | null;
  profitMarginPct: number | null;
  operatingMarginPct: number | null;
  dividendYieldPct: number | null;
  quarters: QuarterPoint[];
  score: number;
}

export interface StockEvents {
  earningsDate: string | null;
  earningsDaysAway: number | null;
  exDividendDate: string | null;
  exDividendDaysAway: number | null;
  revenueEstCr: number | null;
  epsEst: number | null;
  riskFlag: string | null;
}

export interface NewsItem {
  title: string;
  source: string;
  url: string;
  publishedAt: string | null;
  ageHours: number;
  sentiment: number;
  tags: string[];
  origin: string;
}

export interface StockNews {
  score: number;
  avgSentiment: number;
  items: NewsItem[];
}

export interface StockRecord {
  symbol: string;
  nseTicker: string;
  bseCode: string;
  bseTicker: string;
  bseLast: number | null;
  name: string;
  sector: string;
  exchangeSource: string;
  fundamentals: Fundamentals;
  events: StockEvents;
  news: StockNews;
  latestCompleteDate: string;
  latestActiveDate: string;
  isLatestSessionIncomplete: boolean;
  sessions: SessionRecord[];
}

export interface BenchmarkSummary {
  symbol: string;
  lastDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  ema20: number;
  ema50: number;
  ret1: number;
  ret5: number;
  ret20: number;
  clv: number;
  aboveEma20: boolean;
  series: { date: string; close: number; ret1: number }[];
}

export interface ChargesModel {
  label: string;
  brokeragePctEach: number;
  sttPctEach: number;
  exchangeTxnPctEach: number;
  stampDutyBuyPct: number;
  sebiPctEach: number;
  gstPctOnFees: number;
  dpChargeSellInr: number;
  defaultSlippagePctRoundTrip: number;
}

export interface MarketDataset {
  generatedAtIst: string;
  generatedAtUtc: string;
  universeCount: number;
  latestCompleteDate: string;
  backtestDates: string[];
  allCompleteDates: string[];
  benchmarks: {
    nifty50: BenchmarkSummary;
    sensex: BenchmarkSummary;
    indiaVix: BenchmarkSummary;
  };
  regime: {
    label: string;
    multiplier: number;
    note: string;
    vix: number;
    niftyAboveEma20: boolean;
  };
  chargesModel: ChargesModel;
  stocks: StockRecord[];
}

export type ExitMode = 'time_930' | 'target_sl' | 'hybrid_930_tpsl';
export type BrokerageMode = 'zero_delivery' | 'flat_20';
export type TargetMode = 'fixed_pct' | 'atr_scaled';

export interface StrategyConfig {
  presetId: string;
  weights: Record<AlgoKey, number>;
  enabled: Record<AlgoKey, boolean>;
  exitMode: ExitMode;
  targetMode: TargetMode;
  targetPct: number;
  stopLossPct: number;
  atrTargetMult: number;
  atrStopMult: number;
  topNPerDay: number;
  minScore: number;
  maxEarningsRiskDays: number | null;
  useRegimeSizing: boolean;
  capitalTotalInr: number;
  brokerageMode: BrokerageMode;
  slippageBpsRoundTrip: number;
  windowDays: number;
}

export interface TradeChargeBreakdown {
  brokerage: number;
  stt: number;
  exchangeTxn: number;
  stampDuty: number;
  sebiFees: number;
  gst: number;
  dpCharge: number;
  slippage: number;
  total: number;
  totalPct: number;
}

export interface BacktestTrade {
  id: string;
  entryDate: string;
  exitDate: string;
  symbol: string;
  bseCode: string;
  sector: string;
  score: number;
  entryPrice: number;
  exitPrice: number;
  exitTimeIst: string;
  exitReason: '9:30 AM Exit' | 'Target Hit' | 'Stop-Loss Hit' | 'EOD Close (3:30 PM)';
  targetPrice: number;
  stopPrice: number;
  qty: number;
  positionInr: number;
  grossPct: number;
  grossInr: number;
  chargesInr: number;
  chargesPct: number;
  netPct: number;
  netInr: number;
  rvol: number;
  clv: number;
  lateDriftPct: number;
  tags: string[];
  algoScores: AlgoScores;
}

export interface EquityPoint {
  date: string;
  equity: number;
  dailyNetPct: number;
  dailyNetInr: number;
  tradesCount: number;
  drawdownPct: number;
  niftyEquity: number;
}

export interface BacktestSummary {
  exitMode: ExitMode;
  trades: BacktestTrade[];
  equityCurve: EquityPoint[];
  totalTrades: number;
  activeDays: number;
  wins: number;
  losses: number;
  winRatePct: number;
  grossReturnPct: number;
  netReturnPct: number;
  netPnlInr: number;
  totalChargesInr: number;
  avgGrossPct: number;
  avgNetPct: number;
  avgWinPct: number;
  avgLossPct: number;
  expectancyPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  sharpeAnnualized: number;
  niftyReturnPct: number;
  alphaPct: number;
  exitReasonCounts: Record<string, number>;
}

export interface AlgoMeta {
  key: AlgoKey;
  shortLabel: string;
  name: string;
  category: string;
  description: string;
  institutionalEdge: string;
}

export interface RankedCandidate {
  stock: StockRecord;
  session: SessionRecord;
  compositeScore: number;
  convictionsPassed: number;
  signalTier: 'Strong Buy' | 'Buy' | 'Watch' | 'Avoid';
  targetPrice: number;
  stopPrice: number;
  targetPct: number;
  stopPct: number;
  riskReward: number;
  suggestedQty: number;
  suggestedAllocInr: number;
  maxRiskInr: number;
  estChargesInr: number;
  estChargesPct: number;
  breakEvenPct: number;
  hasEventRisk: boolean;
}

export interface StandaloneAlgoStat {
  key: AlgoKey;
  shortLabel: string;
  name: string;
  winRatePct: number;
  netReturnPct: number;
  avgNetPct: number;
  profitFactor: number;
  sharpe: number;
  totalTrades: number;
}
