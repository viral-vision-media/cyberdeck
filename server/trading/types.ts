// Shared types for Trade Deck (used by the server engine and, as type-only imports, by the UI).

export interface Candle {
  /** Unix time in seconds (start of the bar, UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Side = 'buy' | 'sell';
export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';
export type StrategyId = 'confluence' | 'trend' | 'mean-reversion' | 'breakout';
export type Action = 'buy' | 'sell' | 'hold';
export type AiMode = 'off' | 'advisor' | 'required';
export type BrokerMode = 'paper' | 'mt5';

export const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

export const TF_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
};

export const STRATEGIES: Array<{ id: StrategyId; label: string; description: string }> = [
  { id: 'confluence', label: 'Confluence', description: 'Weighted votes from trend, momentum, volatility, volume and key levels' },
  { id: 'trend', label: 'Trend Rider', description: 'EMA alignment + ADX, entering on pullbacks to the fast average' },
  { id: 'mean-reversion', label: 'Range Reversal', description: 'Bollinger extremes + RSI/Stochastic oversold or overbought with a reversal candle' },
  { id: 'breakout', label: 'Breakout Hunter', description: '20-bar range break with volume expansion and trend strength' },
];

export interface Tick {
  bid: number;
  ask: number;
  time: number;
}

export interface SymbolInfo {
  symbol: string;
  digits: number;
  point: number;
  tickSize: number;
  /** Account-currency value of one tick of price movement for one lot. */
  tickValue: number;
  contractSize: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  /** Broker's minimum distance for stop orders, in points. */
  stopsLevelPoints: number;
  spreadPoints: number;
  /** Overnight swap for long and short positions (MetaTrader only), in account currency per lot. */
  swapLong?: number;
  swapShort?: number;
}

export interface AccountInfo {
  login: number;
  name: string;
  server: string;
  currency: string;
  balance: number;
  equity: number;
  marginFree: number;
  leverage: number;
  tradeMode: 'demo' | 'contest' | 'real';
  tradeAllowed: boolean;
}

export interface Position {
  ticket: number;
  symbol: string;
  side: Side;
  volume: number;
  openPrice: number;
  sl: number;
  tp: number;
  profit: number;
  swap: number;
  openTime: number;
  comment: string;
  /** Current closing price (bid for longs, ask for shorts). */
  currentPrice: number;
}

export interface OrderResult {
  ok: boolean;
  retcode: number;
  message: string;
  deal?: number;
  order?: number;
  price?: number;
  volume?: number;
  positionTicket?: number;
}

export interface Signal {
  action: Action;
  /** 0..1 — how strongly the strategy is convinced. */
  confidence: number;
  reasons: string[];
  /** Present when action is buy/sell. */
  stop?: number;
  targets?: number[];
}

export interface Pattern {
  name: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  confidence: number;
}

export interface Divergence {
  kind: 'bullish' | 'bearish';
  indicator: 'RSI' | 'MACD';
  firstTime: number;
  secondTime: number;
  /** 0..1 — larger oscillator gaps and more recent occurrences score higher. */
  strength: number;
  detail: string;
}

export interface MarketStructure {
  state: 'uptrend' | 'downtrend' | 'range';
  lastSwingHigh?: { price: number; index: number };
  lastSwingLow?: { price: number; index: number };
  labels: string[];
  note: string;
}

export interface HigherTimeframe {
  timeframe: Timeframe;
  trend: 'up' | 'down' | 'flat';
  ema20: number;
  ema50: number;
  rsi: number;
  close: number;
}

export interface IndicatorSnapshot {
  close: number;
  ema20: number;
  ema50: number;
  ema200: number;
  rsi14: number;
  macd: number;
  macdSignal: number;
  macdHist: number;
  bbUpper: number;
  bbLower: number;
  bbMid: number;
  bbWidth: number;
  atr14: number;
  stochK: number;
  stochD: number;
  adx: number;
  adxPlus: number;
  adxMinus: number;
  vwap: number;
  roc10: number;
  volumeSma20: number;
  /** v1.2 additions */
  williamsR: number;
  cci: number;
  mfi: number;
  stochRsi: number;
  obvTrend: 'up' | 'down' | 'flat';
  donchianUpper: number;
  donchianLower: number;
  supertrend: number;
  supertrendDir: number;
  psar: number;
  psarDir: number;
  ichimokuTenkan: number;
  ichimokuKijun: number;
  ichimokuCloud: 'bullish' | 'bearish' | 'none';
  ichimokuChikouAbove: boolean;
  /** Percentile of the current ATR inside its own 100-bar history (0..1). */
  atrPercentile: number;
  /** Bollinger width percentile below 20% — a volatility squeeze often precedes a range expansion. */
  squeeze: boolean;
  /** ATR as a percentage of price. */
  atrPct: number;
}

