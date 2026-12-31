// Typed client for the Trade Deck API (server/trading/routes.ts).
import { apiFetch, readError } from './api';
import type { AccountInfo, AgentConfig, AiMode, Analysis, BacktestResult, BrokerMode, Candle, JournalEntry, Position, Side, StrategyId, Tick, Timeframe } from '../../server/trading/types';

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

const q = (params: Record<string, string | number | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');

export const tradingApi = {
  status: () => apiFetch('/api/trading/status').then((r) => json<TradingStatus>(r)),
  updateConfig: (config: Partial<AgentConfig>) => apiFetch('/api/trading/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config) }).then((r) => json<{ config: AgentConfig }>(r)),
  startAgent: (config: Partial<AgentConfig>) => apiFetch('/api/trading/agent/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config }) }).then((r) => json<{ ok: boolean }>(r)),
  stopAgent: () => apiFetch('/api/trading/agent/stop', { method: 'POST' }).then((r) => json<{ ok: boolean }>(r)),
  allowLive: (phrase: string) => apiFetch('/api/trading/allow-live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phrase }) }).then((r) => json<{ ok: boolean }>(r)),
  revokeLive: () => apiFetch('/api/trading/revoke-live', { method: 'POST' }).then((r) => json<{ ok: boolean }>(r)),
  account: (broker: BrokerMode) => apiFetch(`/api/trading/account?broker=${broker}`).then((r) => json<{ account: AccountInfo }>(r)),
  symbols: (broker: BrokerMode) => apiFetch(`/api/trading/symbols?broker=${broker}`).then((r) => json<{ symbols: string[] }>(r)),
  analyze: (broker: BrokerMode, symbol: string, timeframe: Timeframe) => apiFetch(`/api/trading/analyze?${q({ broker, symbol, timeframe })}`).then((r) => json<{ candles: Candle[]; analysis: Analysis | null; tick: Tick | null }>(r)),
  positions: (broker: BrokerMode) => apiFetch(`/api/trading/positions?${q({ broker })}`).then((r) => json<{ positions: Position[] }>(r)),
  order: (body: { broker: BrokerMode; symbol: string; side: Side; lots?: number; riskPct?: number; stop?: number; tp?: number }) => apiFetch('/api/trading/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => json<{ ok: boolean; message: string; price?: number }>(r)),
  close: (broker: BrokerMode, ticket: number) => apiFetch('/api/trading/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ broker, ticket }) }).then((r) => json<{ ok: boolean; message: string }>(r)),
  closeAll: (broker: BrokerMode) => apiFetch('/api/trading/closeall', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ broker }) }).then((r) => json<{ closed: number; failed: number }>(r)),
  backtest: (body: { broker: BrokerMode; symbol: string; timeframe: Timeframe; strategy: StrategyId; candles?: number; costBps?: number }) => apiFetch('/api/trading/backtest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => json<BacktestResult>(r)),
  review: (broker: BrokerMode, symbol: string, timeframe: Timeframe) => apiFetch('/api/trading/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ broker, symbol, timeframe }) }).then((r) => json<AiReview>(r)),
  bridgeLog: () => apiFetch('/api/trading/bridge-log').then((r) => json<{ log: string[] }>(r)),
};

export type { AiMode };
