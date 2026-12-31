// Technical analysis: indicator snapshot, candlestick patterns, support/resistance and pivots,
// divergences, market structure, multi-timeframe context, four rule-based strategies and a
// confluence score. Pure functions — no I/O.
import { adx, atr, bollinger, cci, donchian, ema, highest, ichimoku, lowest, macd, mfi, obv, percentileRank, psar, roc, rsi, sma, stoch, stochRsi, supertrend, vwap, williamsR } from './indicators.js';
import { detectDivergences, detectPatterns, marketStructure, swingPoints } from './structure.js';
import type { Analysis, Candle, Divergence, HigherTimeframe, IndicatorSnapshot, MarketStructure, Pattern, Side, Signal, StrategyId, Timeframe } from './types.js';

const WARMUP = 60;

export interface Plan {
  side: Side;
  entry: number;
  stop: number;
  targets: number[];
  riskDistance: number;
}

export type StopType = 'blend' | 'atr' | 'swing' | 'percent';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const valid = (v: number): boolean => typeof v === 'number' && Number.isFinite(v);

export function computeSnapshot(candles: Candle[]): IndicatorSnapshot | null {
  const n = candles.length;
  if (n < WARMUP) return null;
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const i = n - 1;
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const e200 = ema(closes, 200);
  const r = rsi(closes, 14);
  const m = macd(closes);
  const bb = bollinger(closes, 20, 2);
  const a = atr(candles, 14);
  const st = stoch(candles, 14, 3, 3);
  const dx = adx(candles, 14);
  const vSma = sma(volumes, 20);
  const obvSeries = obv(candles);
  const obvSma = sma(obvSeries, 20);
  const ich = ichimoku(candles);
  const sar = psar(candles);
  const stp = supertrend(candles);
  const don = donchian(candles, 20);
  const atrPct = valid(a[i]) && closes[i] > 0 ? (a[i] / closes[i]) * 100 : NaN;
  const widthPct = percentileRank(bb.width, 100);
  return {
    close: closes[i],
    ema20: e20[i],
    ema50: e50[i],
    ema200: e200[i],
    rsi14: r[i],
    macd: m.macd[i],
    macdSignal: m.signal[i],
    macdHist: m.histogram[i],
    bbUpper: bb.upper[i],
    bbLower: bb.lower[i],
    bbMid: bb.middle[i],
    bbWidth: bb.width[i],
    atr14: a[i],
    stochK: st.k[i],
    stochD: st.d[i],
    adx: dx.adx[i],
    adxPlus: dx.plus[i],
    adxMinus: dx.minus[i],
    vwap: vwap(candles),
    roc10: roc(closes, 10),
    volumeSma20: vSma[i],
    williamsR: williamsR(candles, 14)[i],
    cci: cci(candles, 20)[i],
    mfi: mfi(candles, 14)[i],
    stochRsi: stochRsi(closes, 14, 14, 3)[i],
    obvTrend: valid(obvSma[i]) ? (obvSeries[i] > obvSma[i] ? 'up' : obvSeries[i] < obvSma[i] ? 'down' : 'flat') : 'flat',
    donchianUpper: don.upper[i],
    donchianLower: don.lower[i],
    supertrend: stp.value[i],
    supertrendDir: stp.direction[i],
    psar: sar.value[i],
    psarDir: sar.trend[i],
    ichimokuTenkan: ich.tenkan[i],
    ichimokuKijun: ich.kijun[i],
    ichimokuCloud: valid(ich.senkouA[i]) && valid(ich.senkouB[i]) ? (ich.senkouA[i] > ich.senkouB[i] ? 'bullish' : 'bearish') : 'none',
    ichimokuChikouAbove: ich.chikouAbove,
    atrPercentile: percentileRank(a, 100),
    squeeze: valid(widthPct) && widthPct <= 0.2,
    atrPct,
  };
}

export { detectPatterns, marketStructure, swingPoints };

// ---------------------------------------------------------------- levels

interface Level {
  price: number;
  touches: number;
}

