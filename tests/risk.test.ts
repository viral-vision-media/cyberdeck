import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CONFIG, LIMITS, assertAccountTradeable, checkLimits, manageStop, partialCloseDecision, roundLots, sanitizeConfig, sizePosition } from '../server/trading/risk.js';
import type { SymbolInfo } from '../server/trading/types.js';

const info = (over: Partial<SymbolInfo> = {}): SymbolInfo => ({
  symbol: 'EURUSD',
  digits: 5,
  point: 0.00001,
  tickSize: 0.00001,
  tickValue: 1,
  contractSize: 100000,
  volumeMin: 0.01,
  volumeMax: 100,
  volumeStep: 0.01,
  stopsLevelPoints: 20,
  spreadPoints: 12,
  ...over,
});

test('sanitizeConfig clamps every number to the server-side limits and drops junk', () => {
  const c = sanitizeConfig({ riskPct: 50, rr: -3, symbols: ['eurusd', 'XAUUSD', 'bad symbol!', 'eurusd'], maxPositions: 99, timeframe: '2h', strategy: 'martingale', broker: 'mt5', aiMode: 'yolo', sessionStartHour: 20, sessionEndHour: 8 });
  assert.equal(c.riskPct, LIMITS.riskPct.max);
  assert.equal(c.rr, LIMITS.rr.min);
  assert.deepEqual(c.symbols, ['EURUSD', 'XAUUSD']);
  assert.equal(c.maxPositions, LIMITS.maxPositions.max);
  assert.equal(c.timeframe, DEFAULT_CONFIG.timeframe);
  assert.equal(c.strategy, DEFAULT_CONFIG.strategy);
  assert.equal(c.broker, 'mt5');
  assert.equal(c.aiMode, DEFAULT_CONFIG.aiMode);
  assert.equal(c.sessionStartHour, 0, 'a reversed session window falls back to all hours');
  assert.deepEqual(sanitizeConfig(null), DEFAULT_CONFIG);
  assert.deepEqual(sanitizeConfig('nope'), DEFAULT_CONFIG);
});

test('roundLots steps down to the broker volume step', () => {
  assert.equal(roundLots(0.137, 0.01, 0.01, 100), 0.13);
  assert.equal(roundLots(0.199, 0.01, 0.01, 100), 0.19);
  assert.equal(roundLots(0.004, 0.01, 0.01, 100), 0);
  assert.equal(roundLots(7.777, 0.1, 0.1, 5), 5);
  assert.equal(roundLots(3.14159, 0.001, 0.001, 100), 3.141);
});

test('sizePosition risks the configured percentage and refuses when the minimum lot is too large', () => {
  // EURUSD: one point (0.00001) is worth 1 USD per lot, so a 50-pip stop risks 500 USD per lot.
  const r = sizePosition({ balance: 10000, riskPct: 1, entry: 1.1, stop: 1.095, info: info() });
  assert.equal(r.ok, true);
  assert.equal(r.lots, 0.2);
  assert.ok(Math.abs(r.estimatedRisk - 100) < 1e-9);
  // A 5-pip stop risks 50 USD per lot → 100 USD of risk buys 2 lots.
  assert.equal(sizePosition({ balance: 10000, riskPct: 1, entry: 1.1, stop: 1.0995, info: info() }).lots, 2);
  // Minimum lot too big: a 1 USD budget cannot buy a 0.01 lot that risks 5 USD.
  const refused = sizePosition({ balance: 100, riskPct: 1, entry: 1.1, stop: 1.095, info: info() });
  assert.equal(refused.ok, false);
  assert.match(String(refused.reason), /minimum lot/i);
  // Slight overshoot (within 150% of the budget) is allowed with the minimum lot: 4 USD budget vs 5 USD risk.
  const minLot = sizePosition({ balance: 400, riskPct: 1, entry: 1.1, stop: 1.095, info: info() });
  assert.equal(minLot.ok, true);
  assert.equal(minLot.lots, 0.01);
  assert.equal(sizePosition({ balance: 300, riskPct: 1, entry: 1.1, stop: 1.095, info: info() }).ok, false);
  assert.equal(sizePosition({ balance: 10000, riskPct: 1, entry: 1.1, stop: 1.1, info: info() }).ok, false);
  assert.equal(sizePosition({ balance: 10000, riskPct: 1, entry: 1.1, stop: 1.09, info: info({ tickValue: 0 }) }).ok, false);
  // Crypto-style symbol: one unit per lot; a 1200-point stop on 60000 risks 1200 per unit → 100 USD buys 0.083 units.
  const crypto = sizePosition({ balance: 10000, riskPct: 1, entry: 60000, stop: 58800, info: info({ tickSize: 0.01, tickValue: 0.01, contractSize: 1, volumeMin: 0.001, volumeStep: 0.001 }) });
  assert.equal(crypto.ok, true);
  assert.equal(crypto.lots, 0.083);
});

