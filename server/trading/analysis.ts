// Technical analysis: indicator snapshot, candlestick patterns, support/resistance and pivots,
// four rule-based strategies and a confluence score. Pure functions — no I/O.
import { adx, atr, bollinger, ema, highest, lowest, macd, roc, rsi, sma, stoch, vwap } from './indicators.js';
import type { Analysis, Candle, IndicatorSnapshot, Pattern, Side, Signal, StrategyId, Timeframe } from './types.js';

const WARMUP = 60;

export interface Plan {
  side: Side;
  entry: number;
  stop: number;
  targets: number[];
  riskDistance: number;
}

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
  };
}

// ---------------------------------------------------------------- candlestick patterns

export function detectPatterns(candles: Candle[]): Pattern[] {
  const n = candles.length;
  if (n < 5) return [];
  const out: Pattern[] = [];
  const c1 = candles[n - 1];
  const c2 = candles[n - 2];
  const c3 = candles[n - 3];
  const body = (c: Candle) => Math.abs(c.close - c.open);
  const range = (c: Candle) => Math.max(c.high - c.low, 1e-12);
  const green = (c: Candle) => c.close > c.open;
  const red = (c: Candle) => c.close < c.open;
  const upperWick = (c: Candle) => c.high - Math.max(c.open, c.close);
  const lowerWick = (c: Candle) => Math.min(c.open, c.close) - c.low;

  // Engulfing: the current real body completely covers the previous one, with the opposite colour.
  if (green(c1) && red(c2) && c1.close >= c2.open && c1.open <= c2.close && body(c1) >= body(c2) * 1.05) {
    out.push({ name: 'Bullish engulfing', bias: 'bullish', confidence: 0.7 });
  } else if (red(c1) && green(c2) && c1.open >= c2.close && c1.close <= c2.open && body(c1) >= body(c2) * 1.05) {
    out.push({ name: 'Bearish engulfing', bias: 'bearish', confidence: 0.7 });
  }
  // Hammer / shooting star: small body at one end, long wick (>= 2x body) at the other.
  if (body(c1) > 0 && lowerWick(c1) >= 2 * body(c1) && upperWick(c1) <= body(c1) * 0.6 && lowerWick(c1) >= range(c1) * 0.5) {
    out.push({ name: 'Hammer', bias: 'bullish', confidence: 0.6 });
  } else if (body(c1) > 0 && upperWick(c1) >= 2 * body(c1) && lowerWick(c1) <= body(c1) * 0.6 && upperWick(c1) >= range(c1) * 0.5) {
    out.push({ name: 'Shooting star', bias: 'bearish', confidence: 0.6 });
  } else if (body(c1) <= range(c1) * 0.1) {
    out.push({ name: 'Doji', bias: 'neutral', confidence: 0.4 });
  }
  // Inside bar: completely contained in the previous range → consolidation.
  if (c1.high < c2.high && c1.low > c2.low) out.push({ name: 'Inside bar', bias: 'neutral', confidence: 0.4 });
  // Three soldiers / three crows.
  const strong = (c: Candle, g: boolean) => (g ? green(c) : red(c)) && body(c) >= range(c) * 0.6;
  if (strong(c1, true) && strong(c2, true) && strong(c3, true) && c1.close > c2.close && c2.close > c3.close) {
    out.push({ name: 'Three white soldiers', bias: 'bullish', confidence: 0.65 });
  } else if (strong(c1, false) && strong(c2, false) && strong(c3, false) && c1.close < c2.close && c2.close < c3.close) {
    out.push({ name: 'Three black crows', bias: 'bearish', confidence: 0.65 });
  }
  // Morning / evening star: large body, small body, then a body closing past the midpoint of the first.
  if (red(c3) && body(c3) >= range(c3) * 0.6 && body(c2) <= body(c3) * 0.35 && green(c1) && c1.close > (c3.open + c3.close) / 2) {
    out.push({ name: 'Morning star', bias: 'bullish', confidence: 0.6 });
  } else if (green(c3) && body(c3) >= range(c3) * 0.6 && body(c2) <= body(c3) * 0.35 && red(c1) && c1.close < (c3.open + c3.close) / 2) {
    out.push({ name: 'Evening star', bias: 'bearish', confidence: 0.6 });
  }
  return out.slice(0, 4);
}