/** Swing highs/lows (fractals with `wing` bars on each side), clustered when closer than half an ATR. */
export function swingLevels(candles: Candle[], atrValue: number, swings = swingPoints(candles)): { supports: number[]; resistances: number[] } {
  const n = candles.length;
  const raw: Level[] = swings.map((s) => ({ price: s.price, touches: 1 }));
  const tolerance = valid(atrValue) && atrValue > 0 ? atrValue * 0.5 : 0;
  raw.sort((a, b) => a.price - b.price);
  const merged: Level[] = [];
  for (const lvl of raw) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.price - lvl.price) <= tolerance) {
      prev.touches += lvl.touches;
      prev.price = (prev.price + lvl.price) / 2;
    } else merged.push({ ...lvl });
  }
  const close = candles[n - 1].close;
  const byTouches = (x: Level, y: Level) => y.touches - x.touches;
  const supports = merged.filter((l) => l.price < close).sort((a, b) => b.price - a.price).sort(byTouches);
  const resistances = merged.filter((l) => l.price > close).sort((a, b) => a.price - b.price).sort(byTouches);
  return { supports: supports.slice(0, 3).map((l) => l.price), resistances: resistances.slice(0, 3).map((l) => l.price) };
}

/** Classic pivot levels from the previous completed UTC day (previous bar for daily/weekly charts). */
export function pivotLevels(candles: Candle[], timeframe: Timeframe): Record<string, number> {
  const n = candles.length;
  if (n < 2) return {};
  let h: number;
  let l: number;
  let c: number;
  if (timeframe === '1d' || timeframe === '1w') {
    const prev = candles[n - 2];
    h = prev.high;
    l = prev.low;
    c = prev.close;
  } else {
    const dayOf = (t: number) => Math.floor(t / 86400);
    const lastDay = dayOf(candles[n - 1].time);
    let start = -1;
    let end = -1;
    for (let i = n - 2; i >= 0; i--) {
      if (dayOf(candles[i].time) === lastDay) continue;
      if (end < 0) end = i;
      start = i;
      if (i > 0 && dayOf(candles[i - 1].time) !== dayOf(candles[i].time)) break;
    }
    if (end < 0) return {};
    h = -Infinity;
    l = Infinity;
    for (let i = start; i <= end; i++) {
      h = Math.max(h, candles[i].high);
      l = Math.min(l, candles[i].low);
    }
    c = candles[end].close;
  }
  const p = (h + l + c) / 3;
  return { P: p, R1: 2 * p - l, S1: 2 * p - h, R2: p + (h - l), S2: p - (h - l), R3: h + 2 * (p - l), S3: l - 2 * (h - p) };
}

/** Trend read on a higher timeframe from its completed candles. */
export function higherTimeframe(timeframe: Timeframe, candles: Candle[]): HigherTimeframe | null {
  if (candles.length < 50) return null;
  const closes = candles.map((c) => c.close);
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const r = rsi(closes, 14);
  const i = closes.length - 1;
  const trend = valid(e20[i]) && valid(e50[i]) ? (e20[i] > e50[i] && closes[i] > e20[i] ? 'up' : e20[i] < e50[i] && closes[i] < e20[i] ? 'down' : 'flat') : 'flat';
  return { timeframe, trend, ema20: e20[i], ema50: e50[i], rsi: r[i], close: closes[i] };
}

// ---------------------------------------------------------------- trade plans

export interface PlanOptions {
  atrStopMult: number;
  rr: number;
  targets?: number[];
  stopType?: StopType;
  /** Used by the 'percent' stop type. */
  stopPct?: number;
}

export function buildPlan(side: Side, candles: Candle[], ind: IndicatorSnapshot, opts: PlanOptions): Plan {
  const n = candles.length;
  const entry = ind.close;
  const a = valid(ind.atr14) ? ind.atr14 : Math.max(entry * 0.005, 1e-9);
  const sign = side === 'buy' ? 1 : -1;
  const swingStop = side === 'buy' ? lowest(candles.map((c) => c.low), 5, n - 1) - 0.3 * a : highest(candles.map((c) => c.high), 5, n - 1) + 0.3 * a;
  const atrStop = entry - sign * opts.atrStopMult * a;
  const pctStop = entry - sign * entry * ((opts.stopPct ?? 1.5) / 100);
  let stop: number;
  switch (opts.stopType ?? 'blend') {
    case 'atr':
      stop = atrStop;
      break;
    case 'swing':
      stop = swingStop;
      break;
    case 'percent':
      stop = pctStop;
      break;
    default:
      stop = side === 'buy' ? Math.min(swingStop, atrStop) : Math.max(swingStop, atrStop);
  }
  const riskDistance = Math.abs(entry - stop);
  const targets = opts.targets && opts.targets.length ? opts.targets : [side === 'buy' ? entry + opts.rr * riskDistance : entry - opts.rr * riskDistance];
  return { side, entry, stop, targets: targets.slice(0, 2), riskDistance };
}

