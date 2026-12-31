// Risk management: configuration limits, position sizing and the pre-trade checks that keep the agent alive.
import type { AgentConfig, Side, SymbolInfo } from './types.js';

export const DEFAULT_CONFIG: AgentConfig = {
  broker: 'paper',
  symbols: ['BTCUSDT'],
  timeframe: '1h',
  strategy: 'confluence',
  riskPct: 0.5,
  atrStopMult: 2,
  rr: 1.5,
  maxPositions: 3,
  maxPositionsPerSymbol: 1,
  maxDailyLossPct: 3,
  maxDrawdownPct: 10,
  maxSpreadPoints: 30,
  breakeven: true,
  trailing: true,
  exitOnOpposite: false,
  cooldownAfterLosses: 3,
  cooldownMinutes: 60,
  aiMode: 'advisor',
  sessionStartHour: 0,
  sessionEndHour: 24,
  intervalSec: 15,
};

/** Hard limits enforced by the server whatever the client sends. */
export const LIMITS = {
  riskPct: { min: 0.05, max: 2 },
  atrStopMult: { min: 0.5, max: 6 },
  rr: { min: 0.5, max: 10 },
  maxPositions: { min: 1, max: 10 },
  maxPositionsPerSymbol: { min: 1, max: 5 },
  maxDailyLossPct: { min: 0.5, max: 25 },
  maxDrawdownPct: { min: 1, max: 50 },
  maxSpreadPoints: { min: 1, max: 500 },
  cooldownAfterLosses: { min: 0, max: 10 },
  cooldownMinutes: { min: 1, max: 1440 },
  intervalSec: { min: 5, max: 300 },
};

const num = (v: unknown, fallback: number, lo: number, hi: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
};

/** Merge arbitrary client input into a safe configuration (unknown keys dropped, every number clamped). */
export function sanitizeConfig(input: unknown): AgentConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const c = { ...DEFAULT_CONFIG };
  c.broker = raw.broker === 'mt5' ? 'mt5' : 'paper';
  const symbols = Array.isArray(raw.symbols) ? raw.symbols.map((s) => String(s).trim().toUpperCase()).filter((s) => /^[A-Z0-9._\-]{2,20}$/.test(s)) : [];
  if (symbols.length) c.symbols = [...new Set(symbols)].slice(0, 8);
  c.timeframe = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'].includes(String(raw.timeframe)) ? (raw.timeframe as AgentConfig['timeframe']) : c.timeframe;
  c.strategy = ['confluence', 'trend', 'mean-reversion', 'breakout'].includes(String(raw.strategy)) ? (raw.strategy as AgentConfig['strategy']) : c.strategy;
  c.aiMode = ['off', 'advisor', 'required'].includes(String(raw.aiMode)) ? (raw.aiMode as AgentConfig['aiMode']) : c.aiMode;
  c.riskPct = num(raw.riskPct, c.riskPct, LIMITS.riskPct.min, LIMITS.riskPct.max);
  c.atrStopMult = num(raw.atrStopMult, c.atrStopMult, LIMITS.atrStopMult.min, LIMITS.atrStopMult.max);
  c.rr = num(raw.rr, c.rr, LIMITS.rr.min, LIMITS.rr.max);
  c.maxPositions = Math.round(num(raw.maxPositions, c.maxPositions, LIMITS.maxPositions.min, LIMITS.maxPositions.max));
  c.maxPositionsPerSymbol = Math.round(num(raw.maxPositionsPerSymbol, c.maxPositionsPerSymbol, 1, LIMITS.maxPositionsPerSymbol.max));
  c.maxDailyLossPct = num(raw.maxDailyLossPct, c.maxDailyLossPct, LIMITS.maxDailyLossPct.min, LIMITS.maxDailyLossPct.max);
  c.maxDrawdownPct = num(raw.maxDrawdownPct, c.maxDrawdownPct, LIMITS.maxDrawdownPct.min, LIMITS.maxDrawdownPct.max);
  c.maxSpreadPoints = Math.round(num(raw.maxSpreadPoints, c.maxSpreadPoints, LIMITS.maxSpreadPoints.min, LIMITS.maxSpreadPoints.max));
  c.cooldownAfterLosses = Math.round(num(raw.cooldownAfterLosses, c.cooldownAfterLosses, 0, LIMITS.cooldownAfterLosses.max));
  c.cooldownMinutes = Math.round(num(raw.cooldownMinutes, c.cooldownMinutes, LIMITS.cooldownMinutes.min, LIMITS.cooldownMinutes.max));
  c.intervalSec = Math.round(num(raw.intervalSec, c.intervalSec, LIMITS.intervalSec.min, LIMITS.intervalSec.max));
  for (const key of ['breakeven', 'trailing', 'exitOnOpposite'] as const) if (typeof raw[key] === 'boolean') c[key] = raw[key];
  const start = Math.round(num(raw.sessionStartHour, 0, 0, 23));
  const end = Math.round(num(raw.sessionEndHour, 24, 1, 24));
  if (start < end) {
    c.sessionStartHour = start;
    c.sessionEndHour = end;
  }
  return c;
}

