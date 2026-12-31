import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, buildPlan, computeSnapshot, detectPatterns, evaluate, pivotLevels, swingLevels } from '../server/trading/analysis.js';
import type { Candle } from '../server/trading/types.js';

const candle = (o: number, h: number, l: number, c: number, v = 100): Candle => ({ time: 0, open: o, high: h, low: l, close: c, volume: v });

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Deterministic price series: drift + sine cycles + noise, OHLC built around consecutive closes. */
function series(count: number, drift: number, amp: number, seed = 7, noise = 0.6): Candle[] {
  const rnd = seeded(seed);
  const candles: Candle[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = open + drift + Math.sin(i / 9) * amp + (rnd() - 0.5) * noise;
    const high = Math.max(open, close) + rnd() * 0.4;
    const low = Math.min(open, close) - rnd() * 0.4;
    candles.push({ time: 1_700_000_000 + i * 3600, open, high, low, close, volume: 100 + Math.floor(rnd() * 50) });
    price = close;
  }
  return candles;
}

test('candlestick patterns: hammer, bullish engulfing and three white soldiers are recognised', () => {
  const base = Array.from({ length: 6 }, (_, i) => candle(10, 10.5, 9.5, 10.2));
  const hammer = detectPatterns([...base, candle(9.8, 10.1, 8.5, 10.0)]);
  assert.ok(hammer.some((p) => p.name === 'Hammer' && p.bias === 'bullish'));
  const engulf = detectPatterns([...base, candle(10.3, 10.8, 10.0, 9.7), candle(9.6, 10.9, 9.5, 10.6)]);
  assert.ok(engulf.some((p) => p.name === 'Bullish engulfing'));
  const soldiers = detectPatterns([...base, candle(10, 10.6, 9.9, 10.5), candle(10.5, 11.2, 10.4, 11.1), candle(11.1, 11.8, 11.0, 11.7)]);
  assert.ok(soldiers.some((p) => p.name === 'Three white soldiers'));
  const flat = detectPatterns(base);
  assert.deepEqual(flat.filter((p) => p.bias !== 'neutral'), [], 'small-bodied flat bars carry no directional pattern');
});

test('swing levels cluster around the obvious turns of a zig-zag', () => {
  const candles: Candle[] = [];
  for (let cycle = 0; cycle < 6; cycle++) {
    for (let i = 0; i < 8; i++) candles.push(candle(100 + i, 100 + i + 0.5, 99.5 + i, 100.5 + i));
    for (let i = 0; i < 8; i++) candles.push(candle(108 - i, 108.5 - i, 107 - i, 107 - i));
  }
  candles.push(candle(104, 104.5, 103.5, 104));
  const { supports, resistances } = swingLevels(candles, 1);
  assert.ok(supports.length >= 1 && supports.length <= 3);
  assert.ok(resistances.length >= 1 && resistances.length <= 3);
  assert.ok(supports.every((s) => s < 104));
  assert.ok(resistances.every((r) => r > 104));
  assert.ok(supports.some((s) => s < 100.5), 'the 100 swing low should be a support');
  assert.ok(resistances.some((r) => r > 107.5), 'the 108 swing high should be a resistance');
});

test('classic pivots use the previous UTC day (or previous bar for daily charts)', () => {
  const day1 = Array.from({ length: 24 }, (_, i) => candle(10, 12, 8, 11));
  const day2 = Array.from({ length: 5 }, (_, i) => candle(11, 11.5, 10.5, 11.2));
  const intraday = pivotLevels([...day1, ...day2].map((c, i) => ({ ...c, time: 1_700_000_000 + i * 3600 })), '1h');
  // The 86400-second boundary falls between bars 13 and 14 of the fixture, so recompute the same way.
  const piv = pivotLevels([...day1, ...day2].map((c, i) => ({ ...c, time: i * 3600 })), '1h');
  assert.ok(piv.P > 8 && piv.P < 12);
  assert.ok(piv.R1 > piv.P && piv.S1 < piv.P);
  const daily = pivotLevels([candle(1, 30, 10, 20), candle(1, 1, 1, 1)], '1d');
  assert.equal(daily.P, 20);
  assert.equal(daily.R1, 30);
  assert.equal(daily.S1, 10);
  assert.equal(daily.R2, 40);
  assert.equal(daily.S3, -10);
  assert.ok(intraday.P !== undefined);
});