test('checkLimits blocks on positions, session, spread, cooldown, daily loss and drawdown', () => {
  const now = new Date('2026-06-01T12:00:00Z');
  const base = { config: DEFAULT_CONFIG, equity: 10000, balance: 10000, dayStartEquity: 10000, peakEquity: 10200, openPositions: 0, symbolPositions: 0, spreadPoints: 10, consecutiveLosses: 0, cooldownUntil: 0, now };
  assert.deepEqual(checkLimits(base), { ok: true });
  assert.match((checkLimits({ ...base, openPositions: 3 }) as { reason: string }).reason, /Maximum open positions/);
  assert.match((checkLimits({ ...base, symbolPositions: 1 }) as { reason: string }).reason, /this symbol/);
  assert.match((checkLimits({ ...base, spreadPoints: 40 }) as { reason: string }).reason, /Spread/);
  const evening = { ...base, config: { ...DEFAULT_CONFIG, sessionStartHour: 13, sessionEndHour: 24 } };
  assert.match((checkLimits(evening) as { reason: string }).reason, /session/);
  assert.match((checkLimits({ ...base, consecutiveLosses: 3, cooldownUntil: now.getTime() + 60000 }) as { reason: string }).reason, /Cooling down/);
  assert.equal(checkLimits({ ...base, consecutiveLosses: 3, cooldownUntil: now.getTime() - 1 }).ok, true, 'an expired cooldown no longer blocks');
  const daily = checkLimits({ ...base, equity: 9700 }) as { reason: string; halt?: boolean };
  assert.match(daily.reason, /Daily loss limit/);
  assert.equal(daily.halt, true);
  const fromPeak = { ...base, dayStartEquity: 9200 };
  const dd = checkLimits({ ...fromPeak, equity: 9179 }) as { reason: string };
  assert.match(dd.reason, /Drawdown limit/);
  assert.equal(checkLimits({ ...fromPeak, equity: 9181 }).ok, true);
});

test('manageStop moves to break-even at 1R and trails without ever loosening the stop', () => {
  const opts = { breakeven: true, trailing: true };
  assert.equal(manageStop('buy', 100, 95, 104, 5, 1, opts).changed, false, 'below 1R: untouched');
  const be = manageStop('buy', 100, 95, 105, 5, 1, opts);
  assert.equal(be.changed, true);
  assert.equal(be.sl, 103.5, 'at 1R the trailing stop (price - 1.5 ATR) is already tighter than break-even');
  const onlyBe = manageStop('buy', 100, 95, 105, 5, 1, { breakeven: true, trailing: false });
  assert.ok(onlyBe.changed && onlyBe.sl >= 100 && onlyBe.sl < 100.2);
  const trail = manageStop('buy', 100, be.sl, 108, 5, 1, opts);
  assert.equal(trail.sl, 106.5);
  assert.equal(manageStop('buy', 100, 106.5, 104, 5, 1, opts).sl, 106.5, 'price falling back does not lower the stop');
  const short = manageStop('sell', 100, 105, 95, 5, 1, opts);
  assert.ok(short.changed && short.sl === 96.5);
  assert.equal(manageStop('sell', 100, short.sl, 92, 5, 1, opts).sl, 93.5);
  assert.equal(manageStop('buy', 100, 95, 105, 5, 1, { breakeven: false, trailing: false }).changed, false);
});

test('real-money accounts stay locked until explicitly unlocked', () => {
  assert.equal(assertAccountTradeable({ tradeMode: 'real' }, false).ok, false);
  assert.equal(assertAccountTradeable({ tradeMode: 'real' }, true).ok, true);
  assert.equal(assertAccountTradeable({ tradeMode: 'demo' }, false).ok, true);
  assert.equal(assertAccountTradeable({ tradeMode: 'contest' }, false).ok, true);
});

