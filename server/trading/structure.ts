// Market structure: swing points, an extended candlestick pattern library, RSI/MACD divergences
// and higher-high / lower-low structure. Pure functions, no I/O.
import { macd, rsi } from './indicators.js';
import type { Candle, Divergence, MarketStructure, Pattern } from './types.js';

export interface Swing {
  index: number;
  price: number;
  kind: 'high' | 'low';
}

export function swingPoints(candles: Candle[], wing = 3): Swing[] {
  const out: Swing[] = [];
  for (let i = wing; i < candles.length - wing; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= wing; j++) {
      if (candles[i].high <= candles[i - j].high || candles[i].high < candles[i + j].high) isHigh = false;
      if (candles[i].low >= candles[i - j].low || candles[i].low > candles[i + j].low) isLow = false;
    }
    if (isHigh) out.push({ index: i, price: candles[i].high, kind: 'high' });
    if (isLow) out.push({ index: i, price: candles[i].low, kind: 'low' });
  }
  return out;
}

const body = (c: Candle) => Math.abs(c.close - c.open);
const range = (c: Candle) => Math.max(c.high - c.low, 1e-12);
const green = (c: Candle) => c.close > c.open;
const red = (c: Candle) => c.close < c.open;
const upperWick = (c: Candle) => c.high - Math.max(c.open, c.close);
const lowerWick = (c: Candle) => Math.min(c.open, c.close) - c.low;

