import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, evaluate, higherTimeframe, swingPoints } from '../server/trading/analysis.js';
import { computeSnapshot } from '../server/trading/analysis.js';
import { detectDivergences, detectPatterns, marketStructure } from '../server/trading/structure.js';
import type { Candle } from '../server/trading/types.js';

const candle = (o: number, h: number, l: number, c: number, v = 100): Candle => ({ time: 0, open: o, high: h, low: l, close: c, volume: v });

/** Build a series from per-bar close changes; OHLC wrap the close path with a fixed wick. */
function path(changes: number[], start = 100): Candle[] {
  const out: Candle[] = [];
  let price = start;
  for (const d of changes) {
    const open = price;
    const close = open + d;
    out.push(candle(open, Math.max(open, close) + 0.2, Math.min(open, close) - 0.2, close));
    price = close;
  }
  return out;
}

test('extended patterns: piercing line, harami, marubozu and tweezer bottoms are recognised', () => {
  const base = Array.from({ length: 6 }, (_, i) => candle(10, 10.3, 9.7, 10 + (i % 2 ? -0.1 : 0.1)));
  const piercing = detectPatterns([...base, candle(10.4, 10.5, 9.5, 9.6), candle(9.4, 10.3, 9.3, 10.05)]);
  assert.ok(piercing.some((p) => p.name === 'Piercing line' && p.bias === 'bullish'));
  const harami = detectPatterns([...base, candle(10.4, 10.5, 9.6, 9.7), candle(9.85, 10.05, 9.8, 10.0)]);
  assert.ok(harami.some((p) => p.name === 'Bullish harami'));
  const marubozu = detectPatterns([...base, candle(10, 11, 10.02, 10.98)]);
  assert.ok(marubozu.some((p) => p.name === 'Bullish marubozu'));
  const tweezer = detectPatterns([...base, candle(10.2, 10.3, 9.5, 9.6), candle(9.7, 10.2, 9.52, 10.1)]);
  assert.ok(tweezer.some((p) => p.name === 'Tweezer bottom' && p.bias === 'bullish'));
  const darkCloud = detectPatterns([...base, candle(9.8, 10.4, 9.7, 10.3), candle(10.45, 10.5, 9.9, 10.0)]);
  assert.ok(darkCloud.some((p) => p.name === 'Dark cloud cover' && p.bias === 'bearish'));
});

test('market structure labels higher highs / higher lows as an uptrend and the reverse as a downtrend', () => {
  const up: number[] = [];
  for (let i = 0; i < 6; i++) up.push(...Array(6).fill(0.5), ...Array(5).fill(-0.2));
  const upCandles = path(up);
  const upStructure = marketStructure(upCandles, swingPoints(upCandles));
  assert.equal(upStructure.state, 'uptrend');
  assert.ok(upStructure.labels.filter((l) => l === 'HH').length >= 2 && upStructure.labels.filter((l) => l === 'HL').length >= 2);
  const downCandles = path(up.map((d) => -d));
  assert.equal(marketStructure(downCandles, swingPoints(downCandles)).state, 'downtrend');
  const range = path(Array.from({ length: 120 }, (_, i) => (i % 10 < 5 ? 0.4 : -0.4)));
  assert.equal(marketStructure(range, swingPoints(range)).state, 'range');
});

test('a lower low with a weaker RSI low is reported as a bullish divergence', () => {
  // steep decline into the first low, bounce, shallow decline into a lower low, then a lift
  const changes = [...Array(60).fill(-0.6), ...Array(10).fill(0.5), ...Array(10).fill(-0.5), ...Array(20).fill(-0.12), ...Array(7).fill(0.3)];
  const candles = path(changes, 150);
  const swings = swingPoints(candles);
  const divs = detectDivergences(candles, swings);
  assert.ok(divs.some((d) => d.kind === 'bullish' && d.indicator === 'RSI'), JSON.stringify(divs));
  assert.ok(!divs.some((d) => d.kind === 'bearish' && d.indicator === 'RSI'));
  const mirrored = path(changes.map((d) => -d), 150);
  const m = detectDivergences(mirrored, swingPoints(mirrored));
  assert.ok(m.some((d) => d.kind === 'bearish'), 'the mirrored series shows a bearish divergence');
});

test('higher timeframe read, stop types and the extended snapshot are wired into evaluate', () => {
  const up = path(Array.from({ length: 400 }, (_, i) => 0.08 + Math.sin(i / 9) * 0.3));
  const htf = higherTimeframe('4h', path(Array.from({ length: 120 }, (_, i) => 0.1 + Math.sin(i / 7) * 0.2)));
  assert.ok(htf && htf.trend === 'up');
  const ev = evaluate(up, { atrStopMult: 2, rr: 1.5, htf: { timeframe: '4h', candles: path(Array.from({ length: 120 }, (_, i) => 0.1)) } })!;
  assert.equal(ev.mtf?.trend, 'up');
  assert.ok(ev.votes.some((v) => v.includes('4h trend up')));
  const ind = ev.ind;
  for (const key of ['williamsR', 'cci', 'mfi', 'stochRsi', 'donchianUpper', 'supertrend', 'psar', 'ichimokuTenkan', 'atrPct'] as const) assert.ok(Number.isFinite(ind[key]), `${key} should be finite`);
  assert.ok(ind.supertrendDir === 1 || ind.supertrendDir === -1);
  assert.equal(ev.divergences instanceof Array, true);
  assert.ok(['uptrend', 'downtrend', 'range'].includes(ev.structure.state));
  const snapshot = computeSnapshot(up)!;
  const atrStop = buildPlan('buy', up, snapshot, { atrStopMult: 2, rr: 1.5, stopType: 'atr' });
  assert.ok(Math.abs(atrStop.riskDistance - 2 * snapshot.atr14) < 1e-9);
  const pctStop = buildPlan('buy', up, snapshot, { atrStopMult: 2, rr: 1.5, stopType: 'percent', stopPct: 2 });
  assert.ok(Math.abs(pctStop.riskDistance - snapshot.close * 0.02) < 1e-9);
  const swingStop = buildPlan('sell', up, snapshot, { atrStopMult: 2, rr: 1.5, stopType: 'swing' });
  assert.ok(swingStop.stop > snapshot.close);
});
