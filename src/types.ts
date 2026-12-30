export type ExitMode = 'target_sl' | 'time_930' | 'hybrid_930_tpsl';
export type BrokerageMode = 'zero_delivery' | 'flat_20';
export type RuleMode = 'strict_80' | 'balanced_flush' | 'classic_momentum';

export interface AlgoScores {
  a1_closeFlow: number;
  a2_volume: number;
  a3_momentumRS: number;
  a4_volatility: number;
  a5_meanRev: number;
  a6_fundamental: number;
  a7_newsEvent: number;
  a8_regime: number;
}

export interface NextDayData {
  date: string;
  open: number;
  exit930: number;
  high: number;
  low: number;
  close: number;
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
  ret1: number;
  ret5: number;
  vwap: number;
  vwapDistPct: number;
  clv: number;
  dayRangePct: number;
  rvol: number;
  last30Share: number;
  last30VolSurge: number;
  lateDriftPct: number;
  upDnVolRatio: number;
  rsVsNifty: number;
  rsi2: number;
  atr14: number;
  atrPct: number;
  scores: AlgoScores;
  tags: string[];
  nextDay: NextDayData | null;
  miniBars?: [string, number, number][] | null;
}

export interface QuarterPoint {
  quarter: string;
  revenueCr: number | null;
  profitCr: number | null;
}

export interface Fundamentals {
  marketCapCr?: number | null;
  pe?: number | null;
  forwardPe?: number | null;
  pb?: number | null;
  roePct?: number | null;
  debtToEquity?: number | null;
  revenueGrowthPct?: number | null;
  earningsGrowthPct?: number | null;
  profitMarginPct?: number | null;
  operatingMarginPct?: number | null;
  dividendYieldPct?: number | null;
  quarters: QuarterPoint[];
  score: number;
}

export interface StockEvents {
  earningsDate?: string | null;
  earningsDaysAway?: number | null;
  exDividendDate?: string | null;
  exDividendDaysAway?: number | null;
  revenueEstCr?: number | null;
  epsEst?: number | null;
  riskFlag?: string | null;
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

export interface StockRecord {
  symbol: string;
  nseTicker: string;
  bseCode: string;
  bseTicker: string;
  bseLast?: number | null;
  name: string;
  sector: string;
  exchangeSource: string;
  fundamentals: Fundamentals;
  events: StockEvents;
  news: {
    score: number;
    avgSentiment: number;
    items: NewsItem[];
  };
  latestCompleteDate: string;
  latestActiveDate: string;
  isLatestSessionIncomplete: boolean;
  sessions: SessionRecord[];
}

export interface BenchmarkSummary {
  symbol: string;
  lastDate: string;
  close: number;
  ret1: number;
  ret5: number;
  ret20: number;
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

export interface StrategyConfig {
  ruleMode: RuleMode;
  exitMode: ExitMode;
  targetPct: number;
  stopLossPct: number;
  capitalTotalInr: number;
  slotDivisor: number;
  brokerageMode: BrokerageMode;
  slippageBpsRoundTrip: number;
  windowDays: number;
}

export interface RankedCandidate {
  stock: StockRecord;
  session: SessionRecord;
  flushScore: number;
  signalTier: 'Buy' | 'Watch' | 'Skip';
  checksPassed: number;
  targetPrice: number;
  stopPrice: number;
  suggestedQty: number;
  suggestedAllocInr: number;
  estChargesInr: number;
  estChargesPct: number;
  hasEventRisk: boolean;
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
  qty: number;
  positionInr: number;
  grossPct: number;
  grossInr: number;
  chargesInr: number;
  netPct: number;
  netInr: number;
  clv: number;
  rvol: number;
  lateDriftPct: number;
}

export interface EquityPoint {
  date: string;
  equity: number;
  niftyEquity: number;
  tradesCount: number;
  drawdownPct: number;
}

export interface BacktestSummary {
  exitMode: ExitMode;
  trades: BacktestTrade[];
  equityCurve: EquityPoint[];
  totalTrades: number;
  activeDays: number;
  grossWins: number;
  netWins: number;
  grossWinRatePct: number;
  netWinRatePct: number;
  grossReturnPct: number;
  netReturnPct: number;
  netPnlInr: number;
  totalChargesInr: number;
  avgGrossPct: number;
  avgNetPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  niftyReturnPct: number;
  exitReasonCounts: Record<string, number>;
}
