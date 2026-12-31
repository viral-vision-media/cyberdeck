// Fundamental analysis: economic calendar (MetaTrader's built-in calendar through the EA, or an
// optional key-based provider), crypto sentiment and derivatives positioning, and a transparent
// heuristic score. Every number keeps its source so the UI can show where it came from.
import type { Mt5Bridge } from './mt5Bridge.js';
import type { Side } from './types.js';

export interface CalendarEvent {
  time: number;
  currency: string;
  name: string;
  importance: 'high' | 'medium' | 'low';
  actual?: number;
  forecast?: number;
  previous?: number;
  country?: string;
}

export interface CryptoMetrics {
  fearGreed: number;
  fearGreedLabel: string;
  fearGreedAvg7: number;
  fundingRatePct: number;
  annualizedFundingPct: number;
  openInterest: number;
  openInterestChange24hPct: number;
  longShortRatio: number;
  takerBuySell1h: number;
  takerBuySell24h: number;
  volume24hQuote: number;
  priceChange24hPct: number;
}

export interface Fundamentals {
  symbol: string;
  assetClass: 'crypto' | 'forex' | 'metal' | 'index' | 'other';
  currencies: string[];
  asOf: number;
  calendar: CalendarEvent[];
  nextHighImpact: CalendarEvent | null;
  /** Minutes until the next high-impact event (negative when the most recent one has just passed). */
  minutesToHighImpact: number | null;
  newsRisk: boolean;
  crypto: CryptoMetrics | null;
  score: number;
  summary: string[];
  warnings: string[];
  sources: string[];
}

const FIAT = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD', 'CAD', 'CNY', 'HKD', 'SGD', 'MXN', 'ZAR', 'TRY', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'KRW', 'INR', 'BRL', 'RUB', 'ILS', 'CLP'];
const INDEX_CURRENCIES: Array<{ match: RegExp; currencies: string[] }> = [
  { match: /^(US30|NAS100|SPX500|US500|US100|US2000|DJ30|NDX|SPX)/, currencies: ['USD'] },
  { match: /^(GER40|DAX40|DE40|EU50|ESTX50|FRA40|CAC40|NL25)/, currencies: ['EUR'] },
  { match: /^(UK100|UK250|FTSE)/, currencies: ['GBP'] },
  { match: /^(JP225|NIKKEI|JPN225|HK50|HSI)/, currencies: ['JPY', 'HKD'] },
  { match: /^(AUS200|ASX200)/, currencies: ['AUD'] },
];

export function classifySymbol(symbol: string): { assetClass: Fundamentals['assetClass']; currencies: string[] } {
  const s = symbol.toUpperCase();
  const isCryptoPair = /^(BTC|ETH|SOL|BNB|XRP|DOGE|ADA|AVAX|LINK|DOT|LTC|MATIC|TRX|ATOM|NEAR|APT|ARB|OP|SUI|TON|PEPE|SHIB|BCH|UNI|AAVE|ETC|FIL|INJ|WIF|HBAR|XLM|ALGO|VET|ICP|RNDR|FET|IMX|GRT|LDO|MKR|SNX|CRV|COMP|1INCH|SAND|MANA|AXS|EGLD|FLOW|QTUM|ONT|ZIL|DOGE)[A-Z]{4}$/.test(s) || /(USDT|USDC|BUSD|FDUSD|TUSD|DAI|USDP)$/.test(s) || /^(BTC|ETH|XRP|BCH|LTC)\/?(USD|EUR)$/.test(s);
  if (isCryptoPair) return { assetClass: 'crypto', currencies: ['USD'] };
  if (/^(XAU|XAG|XPT|XPD|GOLD|SILVER)/.test(s)) return { assetClass: 'metal', currencies: ['USD'] };
  const index = INDEX_CURRENCIES.find((i) => i.match.test(s));
  if (index) return { assetClass: 'index', currencies: index.currencies };
  if (s.length >= 6) {
    const base = s.slice(0, 3);
    const quote = s.slice(3, 6);
    if (FIAT.includes(base) && FIAT.includes(quote)) return { assetClass: 'forex', currencies: [...new Set([base, quote])] };
  }
  const quote = FIAT.find((c) => s.endsWith(c));
  return { assetClass: 'other', currencies: quote ? [quote] : [] };
}

// ---------------------------------------------------------------- fetch helpers

async function fetchJson(url: string, timeoutMs = 10_000, headers: Record<string, string> = {}): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json', ...headers } });
    if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);

