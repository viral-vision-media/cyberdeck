import assert from 'node:assert/strict';
import test from 'node:test';
import { classifySymbol, getFundamentals, normalizeCalendar, scoreCrypto, blendScores, fundamentalNote, type CryptoMetrics } from '../server/trading/fundamentals.js';

const now = Math.floor(Date.parse('2026-12-31T12:00:00Z') / 1000);
const metrics = (over: Partial<CryptoMetrics>): CryptoMetrics => ({ fearGreed: 50, fearGreedLabel: 'Neutral', fearGreedAvg7: 50, fundingRatePct: 0.01, annualizedFundingPct: 10.95, openInterest: 100, openInterestChange24hPct: 1, longShortRatio: 1.2, takerBuySell1h: 1, takerBuySell24h: 1, volume24hQuote: 1e9, priceChange24hPct: 1, ...over });

test('symbol classification maps pairs, metals, indices and unknown symbols to their calendar currencies', () => {
  assert.deepEqual(classifySymbol('BTCUSDT'), { assetClass: 'crypto', currencies: ['USD'] });
  assert.deepEqual(classifySymbol('ethusdt'), { assetClass: 'crypto', currencies: ['USD'] });
  assert.deepEqual(classifySymbol('EURUSD'), { assetClass: 'forex', currencies: ['EUR', 'USD'] });
  assert.deepEqual(classifySymbol('XAUUSD'), { assetClass: 'metal', currencies: ['USD'] });
  assert.deepEqual(classifySymbol('GER40'), { assetClass: 'index', currencies: ['EUR'] });
  assert.deepEqual(classifySymbol('JP225'), { assetClass: 'index', currencies: ['JPY', 'HKD'] });
  assert.deepEqual(classifySymbol('FOOBAR'), { assetClass: 'other', currencies: [] });
});

test('calendar events normalise from MetaTrader-style and Finnhub-style payloads', () => {
  const mt5 = normalizeCalendar([{ time: now + 3600, currency: 'USD', name: 'ISM Manufacturing PMI', importance: 3, actual: 48.2, forecast: 49.1, previous: 48.7 }, { time: now, currency: 'EUR', name: 'German Retail Sales', importance: 0 }]);
  assert.equal(mt5.length, 2);
  assert.equal(mt5[0].currency, 'EUR', 'sorted by time');
  assert.equal(mt5[0].importance, 'low', 'MetaTrader code 0 (none) is treated as low');
  assert.equal(mt5[1].importance, 'high', 'MetaTrader code 3 is high');
  assert.equal(mt5[1].actual, 48.2);
  assert.equal(normalizeCalendar([{ time: now, currency: 'USD', name: 'x', importance: 'high' }])[0].importance, 'high', 'the bridge sends words');
  assert.equal(normalizeCalendar([{ time: now, currency: 'USD', name: 'x', importance: 2 }])[0].importance, 'medium');
  const finnhub = normalizeCalendar([{ country: 'US', event: 'Initial Jobless Claims', impact: 'medium', time: '2026-12-31 13:30:00' }]);
  assert.equal(finnhub[0].currency, 'US');
  assert.equal(finnhub[0].importance, 'medium');
  assert.ok(Math.abs(finnhub[0].time - Date.parse('2026-12-31T13:30:00Z') / 1000) < 1, 'string times are parsed as UTC');
  assert.deepEqual(normalizeCalendar('nope'), []);
  assert.deepEqual(normalizeCalendar([{ currency: 'USD' }]), [], 'events without a name or time are dropped');
});

test('the sentiment score is contrarian at extremes and follows order flow in between', () => {
  assert.equal(scoreCrypto(metrics({ fearGreed: 80, fearGreedLabel: 'Extreme Greed' })).score, -0.25);
  assert.equal(scoreCrypto(metrics({ fearGreed: 12, fearGreedLabel: 'Extreme Fear' })).score, 0.25);
  const crowded = scoreCrypto(metrics({ annualizedFundingPct: 60, longShortRatio: 3.4, takerBuySell24h: 0.9 }));
  assert.ok(Math.abs(crowded.score - (-0.3 - 0.2 - 0.15)) < 1e-9);
  const calm = scoreCrypto(metrics({}));
  assert.equal(calm.score, 0);
  assert.ok(calm.votes.some((v) => v.includes('neutral')));
  const flow = scoreCrypto(metrics({ takerBuySell24h: 1.2, openInterestChange24hPct: 5, priceChange24hPct: 2 }));
  assert.equal(flow.score, 0.25);
});

test('fundamentals assembly flags the news blackout window and reports missing data honestly', async () => {
  const base = { fearGreed: async () => ({ value: 80, label: 'Extreme Greed', avg7: 70 }), derivatives: async () => ({ fundingRatePct: 0.01, annualizedFundingPct: 11, openInterest: 1, openInterestChange24hPct: 0, longShortRatio: 1, takerBuySell1h: 1, takerBuySell24h: 1, volume24hQuote: 1, priceChange24hPct: 0 }), now: () => now * 1000 };
  const soon = await getFundamentals('BTCUSDT', { ...base, calendar: async () => [{ time: now + 20 * 60, currency: 'USD', name: 'Nonfarm Payrolls', importance: 'high' }] });
  assert.equal(soon.newsRisk, true);
  assert.equal(soon.minutesToHighImpact, 20);
  assert.equal(soon.score, -0.25);
  assert.ok(soon.summary.some((l) => l.includes('NEWS BLACKOUT')));
  assert.deepEqual(soon.currencies, ['USD']);
  const justPassed = await getFundamentals('BTCUSDT', { ...base, calendar: async () => [{ time: now - 10 * 60, currency: 'USD', name: 'CPI', importance: 'high' }] });
  assert.equal(justPassed.newsRisk, true);
  assert.equal(justPassed.minutesToHighImpact, -10);
  const quiet = await getFundamentals('EURUSD', { ...base, calendar: async () => [] });
  assert.equal(quiet.newsRisk, false);
  assert.equal(quiet.crypto, null);
  assert.ok(quiet.summary.some((l) => l.includes('not available')));
  const far = await getFundamentals('EURUSD', { ...base, calendar: async () => [{ time: now + 5 * 3600, currency: 'EUR', name: 'ECB Rate Decision', importance: 'high' }] });
  assert.equal(far.newsRisk, false);
  assert.equal(far.minutesToHighImpact, 300);
  assert.ok(far.sources.includes('Economic calendar provider'));
});

test('scores blend without flipping the technical direction and notes describe the bias', () => {
  assert.equal(blendScores(0.6, null), 0.6);
  const bearish = { score: -0.5 } as never;
  assert.ok(blendScores(0.6, bearish) < 0.6 && blendScores(0.6, bearish) > 0);
  assert.ok(blendScores(0, bearish) < 0, 'with no technical score the sentiment decides the sign');
  const note = fundamentalNote({ score: 0.4, summary: ['a'] } as never, 'sell');
  assert.ok(note.includes('supportive of longs') && note.includes('against this short'));
  assert.equal(fundamentalNote(null, 'buy'), 'No fundamental data.');
});
