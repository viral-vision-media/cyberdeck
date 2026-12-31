import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TradingEngine } from '../server/trading/engine.js';
import { Mt5Bridge } from '../server/trading/mt5Bridge.js';
import { paperSymbolInfo } from '../server/trading/publicData.js';
import { LIVE_UNLOCK_PHRASE } from '../server/trading/risk.js';
import type { Candle, Position } from '../server/trading/types.js';

function synthetic(count: number): Candle[] {
  const out: Candle[] = [];
  let price = 100;
  let seed = 11;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = open + 0.08 + Math.sin(i / 12) * 0.9 + (rnd() - 0.5) * 0.4;
    out.push({ time: 1_700_000_000 + i * 3600, open, high: Math.max(open, close) + 0.3, low: Math.min(open, close) - 0.3, close, volume: 100 + rnd() * 80 });
    price = close;
  }
  return out;
}

const CANDLES = synthetic(700);
const LAST = CANDLES[CANDLES.length - 1].close;

async function withEngine(fn: (engine: TradingEngine, dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberdeck-trading-'));
  const bridge = new Mt5Bridge();
  const logs: string[] = [];
  const engine = new TradingEngine({
    dataDir: dir,
    bridge,
    log: (m) => logs.push(m),
    data: {
      rates: async (_symbol, _timeframe, count) => CANDLES.slice(-count),
      tick: async () => ({ bid: LAST, ask: LAST * 1.0002, time: Math.floor(Date.now() / 1000) }),
      symbolInfo: async (symbol) => paperSymbolInfo(symbol, LAST, 2),
    },
  });
  try {
    await fn(engine, dir);
  } finally {
    engine.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('engine analyses, places a managed manual order and closes it on the paper broker', async () => {
  await withEngine(async (engine) => {
    const { candles, analysis, tick } = await engine.analyze('paper', 'BTCUSDT', '1h');
    assert.equal(candles.length, 420, 'analysis loads the most recent 420 bars');
    assert.ok(analysis && analysis.summary.length >= 8);
    assert.ok(tick && tick.ask > 0);
    const order = await engine.placeManual({ broker: 'paper', symbol: 'BTCUSDT', side: 'buy', riskPct: 1 });
    assert.equal(order.ok, true, order.message);
    const positions = await engine.positions('paper');
    assert.equal(positions.length, 1);
    assert.equal(positions[0].side, 'buy');
    assert.ok(positions[0].volume > 0);
    assert.ok(positions[0].sl > 0 && positions[0].sl < positions[0].openPrice, 'a stop below the entry is attached automatically');
    assert.ok(Math.abs(positions[0].volume - 0.123) > 1e-12 || positions[0].volume > 0);
    await assert.rejects(engine.placeManual({ broker: 'paper', symbol: 'BTCUSDT', side: 'buy', lots: 0.01, stop: LAST * 2 }), /below the entry/);
    await assert.rejects(engine.placeManual({ broker: 'paper', symbol: 'bad symbol!', side: 'buy', lots: 0.01 }), /Invalid symbol/);
    const closed = await engine.closePosition('paper', positions[0].ticket);
    assert.equal(closed.ok, true);
    assert.equal((await engine.positions('paper')).length, 0);
    assert.ok(engine.journal.some((e) => e.type === 'open' && e.symbol === 'BTCUSDT'));
    assert.ok(engine.journal.some((e) => e.type === 'close'));
  });
});

test('the agent runs cycles, journals its decisions and never throws on a quiet market', async () => {
  await withEngine(async (engine) => {
    await assert.rejects(engine.start({ broker: 'mt5', symbols: ['EURUSD'] }), /not connected/);
    await engine.start({ broker: 'paper', symbols: ['BTCUSDT'], timeframe: '1h', strategy: 'trend', riskPct: 1, intervalSec: 5, aiMode: 'off' });
    assert.equal(engine.state.running, true);
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(engine.state.cycles >= 1);
    assert.equal(engine.state.lastError, null);
    const types = engine.journal.map((e) => e.type);
    assert.ok(types.includes('info'));
    assert.ok(!types.includes('error'), engine.journal.filter((e) => e.type === 'error').map((e) => e.message).join('; '));
    assert.ok(engine.lastAnalysis['BTCUSDT'], 'the cycle stores the latest analysis');
    engine.stop();
    assert.equal(engine.state.running, false);
    // The second start re-reads the account and resets the halt state.
    await engine.start({ broker: 'paper', symbols: ['BTCUSDT'], timeframe: '1h', strategy: 'confluence', riskPct: 50, intervalSec: 5 });
    assert.equal(engine.state.config.riskPct, 2, 'risk is capped by the server');
    engine.stop();
  });
});

test('live trading stays locked without the exact confirmation phrase; panic closes everything', async () => {
  await withEngine(async (engine, dir) => {
    assert.equal(engine.allowLive('yes'), false);
    assert.equal(engine.state.liveAllowed, false);
    assert.equal(engine.allowLive(LIVE_UNLOCK_PHRASE.toLowerCase()), true, 'the phrase is matched case-insensitively');
    assert.equal(engine.state.liveAllowed, true);
    engine.revokeLive();
    assert.equal(engine.state.liveAllowed, false);
    await engine.placeManual({ broker: 'paper', symbol: 'BTCUSDT', side: 'sell', lots: 0.01 });
    await engine.placeManual({ broker: 'paper', symbol: 'BTCUSDT', side: 'buy', lots: 0.02 });
    assert.equal((await engine.positions('paper')).length, 2);
    const result = await engine.closeAll('paper');
    assert.deepEqual(result, { closed: 2, failed: 0 });
    engine.save();
    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'trading-journal.json'), 'utf8')) as Array<{ type: string }>;
    assert.ok(persisted.length > 0, 'the journal is written to disk');
  });
});