/** Round a lot size down to the symbol's step and clamp it to the broker's allowed range. */
export function roundLots(lots: number, step: number, min: number, max: number): number {
  if (!(step > 0)) return Math.min(max, Math.max(min, lots));
  const decimals = Math.min(8, Math.max(0, -Math.floor(Math.log10(step))));
  const stepped = Math.floor(lots / step + 1e-9) * step;
  return Number(Math.min(max, Math.max(0, stepped)).toFixed(decimals));
}

export interface SizingInput {
  balance: number;
  riskPct: number;
  entry: number;
  stop: number;
  info: Pick<SymbolInfo, 'tickSize' | 'tickValue' | 'volumeMin' | 'volumeMax' | 'volumeStep' | 'contractSize'>;
}

export interface SizingResult {
  lots: number;
  riskAmount: number;
  /** Account currency the position loses if the stop is hit. */
  estimatedRisk: number;
  /** false with a reason when the trade cannot be sized within the risk budget. */
  ok: boolean;
  reason?: string;
}

export function sizePosition(input: SizingInput): SizingResult {
  const { balance, riskPct, entry, stop, info } = input;
  const riskAmount = (balance * riskPct) / 100;
  const distance = Math.abs(entry - stop);
  const fail = (reason: string): SizingResult => ({ lots: 0, riskAmount, estimatedRisk: 0, ok: false, reason });
  if (!(balance > 0) || !(riskAmount > 0)) return fail('No balance to risk');
  if (!(distance > 0)) return fail('Stop is too close to the entry price');
  const tickSize = info.tickSize > 0 ? info.tickSize : 0;
  const tickValue = info.tickValue > 0 ? info.tickValue : 0;
  if (!(tickSize > 0) || !(tickValue > 0)) return fail('Symbol has no tick value information');
  const lossPerLot = (distance / tickSize) * tickValue;
  if (!(lossPerLot > 0)) return fail('Stop distance is smaller than one tick');
  const rawLots = riskAmount / lossPerLot;
  const lots = roundLots(rawLots, info.volumeStep, info.volumeMin, info.volumeMax);
  if (lots < info.volumeMin) {
    // The minimum lot would risk more than the budget: allow it only when the overshoot stays under 150%.
    const minRisk = (info.volumeMin / 1) * lossPerLot;
    if (minRisk <= riskAmount * 1.5 && minRisk > 0) {
      return { lots: info.volumeMin, riskAmount, estimatedRisk: minRisk, ok: true, reason: 'Minimum lot used (slightly above the risk budget)' };
    }
    return fail(`The minimum lot (${info.volumeMin}) would risk ${minRisk.toFixed(2)}, more than 1.5× the ${riskAmount.toFixed(2)} budget`);
  }
  if (rawLots > info.volumeMax) return { lots: info.volumeMax, riskAmount, estimatedRisk: info.volumeMax * lossPerLot, ok: true, reason: 'Capped at the maximum volume' };
  return { lots, riskAmount, estimatedRisk: lots * lossPerLot, ok: true };
}