// ---------------------------------------------------------------- strategies

interface Eval {
  ind: IndicatorSnapshot;
  patterns: Pattern[];
  divergences: Divergence[];
  structure: MarketStructure;
  supports: number[];
  resistances: number[];
  mtf: HigherTimeframe | null;
  /** Confluence score from -1 to 1. */
  score: number;
  votes: string[];
  signals: Record<StrategyId, Signal>;
}

const hold = (reasons: string[]): Signal => ({ action: 'hold', confidence: 0, reasons });

function strategySignals(candles: Candle[], ind: IndicatorSnapshot, patterns: Pattern[], divergences: Divergence[], structure: MarketStructure, supports: number[], resistances: number[], mtf: HigherTimeframe | null, fund: { score: number; weight: number } | null): { signals: Record<StrategyId, Signal>; score: number; votes: string[] } {
  const n = candles.length;
  const c = candles[n - 1];
  const { close, ema20, ema50, ema200, rsi14, macdHist, adx, adxPlus, adxMinus, bbLower, bbUpper, stochK, stochRsi, volumeSma20, supertrendDir, psarDir } = ind;
  const bull = patterns.filter((p) => p.bias === 'bullish').reduce((m, p) => Math.max(m, p.confidence), 0);
  const bear = patterns.filter((p) => p.bias === 'bearish').reduce((m, p) => Math.max(m, p.confidence), 0);
  const bullDiv = divergences.filter((d) => d.kind === 'bullish').reduce((m, d) => Math.max(m, d.strength), 0);
  const bearDiv = divergences.filter((d) => d.kind === 'bearish').reduce((m, d) => Math.max(m, d.strength), 0);
  const trending = valid(adx) ? adx >= 20 : false;
  const htfUp = mtf?.trend === 'up';
  const htfDown = mtf?.trend === 'down';
  const out = {} as Record<StrategyId, Signal>;

  // --- Trend Rider ---
  const up = valid(ema20) && valid(ema50) && ema20 > ema50 && (!valid(ema200) || ema50 > ema200) && close > ema20;
  const down = valid(ema20) && valid(ema50) && ema20 < ema50 && (!valid(ema200) || ema50 < ema200) && close < ema20;
  // Only enter at value: price must have pulled back to the fast average or stay close to it — never chase a stretched move.
  const distance = valid(ind.atr14) && ind.atr14 > 0 ? (close - ema20) / ind.atr14 : 0;
  const touchedFast = (side: Side) => {
    for (let i = Math.max(0, n - 4); i < n; i++) {
      const e = ema(candles.slice(0, i + 1).map((x) => x.close), 20)[i];
      if (!valid(e)) continue;
      if (side === 'buy' && candles[i].low <= e && candles[i].close >= e) return true;
      if (side === 'sell' && candles[i].high >= e && candles[i].close <= e) return true;
    }
    return false;
  };
  const pullBuy = touchedFast('buy') || (valid(ema20) && distance >= -0.5 && distance <= 1);
  const pullSell = touchedFast('sell') || (valid(ema20) && distance <= 0.5 && distance >= -1);
  const trendHelpers = (side: Side) => `${supertrendDir === (side === 'buy' ? 1 : -1) && psarDir === (side === 'buy' ? 1 : -1) ? 'Supertrend and Parabolic SAR agree' : 'Trend defined by the moving averages'}`;
  if (up && trending && valid(macdHist) && macdHist > 0 && valid(rsi14) && rsi14 > 40 && rsi14 < 75 && pullBuy) {
    const pull = touchedFast('buy');
    const conf = clamp(0.55 + (pull ? 0.15 : 0) + (adx >= 25 ? 0.1 : 0) + (bull > 0 ? 0.1 : 0) + (htfUp ? 0.1 : htfDown ? -0.25 : 0) + (structure.state === 'uptrend' ? 0.05 : 0), 0, 1);
    out.trend = { action: 'buy', confidence: conf, reasons: ['EMA20 above EMA50 (trend up)', `ADX ${adx.toFixed(1)} confirms a trending market`, 'MACD histogram positive', pull ? 'Price pulled back to the fast average and held' : 'Price riding above the fast average', trendHelpers('buy'), ...(htfUp ? [`${mtf!.timeframe} trend also up`] : htfDown ? [`${mtf!.timeframe} trend is down (counter-trend)`] : []), ...(bull > 0 ? ['Bullish candle pattern present'] : [])] };
  } else if (down && trending && valid(macdHist) && macdHist < 0 && valid(rsi14) && rsi14 > 25 && rsi14 < 60 && pullSell) {
    const pull = touchedFast('sell');
    const conf = clamp(0.55 + (pull ? 0.15 : 0) + (adx >= 25 ? 0.1 : 0) + (bear > 0 ? 0.1 : 0) + (htfDown ? 0.1 : htfUp ? -0.25 : 0) + (structure.state === 'downtrend' ? 0.05 : 0), 0, 1);
    out.trend = { action: 'sell', confidence: conf, reasons: ['EMA20 below EMA50 (trend down)', `ADX ${adx.toFixed(1)} confirms a trending market`, 'MACD histogram negative', pull ? 'Price pulled back to the fast average and held' : 'Price riding below the fast average', trendHelpers('sell'), ...(htfDown ? [`${mtf!.timeframe} trend also down`] : htfUp ? [`${mtf!.timeframe} trend is up (counter-trend)`] : []), ...(bear > 0 ? ['Bearish candle pattern present'] : [])] };
  } else {
    out.trend = hold([!up && !down ? 'No EMA alignment' : pullBuy || pullSell ? 'Waiting for trend strength (ADX), MACD and RSI to agree' : 'Price is stretched away from the fast average — waiting for a pullback']);
  }

  // --- Range Reversal ---
  const ranging = !valid(adx) || adx < 25;
  const oversold = (valid(rsi14) && rsi14 < 35) || (valid(stochK) && stochK < 20) || (valid(stochRsi) && stochRsi < 0.1);
  const overbought = (valid(rsi14) && rsi14 > 65) || (valid(stochK) && stochK > 80) || (valid(stochRsi) && stochRsi > 0.9);
  const belowBand = valid(bbLower) && (c.low <= bbLower || close <= bbLower);
  const aboveBand = valid(bbUpper) && (c.high >= bbUpper || close >= bbUpper);
  if (ranging && belowBand && oversold && (c.close > c.open || bull > 0)) {
    out['mean-reversion'] = { action: 'buy', confidence: clamp(0.55 + bull * 0.3 + (rsi14 < 30 ? 0.1 : 0) + bullDiv * 0.3, 0, 1), reasons: ['Price at or below the lower Bollinger band', `RSI ${rsi14.toFixed(1)} / Stochastic ${stochK.toFixed(1)} in oversold territory`, 'Reversal candle printed', 'Low ADX: range conditions favour mean reversion', ...(bullDiv > 0 ? ['Bullish divergence supports the bounce'] : [])] };
  } else if (ranging && aboveBand && overbought && (c.close < c.open || bear > 0)) {
    out['mean-reversion'] = { action: 'sell', confidence: clamp(0.55 + bear * 0.3 + (rsi14 > 70 ? 0.1 : 0) + bearDiv * 0.3, 0, 1), reasons: ['Price at or above the upper Bollinger band', `RSI ${rsi14.toFixed(1)} / Stochastic ${stochK.toFixed(1)} in overbought territory`, 'Reversal candle printed', 'Low ADX: range conditions favour mean reversion', ...(bearDiv > 0 ? ['Bearish divergence supports the rejection'] : [])] };
  } else {
    out['mean-reversion'] = hold([ranging ? 'No band extreme with oscillator confirmation' : `ADX ${valid(adx) ? adx.toFixed(1) : '?'}: market is trending, not ranging`]);
  }

  // --- Breakout Hunter ---
  const window = candles.slice(Math.max(0, n - 21), n - 1);
  const priorHigh = window.length ? Math.max(...window.map((x) => x.high)) : highest(candles.map((x) => x.high), 20, n - 2);
  const priorLow = window.length ? Math.min(...window.map((x) => x.low)) : lowest(candles.map((x) => x.low), 20, n - 2);
  const volOk = !valid(volumeSma20) || volumeSma20 <= 0 || c.volume >= volumeSma20 * 1.2;
  const a = valid(ind.atr14) ? ind.atr14 : 0;
  const squeezeBonus = ind.squeeze ? 0.1 : 0;
  if (close > priorHigh && volOk && trending && valid(rsi14) && rsi14 < 80 && (!a || close - priorHigh <= a)) {
    out.breakout = { action: 'buy', confidence: clamp(0.6 + (adxPlus > adxMinus ? 0.1 : 0) + (bull > 0 ? 0.1 : 0) + squeezeBonus + (htfUp ? 0.1 : htfDown ? -0.2 : 0), 0, 1), reasons: [`Close above the 20-bar high at ${priorHigh.toPrecision(6)}`, 'Volume expanded on the break', `ADX ${adx.toFixed(1)} trend strength`, 'Price is close to the breakout level (not over-extended)', ...(ind.squeeze ? ['Volatility squeeze releasing'] : []), ...(htfUp ? [`${mtf!.timeframe} trend agrees`] : [])] };
  } else if (close < priorLow && volOk && trending && valid(rsi14) && rsi14 > 20 && (!a || priorLow - close <= a)) {
    out.breakout = { action: 'sell', confidence: clamp(0.6 + (adxMinus > adxPlus ? 0.1 : 0) + (bear > 0 ? 0.1 : 0) + squeezeBonus + (htfDown ? 0.1 : htfUp ? -0.2 : 0), 0, 1), reasons: [`Close below the 20-bar low at ${priorLow.toPrecision(6)}`, 'Volume expanded on the break', `ADX ${adx.toFixed(1)} confirms trend strength`, 'Price is close to the breakout level (not over-extended)', ...(ind.squeeze ? ['Volatility squeeze releasing'] : []), ...(htfDown ? [`${mtf!.timeframe} trend agrees`] : [])] };
  } else {
    out.breakout = hold([ind.squeeze ? 'No range break yet; volatility is squeezed (a break may be near)' : 'No confirmed range break with volume']);
  }

  // --- Confluence score ---
  const votes: string[] = [];
  let score = 0;
  const add = (w: number, text: string) => {
    score += w;
    votes.push(`${w > 0 ? '+' : ''}${w.toFixed(2)} ${text}`);
  };
  if (valid(ema200)) add(close > ema200 ? 0.2 : -0.2, close > ema200 ? 'Price above EMA200' : 'Price below EMA200');
  if (valid(ema20) && valid(ema50)) add(ema20 > ema50 ? 0.15 : -0.15, ema20 > ema50 ? 'EMA20 above EMA50' : 'EMA20 below EMA50');
  if (valid(ema50) && valid(ema200)) add(ema50 > ema200 ? 0.1 : -0.1, ema50 > ema200 ? 'EMA50 above EMA200' : 'EMA50 below EMA200');
  if (valid(macdHist)) {
    add(macdHist > 0 ? 0.1 : -0.1, macdHist > 0 ? 'MACD histogram positive' : 'MACD histogram negative');
    if (valid(ind.macd) && valid(ind.macdSignal)) add(ind.macd > ind.macdSignal ? 0.05 : -0.05, ind.macd > ind.macdSignal ? 'MACD above signal' : 'MACD below signal');
  }
  if (valid(rsi14)) add(rsi14 > 50 ? 0.05 : -0.05, rsi14 > 50 ? `RSI ${rsi14.toFixed(1)} above 50` : `RSI ${rsi14.toFixed(1)} below 50`);
  if (valid(ema20)) {
    if (close < ema20 && valid(ema50) && ema20 > ema50) add(0.1, 'Pullback to EMA20 inside an uptrend');
    if (close > ema20 && valid(ema50) && ema20 < ema50) add(-0.1, 'Pullback to EMA20 inside a downtrend');
  }
  if (valid(bbLower) && valid(bbUpper)) {
    if (close < bbLower) add(0.1, 'Close below lower Bollinger band');
    else if (close > bbUpper) add(-0.1, 'Close above upper Bollinger band');
  }
  if (valid(volumeSma20) && volumeSma20 > 0 && c.volume > volumeSma20 * 1.3) add(c.close > c.open ? 0.05 : -0.05, 'Volume spike on the last bar');
  if (bull > 0) add(Math.min(0.15, bull * 0.2), 'Bullish candle pattern');
  if (bear > 0) add(-Math.min(0.15, bear * 0.2), 'Bearish candle pattern');
  if (valid(ind.atr14)) {
    const nearSupport = supports.some((s) => close - s <= ind.atr14 * 0.5 && close - s >= 0);
    const nearResistance = resistances.some((r) => r - close <= ind.atr14 * 0.5 && r - close >= 0);
    if (nearSupport && (!valid(ema50) || close > ema50)) add(0.1, 'Testing a support level from above');
    if (nearResistance && (!valid(ema50) || close < ema50)) add(-0.1, 'Testing a resistance level from below');
  }
  if (supertrendDir === 1) add(0.1, 'Supertrend bullish');
  else if (supertrendDir === -1) add(-0.1, 'Supertrend bearish');
  if (psarDir === 1) add(0.05, 'Parabolic SAR below price');
  else if (psarDir === -1) add(-0.05, 'Parabolic SAR above price');
  if (ind.ichimokuCloud === 'bullish' && close > Math.max(ind.ichimokuTenkan, ind.ichimokuKijun)) add(0.1, 'Price above a bullish Ichimoku cloud');
  else if (ind.ichimokuCloud === 'bearish' && close < Math.min(ind.ichimokuTenkan, ind.ichimokuKijun)) add(-0.1, 'Price below a bearish Ichimoku cloud');
  if (valid(ind.mfi)) add(ind.mfi > 50 ? 0.05 : -0.05, `Money Flow Index ${ind.mfi.toFixed(0)}`);
  if (ind.obvTrend === 'up') add(0.05, 'On-Balance Volume rising');
  else if (ind.obvTrend === 'down') add(-0.05, 'On-Balance Volume falling');
  if (bullDiv > 0) add(Math.min(0.2, 0.1 + bullDiv * 0.1), 'Bullish divergence');
  if (bearDiv > 0) add(-Math.min(0.2, 0.1 + bearDiv * 0.1), 'Bearish divergence');
  if (structure.state === 'uptrend') add(0.1, 'Market structure: higher highs and higher lows');
  else if (structure.state === 'downtrend') add(-0.1, 'Market structure: lower highs and lower lows');
  if (mtf && mtf.trend !== 'flat') add(mtf.trend === 'up' ? 0.15 : -0.15, `${mtf.timeframe} trend ${mtf.trend}`);
  if (fund && fund.weight > 0 && Number.isFinite(fund.score)) add(fund.score * fund.weight, `Fundamental sentiment ${fund.score >= 0 ? '+' : ''}${fund.score.toFixed(2)} (weight ${fund.weight})`);
  score = clamp(score, -1, 1);
  const trendAgrees = score > 0 ? out.trend.action !== 'sell' : out.trend.action !== 'buy';
  // Entry-location discipline: never chase a close that is more than one ATR away from the fast average.
  const stretch = valid(ema20) && valid(ind.atr14) && ind.atr14 > 0 ? (close - ema20) / ind.atr14 : 0;
  const notStretched = score > 0 ? stretch <= 1 : stretch >= -1;
  if (Math.abs(score) >= 0.45 && trendAgrees && notStretched) {
    out.confluence = { action: score > 0 ? 'buy' : 'sell', confidence: clamp(Math.abs(score) + 0.2, 0, 1), reasons: votes.slice(0, 10) };
  } else if (Math.abs(score) >= 0.6 && notStretched) {
    out.confluence = { action: score > 0 ? 'buy' : 'sell', confidence: clamp(Math.abs(score) + 0.1, 0, 1), reasons: ['Strong factor alignment despite a counter-trend strategy read', ...votes.slice(0, 9)] };
  } else {
    out.confluence = hold([Math.abs(score) < 0.45 ? `Score ${score.toFixed(2)} is below the ±0.45 entry threshold` : notStretched ? 'Factor alignment is not confirmed by the trend read' : 'Price is stretched away from the fast average — waiting for a pullback', ...votes.slice(0, 6)]);
  }
  return { signals: out, score, votes };
}