/** Candlestick patterns on the last five bars. Sorted by confidence, capped at six. */
export function detectPatterns(candles: Candle[], swings: Swing[] = swingPoints(candles)): Pattern[] {
  const n = candles.length;
  if (n < 5) return [];
  const out: Pattern[] = [];
  const c1 = candles[n - 1];
  const c2 = candles[n - 2];
  const c3 = candles[n - 3];
  const c4 = candles[n - 4];
  const c5 = candles[n - 5];
  const push = (name: string, bias: Pattern['bias'], confidence: number) => out.push({ name, bias, confidence });

  // Engulfing
  if (green(c1) && red(c2) && c1.close >= c2.open && c1.open <= c2.close && body(c1) >= body(c2) * 1.05) push('Bullish engulfing', 'bullish', 0.7);
  else if (red(c1) && green(c2) && c1.open >= c2.close && c1.close <= c2.open && body(c1) >= body(c2) * 1.05) push('Bearish engulfing', 'bearish', 0.7);
  // Hammer / shooting star / doji family
  if (body(c1) > 0 && lowerWick(c1) >= 2 * body(c1) && upperWick(c1) <= body(c1) * 0.6 && lowerWick(c1) >= range(c1) * 0.5) push('Hammer', 'bullish', 0.6);
  else if (body(c1) > 0 && upperWick(c1) >= 2 * body(c1) && lowerWick(c1) <= body(c1) * 0.6 && upperWick(c1) >= range(c1) * 0.5) push('Shooting star', 'bearish', 0.6);
  else if (body(c1) <= range(c1) * 0.1) {
    if (lowerWick(c1) >= range(c1) * 0.6) push('Dragonfly doji', 'bullish', 0.5);
    else if (upperWick(c1) >= range(c1) * 0.6) push('Gravestone doji', 'bearish', 0.5);
    else push('Doji', 'neutral', 0.4);
  } else if (body(c1) <= range(c1) * 0.3) push('Spinning top', 'neutral', 0.3);
  if (body(c1) >= range(c1) * 0.9) push(green(c1) ? 'Bullish marubozu' : 'Bearish marubozu', green(c1) ? 'bullish' : 'bearish', 0.55);
  // Harami and piercing / dark cloud
  if (red(c2) && body(c2) >= range(c2) * 0.5 && green(c1) && c1.open > c2.close && c1.close < c2.open && body(c1) <= body(c2) * 0.6) push('Bullish harami', 'bullish', 0.5);
  else if (green(c2) && body(c2) >= range(c2) * 0.5 && red(c1) && c1.open < c2.close && c1.close > c2.open && body(c1) <= body(c2) * 0.6) push('Bearish harami', 'bearish', 0.5);
  const mid2 = (c2.open + c2.close) / 2;
  if (red(c2) && green(c1) && c1.open < c2.low && c1.close > mid2 && c1.close < c2.open) push('Piercing line', 'bullish', 0.6);
  else if (green(c2) && red(c1) && c1.open > c2.high && c1.close < mid2 && c1.close > c2.open) push('Dark cloud cover', 'bearish', 0.6);
  // Tweezers: two bars sharing almost the same extreme, opposite colours.
  const near = (a: number, b: number) => Math.abs(a - b) <= range(c1) * 0.1;
  if (red(c2) && green(c1) && near(c1.low, c2.low)) push('Tweezer bottom', 'bullish', 0.5);
  else if (green(c2) && red(c1) && near(c1.high, c2.high)) push('Tweezer top', 'bearish', 0.5);
  if (c1.high < c2.high && c1.low > c2.low) push('Inside bar', 'neutral', 0.4);
  // Three-bar patterns
  const strong = (c: Candle, g: boolean) => (g ? green(c) : red(c)) && body(c) >= range(c) * 0.6;
  if (strong(c1, true) && strong(c2, true) && strong(c3, true) && c1.close > c2.close && c2.close > c3.close) push('Three white soldiers', 'bullish', 0.65);
  else if (strong(c1, false) && strong(c2, false) && strong(c3, false) && c1.close < c2.close && c2.close < c3.close) push('Three black crows', 'bearish', 0.65);
  if (red(c3) && body(c3) >= range(c3) * 0.6 && body(c2) <= body(c3) * 0.35 && green(c1) && c1.close > (c3.open + c3.close) / 2) push('Morning star', 'bullish', 0.6);
  else if (green(c3) && body(c3) >= range(c3) * 0.6 && body(c2) <= body(c3) * 0.35 && red(c1) && c1.close < (c3.open + c3.close) / 2) push('Evening star', 'bearish', 0.6);
  // Three inside up / down: harami followed by a confirming candle.
  if (red(c3) && green(c2) && c2.open > c3.close && c2.close < c3.open && green(c1) && c1.close > c2.close) push('Three inside up', 'bullish', 0.6);
  else if (green(c3) && red(c2) && c2.open < c3.close && c2.close > c3.open && red(c1) && c1.close < c2.close) push('Three inside down', 'bearish', 0.6);
  // Rising / falling three methods: strong candle, three small counter-trend candles inside it, then continuation.
  const inside = (small: Candle, big: Candle) => small.high <= big.high && small.low >= big.low;
  if (green(c5) && body(c5) >= range(c5) * 0.6 && red(c4) && red(c3) && red(c2) && inside(c4, c5) && inside(c3, c5) && inside(c2, c5) && green(c1) && c1.close > c5.close) push('Rising three methods', 'bullish', 0.65);
  else if (red(c5) && body(c5) >= range(c5) * 0.6 && green(c4) && green(c3) && green(c2) && inside(c4, c5) && inside(c3, c5) && inside(c2, c5) && red(c1) && c1.close < c5.close) push('Falling three methods', 'bearish', 0.65);
  // Break of structure against the last confirmed swing.
  const lastHigh = [...swings].reverse().find((s) => s.kind === 'high' && s.index < n - 1);
  const lastLow = [...swings].reverse().find((s) => s.kind === 'low' && s.index < n - 1);
  if (lastHigh && c1.close > lastHigh.price) push('Break above the last swing high', 'bullish', 0.6);
  else if (lastLow && c1.close < lastLow.price) push('Break below the last swing low', 'bearish', 0.6);
  return out.sort((a, b) => b.confidence - a.confidence).slice(0, 6);
}

/**
 * Classic divergences: price makes a lower low while the oscillator makes a higher low (bullish),
 * or price makes a higher high while the oscillator makes a lower high (bearish).
 */
