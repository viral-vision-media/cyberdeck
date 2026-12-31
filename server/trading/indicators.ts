// Technical indicators. Every function returns an array aligned with its input
// (NaN while the look-back window is not complete) so series can be compared index-by-index.
import type { Candle } from './types.js';

const sum = (a: number[], from: number, to: number): number => {
  let s = 0;
  for (let i = from; i <= to; i++) s += a[i];
  return s;
};

/** Last non-NaN value of a series (undefined when the series never produced a value). */
export function last<T>(series: readonly (T | undefined)[]): T | undefined {
  for (let i = series.length - 1; i >= 0; i--) {
    const v = series[i];
    if (v !== undefined && !Number.isNaN(v as unknown as number)) return v;
  }
  return undefined;
}

export function sma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0 || values.length < period) return out;
  let running = sum(values, 0, period - 1);
  out[period - 1] = running / period;
  for (let i = period; i < values.length; i++) {
    running += values[i] - values[i - period];
    out[i] = running / period;
  }
  return out;
}

/** Standard EMA seeded with the simple average of the first `period` values. */
export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  out[period - 1] = sum(values, 0, period - 1) / period;
  for (let i = period; i < values.length; i++) out[i] = values[i] * k + out[i - 1] * (1 - k);
  return out;
}

/** Wilder's RSI. */
export function rsi(closes: number[], period = 14): number[] {
  const out = new Array<number>(closes.length).fill(NaN);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export interface Macd {
  macd: number[];
  signal: number[];
  histogram: number[];
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): Macd {
  const fastE = ema(closes, fast);
  const slowE = ema(closes, slow);
  const line = closes.map((_, i) => fastE[i] - slowE[i]);
  const signal = new Array<number>(closes.length).fill(NaN);
  // The signal line is an EMA of the MACD line, starting at the first valid MACD value.
  let start = -1;
  for (let i = 0; i < line.length; i++) {
    if (!Number.isNaN(line[i])) {
      start = i;
      break;
    }
  }
  if (start >= 0 && closes.length - start >= signalPeriod) {
    const k = 2 / (signalPeriod + 1);
    signal[start + signalPeriod - 1] = sum(line, start, start + signalPeriod - 1) / signalPeriod;
    for (let i = start + signalPeriod; i < line.length; i++) signal[i] = line[i] * k + signal[i - 1] * (1 - k);
  }
  const histogram = line.map((v, i) => v - signal[i]);
  return { macd: line, signal, histogram };
}

export interface Bollinger {
  upper: number[];
  lower: number[];
  middle: number[];
  width: number[];
}

export function bollinger(closes: number[], period = 20, mult = 2): Bollinger {
  const middle = sma(closes, period);
  const upper = new Array<number>(closes.length).fill(NaN);
  const lower = new Array<number>(closes.length).fill(NaN);
  const width = new Array<number>(closes.length).fill(NaN);
  for (let i = period - 1; i < closes.length; i++) {
    const m = middle[i];
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) variance += (closes[j] - m) ** 2;
    const sd = Math.sqrt(variance / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
    width[i] = m !== 0 ? (upper[i] - lower[i]) / m : 0;
  }
  return { upper, lower, middle, width };
}

/** Wilder's Average True Range. */
export function atr(candles: Candle[], period = 14): number[] {
  const out = new Array<number>(candles.length).fill(NaN);
  if (candles.length <= period) return out;
  const tr = new Array<number>(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    tr[i] = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  let a = sum(tr, 1, period) / period;
  out[period] = a;
  for (let i = period + 1; i < candles.length; i++) {
    a = (a * (period - 1) + tr[i]) / period;
    out[i] = a;
  }
  return out;
}

export interface Stochastic {
  k: number[];
  d: number[];
}

/** Slow stochastic (%K smoothed by `smooth`, %D = SMA of the smoothed %K). */
export function stoch(candles: Candle[], period = 14, smooth = 3, dPeriod = 3): Stochastic {
  const raw = new Array<number>(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      hi = Math.max(hi, candles[j].high);
      lo = Math.min(lo, candles[j].low);
    }
    raw[i] = hi === lo ? 50 : (100 * (candles[i].close - lo)) / (hi - lo);
  }
  const k: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i < period - 1 + smooth - 1) {
      k.push(NaN);
      continue;
    }
    k.push(sum(raw, i - smooth + 1, i) / smooth);
  }
  const d = new Array<number>(candles.length).fill(NaN);
  for (let i = period - 1 + smooth - 1 + dPeriod - 1; i < candles.length; i++) d[i] = sum(k, i - dPeriod + 1, i) / dPeriod;
  return { k, d };
}

