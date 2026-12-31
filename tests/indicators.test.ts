import assert from 'node:assert/strict';
import test from 'node:test';
import { adx, atr, bollinger, ema, highest, last, lowest, macd, roc, rsi, sma, stoch, vwap } from '../server/trading/indicators.js';
import type { Candle } from '../server/trading/types.js';

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

function candle(o: number, h: number, l: number, c: number, v = 1): Candle {
  return { time: 0, open: o, high: h, low: l, close: c, volume: v };
}

test('sma and ema align with their input and use the documented seeding', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2), [NaN, 1.5, 2.5, 3.5]);
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.ok(Number.isNaN(e[0]) && Number.isNaN(e[1]));
  near(e[2], 2);
  near(e[3], 3);
  near(e[4], 4);
  assert.equal(sma([1, 2], 5).length, 2);
});

test('rsi is 100 for an uninterrupted rise, 0 for an uninterrupted fall and 50 for a balanced zig-zag', () => {
  const rising = Array.from({ length: 30 }, (_, i) => 100 + i);
  const falling = rising.slice().reverse();
  near(rsi(rising, 14)[29], 100);
  near(rsi(falling, 14)[29], 0);
  // Hand-checked Wilder recursion with period 2: changes +1, -1, +1 → 50, then 75.
  const zig = [1, 2, 1, 2];
  const z = rsi(zig, 2);
  assert.ok(Number.isNaN(z[1]));
  near(z[2], 50);
  near(z[3], 75);
  const noisy = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 4 + (i % 7) * 0.1);
  const r = rsi(noisy, 14);
  assert.ok(r.every((v, i) => i < 14 ? Number.isNaN(v) : v >= 0 && v <= 100));
});

test('macd line equals ema(fast) - ema(slow) and the signal seeds with its simple average', () => {
  const closes = Array.from({ length: 80 }, (_, i) => 50 + Math.sin(i / 6) * 5 + i * 0.2);
  const { macd: line, signal, histogram } = macd(closes);
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  for (const i of [26, 40, 79]) near(line[i], fast[i] - slow[i]);
  assert.ok(Number.isNaN(signal[32]));
  let seed = 0;
  for (let i = 25; i <= 33; i++) seed += line[i];
  near(signal[33], seed / 9);
  near(histogram[79], line[79] - signal[79]);
});

test('bollinger bands collapse on a flat series and widen with volatility', () => {
  const flat = bollinger(new Array(30).fill(5));
  near(flat.upper[29], 5);
  near(flat.lower[29], 5);
  near(flat.width[29], 0);
  const wavy = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 4 : 6));
  const b = bollinger(wavy);
  near(b.middle[29], 5);
  near(b.upper[29], 7);
  near(b.lower[29], 3);
});

test('atr is the true range average when there are no gaps', () => {
  const candles = Array.from({ length: 40 }, (_, i) => candle(i + 1, i + 3, i + 1, i + 2));
  near(atr(candles, 14)[39], 2);
  assert.ok(Number.isNaN(atr(candles, 14)[13]));
});

test('stochastic reads 0 at the bottom and 100 at the top of its window', () => {
  const candles: Candle[] = [];
  for (let i = 0; i < 30; i++) candles.push(candle(10, 11, 9, 11)); // closing at the top
  candles.push(candle(10, 11, 9, 9)); // close at the low
  const s = stoch(candles, 14, 3, 3);
  near(s.k[30], 200 / 3); // average of 100, 100, 0
  candles[30] = candle(10, 11, 9, 11);
  near(stoch(candles, 14, 3, 3).k[30], 100);
});

test('adx reaches 100 for a perfectly one-directional series', () => {
  const candles = Array.from({ length: 60 }, (_, i) => candle(i, i + 2, i, i + 1));
  const a = adx(candles, 14);
  assert.ok(Number.isNaN(a.adx[20]));
  near(a.adx[59], 100);
  near(a.plus[59], 50); // +DM is 1 per bar while the true range is 2
  near(a.minus[59], 0);
});