/** Simple TTL cache so repeated analyses do not hammer public endpoints. */
export class TtlCache<T> {
  private store = new Map<string, { at: number; value: T }>();
  constructor(private ttlMs: number) {}
  async get(key: string, loader: () => Promise<T>): Promise<T> {
    const hit = this.store.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.value;
    const value = await loader();
    this.store.set(key, { at: Date.now(), value });
    if (this.store.size > 200) this.store.delete(this.store.keys().next().value as string);
    return value;
  }
}

// ---------------------------------------------------------------- crypto sentiment

const FNG_URL = process.env.CYBERDECK_FNG_URL || 'https://api.alternative.me/fng/';
const FUTURES_URL = process.env.CYBERDECK_BINANCE_FUTURES_URL || 'https://fapi.binance.com';
const SPOT_URL = process.env.CYBERDECK_PUBLIC_DATA_URL || 'https://api.binance.com';

export async function fetchFearGreed(): Promise<{ value: number; label: string; avg7: number }> {
  const data = (await fetchJson(`${FNG_URL}?limit=8&format=json`)) as { data?: Array<{ value?: string; value_classification?: string }> };
  const rows = (data.data ?? []).map((d) => ({ value: num(d.value), label: String(d.value_classification ?? '') })).filter((d) => Number.isFinite(d.value));
  if (!rows.length) throw new Error('Fear & Greed feed returned no data');
  const avg7 = rows.slice(0, 7).reduce((a, r) => a + r.value, 0) / Math.min(7, rows.length);
  return { value: rows[0].value, label: rows[0].label, avg7 };
}

/** Binance USD-M futures positioning for a spot pair such as BTCUSDT. */
export async function fetchCryptoDerivatives(symbol: string): Promise<Omit<CryptoMetrics, 'fearGreed' | 'fearGreedLabel' | 'fearGreedAvg7'>> {
  const sym = symbol.toUpperCase().replace(/\/.*$/, '');
  const [premium, oi, oiHist, ls, taker, ticker] = await Promise.all([
    fetchJson(`${FUTURES_URL}/fapi/v1/premiumIndex?symbol=${sym}`),
    fetchJson(`${FUTURES_URL}/fapi/v1/openInterest?symbol=${sym}`),
    fetchJson(`${FUTURES_URL}/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=25`),
    fetchJson(`${FUTURES_URL}/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=1h&limit=2`),
    fetchJson(`${FUTURES_URL}/futures/data/takerlongshortRatio?symbol=${sym}&period=1h&limit=24`),
    fetchJson(`${SPOT_URL}/api/v3/ticker/24hr?symbol=${sym}`).catch(() => ({})),
  ]);
  const fundingRate = num((premium as { lastFundingRate?: string }).lastFundingRate);
  const openInterest = num((oi as { openInterest?: string }).openInterest);
  const hist = Array.isArray(oiHist) ? oiHist.map((h) => num((h as { sumOpenInterest?: string }).sumOpenInterest)) : [];
  const first = hist.find((v) => v > 0);
  const latest = hist[hist.length - 1];
  const lsRows = Array.isArray(ls) ? (ls as Array<{ longShortRatio?: string }>) : [];
  const takerRows = Array.isArray(taker) ? (taker as Array<{ buySellRatio?: string }>) : [];
  const t = ticker as { quoteVolume?: string; priceChangePercent?: string };
  return {
    fundingRatePct: Number.isFinite(fundingRate) ? fundingRate * 100 : NaN,
    annualizedFundingPct: Number.isFinite(fundingRate) ? fundingRate * 3 * 365 * 100 : NaN,
    openInterest,
    openInterestChange24hPct: first && Number.isFinite(latest) ? ((latest - first) / first) * 100 : NaN,
    longShortRatio: lsRows.length ? num(lsRows[lsRows.length - 1].longShortRatio) : NaN,
    takerBuySell1h: takerRows.length ? num(takerRows[takerRows.length - 1].buySellRatio) : NaN,
    takerBuySell24h: takerRows.length ? takerRows.reduce((a, r) => a + (num(r.buySellRatio) || 0), 0) / takerRows.length : NaN,
    volume24hQuote: num(t.quoteVolume),
    priceChange24hPct: num(t.priceChangePercent),
  };
}

// ---------------------------------------------------------------- economic calendar

/** MetaTrader importance codes are 1/2/3 (low/moderate/high); Finnhub and the bridge send words. */
const importanceOf = (v: unknown): CalendarEvent['importance'] => {
  const s = String(v ?? '').toLowerCase();
  if (v === 3 || s === 'high' || s === '3') return 'high';
  if (v === 2 || s === 'medium' || s === 'moderate' || s === '2') return 'medium';
  return 'low';
};