function attachPlans(candles: Candle[], ind: IndicatorSnapshot, signals: Record<StrategyId, Signal>, opts: PlanOptions): void {
  for (const id of Object.keys(signals) as StrategyId[]) {
    const s = signals[id];
    if (s.action === 'hold') continue;
    let targets: number[] | undefined;
    if (id === 'mean-reversion') {
      const mid = ind.bbMid;
      const far = s.action === 'buy' ? ind.bbUpper : ind.bbLower;
      if (valid(mid) && (s.action === 'buy' ? mid > ind.close : mid < ind.close)) targets = [mid, ...(valid(far) ? [far] : [])];
    }
    const plan = buildPlan(s.action, candles, ind, { ...opts, atrStopMult: id === 'mean-reversion' ? Math.max(opts.atrStopMult, 1.5) : opts.atrStopMult, targets });
    if (!Number.isFinite(plan.stop) || plan.riskDistance <= 0) {
      signals[id] = { action: 'hold', confidence: 0, reasons: ['Invalid stop distance'] };
      continue;
    }
    s.stop = plan.stop;
    s.targets = plan.targets.filter((t, i, arr) => valid(t) && (i === 0 || t !== arr[0]));
  }
}

export interface EvalOptions extends PlanOptions {
  htf?: { timeframe: Timeframe; candles: Candle[] };
  /** Optional sentiment score (-1..1) blended into the confluence vote. */
  fundamentalScore?: number;
  fundamentalWeight?: number;
}