// ---------------------------------------------------------------- levels

interface Level {
  price: number;
  touches: number;
}

/** Swing highs/lows (fractals with `wing` bars on each side), clustered when closer than half an ATR. */
export function swingLevels(candles: Candle[], atrValue: number): { supports: number[]; resistances: number[] } {
  const n = candles.length;
  const wing = 3;
  const raw: Level[] = [];
  for (let i = wing; i < n - wing; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= wing; j++) {
      if (candles[i].high <= candles[i - j].high || candles[i].high < candles[i + j].high) isHigh = false;
      if (candles[i].low >= candles[i - j].low || candles[i].low > candles[i + j].low) isLow = false;
    }
    if (isHigh) raw.push({ price: candles[i].high, touches: 1 });
    if (isLow) raw.push({ price: candles[i].low, touches: 1 });
  }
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
  const supports = merged.filter((l) => l.price < close).sort((a, b) => b.price - a.price).sort((a, b) => b.touches - a.touches);
  const resistances = merged.filter((l) => l.price > close).sort((a, b) => a.price - b.price).sort((a, b) => b.touches - a.touches);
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
  return {
    P: p,
    R1: 2 * p - l,
    S1: 2 * p - h,
    R2: p + (h - l),
    S2: p - (h - l),
    R3: h + 2 * (p - l),
    S3: l - 2 * (h - p),
  };
}

// ---------------------------------------------------------------- trade plans

export function buildPlan(side: Side, candles: Candle[], ind: IndicatorSnapshot, opts: { atrStopMult: number; rr: number; targets?: number[] }): Plan {
  const n = candles.length;
  const entry = ind.close;
  const a = valid(ind.atr14) ? ind.atr14 : Math.max(entry * 0.005, 1e-9);
  let stop: number;
  if (side === 'buy') {
    const swing = lowest(candles.map((c) => c.low), 5, n - 1);
    stop = Math.min(swing - 0.3 * a, entry - opts.atrStopMult * a);
  } else {
    const swing = highest(candles.map((c) => c.high), 5, n - 1);
    stop = Math.max(swing + 0.3 * a, entry + opts.atrStopMult * a);
  }
  const riskDistance = Math.abs(entry - stop);
  const targets = opts.targets && opts.targets.length ? opts.targets : [side === 'buy' ? entry + opts.rr * riskDistance : entry - opts.rr * riskDistance];
  return { side, entry, stop, targets: targets.slice(0, 2), riskDistance };
}

// ---------------------------------------------------------------- strategies

interface Eval {
  ind: IndicatorSnapshot;
  patterns: Pattern[];
  supports: number[];
  resistances: number[];
  /** Confluence score from -1 to 1. */
  score: number;
  votes: string[];
  signals: Record<StrategyId, Signal>;
}

const hold = (reasons: string[]): Signal => ({ action: 'hold', confidence: 0, reasons });