/** MetaTrader's built-in calendar through the Expert Advisor. */
export async function mt5Calendar(bridge: Mt5Bridge, currencies: string[], hoursAhead: number, hoursBack: number): Promise<CalendarEvent[]> {
  const r = await bridge.call<{ events?: unknown }>('calendar', { currencies: currencies.join(','), ahead: hoursAhead, back: hoursBack }, 20_000);
  return normalizeCalendar(r?.events);
}

/** Optional key-based provider for paper mode: set FINNHUB_API_KEY on the server. */
export async function finnhubCalendar(currencies: string[], daysAhead: number): Promise<CalendarEvent[]> {
  const key = (process.env.FINNHUB_API_KEY || '').trim();
  if (!key) return [];
  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
  const r = (await fetchJson(`https://finnhub.io/api/v1/calendar/economic?from=${from}&to=${to}&token=${key}`, 12_000)) as { economicCalendar?: unknown };
  return normalizeCalendar(r?.economicCalendar).filter((e) => currencies.includes(e.currency));
}

export function normalizeCalendar(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: CalendarEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const time = typeof o.time === 'string' ? Date.parse(o.time.replace(' ', 'T') + (o.time.includes('Z') || o.time.includes('+') ? '' : 'Z')) / 1000 : num(o.time);
    const currency = String(o.currency ?? o.country ?? '').toUpperCase();
    const name = String(o.name ?? o.event ?? '').trim();
    if (!Number.isFinite(time) || !currency || !name) continue;
    const actual = num(o.actual);
    const forecast = num(o.forecast);
    const previous = num(o.previous);
    out.push({ time, currency, name: name.slice(0, 120), importance: importanceOf(o.importance ?? o.impact), actual: Number.isFinite(actual) ? actual : undefined, forecast: Number.isFinite(forecast) ? forecast : undefined, previous: Number.isFinite(previous) ? previous : undefined, country: typeof o.country === 'string' ? o.country : undefined });
  }
  return out.sort((a, b) => a.time - b.time);
}

// ---------------------------------------------------------------- composite

export interface FundamentalDeps {
  bridge?: Mt5Bridge | null;
  calendar?: (currencies: string[], hoursAhead: number, hoursBack: number) => Promise<CalendarEvent[]>;
  fearGreed?: () => Promise<{ value: number; label: string; avg7: number }>;
  derivatives?: (symbol: string) => Promise<Omit<CryptoMetrics, 'fearGreed' | 'fearGreedLabel' | 'fearGreedAvg7'>>;
  now?: () => number;
}

const defaultCache = { fng: new TtlCache<{ value: number; label: string; avg7: number }>(30 * 60_000), cal: new TtlCache<CalendarEvent[]>(10 * 60_000) };

export function defaultCalendarProvider(bridge: Mt5Bridge | null): (currencies: string[], hoursAhead: number, hoursBack: number) => Promise<CalendarEvent[]> {
  return async (currencies, hoursAhead, hoursBack) => {
    if (!currencies.length) return [];
    const key = `${currencies.join(',')}:${hoursAhead}:${hoursBack}`;
    return defaultCache.cal.get(key, async () => {
      if (bridge?.status().connected) {
        try {
          return await mt5Calendar(bridge, currencies, hoursAhead, hoursBack);
        } catch (err) {
          console.warn(`[fundamentals] MT5 calendar unavailable: ${err instanceof Error ? err.message : err}`);
        }
      }
      try {
        return await finnhubCalendar(currencies, Math.ceil(hoursAhead / 24));
      } catch (err) {
        console.warn(`[fundamentals] calendar provider unavailable: ${err instanceof Error ? err.message : err}`);
        return [];
      }
    });
  };
}