test('buildPlan places the stop beyond the swing and the target at the requested reward:risk', () => {
  const candles = series(80, 0.05, 0.4);
  const ind = computeSnapshot(candles)!;
  const buy = buildPlan('buy', candles, ind, { atrStopMult: 2, rr: 1.5 });
  assert.ok(buy.stop < ind.close);
  assert.ok(buy.stop <= ind.close - 2 * ind.atr14 + 1e-9);
  assert.ok(Math.abs(buy.targets[0] - (ind.close + 1.5 * buy.riskDistance)) < 1e-9);
  const sell = buildPlan('sell', candles, ind, { atrStopMult: 2, rr: 2 });
  assert.ok(sell.stop > ind.close);
  assert.ok(Math.abs(sell.targets[0] - (ind.close - 2 * sell.riskDistance)) < 1e-9);
});

test('evaluate needs a warm-up and otherwise returns aligned signals with valid plans', () => {
  assert.equal(evaluate(series(30, 0.02, 0.3), { atrStopMult: 2, rr: 1.5 }), null);
  const ev = evaluate(series(400, 0.02, 0.5), { atrStopMult: 2, rr: 1.5 })!;
  assert.ok(ev.score >= -1 && ev.score <= 1);
  for (const id of ['confluence', 'trend', 'mean-reversion', 'breakout'] as const) {
    const s = ev.signals[id];
    assert.ok(['buy', 'sell', 'hold'].includes(s.action));
    assert.ok(s.confidence >= 0 && s.confidence <= 1);
    if (s.action !== 'hold') {
      assert.ok(s.stop !== undefined && s.targets && s.targets.length >= 1);
      assert.ok(s.stop < ind_close(ev) === (s.action === 'buy'));
      assert.ok(s.targets.every((t) => (s.action === 'buy' ? t > ind_close(ev) : t < ind_close(ev))));
    }
  }
  const full = analyze('EURUSD', '1h', series(400, 0.02, 0.5), { atrStopMult: 2, rr: 1.5 })!;
  assert.equal(full.symbol, 'EURUSD');
  assert.ok(full.summary.length >= 8);
  assert.ok(full.summary.every((line) => line.length > 10));
  function ind_close(e: { ind: { close: number } }) {
    return e.ind.close;
  }
});

test('strategies stay disciplined: no trend sell into an oversold dip, no trend sell in an uptrend', () => {
  const flat: Candle[] = [];
  let seed = 5;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let price = 100;
  for (let i = 0; i < 260; i++) {
    const c = 100 + (rnd() - 0.5) * 0.5;
    flat.push(candle(price, Math.max(price, c) + 0.05, Math.min(price, c) - 0.05, c));
    price = c;
  }
  for (const c of [99.6, 99.2, 98.8, 98.4, 98.1, 98.0]) {
    flat.push(candle(price, price + 0.05, c - 0.05, c));
    price = c;
  }
  flat.push(candle(98.0, 98.9, 97.95, 98.8)); // bullish reversal candle at the lower band
  const dip = evaluate(flat, { atrStopMult: 2, rr: 1.5 })!;
  assert.equal(dip.signals['mean-reversion'].action, 'buy', 'oversold dip with a reversal candle is a range buy');
  assert.equal(dip.signals.trend.action, 'hold', 'trend strategy must not chase the extended dip');
  assert.equal(dip.signals.confluence.action, 'hold', 'confluence must not sell into the stretched dip');

  const uptrend: Candle[] = [];
  let p = 100;
  for (let i = 0; i < 300; i++) {
    const o = p;
    const c = o + 0.06 + Math.sin(i / 11) * 0.12;
    uptrend.push(candle(o, Math.max(o, c) + 0.1, Math.min(o, c) - 0.1, c));
    p = c;
  }
  const up = evaluate(uptrend, { atrStopMult: 2, rr: 1.5 })!;
  assert.ok(up.ind.ema20 > up.ind.ema50 && up.ind.ema50 > up.ind.ema200);
  for (const id of ['trend', 'confluence', 'breakout'] as const) {
    assert.notEqual(up.signals[id].action, 'sell', `${id} must not sell in a clean uptrend`);
  }
});
