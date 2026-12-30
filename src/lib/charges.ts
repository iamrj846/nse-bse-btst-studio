export type BrokerPreset = 'groww' | 'zerodha' | 'custom';
export type ExchangeChoice = 'NSE' | 'BSE';
export type DematGender = 'male' | 'female';
export type BseRateSchedule = '2026' | '2027';

export interface ChargeInputs {
  amountPerStock: number;
  numStocks: number;
  broker: BrokerPreset;
  exchange: ExchangeChoice;
  bseSchedule: BseRateSchedule;
  gender: DematGender;
  customBrokPct: number;
  customBrokCap: number;
  customBrokMin: number;
  customDpPreGst: number;
}

export interface ChargeBreakdown {
  totalInvestment: number;
  turnover: number;
  brokerageBuy: number;
  brokerageSell: number;
  brokerageTotal: number;
  sttBuy: number;
  sttSell: number;
  sttTotal: number;
  stampDuty: number;
  exchangeTxn: number;
  exchangeRatePct: number;
  sebiFee: number;
  ipftFee: number;
  dpPreGst: number;
  dpGst: number;
  dpTotalInclGst: number;
  tradeGst: number;
  gstTotal: number;
  buyLegTotal: number;
  sellLegTotal: number;
  totalCharges: number;
  chargePct: number;
  breakevenPct: number;
  perStockCharges: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function legBrokerage(val: number, inputs: ChargeInputs): number {
  if (val <= 0) return 0;
  if (inputs.broker === 'zerodha') return 0;
  const sebiCap = val * 0.025;
  if (inputs.broker === 'groww') {
    const pctFee = Math.min(val * 0.001, 20);
    return round2(Math.min(Math.max(pctFee, 5), sebiCap));
  }
  const pctFee = val * (Math.max(0, inputs.customBrokPct) / 100);
  const capped = inputs.customBrokCap > 0 ? Math.min(pctFee, inputs.customBrokCap) : pctFee;
  return round2(Math.min(Math.max(capped, Math.max(0, inputs.customBrokMin)), sebiCap));
}

/**
 * Exact end-to-end Indian Equity Delivery / BTST round-trip charge calculator
 * (excluding profit or loss: assumes Buy Value == Sell Value == amountPerStock).
 * Verified against Groww's 2026 official pricing (₹1L buy / ₹1.01L sell = ₹294.32 exact).
 */
export function calculateBtstCharges(inputs: ChargeInputs): ChargeBreakdown {
  const perStock = Math.max(0, Number.isFinite(inputs.amountPerStock) ? inputs.amountPerStock : 0);
  const n = Math.max(1, Math.floor(Number.isFinite(inputs.numStocks) ? inputs.numStocks : 1));

  if (perStock === 0) {
    return {
      totalInvestment: 0, turnover: 0,
      brokerageBuy: 0, brokerageSell: 0, brokerageTotal: 0,
      sttBuy: 0, sttSell: 0, sttTotal: 0,
      stampDuty: 0, exchangeTxn: 0, exchangeRatePct: inputs.exchange === 'NSE' ? 0.00297 : inputs.bseSchedule === '2027' ? 0.003 : 0.00375,
      sebiFee: 0, ipftFee: 0, dpPreGst: 0, dpGst: 0, dpTotalInclGst: 0,
      tradeGst: 0, gstTotal: 0, buyLegTotal: 0, sellLegTotal: 0,
      totalCharges: 0, chargePct: 0, breakevenPct: 0, perStockCharges: 0,
    };
  }

  const buyVal = perStock;
  const sellVal = perStock;
  const turnPer = buyVal + sellVal;

  const brokB = legBrokerage(buyVal, inputs);
  const brokS = legBrokerage(sellVal, inputs);

  // STT: 0.1% on buy + 0.1% on sell (contract note rounds to nearest rupee)
  const sttB = Math.round(buyVal * 0.001);
  const sttS = Math.round(sellVal * 0.001);

  // Stamp Duty: 0.015% on buy only (contract note rounds to nearest rupee)
  const stampB = Math.round(buyVal * 0.00015);

  // Exchange Transaction Charges (both legs)
  const exchRate = inputs.exchange === 'NSE'
    ? 0.0000297 // 0.00297%
    : inputs.bseSchedule === '2027'
      ? 0.00003 // 0.00300% (effective Jan 1, 2027)
      : 0.0000375; // 0.00375% (Groups A, B, E, F, etc.)
  const exchB = round2(buyVal * exchRate);
  const exchS = round2(sellVal * exchRate);

  // SEBI Turnover Fee: 0.0001% (₹10 / crore) on both legs
  const sebiB = buyVal * 0.000001;
  const sebiS = sellVal * 0.000001;

  // NSE Investor Protection Fund Trust (IPFT): 0.0001% on NSE only
  const ipftRate = inputs.exchange === 'NSE' ? 0.000001 : 0;
  const ipftB = buyVal * ipftRate;
  const ipftS = sellVal * ipftRate;

  // DP Charge (sell-side only, per stock/ISIN per day when sell value >= ₹100)
  let dpPrePer = 0;
  if (sellVal >= 100) {
    const cdslFee = inputs.gender === 'female' ? 3.25 : 3.5;
    if (inputs.broker === 'groww') dpPrePer = 16.5 + cdslFee; // ₹20.00 male / ₹19.75 female
    else if (inputs.broker === 'zerodha') dpPrePer = 9.5 + cdslFee; // ₹13.00 male / ₹12.75 female
    else dpPrePer = Math.max(0, inputs.customDpPreGst);
  }

  // Scale across N distinct stocks sold in a day
  const brokerageBuy = round2(brokB * n);
  const brokerageSell = round2(brokS * n);
  const brokerageTotal = round2(brokerageBuy + brokerageSell);
  const sttBuy = sttB * n;
  const sttSell = sttS * n;
  const sttTotal = sttBuy + sttSell;
  const stampDuty = stampB * n;
  const exchangeTxn = round2((exchB + exchS) * n);
  const sebiFee = round2((sebiB + sebiS) * n);
  const ipftFee = round2((ipftB + ipftS) * n);
  const dpPreGst = round2(dpPrePer * n);
  const dpGst = round2(dpPreGst * 0.18);
  const dpTotalInclGst = round2(dpPreGst + dpGst);

  const buyTaxable = (brokB + exchB + sebiB + ipftB) * n;
  const sellTaxable = (brokS + exchS + sebiS + ipftS) * n;
  const tradeGst = round2((buyTaxable + sellTaxable) * 0.18);
  const gstTotal = round2(tradeGst + dpGst);

  const buyLegTotal = round2(brokerageBuy + sttBuy + stampDuty + (exchB + sebiB + ipftB) * n + buyTaxable * 0.18);
  const sellLegTotal = round2(brokerageSell + sttSell + (exchS + sebiS + ipftS) * n + sellTaxable * 0.18 + dpTotalInclGst);
  const totalCharges = round2(brokerageTotal + sttTotal + stampDuty + exchangeTxn + sebiFee + ipftFee + dpPreGst + gstTotal);

  const totalInvestment = perStock * n;
  const chargePct = (totalCharges / totalInvestment) * 100;

  return {
    totalInvestment,
    turnover: turnPer * n,
    brokerageBuy,
    brokerageSell,
    brokerageTotal,
    sttBuy,
    sttSell,
    sttTotal,
    stampDuty,
    exchangeTxn,
    exchangeRatePct: exchRate * 100,
    sebiFee,
    ipftFee,
    dpPreGst,
    dpGst,
    dpTotalInclGst,
    tradeGst,
    gstTotal,
    buyLegTotal,
    sellLegTotal,
    totalCharges,
    chargePct,
    breakevenPct: chargePct,
    perStockCharges: round2(totalCharges / n),
  };
}

/** Fast per-stock round-trip cost for a given buyValue and sellValue (Groww NSE default). */
export function computeTradeCharges(buyVal: number, sellVal: number, broker: BrokerPreset = 'groww', exchange: ExchangeChoice = 'NSE', gender: DematGender = 'male'): number {
  const inputs: ChargeInputs = {
    amountPerStock: buyVal, numStocks: 1, broker, exchange,
    bseSchedule: '2026', gender, customBrokPct: 0.1, customBrokCap: 20, customBrokMin: 5, customDpPreGst: 20,
  };
  const brokB = legBrokerage(buyVal, inputs);
  const brokS = legBrokerage(sellVal, inputs);
  const stt = Math.round(buyVal * 0.001) + Math.round(sellVal * 0.001);
  const stamp = Math.round(buyVal * 0.00015);
  const exchRate = exchange === 'NSE' ? 0.0000297 : 0.0000375;
  const exch = round2((buyVal + sellVal) * exchRate);
  const sebi = (buyVal + sellVal) * 0.000001;
  const ipft = exchange === 'NSE' ? (buyVal + sellVal) * 0.000001 : 0;
  const cdsl = gender === 'female' ? 3.25 : 3.5;
  const dp = sellVal >= 100 ? (broker === 'zerodha' ? 9.5 + cdsl : 16.5 + cdsl) : 0;
  const gst = (brokB + brokS + exch + sebi + ipft + dp) * 0.18;
  return round2(brokB + brokS + stt + stamp + exch + sebi + ipft + dp + gst);
}