test('v1.2 trade management: configurable triggers, partial profits, daily limits, volatility and news filters', () => {
  const c = sanitizeConfig({ partialPct: 95, trailAtrMult: 99, stopType: 'percent', stopPct: 50, newsBlackoutMin: -5, maxTradesPerDay: 3.7 });
  assert.equal(c.partialPct, LIMITS.partialPct.max);
  assert.equal(c.trailAtrMult, LIMITS.trailAtrMult.max);
  assert.equal(c.stopType, 'percent');
  assert.equal(c.stopPct, LIMITS.stopPct.max);
  assert.equal(c.newsBlackoutMin, 0);
  assert.equal(c.maxTradesPerDay, 4);
  assert.equal(sanitizeConfig({}).stopType, 'blend');
  // Later break-even trigger: untouched at 1R, moved at 1.5R.
  assert.equal(manageStop('buy', 100, 95, 105, 5, 1, { breakeven: true, trailing: false, breakevenTriggerR: 1.5 }).changed, false);
  assert.ok(manageStop('buy', 100, 95, 107.6, 5, 1, { breakeven: true, trailing: false, breakevenTriggerR: 1.5 }).changed);
  // Wider trailing distance.
  assert.equal(manageStop('buy', 100, 100.1, 108, 5, 1, { breakeven: true, trailing: true, trailAtrMult: 3 }).sl, 105);
  const infoSmall = info({ volumeMin: 0.01, volumeStep: 0.01 });
  const p = partialCloseDecision({ side: 'buy', openPrice: 100, volume: 0.2, price: 105, initialRisk: 5, alreadyReduced: false }, { partialClose: true, partialPct: 50, partialTriggerR: 1 }, infoSmall);
  assert.deepEqual(p, { close: true, lots: 0.1, reason: 'Banking 50% after 1R' });
  assert.equal(partialCloseDecision({ side: 'buy', openPrice: 100, volume: 0.2, price: 104, initialRisk: 5, alreadyReduced: false }, { partialClose: true, partialPct: 50, partialTriggerR: 1 }, infoSmall).close, false);
  assert.equal(partialCloseDecision({ side: 'buy', openPrice: 100, volume: 0.2, price: 105, initialRisk: 5, alreadyReduced: true }, { partialClose: true, partialPct: 50, partialTriggerR: 1 }, infoSmall).close, false, 'a position is reduced only once');
  assert.equal(partialCloseDecision({ side: 'sell', openPrice: 100, volume: 0.01, price: 95, initialRisk: 5, alreadyReduced: false }, { partialClose: true, partialPct: 50, partialTriggerR: 1 }, infoSmall).close, false, 'too small to split');
  assert.equal(partialCloseDecision({ side: 'buy', openPrice: 100, volume: 0.2, price: 105, initialRisk: 5, alreadyReduced: false }, { partialClose: false, partialPct: 50, partialTriggerR: 1 }, infoSmall).close, false);
  const now = new Date('2026-06-01T12:00:00Z');
  const base = { config: DEFAULT_CONFIG, equity: 10000, balance: 10000, dayStartEquity: 10000, peakEquity: 10000, openPositions: 0, symbolPositions: 0, spreadPoints: 10, consecutiveLosses: 0, cooldownUntil: 0, now };
  const cfg = { ...DEFAULT_CONFIG, maxTradesPerDay: 2, minAtrPct: 0.5, maxAtrPct: 4, maxDailyProfitPct: 1, newsBlackoutMin: 30 };
  assert.match((checkLimits({ ...base, config: cfg, tradesToday: 2 }) as { reason: string }).reason, /Daily trade limit/);
  assert.match((checkLimits({ ...base, config: cfg, atrPct: 0.2 }) as { reason: string }).reason, /too low/);
  assert.match((checkLimits({ ...base, config: cfg, atrPct: 9 }) as { reason: string }).reason, /too high/);
  assert.match((checkLimits({ ...base, config: cfg, newsRisk: true }) as { reason: string }).reason, /news blackout/);
  assert.match((checkLimits({ ...base, config: cfg, equity: 10105 }) as { reason: string }).reason, /Daily profit target/);
  assert.equal(checkLimits({ ...base, config: cfg, tradesToday: 1, atrPct: 1.2, newsRisk: false, equity: 10050 }).ok, true);
});