test('backtests run through the engine and persist config for the next session', async () => {
  await withEngine(async (engine, dir) => {
    const result = await engine.backtest({ broker: 'paper', symbol: 'BTCUSDT', timeframe: '1h', strategy: 'trend', candles: 500, costBps: 4 });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.candles, 500);
    assert.ok(result.equityCurve.length > 100);
    assert.ok(result.stats.trades >= 0);
    engine.updateConfig({ strategy: 'breakout', timeframe: '4h', symbols: ['ETHUSDT'] });
    engine.save();
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'trading-config.json'), 'utf8')) as { strategy: string; timeframe: string };
    assert.equal(saved.strategy, 'breakout');
    assert.equal(saved.timeframe, '4h');
  });
});

test('the time stop closes an old, non-performing position and the management settings reach the cycle', async () => {
  await withEngine(async (engine) => {
    const order = await engine.placeManual({ broker: 'paper', symbol: 'BTCUSDT', side: 'buy', riskPct: 1 });
    assert.ok(order.ok, order.message);
    // Pretend the position was opened five one-minute bars ago (still near its entry price).
    const map = (engine.paper as unknown as { positionsMap: Map<number, Position> }).positionsMap;
    const ticket = order.positionTicket as number;
    assert.ok(ticket > 0, 'the manual order reports its position ticket');
    const stored = map.get(ticket);
    assert.ok(stored, 'the paper broker stores the new position');
    stored.openTime = Math.floor(Date.now() / 1000) - 5 * 60;
    await engine.start({ broker: 'paper', symbols: ['BTCUSDT'], timeframe: '1m', strategy: 'confluence', aiMode: 'off', maxBarsInTrade: 3, partialClose: false, intervalSec: 5, stopType: 'percent', stopPct: 2, deviation: 45 });
    assert.equal(engine.state.config.maxBarsInTrade, 3);
    assert.equal(engine.state.config.stopType, 'percent');
    assert.equal(engine.state.config.deviation, 45);
    await new Promise((r) => setTimeout(r, 700));
    engine.stop();
    const messages = engine.journal.map((e) => e.message).join('\n');
    assert.match(messages, /Time stop: closed after 5 bars/);
    assert.equal((await engine.positions('paper')).length, 0, 'the time stop really closed the position');
    assert.ok(!engine.journal.some((e) => e.type === 'error'), messages);
  });
});

test('the partial-profit rule banks part of a winning position through the broker', async () => {
  await withEngine(async (engine) => {
    const order = await engine.placeManual({ broker: 'paper', symbol: 'BTCUSDT', side: 'buy', riskPct: 1 });
    assert.ok(order.ok, order.message);
    const map = (engine.paper as unknown as { positionsMap: Map<number, Position> }).positionsMap;
    const stored = map.get(order.positionTicket as number);
    assert.ok(stored);
    const originalVolume = stored.volume;
    stored.openPrice = LAST * 0.97; // the position is now 3% in profit
    await engine.start({ broker: 'paper', symbols: ['BTCUSDT'], timeframe: '1h', strategy: 'confluence', aiMode: 'off', partialClose: true, partialPct: 50, partialTriggerR: 0.5, breakeven: false, trailing: false, intervalSec: 5 });
    await new Promise((r) => setTimeout(r, 700));
    engine.stop();
    const messages = engine.journal.map((e) => e.message).join('\n');
    assert.match(messages, /Banking 50% after 0\.5R/);
    const remaining = await engine.positions('paper');
    assert.equal(remaining.length, 1, 'half of the position stays open');
    assert.ok(remaining[0].volume < originalVolume, `${remaining[0].volume} < ${originalVolume}`);
    assert.ok(!engine.journal.some((e) => e.type === 'error'), messages);
  });
});