/** Heuristic sentiment score in -1..1. Contrarian at extremes, trend-following for order flow. */
export function scoreCrypto(m: CryptoMetrics): { score: number; votes: string[] } {
  const votes: string[] = [];
  let score = 0;
  const add = (w: number, text: string) => {
    score += w;
    votes.push(`${w > 0 ? '+' : ''}${w.toFixed(2)} ${text}`);
  };
  if (Number.isFinite(m.annualizedFundingPct)) {
    if (m.annualizedFundingPct >= 40) add(-0.3, `Funding rate ${m.annualizedFundingPct.toFixed(0)}% annualised: longs are crowded (contrarian)`);
    else if (m.annualizedFundingPct <= -10) add(0.3, `Funding rate ${m.annualizedFundingPct.toFixed(0)}% annualised: shorts are paying (contrarian)`);
    else votes.push(`Funding rate ${m.annualizedFundingPct.toFixed(1)}% annualised: neutral`);
  }
  if (Number.isFinite(m.longShortRatio)) {
    if (m.longShortRatio >= 3) add(-0.2, `Long/short accounts ${m.longShortRatio.toFixed(2)}: crowded long`);
    else if (m.longShortRatio <= 0.6) add(0.2, `Long/short accounts ${m.longShortRatio.toFixed(2)}: crowded short`);
    else votes.push(`Long/short accounts ${m.longShortRatio.toFixed(2)}: balanced`);
  }
  if (Number.isFinite(m.fearGreed)) {
    if (m.fearGreed <= 25) add(0.25, `Fear & Greed ${m.fearGreed} (${m.fearGreedLabel}): extreme fear is historically contrarian`);
    else if (m.fearGreed >= 75) add(-0.25, `Fear & Greed ${m.fearGreed} (${m.fearGreedLabel}): extreme greed is historically contrarian`);
    else votes.push(`Fear & Greed ${m.fearGreed} (${m.fearGreedLabel}): neutral zone`);
  }
  if (Number.isFinite(m.takerBuySell24h)) {
    if (m.takerBuySell24h >= 1.08) add(0.15, `Taker buy/sell ${m.takerBuySell24h.toFixed(2)} over 24h: buyers lead`);
    else if (m.takerBuySell24h <= 0.92) add(-0.15, `Taker buy/sell ${m.takerBuySell24h.toFixed(2)} over 24h: sellers lead`);
  }
  if (Number.isFinite(m.openInterestChange24hPct) && Number.isFinite(m.priceChange24hPct)) {
    if (m.openInterestChange24hPct >= 3 && m.priceChange24hPct > 0) add(0.1, `Open interest +${m.openInterestChange24hPct.toFixed(1)}% with price up: new longs`);
    else if (m.openInterestChange24hPct >= 3 && m.priceChange24hPct < 0) add(-0.1, `Open interest +${m.openInterestChange24hPct.toFixed(1)}% with price down: new shorts`);
    else if (m.openInterestChange24hPct <= -3) votes.push(`Open interest ${m.openInterestChange24hPct.toFixed(1)}%: positions unwinding`);
  }
  return { score: Math.max(-1, Math.min(1, score)), votes };
}

export interface FundamentalsOptions {
  hoursAhead?: number;
  hoursBack?: number;
  /** Minutes before/after a high-impact event during which new entries are blocked. */
  newsBlackoutMin?: number;
}

