// Typed client for the Trade Deck API (server/trading/routes.ts).
import { apiFetch, readError } from './api';
import type { AccountInfo, AgentConfig, AiMode, Analysis, BacktestResult, BrokerMode, Candle, JournalEntry, Position, Side, StrategyId, Tick, Timeframe } from '../../server/trading/types';
import type { Fundamentals } from '../../server/trading/fundamentals';

export interface AiReview {
  available: boolean;
  action: 'buy' | 'sell' | 'hold';
  confidence: number;
  agreement: 'agree' | 'disagree' | 'neutral';
  rationale: string;
  risks: string[];
  invalidation: string;
  model: string;
  error?: string;
  patternsSeen?: string[];
  keySupport?: number;
  keyResistance?: number;
  timeframeAlignment?: 'aligned' | 'conflicting' | 'neutral';
}

export interface AiBrief {
  available: boolean;
  text: string;
  model: string;
  error?: string;
}

export interface AiPositionVerdict {
  available: boolean;
  verdict: 'hold' | 'close' | 'tighten';
  confidence: number;
  rationale: string;
  model: string;
  error?: string;
}

export interface AnalyzeResponse {
  candles: Candle[];
  analysis: Analysis | null;
  tick: Tick | null;
  fundamentals: Fundamentals | null;
  htfCandles: Candle[] | null;
  htfTimeframe: string | null;
}

export interface TradingStatus {
  config: AgentConfig;
  running: boolean;
  halted: string | null;
  liveAllowed: boolean;
  startedAt: number | null;
  cycles: number;
  lastCycleAt: number | null;
  lastError: string | null;
  consecutiveLosses: number;
  cooldownUntil: number;
  peakEquity: number;
  dayStartEquity: number;
  tradesToday: number;
  lastSignal: Record<string, { action: string; confidence: number; time: number }>;
  bridge: { listening: boolean; host: string; port: number; connected: boolean; connectedAt: number | null; lastSeen: number | null; terminal: string | null; account: AccountInfo | null; tokenRequired: boolean; token: string };
  paperSymbols: string[];
  strategies: StrategyId[];
  limits: { riskPctMax: number; liveUnlockPhrase: string };
  journal: JournalEntry[];
  lastAnalysis: Record<string, { lastTime: number; score: number; summary: string[] }>;
  account: AccountInfo;
}

async function json<T>(resp: Response): Promise<T> {
  if (!resp.ok) throw new Error(await readError(resp, 'Trading request failed.'));
  return (await resp.json()) as T;
}

const post = <T>(path: string, body: unknown) => apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => json<T>(r));

const q = (params: Record<string, string | number | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');

export const tradingApi = {
  status: () => apiFetch('/api/trading/status').then((r) => json<TradingStatus>(r)),
  updateConfig: (config: Partial<AgentConfig>) => post<{ config: AgentConfig }>('/api/trading/config', config),
  startAgent: (config: Partial<AgentConfig>) => post<{ ok: boolean }>('/api/trading/agent/start', { config }),
  stopAgent: () => post<{ ok: boolean }>('/api/trading/agent/stop', {}),
  allowLive: (phrase: string) => post<{ ok: boolean }>('/api/trading/allow-live', { phrase }),
  revokeLive: () => post<{ ok: boolean }>('/api/trading/revoke-live', {}),
  account: (broker: BrokerMode) => apiFetch(`/api/trading/account?broker=${broker}`).then((r) => json<{ account: AccountInfo }>(r)),
  symbols: (broker: BrokerMode) => apiFetch(`/api/trading/symbols?broker=${broker}`).then((r) => json<{ symbols: string[] }>(r)),
  analyze: (broker: BrokerMode, symbol: string, timeframe: Timeframe) => apiFetch(`/api/trading/analyze?${q({ broker, symbol, timeframe })}`).then((r) => json<AnalyzeResponse>(r)),
  positions: (broker: BrokerMode) => apiFetch(`/api/trading/positions?${q({ broker })}`).then((r) => json<{ positions: Position[] }>(r)),
  order: (body: { broker: BrokerMode; symbol: string; side: Side; lots?: number; riskPct?: number; stop?: number; tp?: number }) => post<{ ok: boolean; message: string; price?: number }>('/api/trading/order', body),
  close: (broker: BrokerMode, ticket: number) => post<{ ok: boolean; message: string }>('/api/trading/close', { broker, ticket }),
  closeAll: (broker: BrokerMode) => post<{ closed: number; failed: number }>('/api/trading/closeall', { broker }),
  backtest: (body: { broker: BrokerMode; symbol: string; timeframe: Timeframe; strategy: StrategyId; candles?: number; costBps?: number; stopType?: AgentConfig['stopType']; stopPct?: number }) => post<BacktestResult>('/api/trading/backtest', body),
  review: (broker: BrokerMode, symbol: string, timeframe: Timeframe) => post<AiReview>('/api/trading/review', { broker, symbol, timeframe }),
  /** Text briefing that combines the technical snapshot with the fundamental context. */
  brief: (broker: BrokerMode, symbol: string, timeframe: Timeframe) => post<AiBrief>('/api/trading/brief', { broker, symbol, timeframe }),
  /** Second opinion on one open position: hold, close or tighten. */
  positionReview: (broker: BrokerMode, ticket: number) => post<AiPositionVerdict>('/api/trading/position-review', { broker, ticket }),
  /** Sentiment, positioning and the economic calendar for a symbol. */
  fundamentals: (symbol: string) => apiFetch(`/api/trading/fundamentals?symbol=${encodeURIComponent(symbol)}`).then((r) => json<Fundamentals>(r)),
  bridgeLog: () => apiFetch('/api/trading/bridge-log').then((r) => json<{ log: string[] }>(r)),
};

export type { AiMode };