export function evaluate(candles: Candle[], opts: EvalOptions): Eval | null {
  const ind = computeSnapshot(candles);
  if (!ind) return null;
  const swings = swingPoints(candles);
  const patterns = detectPatterns(candles, swings);
  const divergences = detectDivergences(candles, swings);
  const structure = marketStructure(candles, swings);
  const { supports, resistances } = swingLevels(candles, ind.atr14, swings);
  const mtf = opts.htf ? higherTimeframe(opts.htf.timeframe, opts.htf.candles) : null;
  const fund = typeof opts.fundamentalScore === 'number' ? { score: opts.fundamentalScore, weight: opts.fundamentalWeight ?? 0.15 } : null;
  const { signals, score, votes } = strategySignals(candles, ind, patterns, divergences, structure, supports, resistances, mtf, fund);
  attachPlans(candles, ind, signals, opts);
  return { ind, patterns, divergences, structure, supports, resistances, mtf, score, votes, signals };
}

const fmt = (v: number, digits = 5) => (valid(v) ? v.toPrecision(digits) : 'n/a');

export function analyze(symbol: string, timeframe: Timeframe, candles: Candle[], opts: EvalOptions): Analysis | null {
  const ev = evaluate(candles, opts);
  if (!ev) return null;
  const { ind } = ev;
  const trendFast: 'up' | 'down' | 'flat' = valid(ind.ema20) && valid(ind.ema50) ? (ind.ema20 > ind.ema50 ? 'up' : 'down') : 'flat';
  const overall: 'up' | 'down' | 'flat' = valid(ind.ema50) && valid(ind.ema200) ? (ind.ema50 > ind.ema200 ? 'up' : 'down') : 'flat';
  const regime: 'trending' | 'ranging' = valid(ind.adx) ? (ind.adx >= 25 ? 'trending' : 'ranging') : 'ranging';
  const pivots = pivotLevels(candles, timeframe);
  const last = candles[candles.length - 1];
  const summary: string[] = [
    `Trend: ${trendFast === 'flat' ? 'undefined' : trendFast} on the fast averages, ${overall === 'flat' ? 'no long-term read' : overall} on the slow ones; ${regime} market (ADX ${fmt(ind.adx, 3)}).`,
    `Trend tools: Supertrend ${ind.supertrendDir === 1 ? 'bullish' : 'bearish'} (${fmt(ind.supertrend)}), Parabolic SAR ${ind.psarDir === 1 ? 'below price' : 'above price'}, Ichimoku Tenkan ${fmt(ind.ichimokuTenkan)} / Kijun ${fmt(ind.ichimokuKijun)} with a ${ind.ichimokuCloud} cloud${ind.ichimokuChikouAbove ? ' and the Chikou span above price' : ''}.`,
    ev.mtf ? `Higher timeframe: ${ev.mtf.timeframe} trend ${ev.mtf.trend} (EMA20 ${fmt(ev.mtf.ema20)} vs EMA50 ${fmt(ev.mtf.ema50)}, RSI ${fmt(ev.mtf.rsi, 3)}).` : 'Higher timeframe: no data loaded.',
    `Momentum: RSI ${fmt(ind.rsi14, 3)}, MACD histogram ${ind.macdHist >= 0 ? 'positive' : 'negative'} (${ind.macdHist.toExponential(2)}), ROC(10) ${fmt(ind.roc10, 3)}%, Stochastic RSI ${fmt(ind.stochRsi, 3)}, Williams %R ${fmt(ind.williamsR, 3)}, CCI ${fmt(ind.cci, 3)}.`,
    `Volatility: ATR ${fmt(ind.atr14)} per bar (${fmt(ind.atrPct, 3)}% of price, ${valid(ind.atrPercentile) ? `${(ind.atrPercentile * 100).toFixed(0)}th percentile of its recent range` : 'percentile n/a'}); Bollinger width ${fmt(ind.bbWidth * 100, 3)}%${ind.squeeze ? ' — volatility squeeze' : ''}; Donchian ${fmt(ind.donchianLower)} – ${fmt(ind.donchianUpper)}.`,
    `Stochastic %K ${fmt(ind.stochK, 3)} / %D ${fmt(ind.stochD, 3)}; VWAP ${fmt(ind.vwap)} (${ind.close >= ind.vwap ? 'price above' : 'price below'}).`,
    `Volume: ${valid(ind.volumeSma20) && ind.volumeSma20 > 0 ? `${((last.volume / ind.volumeSma20) * 100).toFixed(0)}% of the 20-bar average` : 'no volume data'}; Money Flow Index ${fmt(ind.mfi, 3)}; On-Balance Volume ${ind.obvTrend}.`,
    `Structure: ${ev.structure.state} — ${ev.structure.note}.`,
    ev.divergences.length ? `Divergences: ${ev.divergences.map((d) => d.detail).join('; ')}.` : 'Divergences: none detected on the recent swings.',
    ev.supports.length ? `Support: ${ev.supports.map((s) => fmt(s)).join(', ')}.` : 'Support: no confirmed swing lows below price in the loaded window.',
    ev.resistances.length ? `Resistance: ${ev.resistances.map((r) => fmt(r)).join(', ')}.` : 'Resistance: no confirmed swing highs above price in the loaded window.',
    Object.keys(pivots).length ? `Daily pivots: P ${fmt(pivots.P)}, R1 ${fmt(pivots.R1)}, S1 ${fmt(pivots.S1)}.` : 'Daily pivots: not enough data for a prior session.',
    ev.patterns.length ? `Candlesticks: ${ev.patterns.map((p) => `${p.name} (${p.bias}, ${(p.confidence * 100).toFixed(0)}%)`).join(', ')}.` : 'Candlesticks: no named pattern on the last bars.',
    `Confluence score ${ev.score >= 0 ? '+' : ''}${ev.score.toFixed(2)} (${Math.abs(ev.score) >= 0.45 ? 'entry threshold met' : 'below the entry threshold'}).`,
  ];
  return {
    symbol,
    timeframe,
    lastTime: last.time,
    indicators: ind,
    trend: { fast: trendFast, overall, regime },
    supports: ev.supports,
    resistances: ev.resistances,
    pivots,
    patterns: ev.patterns,
    divergences: ev.divergences,
    structure: ev.structure,
    mtf: ev.mtf ?? undefined,
    score: ev.score,
    signals: ev.signals,
    summary,
  };
}

export { WARMUP };