test('vwap weights typical price by volume; roc, highest, lowest and last behave as documented', () => {
  const candles = [candle(1, 3, 1, 2, 3), candle(3, 5, 3, 4, 1)];
  // typical prices 2 and 4, volumes 3 and 1 → (6 + 4) / 4
  near(vwap(candles), 2.5);
  near(roc([10, 11, 12], 2), 20);
  assert.ok(Number.isNaN(roc([10, 5], 2)));
  equal(highest([1, 5, 3], 2, 2), 5);
  equal(lowest([4, 5, 3], 3), 3);
  equal(last([NaN, NaN, 7]), 7);
  equal(last([NaN]), undefined);
  function equal<T>(a: T | undefined, b: T | undefined) {
    assert.deepEqual(a, b);
  }
});

test('extended indicators: donchian, williams %R, CCI, MFI, OBV, stoch RSI keep their documented ranges', async () => {
  const ext = await import('../server/trading/indicators.js');
  const rising = Array.from({ length: 80 }, (_, i) => candle(i + 1, i + 3, i, i + 2, 10 + i));
  const d = ext.donchian(rising, 20);
  assert.equal(d.upper[79], 82); // highest high of the last 20 bars: (79-19..79) → 79+3 = 82
  assert.equal(d.lower[79], 60);
  assert.ok(Number.isNaN(d.upper[18]));
  const wr = ext.williamsR(rising, 14);
  assert.ok(wr[79] > -40 && wr[79] <= 0, `williams %R in an uptrend near the top: ${wr[79]}`);
  const c = ext.cci(rising, 20);
  assert.ok(c[79] > 0);
  const m = ext.mfi(rising, 14);
  assert.equal(m[79], 100, 'every bar up with volume → MFI 100');
  const o = ext.obv(rising);
  assert.equal(o[79], 3950, 'every bar closes higher, so all volume (10 + i per bar) is counted positive');
  const sr = ext.stochRsi(rising.map((x) => x.close), 14, 14, 3);
  assert.ok(Number.isNaN(sr[26]) && sr[79] === 0.5, `RSI pinned at 100 has no range → stoch RSI falls back to 0.5 (got ${sr[79]})`);
});

test('ichimoku, parabolic SAR and supertrend agree with the direction of clean trends', async () => {
  const ext = await import('../server/trading/indicators.js');
  const up = Array.from({ length: 120 }, (_, i) => candle(100 + i, 101.5 + i, 99.5 + i, 101 + i, 10));
  const ich = ext.ichimoku(up);
  assert.ok(ich.tenkan[119] > ich.kijun[119], 'tenkan above kijun in an uptrend');
  assert.ok(ich.senkouA[119] > ich.senkouB[119], 'bullish cloud');
  assert.equal(ich.chikouAbove, true);
  const p = ext.psar(up);
  assert.equal(p.trend[119], 1);
  assert.ok(p.value.slice(3).every((v, i) => v <= up[i + 3].low + 1e-9), 'SAR stays at or below the lows while up');
  const st = ext.supertrend(up);
  assert.equal(st.direction[119], 1);
  assert.ok(st.value[119] < up[119].close);
  const down = up.slice().reverse().map((c, i) => ({ ...c, time: i }));
  assert.equal(ext.psar(down).trend[119], -1);
  assert.equal(ext.supertrend(down).direction[119], -1);
  assert.equal(ext.ichimoku(down).chikouAbove, false);
});

test('percentileRank locates extremes in a series', async () => {
  const ext = await import('../server/trading/indicators.js');
  const s = Array.from({ length: 60 }, (_, i) => i);
  assert.equal(ext.percentileRank(s, 50), 1);
  assert.equal(ext.percentileRank(s.slice().reverse(), 50), 1 / 50 + 0, 'lowest value sits at the 2nd percentile');
  assert.ok(Number.isNaN(ext.percentileRank([1, 2, 3])));
});