export interface Analysis {
  symbol: string;
  timeframe: Timeframe;
  lastTime: number;
  indicators: IndicatorSnapshot;
  trend: { fast: 'up' | 'down' | 'flat'; overall: 'up' | 'down' | 'flat'; regime: 'trending' | 'ranging' };
  supports: number[];
  resistances: number[];
  pivots: Record<string, number>;
  patterns: Pattern[];
  divergences: Divergence[];
  structure: MarketStructure;
  mtf?: HigherTimeframe;
  /** -1 (strong sell) .. +1 (strong buy) */
  score: number;
  signals: Record<StrategyId, Signal>;
  summary: string[];
}

export interface AgentConfig {
  broker: BrokerMode;
  symbols: string[];
  timeframe: Timeframe;
  strategy: StrategyId;
  /** Risk per trade as a percentage of balance (hard-capped by the server). */
  riskPct: number;
  /** ATR multiple used for the initial stop (when wider than the structural stop). */
  atrStopMult: number;
  /** Reward:risk ratio for the take-profit. */
  rr: number;
  maxPositions: number;
  maxPositionsPerSymbol: number;
  /** Halt the agent when the day's loss reaches this percentage of the day's starting equity. */
  maxDailyLossPct: number;
  /** Halt the agent when equity falls this percentage below its peak. */
  maxDrawdownPct: number;
  /** Skip entries when the spread is wider than this many points. */
  maxSpreadPoints: number;
  /** Move the stop to break-even once price has moved 1R in favour. */
  breakeven: boolean;
  /** Trail the stop with the ATR after break-even. */
  trailing: boolean;
  /** Close positions when the strategy prints an opposite signal. */
  exitOnOpposite: boolean;
  /** Pause after this many consecutive losses. */
  cooldownAfterLosses: number;
  /** Minutes to wait after a cooldown trigger. */
  cooldownMinutes: number;
  /** AI review mode for autonomous decisions. */
  aiMode: AiMode;
  /** Only trade during these UTC hours (inclusive). */
  sessionStartHour: number;
  sessionEndHour: number;
  /** Interval in seconds between agent cycles. */
  intervalSec: number;
  /** v1.2 trade management */
  stopType: 'blend' | 'atr' | 'swing' | 'percent';
  /** Stop distance in percent of price (percent stop type). */
  stopPct: number;
  /** Close part of the position once it has moved `partialTriggerR` in favour, then keep the rest running. */
  partialClose: boolean;
  partialPct: number;
  partialTriggerR: number;
  /** Move the stop to break-even after this many R. */
  breakevenTriggerR: number;
  /** Start trailing after this many R. */
  trailStartR: number;
  /** Chandelier distance in ATRs. */
  trailAtrMult: number;
  /** Close a position that has not reached 1R after this many bars (0 = off). */
  maxBarsInTrade: number;
  /** Stop opening trades for the day once equity is this far above the day's start (0 = off). */
  maxDailyProfitPct: number;
  /** Maximum new positions per day (0 = unlimited). */
  maxTradesPerDay: number;
  /** Only trade when ATR as a percentage of price lies inside this range (0 = no bound). */
  minAtrPct: number;
  maxAtrPct: number;
  /** Minutes around high-impact calendar events during which no new positions open. */
  newsBlackoutMin: number;
  useFundamentals: boolean;
  /** Weight of the sentiment score when blending it into the technical score (0..0.5). */
  fundamentalWeight: number;
  /** Maximum slippage in points accepted on MetaTrader orders. */
  deviation: number;
}

export interface JournalEntry {
  id: string;
  time: number;
  type: 'open' | 'close' | 'modify' | 'skip' | 'halt' | 'error' | 'info' | 'ai';
  broker: BrokerMode;
  symbol: string;
  side?: Side;
  volume?: number;
  price?: number;
  sl?: number;
  tp?: number;
  profit?: number;
  rMultiple?: number;
  message: string;
  reasons?: string[];
}

export interface BacktestTrade {
  symbol: string;
  side: Side;
  openTime: number;
  closeTime: number;
  openPrice: number;
  closePrice: number;
  volume: number;
  profit: number;
  rMultiple: number;
  exitReason: 'take-profit' | 'stop-loss' | 'signal' | 'end' | 'trailing-stop' | 'break-even';
  reasons: string[];
}

export interface BacktestResult {
  ok: boolean;
  error?: string;
  symbol: string;
  timeframe: Timeframe;
  strategy: StrategyId;
  candles: number;
  start: number;
  end: number;
  trades: BacktestTrade[];
  equityCurve: Array<{ time: number; equity: number }>;
  stats: {
    trades: number;
    wins: number;
    losses: number;
    winRate: number;
    profitFactor: number;
    netProfit: number;
    netProfitPct: number;
    maxDrawdownPct: number;
    expectancyR: number;
    avgWinR: number;
    avgLossR: number;
    avgBarsInTrade: number;
  };
}