export async function getFundamentals(symbol: string, deps: FundamentalDeps, opts: FundamentalsOptions = {}): Promise<Fundamentals> {
  const now = Math.floor((deps.now ?? Date.now)() / 1000);
  const hoursAhead = opts.hoursAhead ?? 72;
  const hoursBack = opts.hoursBack ?? 24;
  const blackout = opts.newsBlackoutMin ?? 30;
  const { assetClass, currencies } = classifySymbol(symbol);
  const warnings: string[] = [];
  const sources: string[] = [];
  const summary: string[] = [];
  const calendarFn = deps.calendar ?? defaultCalendarProvider(deps.bridge ?? null);
  let calendar: CalendarEvent[] = [];
  try {
    calendar = await calendarFn(currencies, hoursAhead, hoursBack);
    if (calendar.length) sources.push(deps.bridge?.status().connected ? 'MetaTrader economic calendar' : (process.env.FINNHUB_API_KEY || '').trim() ? 'Finnhub economic calendar' : 'Economic calendar provider');
  } catch (err) {
    warnings.push(`Calendar unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }
  const upcoming = calendar.filter((e) => e.importance === 'high' && e.time >= now - hoursBack * 3600 && e.time <= now + hoursAhead * 3600);
  const nextHighImpact = upcoming.find((e) => e.time >= now) ?? null;
  const lastHighImpact = [...upcoming].reverse().find((e) => e.time < now) ?? null;
  let minutesToHighImpact: number | null = null;
  if (nextHighImpact) minutesToHighImpact = Math.round((nextHighImpact.time - now) / 60);
  else if (lastHighImpact) minutesToHighImpact = -Math.round((now - lastHighImpact.time) / 60);
  const newsRisk = minutesToHighImpact !== null && Math.abs(minutesToHighImpact) <= blackout;

  let crypto: CryptoMetrics | null = null;
  let score = 0;
  if (assetClass === 'crypto') {
    try {
      const fng = await (deps.fearGreed ?? (() => defaultCache.fng.get('fng', fetchFearGreed)))();
      const d = await (deps.derivatives ?? ((s: string) => fetchCryptoDerivatives(s)))(symbol);
      crypto = { ...d, fearGreed: fng.value, fearGreedLabel: fng.label, fearGreedAvg7: fng.avg7 };
      sources.push('Alternative.me Fear & Greed Index', 'Binance public market data');
      const scored = scoreCrypto(crypto);
      score = scored.score;
      summary.push(`Sentiment: Fear & Greed ${fng.value} (${fng.label}; 7-day average ${fng.avg7.toFixed(0)}).`);
      if (Number.isFinite(crypto.annualizedFundingPct)) summary.push(`Derivatives: funding ${crypto.annualizedFundingPct.toFixed(1)}% annualised, open interest ${Number.isFinite(crypto.openInterestChange24hPct) ? `${crypto.openInterestChange24hPct >= 0 ? '+' : ''}${crypto.openInterestChange24hPct.toFixed(1)}% in 24h` : 'n/a'}, long/short ${Number.isFinite(crypto.longShortRatio) ? crypto.longShortRatio.toFixed(2) : 'n/a'}.`);
      if (Number.isFinite(crypto.priceChange24hPct)) summary.push(`Market: ${crypto.priceChange24hPct >= 0 ? '+' : ''}${crypto.priceChange24hPct.toFixed(2)}% in 24h on ${Number.isFinite(crypto.volume24hQuote) ? `${(crypto.volume24hQuote / 1e9).toFixed(2)} bn` : 'unknown'} volume.`);
      summary.push(`Sentiment score ${score >= 0 ? '+' : ''}${score.toFixed(2)}: ${scored.votes.slice(0, 4).join('; ')}.`);
    } catch (err) {
      warnings.push(`Sentiment data unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (calendar.length) {
    const high = calendar.filter((e) => e.importance === 'high' && e.time >= now - 3 * 3600).slice(0, 5);
    if (high.length) summary.push(`High-impact events: ${high.map((e) => `${e.currency} ${e.name} at ${new Date(e.time * 1000).toISOString().slice(11, 16)}Z${e.actual !== undefined ? ` (actual ${e.actual}${e.forecast !== undefined ? ` vs ${e.forecast} expected` : ''})` : ''}`).join('; ')}.`);
    else summary.push(`No high-impact ${currencies.join('/')} events in the next ${hoursAhead} hours.`);
  } else if (!currencies.length) {
    summary.push(`No calendar currencies could be inferred for ${symbol}; economic events are not tracked for it.`);
  } else {
    summary.push(`Economic calendar not available${deps.bridge?.status().connected ? '' : ' (connect MetaTrader 5 or set FINNHUB_API_KEY on the server to enable it)'}.`);
  }
  if (newsRisk && nextHighImpact) summary.push(`NEWS BLACKOUT: ${nextHighImpact.currency} ${nextHighImpact.name} in ${minutesToHighImpact} minutes — new entries are paused.`);
  if (newsRisk && !nextHighImpact && lastHighImpact) summary.push(`NEWS BLACKOUT: ${lastHighImpact.currency} ${lastHighImpact.name} just released — new entries are paused for ${blackout} minutes.`);
  return { symbol, assetClass, currencies, asOf: now, calendar: calendar.slice(0, 40), nextHighImpact, minutesToHighImpact, newsRisk, crypto, score, summary, warnings, sources };
}

/** Adjust a technical confluence score with the sentiment score (never flips the sign by itself). */
export function blendScores(technical: number, fundamentals: Fundamentals | null, weight = 0.15): number {
  if (!fundamentals) return technical;
  const blended = technical * (1 - weight) + fundamentals.score * weight * Math.sign(technical || 1);
  return Math.max(-1, Math.min(1, blended));
}

/** Human-readable note for a side, used by the AI review prompt. */
export function fundamentalNote(f: Fundamentals | null, side: Side): string {
  if (!f) return 'No fundamental data.';
  const bias = f.score > 0.1 ? 'supportive of longs' : f.score < -0.1 ? 'supportive of shorts' : 'neutral';
  return `Fundamentals are ${bias} (sentiment score ${f.score.toFixed(2)}). ${f.summary.slice(0, 3).join(' ')} ${side === 'buy' ? (f.score < -0.2 ? 'Sentiment argues against this long.' : '') : f.score > 0.2 ? 'Sentiment argues against this short.' : ''}`;
}