export function detectDivergences(candles: Candle[], swings: Swing[], lookback = 90): Divergence[] {
  const n = candles.length;
  if (n < 30) return [];
  const closes = candles.map((c) => c.close);
  const oscillators: Array<{ name: Divergence['indicator']; series: number[] }> = [
    { name: 'RSI', series: rsi(closes, 14) },
    { name: 'MACD', series: macd(closes).histogram },
  ];
  const out: Divergence[] = [];
  const lows = swings.filter((s) => s.kind === 'low' && s.index >= n - lookback && s.index < n - 2);
  const highs = swings.filter((s) => s.kind === 'high' && s.index >= n - lookback && s.index < n - 2);
  for (const { name, series } of oscillators) {
    for (let b = 1; b < lows.length; b++) {
      const a = lows[b - 1];
      const z = lows[b];
      if (n - 1 - z.index > 14) continue; // only recent divergences matter
      if (z.price >= a.price) continue;
      const oa = series[a.index];
      const oz = series[z.index];
      if (!Number.isFinite(oa) || !Number.isFinite(oz)) continue;
      if (name === 'RSI' && oz <= oa + 1) continue;
      if (name === 'MACD' && oz <= oa) continue;
      const strength = Math.min(1, (Math.abs(oz - oa) / (name === 'RSI' ? 20 : Math.max(1e-9, Math.abs(oa) * 2))) * 0.7 + 0.3);
      out.push({ kind: 'bullish', indicator: name, firstTime: candles[a.index].time, secondTime: candles[z.index].time, strength, detail: `${name} bullish divergence: lower low in price (${z.price.toPrecision(6)}) with a higher low in ${name}` });
      break;
    }
    for (let b = 1; b < highs.length; b++) {
      const a = highs[b - 1];
      const z = highs[b];
      if (n - 1 - z.index > 14) continue;
      if (z.price <= a.price) continue;
      const oa = series[a.index];
      const oz = series[z.index];
      if (!Number.isFinite(oa) || !Number.isFinite(oz)) continue;
      if (name === 'RSI' && oz >= oa - 1) continue;
      if (name === 'MACD' && oz >= oa) continue;
      const strength = Math.min(1, (Math.abs(oa - oz) / (name === 'RSI' ? 20 : Math.max(1e-9, Math.abs(oa) * 2))) * 0.7 + 0.3);
      out.push({ kind: 'bearish', indicator: name, firstTime: candles[a.index].time, secondTime: candles[z.index].time, strength, detail: `${name} bearish divergence: higher high in price (${z.price.toPrecision(6)}) with a lower high in ${name}` });
      break;
    }
  }
  return out.sort((a, b) => b.strength - a.strength);
}

/** Higher-high / lower-low classification of the most recent swings. */
export function marketStructure(candles: Candle[], swings: Swing[]): MarketStructure {
  const n = candles.length;
  const highs = swings.filter((s) => s.kind === 'high');
  const lows = swings.filter((s) => s.kind === 'low');
  const labels: string[] = [];
  // Swings within 0.1% count as equal: a range of matching highs and lows is not a trend.
  const classify = (later: number, earlier: number, upLabel: string, downLabel: string) => (later > earlier * 1.001 ? upLabel : later < earlier * 0.999 ? downLabel : 'EQ');
  for (let i = 1; i < highs.length; i++) labels.push(classify(highs[i].price, highs[i - 1].price, 'HH', 'LH'));
  for (let i = 1; i < lows.length; i++) labels.push(classify(lows[i].price, lows[i - 1].price, 'HL', 'LL'));
  const lastHigh = highs[highs.length - 1];
  const lastLow = lows[lows.length - 1];
  const prevHigh = highs[highs.length - 2];
  const prevLow = lows[lows.length - 2];
  let state: MarketStructure['state'] = 'range';
  if (lastHigh && prevHigh && lastLow && prevLow) {
    const hh = lastHigh.price > prevHigh.price * 1.001;
    const lh = lastHigh.price < prevHigh.price * 0.999;
    const hl = lastLow.price > prevLow.price * 1.001;
    const ll = lastLow.price < prevLow.price * 0.999;
    if (hh && hl) state = 'uptrend';
    else if (lh && ll) state = 'downtrend';
  }
  const close = candles[n - 1].close;
  let note = state === 'uptrend' ? 'Higher highs and higher lows' : state === 'downtrend' ? 'Lower highs and lower lows' : 'Mixed swings: no clear structure';
  if (lastHigh && close > lastHigh.price) note += `; price closed above the last swing high (${lastHigh.price.toPrecision(6)})`;
  if (lastLow && close < lastLow.price) note += `; price closed below the last swing low (${lastLow.price.toPrecision(6)})`;
  return { state, lastSwingHigh: lastHigh ? { price: lastHigh.price, index: lastHigh.index } : undefined, lastSwingLow: lastLow ? { price: lastLow.price, index: lastLow.index } : undefined, labels: labels.slice(-6), note };
}