export interface LimitsInput {
  config: AgentConfig;
  equity: number;
  balance: number;
  /** Equity at the start of the current UTC day. */
  dayStartEquity: number;
  /** Highest equity seen since the agent started. */
  peakEquity: number;
  openPositions: number;
  symbolPositions: number;
  spreadPoints: number;
  consecutiveLosses: number;
  cooldownUntil: number;
  now: Date;
}

export type Verdict = { ok: true } | { ok: false; reason: string };

/** Pre-trade checks. Every number here is a reason to do nothing — the agent only needs one to skip a trade. */
export function checkLimits(input: LimitsInput): Verdict {
  const { config: c, equity, balance, dayStartEquity, peakEquity } = input;
  if (c.cooldownAfterLosses > 0 && input.consecutiveLosses >= c.cooldownAfterLosses && input.cooldownUntil > input.now.getTime()) {
    return { ok: false, reason: `Cooling down after ${input.consecutiveLosses} consecutive losses` };
  }
  if (input.openPositions >= c.maxPositions) return { ok: false, reason: `Maximum open positions reached (${c.maxPositions})` };
  if (input.symbolPositions >= c.maxPositionsPerSymbol) return { ok: false, reason: `Maximum positions for this symbol reached (${c.maxPositionsPerSymbol})` };
  const hour = input.now.getUTCHours();
  if (hour < c.sessionStartHour || hour >= c.sessionEndHour) return { ok: false, reason: 'Outside the configured trading session' };
  if (c.maxSpreadPoints > 0 && input.spreadPoints > c.maxSpreadPoints) return { ok: false, reason: `Spread ${input.spreadPoints} points is wider than the ${c.maxSpreadPoints}-point limit` };
  if (!(equity > 0) || !(balance > 0)) return { ok: false, reason: 'Account has no equity' };
  if (dayStartEquity > 0) {
    const dayLossPct = ((dayStartEquity - equity) / dayStartEquity) * 100;
    if (dayLossPct >= c.maxDailyLossPct) return { ok: false, reason: `Daily loss limit reached (${dayLossPct.toFixed(2)}% ≥ ${c.maxDailyLossPct}%)`, halt: true } as Verdict;
  }
  if (peakEquity > 0) {
    const ddPct = ((peakEquity - equity) / peakEquity) * 100;
    if (ddPct >= c.maxDrawdownPct) return { ok: false, reason: `Drawdown limit reached (${ddPct.toFixed(2)}% ≥ ${c.maxDrawdownPct}%)`, halt: true } as Verdict;
  }
  return { ok: true };
}

/** Returns the modified stop (or the current one when no change is warranted). Longs only pass `side: 'buy'`. */
export function manageStop(side: Side, entry: number, currentSl: number, price: number, initialRisk: number, atrValue: number, opts: { breakeven: boolean; trailing: boolean }): { sl: number; changed: boolean; reason?: string } {
  if (!(initialRisk > 0) || !(atrValue > 0)) return { sl: currentSl, changed: false };
  const sign = side === 'buy' ? 1 : -1;
  const profit = (price - entry) * sign;
  let sl = currentSl;
  let reason: string | undefined;
  if (opts.breakeven && profit >= initialRisk && (sl - entry) * sign < 0) {
    sl = entry + sign * atrValue * 0.1;
    reason = 'Stop moved to break-even after 1R';
  }
  if (opts.trailing && profit >= initialRisk) {
    const trail = price - sign * atrValue * 1.5;
    if ((trail - sl) * sign > 0) {
      sl = trail;
      reason = reason ?? 'Trailing stop followed the price';
    }
  }
  return { sl, changed: (sl - currentSl) * sign > 1e-12, reason };
}

/** Guard for real-money accounts: trading stays blocked until the owner explicitly unlocks it for this server session. */
export function assertAccountTradeable(account: { tradeMode: 'demo' | 'contest' | 'real' }, liveAllowed: boolean): Verdict {
  if (account.tradeMode === 'real' && !liveAllowed) {
    return { ok: false, reason: 'This is a REAL-MONEY account. Live trading is locked: open Trade Deck → Safety and unlock it for this session.' };
  }
  return { ok: true };
}

export const LIVE_UNLOCK_PHRASE = 'I UNDERSTAND THE RISKS OF LIVE TRADING';
