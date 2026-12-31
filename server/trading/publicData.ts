// Public market data for paper trading (no account needed): Binance spot REST, read-only, key-less.
import type { Candle, SymbolInfo, Tick, Timeframe } from './types.js';

const BASE = process.env.CYBERDECK_PUBLIC_DATA_URL || 'https://api.binance.com';
const INTERVALS: Partial<Record<Timeframe, string>> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w' };

export const PAPER_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'AVAXUSDT', 'LINKUSDT', 'EURUSDT'];

export class PublicDataError extends Error {}

const SYMBOL_RE = /^[A-Z0-9]{4,20}$/;

async function getJson(path: string, timeoutMs = 12_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new PublicDataError(`Public data source answered ${res.status}`);
    return await res.json();
  } catch (err) {
    if (err instanceof PublicDataError) throw err;
    throw new PublicDataError(`Public data source unreachable (${err instanceof Error ? err.message : 'network error'})`);
  } finally {
    clearTimeout(timer);
  }
}

const validSymbol = (symbol: string): string => {
  const s = String(symbol || '').trim().toUpperCase();
  if (!SYMBOL_RE.test(s)) throw new PublicDataError(`"${symbol}" is not a valid paper symbol`);
  return s;
};

export async function publicRates(symbol: string, timeframe: Timeframe, count = 400): Promise<Candle[]> {
  const sym = validSymbol(symbol);
  const interval = INTERVALS[timeframe];
  if (!interval) throw new PublicDataError(`Timeframe ${timeframe} is not available from the public data source`);
  const rows = (await getJson(`/api/v3/klines?symbol=${sym}&interval=${interval}&limit=${Math.min(1000, Math.max(1, count))}`)) as unknown[];
  const out: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const num = (v: unknown) => Number(v);
    const c = { time: Math.floor(num(row[0]) / 1000), open: num(row[1]), high: num(row[2]), low: num(row[3]), close: num(row[4]), volume: num(row[5]) };
    if (![c.time, c.open, c.high, c.low, c.close].every(Number.isFinite)) continue;
    out.push(c);
  }
  return out;
}

export async function publicTick(symbol: string): Promise<Tick> {
  const sym = validSymbol(symbol);
  try {
    const t = (await getJson(`/api/v3/ticker/bookTicker?symbol=${sym}`)) as { bidPrice?: string; askPrice?: string };
    const bid = Number(t.bidPrice);
    const ask = Number(t.askPrice);
    if (bid > 0 && ask > 0) return { bid, ask, time: Math.floor(Date.now() / 1000) };
  } catch {
    /* fall through to the kline close */
  }
  const rates = await publicRates(sym, '1m', 1);
  const last = rates[rates.length - 1]?.close ?? 0;
  if (!(last > 0)) throw new PublicDataError(`No price for ${sym}`);
  return { bid: last, ask: last, time: Math.floor(Date.now() / 1000) };
}

/** Paper symbols trade in units: one lot = one unit, so tick value equals the point size. */
export function paperSymbolInfo(symbol: string, price: number, spreadBps = 2): SymbolInfo {
  const digits = price < 1 ? 6 : price < 100 ? 4 : 2;
  const point = Number(`1e-${digits}`);
  return {
    symbol,
    digits,
    point,
    tickSize: point,
    tickValue: point,
    contractSize: 1,
    volumeMin: 0.001,
    volumeMax: 1_000_000,
    volumeStep: 0.001,
    stopsLevelPoints: 0,
    spreadPoints: Math.max(1, Math.round(((spreadBps / 10_000) * price) / point)),
  };
}

export async function publicSymbolInfo(symbol: string): Promise<SymbolInfo> {
  const sym = validSymbol(symbol);
  const tick = await publicTick(sym);
  return paperSymbolInfo(sym, tick.bid, Math.max(0, ((tick.ask - tick.bid) / tick.bid) * 10_000));
}