function strategySignals(candles: Candle[], ind: IndicatorSnapshot, patterns: Pattern[], supports: number[], resistances: number[]): { signals: Record<StrategyId, Signal>; score: number; votes: string[] } {
  const n = candles.length;
  const c = candles[n - 1];
  const { close, ema20, ema50, ema200, rsi14, macdHist, adx, adxPlus, adxMinus, bbLower, bbUpper, stochK, volumeSma20 } = ind;
  const bull = patterns.filter((p) => p.bias === 'bullish').reduce((m, p) => Math.max(m, p.confidence), 0);
  const bear = patterns.filter((p) => p.bias === 'bearish').reduce((m, p) => Math.max(m, p.confidence), 0);
  const trending = valid(adx) ? adx >= 20 : false;
  const out = {} as Record<StrategyId, Signal>;

  // --- Trend Rider ---
  const up = valid(ema20) && valid(ema50) && ema20 > ema50 && (!valid(ema200) || ema50 > ema200) && close > ema20;
  const down = valid(ema20) && valid(ema50) && ema20 < ema50 && (!valid(ema200) || ema50 < ema200) && close < ema20;
  const touchedFast = (side: Side) => {
    for (let i = Math.max(0, n - 4); i < n; i++) {
      const e = ema(candles.slice(0, i + 1).map((x) => x.close), 20)[i];
      if (!valid(e)) continue;
      if (side === 'buy' && candles[i].low <= e && candles[i].close >= e) return true;
      if (side === 'sell' && candles[i].high >= e && candles[i].close <= e) return true;
    }
    return false;
  };
  // Only enter at value: price must have pulled back to the fast average or stay close to it — never chase a stretched move.
  const distance = valid(ind.atr14) && ind.atr14 > 0 ? (close - ema20) / ind.atr14 : 0;
  const pullBuy = touchedFast('buy') || (valid(ema20) && distance >= -0.5 && distance <= 1);
  const pullSell = touchedFast('sell') || (valid(ema20) && distance <= 0.5 && distance >= -1);
  if (up && trending && valid(macdHist) && macdHist > 0 && valid(rsi14) && rsi14 > 40 && rsi14 < 75 && pullBuy) {
    const pull = touchedFast('buy');
    const conf = clamp(0.55 + (pull ? 0.15 : 0) + (adx >= 25 ? 0.1 : 0) + (bull > 0 ? 0.1 : 0), 0, 1);
    out.trend = { action: 'buy', confidence: conf, reasons: ['EMA20 above EMA50 (trend up)', `ADX ${adx.toFixed(1)} confirms a trending market`, 'MACD histogram positive', pull ? 'Price pulled back to the fast average and held' : 'Price riding above the fast average', ...(bull > 0 ? ['Bullish candle pattern present'] : [])] };
  } else if (down && trending && valid(macdHist) && macdHist < 0 && valid(rsi14) && rsi14 > 25 && rsi14 < 60 && pullSell) {
    const pull = touchedFast('sell');
    const conf = clamp(0.55 + (pull ? 0.15 : 0) + (adx >= 25 ? 0.1 : 0) + (bear > 0 ? 0.1 : 0), 0, 1);
    out.trend = { action: 'sell', confidence: conf, reasons: ['EMA20 below EMA50 (trend down)', `ADX ${adx.toFixed(1)} confirms a trending market`, 'MACD histogram negative', pull ? 'Price pulled back to the fast average and held' : 'Price riding below the fast average', ...(bear > 0 ? ['Bearish candle pattern present'] : [])] };
  } else {
    out.trend = hold([!up && !down ? 'No EMA alignment' : pullBuy || pullSell ? 'Waiting for trend strength (ADX), MACD and RSI to agree' : 'Price is stretched away from the fast average — waiting for a pullback']);
  }

  // --- Range Reversal ---
  const ranging = !valid(adx) || adx < 25;
  const oversold = (valid(rsi14) && rsi14 < 35) || (valid(stochK) && stochK < 20);
  const overbought = (valid(rsi14) && rsi14 > 65) || (valid(stochK) && stochK > 80);
  const belowBand = valid(bbLower) && (c.low <= bbLower || close <= bbLower);
  const aboveBand = valid(bbUpper) && (c.high >= bbUpper || close >= bbUpper);
  if (ranging && belowBand && oversold && (c.close > c.open || bull > 0)) {
    out['mean-reversion'] = { action: 'buy', confidence: clamp(0.55 + bull * 0.3 + (rsi14 < 30 ? 0.1 : 0), 0, 1), reasons: ['Price at or below the lower Bollinger band', `RSI ${rsi14.toFixed(1)} / Stochastic ${stochK.toFixed(1)} in oversold territory`, 'Reversal candle printed', 'Low ADX: range conditions favour mean reversion'] };
  } else if (ranging && aboveBand && overbought && (c.close < c.open || bear > 0)) {
    out['mean-reversion'] = { action: 'sell', confidence: clamp(0.55 + bear * 0.3 + (rsi14 > 70 ? 0.1 : 0), 0, 1), reasons: ['Price at or above the upper Bollinger band', `RSI ${rsi14.toFixed(1)} / Stochastic ${stochK.toFixed(1)} in overbought territory`, 'Reversal candle printed', 'Low ADX: range conditions favour mean reversion'] };
  } else {
    out['mean-reversion'] = hold([ranging ? 'No band extreme with oscillator confirmation' : `ADX ${valid(adx) ? adx.toFixed(1) : '?'}: market is trending, not ranging`]);
  }

  // --- Breakout Hunter ---
  const priorHigh = highest(candles.map((x) => x.high), 20, n - 2);
  const priorLow = lowest(candles.map((x) => x.low), 20, n - 2);
  const volOk = !valid(volumeSma20) || volumeSma20 <= 0 || c.volume >= volumeSma20 * 1.2;
  const a = valid(ind.atr14) ? ind.atr14 : 0;
  if (close > priorHigh && volOk && trending && valid(rsi14) && rsi14 < 80 && (!a || close - priorHigh <= a)) {
    out.breakout = { action: 'buy', confidence: clamp(0.6 + (adxPlus > adxMinus ? 0.1 : 0) + (bull > 0 ? 0.1 : 0), 0, 1), reasons: [`Close above the 20-bar high at ${priorHigh.toPrecision(6)}`, 'Volume expanded on the break', `ADX ${adx.toFixed(1)} rising trend strength`, 'Price is close to the breakout level (not over-extended)'] };
  } else if (close < priorLow && volOk && trending && valid(rsi14) && rsi14 > 20 && (!a || priorLow - close <= a)) {
    out.breakout = { action: 'sell', confidence: clamp(0.6 + (adxMinus > adxPlus ? 0.1 : 0) + (bear > 0 ? 0.1 : 0), 0, 1), reasons: [`Close below the 20-bar low at ${priorLow.toPrecision(6)}`, 'Volume expanded on the break', `ADX ${adx.toFixed(1)} confirms trend strength`, 'Price is close to the breakout level (not over-extended)'] };
  } else {
    out.breakout = hold(['No confirmed range break with volume']);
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
  if (valid(ema20) && valid(ind.atr14) && ind.atr14 > 0) {
    const stretch = (close - ema20) / ind.atr14;
    if (stretch <= -1.5) add(0.1, 'Price stretched more than 1.5 ATR below the fast average');
    else if (stretch >= 1.5) add(-0.1, 'Price stretched more than 1.5 ATR above the fast average');
  }
  if (bull > 0) add(Math.min(0.15, bull * 0.2), 'Bullish candle pattern');
  if (bear > 0) add(-Math.min(0.15, bear * 0.2), 'Bearish candle pattern');
  if (valid(ind.atr14)) {
    const nearSupport = supports.some((s) => close - s <= ind.atr14 * 0.5 && close - s >= 0);
    const nearResistance = resistances.some((r) => r - close <= ind.atr14 * 0.5 && r - close >= 0);
    if (nearSupport && (!valid(ema50) || close > ema50)) add(0.1, 'Testing a support level from above');
    if (nearResistance && (!valid(ema50) || close < ema50)) add(-0.1, 'Testing a resistance level from below');
  }
  score = clamp(score, -1, 1);
  const trendAgrees = score > 0 ? out.trend.action !== 'sell' : out.trend.action !== 'buy';
  // Entry-location discipline: never chase a close that is more than one ATR away from the fast average.
  const stretch = valid(ema20) && valid(ind.atr14) && ind.atr14 > 0 ? (close - ema20) / ind.atr14 : 0;
  const notStretched = score > 0 ? stretch <= 1 : stretch >= -1;
  if (Math.abs(score) >= 0.45 && trendAgrees && notStretched) {
    out.confluence = { action: score > 0 ? 'buy' : 'sell', confidence: clamp(Math.abs(score) + 0.2, 0, 1), reasons: votes.slice(0, 8) };
  } else if (Math.abs(score) >= 0.6 && notStretched) {
    out.confluence = { action: score > 0 ? 'buy' : 'sell', confidence: clamp(Math.abs(score) + 0.1, 0, 1), reasons: ['Strong factor alignment despite a counter-trend strategy read', ...votes.slice(0, 7)] };
  } else {
    out.confluence = hold([Math.abs(score) < 0.45 ? `Score ${score.toFixed(2)} is below the ±0.45 entry threshold` : notStretched ? 'Factor alignment is not confirmed by the trend read' : 'Price is stretched away from the fast average — waiting for a pullback', ...votes.slice(0, 5)]);
  }
  return { signals: out, score, votes };
}

function attachPlans(candles: Candle[], ind: IndicatorSnapshot, signals: Record<StrategyId, Signal>, atrStopMult: number, rr: number): void {
  for (const id of Object.keys(signals) as StrategyId[]) {
    const s = signals[id];
    if (s.action === 'hold') continue;
    let targets: number[] | undefined;
    if (id === 'mean-reversion') {
      // Target the middle of the bands first and the opposite band second; fall back to R multiples
      // when the bands would not pay a positive reward (e.g. a close already back above the mid-line).
      const mid = ind.bbMid;
      const far = s.action === 'buy' ? ind.bbUpper : ind.bbLower;
      if (valid(mid) && (s.action === 'buy' ? mid > ind.close : mid < ind.close)) {
        targets = [mid, ...(valid(far) ? [far] : [])];
      }
    }
    const plan = buildPlan(s.action, candles, ind, { atrStopMult: id === 'mean-reversion' ? Math.max(atrStopMult, 1.5) : atrStopMult, rr, targets });
    if (!Number.isFinite(plan.stop) || plan.riskDistance <= 0) {
      signals[id] = { action: 'hold', confidence: 0, reasons: ['Invalid stop distance'] };
      continue;
    }
    s.stop = plan.stop;
    s.targets = plan.targets.filter((t, i, arr) => valid(t) && (i === 0 || t !== arr[0]));
  }
}

export function evaluate(candles: Candle[], opts: { atrStopMult: number; rr: number }): Eval | null {
  const ind = computeSnapshot(candles);
  if (!ind) return null;
  const patterns = detectPatterns(candles);
  const { supports, resistances } = swingLevels(candles, ind.atr14);
  const { signals, score, votes } = strategySignals(candles, ind, patterns, supports, resistances);
  attachPlans(candles, ind, signals, opts.atrStopMult, opts.rr);
  return { ind, patterns, supports, resistances, score, votes, signals };
}

const fmt = (v: number, digits = 5) => (valid(v) ? v.toPrecision(digits) : 'n/a');

export function analyze(symbol: string, timeframe: Timeframe, candles: Candle[], opts: { atrStopMult: number; rr: number }): Analysis | null {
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
    `Momentum: RSI ${fmt(ind.rsi14, 3)}, MACD histogram ${ind.macdHist >= 0 ? 'positive' : 'negative'} (${ind.macdHist.toExponential(2)}), ROC(10) ${fmt(ind.roc10, 3)}%.`,
    `Volatility: ATR ${fmt(ind.atr14)} per bar (${fmt((ind.atr14 / ind.close) * 100, 3)}% of price); Bollinger width ${fmt(ind.bbWidth * 100, 3)}%.`,
    `Stochastic %K/${fmt(ind.stochK, 3)} %D/${fmt(ind.stochD, 3)}; VWAP ${fmt(ind.vwap)} (${ind.close >= ind.vwap ? 'price above' : 'price below'}).`,
    `Volume: ${valid(ind.volumeSma20) && ind.volumeSma20 > 0 ? `${((last.volume / ind.volumeSma20) * 100).toFixed(0)}% of the 20-bar average` : 'no volume data'}.`,
    ev.supports.length ? `Support: ${ev.supports.map((s) => fmt(s)).join(', ')}.` : 'Support: no confirmed swing lows below price in the loaded window.',
    ev.resistances.length ? `Resistance: ${ev.resistances.map((r) => fmt(r)).join(', ')}.` : 'Resistance: no confirmed swing highs above price in the loaded window.',
    Object.keys(pivots).length ? `Daily pivots: P ${fmt(pivots.P)}, R1 ${fmt(pivots.R1)}, S1 ${fmt(pivots.S1)}.` : 'Daily pivots: not enough data for a prior session.',
    ev.patterns.length ? `Candlesticks: ${ev.patterns.map((p) => `${p.name} (${p.bias})`).join(', ')}.` : 'Candlesticks: no named pattern on the last bars.',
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
    score: ev.score,
    signals: ev.signals,
    summary,
  };
}

export { WARMUP };