export interface Adx {
  adx: number[];
  plus: number[];
  minus: number[];
}

/** Wilder's Directional Movement Index. */
export function adx(candles: Candle[], period = 14): Adx {
  const n = candles.length;
  const plus = new Array<number>(n).fill(NaN);
  const minus = new Array<number>(n).fill(NaN);
  const adxLine = new Array<number>(n).fill(NaN);
  if (n <= 2 * period) return { adx: adxLine, plus, minus };
  const tr = new Array<number>(n).fill(0);
  const pdm = new Array<number>(n).fill(0);
  const mdm = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const up = c.high - p.high;
    const down = p.low - c.low;
    pdm[i] = up > down && up > 0 ? up : 0;
    mdm[i] = down > up && down > 0 ? down : 0;
    tr[i] = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  let sTr = sum(tr, 1, period);
  let sPdm = sum(pdm, 1, period);
  let sMdm = sum(mdm, 1, period);
  const dx: number[] = [];
  const pushDi = (idx: number) => {
    plus[idx] = sTr === 0 ? 0 : (100 * sPdm) / sTr;
    minus[idx] = sTr === 0 ? 0 : (100 * sMdm) / sTr;
    const denom = plus[idx] + minus[idx];
    dx.push(denom === 0 ? 0 : (100 * Math.abs(plus[idx] - minus[idx])) / denom);
  };
  pushDi(period);
  for (let i = period + 1; i < n; i++) {
    sTr = sTr - sTr / period + tr[i];
    sPdm = sPdm - sPdm / period + pdm[i];
    sMdm = sMdm - sMdm / period + mdm[i];
    pushDi(i);
    if (i < 2 * period - 1) continue;
    if (i === 2 * period - 1) {
      // First value = average of the last `period` DX values, then Wilder smoothing.
      let mean = 0;
      for (let j = dx.length - period; j < dx.length; j++) mean += dx[j];
      adxLine[i] = mean / period;
    } else {
      adxLine[i] = (adxLine[i - 1] * (period - 1) + dx[dx.length - 1]) / period;
    }
  }
  return { adx: adxLine, plus, minus };
}

/** Volume-weighted average price over the loaded window (resets with the window). */
export function vwap(candles: Candle[]): number {
  let pv = 0;
  let v = 0;
  for (const c of candles) {
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * c.volume;
    v += c.volume;
  }
  return v === 0 ? (candles.length ? candles[candles.length - 1].close : NaN) : pv / v;
}

/** Rate of change in percent over `period` bars. */
export function roc(closes: number[], period: number): number {
  const n = closes.length;
  if (n <= period || closes[n - 1 - period] === 0) return NaN;
  return ((closes[n - 1] - closes[n - 1 - period]) / closes[n - 1 - period]) * 100;
}

export function highest(values: number[], count: number, endIndex = values.length - 1): number {
  let h = -Infinity;
  for (let i = Math.max(0, endIndex - count + 1); i <= endIndex; i++) h = Math.max(h, values[i]);
  return h;
}

export function lowest(values: number[], count: number, endIndex = values.length - 1): number {
  let l = Infinity;
  for (let i = Math.max(0, endIndex - count + 1); i <= endIndex; i++) l = Math.min(l, values[i]);
  return l;
}
