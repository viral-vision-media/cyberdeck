// Trade Deck engine: the autonomous agent loop, manual orders, position management, journal and backtests.
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { analyze, computeSnapshot } from './analysis.js';
import { getLanguage } from './language.js';
import { aiChartReview, aiMarketBrief, aiPositionReview, combineReview, type AiBrief, type AiPositionVerdict, type AiReview } from './aiReview.js';
import { Mt5Broker, PaperBroker, AGENT_MAGIC, validateStops, type Broker } from './broker.js';
import { runBacktest } from './backtest.js';
import { renderChart } from './chartPng.js';
import { Mt5Bridge } from './mt5Bridge.js';
import { paperSymbolInfo, publicRates, publicSymbolInfo, publicTick, PAPER_SYMBOLS } from './publicData.js';
import { DEFAULT_CONFIG, LIVE_UNLOCK_PHRASE, assertAccountTradeable, checkLimits, manageStop, partialCloseDecision, sanitizeConfig, sizePosition } from './risk.js';
import { getFundamentals, type Fundamentals } from './fundamentals.js';
import type { AccountInfo, AgentConfig, Analysis, BacktestResult, BrokerMode, Candle, JournalEntry, OrderResult, Position, Side, SymbolInfo, Tick, Timeframe } from './types.js';

export interface PaperDataSource {
  rates(symbol: string, timeframe: Timeframe, count: number): Promise<Candle[]>;
  tick(symbol: string): Promise<Tick>;
  symbolInfo(symbol: string): Promise<SymbolInfo>;
}

export interface EngineOptions {
  dataDir: string;
  bridge: Mt5Bridge;
  log?: (message: string) => void;
  /** Paper-market data source (defaults to the public Binance feed); tests inject a synthetic one. */
  data?: PaperDataSource;
}

const publicData: PaperDataSource = { rates: publicRates, tick: publicTick, symbolInfo: publicSymbolInfo };

export interface AgentState {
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
  dayKey: string;
  lastSignal: Record<string, { action: string; confidence: number; time: number }>;
  tradesToday: number;
}

interface Tracked {
  ticket: number;
  symbol: string;
  side: Side;
  entry: number;
  initialRisk: number;
  /** Account currency at risk between entry and the original stop. */
  riskMoney?: number;
  atr: number;
  openTime: number;
  /** Part of the position was already banked at the partial-profit trigger. */
  reduced?: boolean;
}

type EngineEvent = { type: 'journal'; entry: JournalEntry } | { type: 'state' } | { type: 'deal'; data: Record<string, unknown> };

const TF_SECONDS: Record<Timeframe, number> = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800 };

export class TradingEngine {
  readonly paper: PaperBroker;
  readonly mt5: Mt5Broker;
  readonly paperSymbols = PAPER_SYMBOLS;
  state: AgentState;
  journal: JournalEntry[] = [];
  lastAnalysis: Record<string, Analysis> = {};

  private listeners = new Set<(ev: EngineEvent) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private cycling = false;
  private decided = new Map<string, number>();
  private tracked = new Map<number, Tracked>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly journalFile: string;
  private readonly configFile: string;
  private readonly log: (message: string) => void;
  private readonly data: PaperDataSource;

  constructor(private opts: EngineOptions) {
    this.data = opts.data ?? publicData;
    this.log = opts.log ?? ((m) => console.log(`[trading] ${m}`));
    this.journalFile = path.join(opts.dataDir, 'trading-journal.json');
    this.configFile = path.join(opts.dataDir, 'trading-config.json');
    this.paper = new PaperBroker(10_000, { costBps: 2 });
    this.paper.onDeal = (deal) => this.onDeal(deal);
    this.mt5 = new Mt5Broker(opts.bridge);
    this.state = {
      config: { ...DEFAULT_CONFIG },
      running: false,
      halted: null,
      liveAllowed: false,
      startedAt: null,
      cycles: 0,
      lastCycleAt: null,
      lastError: null,
      consecutiveLosses: 0,
      cooldownUntil: 0,
      peakEquity: 0,
      dayStartEquity: 0,
      dayKey: '',
      lastSignal: {},
      tradesToday: 0,
    };
    this.load();
    opts.bridge.on((ev) => {
      if (ev.type === 'deal') this.onDeal(ev.data);
      else if (ev.type === 'disconnected' && this.state.running && this.state.config.broker === 'mt5') this.record('error', undefined, 'MetaTrader disconnected — orders paused until it reconnects');
      this.emit({ type: 'state' });
    });
  }

  // ---------------------------------------------------------------- events / persistence

  on(fn: (ev: EngineEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(ev: EngineEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(ev);
      } catch (err) {
        this.log(`listener error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private load(): void {
    try {
      fs.mkdirSync(this.opts.dataDir, { recursive: true });
      if (fs.existsSync(this.journalFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.journalFile, 'utf8')) as JournalEntry[];
        if (Array.isArray(parsed)) this.journal = parsed.filter((e) => e && typeof e === 'object' && typeof e.message === 'string').slice(-600);
      }
      if (fs.existsSync(this.configFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.configFile, 'utf8')) as Record<string, unknown>;
        this.state.config = sanitizeConfig(parsed);
      }
    } catch (err) {
      this.log(`could not load saved state: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
  }

  save(): void {
    try {
      fs.mkdirSync(this.opts.dataDir, { recursive: true });
      const tmp = `${this.journalFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.journal.slice(-600)));
      fs.renameSync(tmp, this.journalFile);
      fs.writeFileSync(this.configFile, JSON.stringify(this.state.config, null, 2));
    } catch (err) {
      this.log(`could not save state: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private record(type: JournalEntry['type'], symbol: string | undefined, message: string, extra: Partial<JournalEntry> = {}): JournalEntry {
    const entry: JournalEntry = {
      id: randomUUID(),
      time: Date.now(),
      type,
      broker: this.state.config.broker,
      symbol: symbol ?? '',
      message,
      ...extra,
    };
    this.journal.push(entry);
    if (this.journal.length > 600) this.journal.splice(0, this.journal.length - 600);
    this.log(`${type} ${symbol ?? ''} ${message}`);
    this.scheduleSave();
    this.emit({ type: 'journal', entry });
    return entry;
  }

  private onDeal(data: Record<string, unknown>): void {
    this.emit({ type: 'deal', data });
    if (data.entry !== 'out') return;
    const ticket = Number(data.ticket);
    const profit = Number(data.profit) || 0;
    const tracked = this.tracked.get(ticket);
    this.tracked.delete(ticket);
    if (Number(data.magic) !== AGENT_MAGIC && tracked === undefined) return; // someone else's trade
    if (profit < 0) {
      this.state.consecutiveLosses += 1;
      if (this.state.config.cooldownAfterLosses > 0 && this.state.consecutiveLosses >= this.state.config.cooldownAfterLosses) {
        this.state.cooldownUntil = Date.now() + this.state.config.cooldownMinutes * 60_000;
        this.record('halt', String(data.symbol ?? ''), `Cooling down after ${this.state.consecutiveLosses} consecutive losses until ${new Date(this.state.cooldownUntil).toISOString()}`, { profit });
      }
    } else if (profit > 0) {
      this.state.consecutiveLosses = 0;
    }
    this.record('close', String(data.symbol ?? ''), `Position ${ticket} closed with P&L ${profit.toFixed(2)}`, {
      profit,
      side: data.side === 'sell' ? 'sell' : 'buy',
      volume: Number(data.volume) || undefined,
      price: Number(data.price) || undefined,
      rMultiple: tracked?.riskMoney && tracked.riskMoney > 0 ? profit / tracked.riskMoney : undefined,
    });
    this.emit({ type: 'state' });
  }

  // ---------------------------------------------------------------- status

  status() {
    const s = this.state;
    return {
      config: s.config,
      running: s.running,
      halted: s.halted,
      liveAllowed: s.liveAllowed,
      startedAt: s.startedAt,
      cycles: s.cycles,
      lastCycleAt: s.lastCycleAt,
      lastError: s.lastError,
      consecutiveLosses: s.consecutiveLosses,
      cooldownUntil: s.cooldownUntil,
      peakEquity: s.peakEquity,
      dayStartEquity: s.dayStartEquity,
      lastSignal: s.lastSignal,
      tradesToday: s.tradesToday,
      bridge: this.opts.bridge.status(),
      paperSymbols: this.paperSymbols,
      strategies: ['confluence', 'trend', 'mean-reversion', 'breakout'],
      limits: { riskPctMax: 2, liveUnlockPhrase: LIVE_UNLOCK_PHRASE },
      journal: this.journal.slice(-100).reverse(),
      lastAnalysis: Object.fromEntries(Object.entries(this.lastAnalysis).map(([k, a]) => [k, { lastTime: a.lastTime, score: a.score, summary: a.summary }])),
    };
  }

  bridgeLog(): string[] {
    return this.opts.bridge.recentLog();
  }

  async account(broker: BrokerMode): Promise<AccountInfo> {
    return broker === 'mt5' ? this.mt5.account() : this.paper.account();
  }

  // ---------------------------------------------------------------- broker + data plumbing

  private broker(mode: BrokerMode): Broker {
    return mode === 'mt5' ? this.mt5 : this.paper;
  }

  /** Rates through the chosen source; paper mode also seeds the simulator's price. */
  private async rates(mode: BrokerMode, symbol: string, timeframe: Timeframe, count: number): Promise<Candle[]> {
    if (mode === 'mt5') return this.mt5.rates(symbol, timeframe, count);
    const rates = await this.data.rates(symbol, timeframe, count);
    const last = rates[rates.length - 1];
    if (last) {
      try {
        const t = await this.data.tick(symbol);
        this.paper.setPrice(symbol, t.bid, t.ask);
      } catch {
        this.paper.setPrice(symbol, last.close, last.close);
      }
    }
    return rates;
  }

  private async getTick(mode: BrokerMode, symbol: string): Promise<Tick> {
    if (mode === 'mt5') return this.mt5.tick(symbol);
    const t = await this.data.tick(symbol);
    this.paper.setPrice(symbol, t.bid, t.ask);
    return t;
  }

  private async symbolInfo(mode: BrokerMode, symbol: string): Promise<SymbolInfo> {
    return mode === 'mt5' ? this.mt5.symbolInfo(symbol) : this.data.symbolInfo(symbol);
  }

  /** Split a series into completed bars and the bar still forming (if any). */
  private splitForming(rates: Candle[], timeframe: Timeframe, now = Date.now()): { closed: Candle[]; forming: boolean } {
    if (!rates.length) return { closed: [], forming: false };
    const last = rates[rates.length - 1];
    const forming = now / 1000 - last.time < TF_SECONDS[timeframe] - 5;
    return forming ? { closed: rates.slice(0, -1), forming: true } : { closed: rates, forming: false };
  }

  // ---------------------------------------------------------------- agent loop

  async start(rawConfig: unknown): Promise<void> {
    const config = sanitizeConfig(rawConfig);
    if (config.broker === 'mt5' && !this.opts.bridge.status().connected) throw new Error('MetaTrader is not connected. Attach the Cyberdeck Bridge EA in MT5 first, or use the paper broker.');
    const account = await this.account(config.broker);
    const now = new Date();
    this.state.config = config;
    this.state.running = true;
    this.state.halted = null;
    this.state.startedAt = Date.now();
    this.state.lastError = null;
    this.state.peakEquity = account.equity || account.balance;
    this.state.dayStartEquity = account.equity || account.balance;
    this.state.dayKey = now.toISOString().slice(0, 10);
    this.state.consecutiveLosses = 0;
    this.state.cooldownUntil = 0;
    this.state.tradesToday = 0;
    this.mt5.deviation = config.deviation;
    this.decided.clear();
    this.save();
    this.record('info', undefined, `Agent started (${config.broker}, ${config.strategy}, ${config.symbols.join(', ')}, ${config.timeframe}, risk ${config.riskPct}% per trade, account ${account.tradeMode})`);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => void this.tick(), config.intervalSec * 1000);
    this.emit({ type: 'state' });
    void this.tick();
  }

  stop(reason = 'stopped by user'): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.state.running = false;
    this.state.halted = null;
    this.state.lastError = null;
    this.record('info', undefined, `Agent ${reason}. Open positions keep their stops and targets on the broker.`);
    this.emit({ type: 'state' });
  }

  private halt(message: string): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.state.running = false;
    this.state.halted = message;
    this.record('halt', undefined, `Agent halted: ${message}`);
    this.emit({ type: 'state' });
  }

  private async tick(): Promise<void> {
    if (!this.state.running || this.cycling) return;
    this.cycling = true;
    try {
      await this.cycle();
      this.state.lastError = null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.state.lastError = message;
      this.record('error', undefined, `Cycle failed: ${message}`);
    } finally {
      this.cycling = false;
      this.state.cycles += 1;
      this.state.lastCycleAt = Date.now();
      this.emit({ type: 'state' });
    }
  }

  // ---------------------------------------------------------------- market context

  /** Higher timeframe used for trend confirmation (roughly 4-6× the trading timeframe). */
  static readonly HTF: Partial<Record<Timeframe, Timeframe>> = { '1m': '15m', '5m': '1h', '15m': '4h', '30m': '4h', '1h': '4h', '4h': '1d', '1d': '1w' };

  private fundamentalsCache = new Map<string, { at: number; value: Fundamentals }>();

  async fundamentalsFor(symbol: string): Promise<Fundamentals> {
    const hit = this.fundamentalsCache.get(symbol);
    if (hit && Date.now() - hit.at < 2 * 60_000) return hit.value;
    const value = await getFundamentals(symbol, { bridge: this.opts.bridge }, { newsBlackoutMin: this.state.config.newsBlackoutMin });
    this.fundamentalsCache.set(symbol, { at: Date.now(), value });
    return value;
  }

  private async context(mode: BrokerMode, symbol: string, timeframe: Timeframe): Promise<{ htfCandles: Candle[]; htfTimeframe: Timeframe | null; fundamentals: Fundamentals | null }> {
    const htfTimeframe = TradingEngine.HTF[timeframe] ?? null;
    let htfCandles: Candle[] = [];
    if (htfTimeframe) {
      try {
        const r = await this.rates(mode, symbol, htfTimeframe, 300);
        htfCandles = this.splitForming(r, htfTimeframe).closed;
      } catch {
        htfCandles = [];
      }
    }
    let fundamentals: Fundamentals | null = null;
    try {
      fundamentals = await this.fundamentalsFor(symbol);
    } catch (err) {
      this.log(`fundamentals unavailable for ${symbol}: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { htfCandles, htfTimeframe, fundamentals };
  }

  private analysisOptions(c: AgentConfig, ctx: { htfCandles: Candle[]; htfTimeframe: Timeframe | null; fundamentals: Fundamentals | null }) {
    return {
      atrStopMult: c.atrStopMult,
      rr: c.rr,
      stopType: c.stopType,
      stopPct: c.stopPct,
      htf: ctx.htfTimeframe && ctx.htfCandles.length >= 50 ? { timeframe: ctx.htfTimeframe, candles: ctx.htfCandles } : undefined,
      fundamentalScore: c.useFundamentals && ctx.fundamentals ? ctx.fundamentals.score : undefined,
      fundamentalWeight: c.fundamentalWeight,
    };
  }

  private async cycle(): Promise<void> {
    const c = this.state.config;
    const broker = this.broker(c.broker);
    const now = new Date();
    const account = await broker.account();
    const equity = account.equity || account.balance;
    const dayKey = now.toISOString().slice(0, 10);
    if (dayKey !== this.state.dayKey) {
      this.state.dayKey = dayKey;
      this.state.dayStartEquity = equity;
      this.state.tradesToday = 0;
    }
    this.state.peakEquity = Math.max(this.state.peakEquity || equity, equity);

    const guard = assertAccountTradeable(account, this.state.liveAllowed);
    if (!guard.ok) {
      this.halt(guard.reason);
      return;
    }
    const limits = checkLimits({
      config: c,
      equity,
      balance: account.balance,
      dayStartEquity: this.state.dayStartEquity || equity,
      peakEquity: this.state.peakEquity || equity,
      openPositions: 0,
      symbolPositions: 0,
      spreadPoints: 0,
      consecutiveLosses: this.state.consecutiveLosses,
      cooldownUntil: this.state.cooldownUntil,
      now,
    });
    if (!limits.ok && 'halt' in limits) {
      this.halt(limits.reason);
      return;
    }

    const positions = await broker.positions();
    let managed = 0;
    let opened = 0;
    for (const symbol of c.symbols) {
      const rates = await this.rates(c.broker, symbol, c.timeframe, 420);
      if (rates.length < 60) {
        this.record('skip', symbol, `Not enough candles yet (${rates.length})`);
        continue;
      }
      const tick = await this.getTick(c.broker, symbol);
      const { closed } = this.splitForming(rates, c.timeframe);
      const ctx = await this.context(c.broker, symbol, c.timeframe);
      const result = analyze(symbol, c.timeframe, closed, this.analysisOptions(c, ctx));
      if (!result) continue;
      this.lastAnalysis[symbol] = result;
      this.chartCache.set(symbol, closed);
      if (ctx.htfCandles.length) this.chartCache.set(`${symbol}:${ctx.htfTimeframe}`, ctx.htfCandles);
      const price = tick.bid;

      // 1. Manage what is already open: time stops, partial profits, break-even, trailing, signal exits.
      let sym: SymbolInfo | null = null;
      for (const p of positions.filter((x) => x.symbol === symbol)) {
        const tracked = this.tracked.get(p.ticket);
        const info = trackedInfo(tracked, p);
        const sign = p.side === 'buy' ? 1 : -1;
        const profit = (price - p.openPrice) * sign;
        const barsOpen = (Date.now() - p.openTime * 1000) / (TF_SECONDS[c.timeframe] * 1000);
        if (c.maxBarsInTrade > 0 && barsOpen >= c.maxBarsInTrade && profit < info.initialRisk * c.breakevenTriggerR) {
          const r = await broker.close(p.ticket);
          this.record(r.ok ? 'close' : 'error', symbol, r.ok ? `Time stop: closed after ${Math.round(barsOpen)} bars below ${c.breakevenTriggerR}R` : `Could not close ${p.ticket}: ${r.message}`, { profit: p.profit });
          this.tracked.delete(p.ticket);
          continue;
        }
        sym ??= await this.symbolInfo(c.broker, symbol);
        const partial = partialCloseDecision({ side: p.side, openPrice: p.openPrice, volume: p.volume, price, initialRisk: info.initialRisk, alreadyReduced: Boolean(tracked?.reduced) }, c, sym);
        if (partial.close) {
          const r = await broker.closePartial(p.ticket, partial.lots);
          if (r.ok && tracked) tracked.reduced = true;
          this.record(r.ok ? 'close' : 'error', symbol, r.ok ? `${partial.reason}: closed ${partial.lots} at ${fmt(r.price || price)}` : `Partial close failed for ${p.ticket}: ${r.message}`, { profit: p.profit, volume: partial.lots, price: r.price || price });
        }
        if (c.exitOnOpposite && result.signals[c.strategy].action !== 'hold' && result.signals[c.strategy].action !== p.side) {
          const r = await broker.close(p.ticket);
          this.record(r.ok ? 'close' : 'error', symbol, r.ok ? `Closed by opposite signal at ${fmt(price)}` : `Could not close ${p.ticket}: ${r.message}`, { profit: p.profit });
          this.tracked.delete(p.ticket);
          continue;
        }
        const m = manageStop(p.side, p.openPrice, p.sl, price, info.initialRisk, result.indicators.atr14, { breakeven: c.breakeven, trailing: c.trailing, breakevenTriggerR: c.breakevenTriggerR, trailStartR: c.trailStartR, trailAtrMult: c.trailAtrMult });
        if (m.changed) {
          const r = await broker.modify(p.ticket, m.sl, p.tp);
          managed++;
          this.record(r.ok ? 'modify' : 'error', symbol, r.ok ? `${m.reason}: stop → ${fmt(m.sl)}` : `Could not modify ${p.ticket}: ${r.message}`, { sl: m.sl });
        }
      }

      // 2. Decide once per completed bar.
      const last = closed[closed.length - 1];
      const key = `${symbol}:${c.timeframe}:${last.time}`;
      if (this.decided.get(key)) continue;
      this.decided.set(key, Date.now());
      if (this.decided.size > 200) {
        const first = this.decided.keys().next().value;
        if (first) this.decided.delete(first);
      }
      const signal = result.signals[c.strategy];
      this.state.lastSignal[symbol] = { action: signal.action, confidence: signal.confidence, time: Date.now() };
      if (signal.action === 'hold' || signal.stop === undefined) {
        this.emit({ type: 'state' });
        continue;
      }
      const openForSymbol = positions.filter((p) => p.symbol === symbol).length;
      sym ??= await this.symbolInfo(c.broker, symbol);
      const verdict = checkLimits({
        config: c,
        equity,
        balance: account.balance,
        dayStartEquity: this.state.dayStartEquity || equity,
        peakEquity: this.state.peakEquity || equity,
        openPositions: positions.length + opened,
        symbolPositions: openForSymbol,
        spreadPoints: sym.spreadPoints,
        consecutiveLosses: this.state.consecutiveLosses,
        cooldownUntil: this.state.cooldownUntil,
        now,
        tradesToday: this.state.tradesToday,
        atrPct: result.indicators.atrPct,
        newsRisk: c.useFundamentals ? (ctx.fundamentals?.newsRisk ?? false) : false,
      });
      if (!verdict.ok) {
        if ('halt' in verdict) this.halt(verdict.reason);
        else this.record('skip', symbol, `${signal.action.toUpperCase()} signal skipped: ${verdict.reason}`, { reasons: signal.reasons.slice(0, 3) });
        continue;
      }
      const entry = signal.action === 'buy' ? tick.ask : tick.bid;
      let stop = signal.stop;
      // Respect the broker's minimum stop distance by pushing the stop further away (never closer).
      const minDistance = sym.stopsLevelPoints * sym.point;
      if (minDistance > 0 && Math.abs(entry - stop) < minDistance) stop = signal.action === 'buy' ? entry - minDistance : entry + minDistance;
      if (c.aiMode !== 'off') {
        const review = await this.review(symbol, result, signal, c.timeframe, ctx);
        const combined = combineReview(signal, review, c.aiMode);
        this.record('ai', symbol, combined.note, { reasons: [review.rationale, ...review.risks].filter(Boolean).slice(0, 4) });
        if (!combined.proceed) continue;
      }
      const sized = sizePosition({ balance: account.balance, riskPct: c.riskPct, entry, stop, info: sym });
      if (!sized.ok) {
        this.record('skip', symbol, `Not traded: ${sized.reason}`);
        continue;
      }
      const tp = signal.targets?.[0] ?? 0;
      const stopError = validateStops(signal.action, entry, stop, tp);
      if (stopError) {
        this.record('skip', symbol, `Not traded: ${stopError}`);
        continue;
      }
      const order = await broker.open({ symbol, side: signal.action, lots: sized.lots, sl: stop, tp, comment: 'cyberdeck' });
      if (!order.ok) {
        this.record('error', symbol, `Order refused: ${order.message}`);
        continue;
      }
      const ticket = order.positionTicket ?? order.deal ?? 0;
      if (ticket) this.tracked.set(ticket, { ticket, symbol, side: signal.action, entry: order.price || entry, initialRisk: Math.abs((order.price || entry) - stop), riskMoney: sized.estimatedRisk, atr: result.indicators.atr14, openTime: Math.floor(Date.now() / 1000) });
      opened++;
      this.state.tradesToday += 1;
      const context = [result.mtf ? `${result.mtf.timeframe} ${result.mtf.trend}` : null, ctx.fundamentals && c.useFundamentals ? `sentiment ${ctx.fundamentals.score >= 0 ? '+' : ''}${ctx.fundamentals.score.toFixed(2)}` : null].filter(Boolean).join(', ');
      this.record('open', symbol, `${signal.action.toUpperCase()} ${sized.lots} at ${fmt(order.price || entry)} — stop ${fmt(stop)}, target ${fmt(tp)}, risk ${sized.estimatedRisk.toFixed(2)} (${c.riskPct}%)${context ? ` · ${context}` : ''}`, {
        side: signal.action,
        volume: sized.lots,
        price: order.price || entry,
        sl: stop,
        tp,
        reasons: signal.reasons.slice(0, 5),
      });
    }
    if (managed) this.emit({ type: 'state' });
  }

  private async review(symbol: string, result: Analysis, signal: Analysis['signals'][keyof Analysis['signals']], timeframe: Timeframe, ctx: { htfCandles: Candle[]; htfTimeframe: Timeframe | null; fundamentals: Fundamentals | null }): Promise<AiReview> {
    try {
      const png = renderChart(this.chartCache.get(symbol) ?? [], result.indicators, { symbol, timeframe, signal: { action: signal.action, stop: signal.stop, targets: signal.targets }, supports: result.supports, resistances: result.resistances });
      let chartPngHtf: Buffer | undefined;
      if (ctx.htfTimeframe && ctx.htfCandles.length >= 60) {
        const htfSnapshot = computeSnapshot(ctx.htfCandles);
        if (htfSnapshot) chartPngHtf = renderChart(ctx.htfCandles, htfSnapshot, { symbol, timeframe: ctx.htfTimeframe, signal: { action: 'hold' } });
      }
      return await aiChartReview({ symbol, timeframe, strategy: this.state.config.strategy, analysis: result, signal, chartPng: png, chartPngHtf, fundamentals: ctx.fundamentals });
    } catch (err) {
      return { available: false, action: 'hold', confidence: 0, agreement: 'neutral', rationale: '', risks: [], invalidation: '', model: '', error: err instanceof Error ? err.message : String(err) };
    }
  }

  private chartCache = new Map<string, Candle[]>();

  // ---------------------------------------------------------------- manual actions

  async analyze(mode: BrokerMode, symbol: string, timeframe: Timeframe): Promise<{ candles: Candle[]; analysis: Analysis | null; tick: Tick | null; fundamentals: Fundamentals | null; htfCandles: Candle[]; htfTimeframe: Timeframe | null }> {
    const rates = await this.rates(mode, symbol, timeframe, 420);
    let tick: Tick | null = null;
    try {
      tick = await this.getTick(mode, symbol);
    } catch {
      tick = null;
    }
    const ctx = await this.context(mode, symbol, timeframe);
    const { closed } = this.splitForming(rates, timeframe);
    const analysis = analyze(symbol, timeframe, closed, this.analysisOptions(this.state.config, ctx));
    this.chartCache.set(symbol, rates);
    if (ctx.htfCandles.length) this.chartCache.set(`${symbol}:${ctx.htfTimeframe}`, ctx.htfCandles);
    if (analysis) this.lastAnalysis[symbol] = analysis;
    return { candles: rates, analysis, tick, fundamentals: ctx.fundamentals, htfCandles: ctx.htfCandles, htfTimeframe: ctx.htfTimeframe };
  }

  async reviewNow(mode: BrokerMode, symbol: string, timeframe: Timeframe): Promise<AiReview> {
    const { analysis, fundamentals, htfCandles, htfTimeframe } = await this.analyze(mode, symbol, timeframe);
    if (!analysis) throw new Error('Not enough candles to analyse');
    const signal = analysis.signals[this.state.config.strategy];
    const png = renderChart(this.chartCache.get(symbol) ?? [], analysis.indicators, { symbol, timeframe, signal: { action: signal.action, stop: signal.stop, targets: signal.targets }, supports: analysis.supports, resistances: analysis.resistances });
    let chartPngHtf: Buffer | undefined;
    if (htfTimeframe && htfCandles.length >= 60) {
      const snap = computeSnapshot(htfCandles);
      if (snap) chartPngHtf = renderChart(htfCandles, snap, { symbol, timeframe: htfTimeframe, signal: { action: 'hold' } });
    }
    return aiChartReview({ symbol, timeframe, strategy: this.state.config.strategy, analysis, signal, chartPng: png, chartPngHtf, htfTimeframe, fundamentals });
  }

  /** Text-only AI briefing (technicals + fundamentals + open positions). */
  async marketBrief(mode: BrokerMode, symbol: string, timeframe: Timeframe): Promise<AiBrief> {
    const { analysis, fundamentals } = await this.analyze(mode, symbol, timeframe);
    if (!analysis) throw new Error('Not enough candles to analyse');
    const positions = await this.positions(mode, symbol);
    return aiMarketBrief({ symbol, timeframe, analysis, fundamentals, openPositions: positions, language: getLanguageName() });
  }

  /** AI second opinion on one open position. */
  async positionReview(mode: BrokerMode, ticket: number): Promise<AiPositionVerdict> {
    const all = await this.positions(mode);
    const position = all.find((p) => p.ticket === ticket);
    if (!position) throw new Error('Position not found');
    const { analysis, fundamentals } = await this.analyze(mode, position.symbol, this.state.config.timeframe);
    if (!analysis) throw new Error('Not enough candles to analyse');
    return aiPositionReview({ symbol: position.symbol, timeframe: this.state.config.timeframe, position, analysis, fundamentals });
  }

  /** Fundamental snapshot for a symbol (cached two minutes). */
  async fundamentals(symbol: string): Promise<Fundamentals> {
    return this.fundamentalsFor(symbol);
  }

  async chartPng(mode: BrokerMode, symbol: string, timeframe: Timeframe): Promise<Buffer> {
    const { analysis } = await this.analyze(mode, symbol, timeframe);
    const candles = this.chartCache.get(symbol) ?? [];
    if (!analysis) return renderChart(candles.slice(-110), { close: candles[candles.length - 1]?.close ?? 0 } as Analysis['indicators'], { symbol, timeframe });
    const signal = analysis.signals[this.state.config.strategy];
    return renderChart(candles, analysis.indicators, { symbol, timeframe, signal: { action: signal.action, stop: signal.stop, targets: signal.targets }, supports: analysis.supports, resistances: analysis.resistances });
  }

  /** Manual ticket: either an explicit lot size or a risk percentage with an ATR-based stop. */
  async placeManual(input: { broker: BrokerMode; symbol: string; side: Side; lots?: number; riskPct?: number; stop?: number; tp?: number }): Promise<OrderResult & { journalId?: string }> {
    const broker = this.broker(input.broker);
    const account = await broker.account();
    const guard = assertAccountTradeable(account, this.state.liveAllowed);
    if (!guard.ok) throw new Error(guard.reason);
    const symbol = String(input.symbol || '').trim().toUpperCase();
    if (!/^[A-Z0-9._\-]{2,20}$/.test(symbol)) throw new Error('Invalid symbol');
    const info = await this.symbolInfo(input.broker, symbol);
    const tick = await this.getTick(input.broker, symbol);
    const entry = input.side === 'buy' ? tick.ask : tick.bid;
    let stop = Number(input.stop) || 0;
    if (!(stop > 0)) {
      const { closed } = this.splitForming(await this.rates(input.broker, symbol, this.state.config.timeframe, 120), this.state.config.timeframe);
      const analysis = analyze(symbol, this.state.config.timeframe, closed, { atrStopMult: this.state.config.atrStopMult, rr: this.state.config.rr });
      const atr = analysis?.indicators.atr14 ?? entry * 0.01;
      stop = input.side === 'buy' ? entry - atr * 2 : entry + atr * 2;
    }
    let lots = Number(input.lots) || 0;
    if (!(lots > 0)) {
      const riskPct = Math.min(2, Math.max(0.05, Number(input.riskPct) || this.state.config.riskPct));
      const sized = sizePosition({ balance: account.balance, riskPct, entry, stop, info });
      if (!sized.ok) throw new Error(sized.reason ?? 'Could not size the order');
      lots = sized.lots;
    } else {
      lots = Math.min(info.volumeMax, Math.max(info.volumeMin, lots));
    }
    const tp = Number(input.tp) || 0;
    const err = validateStops(input.side, entry, stop, tp);
    if (err) throw new Error(err);
    const order = await broker.open({ symbol, side: input.side, lots, sl: stop, tp, comment: 'cyberdeck manual' });
    const ticket = order.positionTicket ?? order.deal ?? 0;
    if (order.ok && ticket) this.tracked.set(ticket, { ticket, symbol, side: input.side, entry: order.price || entry, initialRisk: Math.abs((order.price || entry) - stop), atr: 0, openTime: Date.now() });
    const entry_ = this.record(order.ok ? 'open' : 'error', symbol, order.ok ? `Manual ${input.side.toUpperCase()} ${lots} at ${fmt(order.price || entry)} — stop ${fmt(stop)}${tp ? `, target ${fmt(tp)}` : ''}` : `Manual order refused: ${order.message}`, { side: input.side, volume: lots, price: order.price || entry, sl: stop, tp: tp || undefined });
    return { ...order, journalId: entry_.id };
  }

  async closePosition(mode: BrokerMode, ticket: number): Promise<OrderResult> {
    const broker = this.broker(mode);
    const r = await broker.close(ticket);
    this.tracked.delete(ticket);
    this.record(r.ok ? 'close' : 'error', undefined, r.ok ? `Position ${ticket} closed on request` : `Could not close ${ticket}: ${r.message}`);
    return r;
  }

  /** Panic button: flatten every Cyberdeck position (MetaTrader: only those with the agent's magic number). */
  async closeAll(mode: BrokerMode): Promise<{ closed: number; failed: number }> {
    if (this.state.running) this.stop('stopped by the panic button');
    const broker = this.broker(mode);
    const result = await broker.closeAll();
    this.tracked.clear();
    this.record(result.failed ? 'error' : 'close', undefined, `Close all: ${result.closed} closed, ${result.failed} failed`);
    return result;
  }

  async positions(mode: BrokerMode, symbol?: string): Promise<Position[]> {
    return this.broker(mode).positions(symbol);
  }

  async symbols(mode: BrokerMode): Promise<string[]> {
    return mode === 'mt5' ? this.opts.bridge.symbols() : this.paperSymbols;
  }

  async backtest(input: { broker: BrokerMode; symbol: string; timeframe: Timeframe; strategy: AgentConfig['strategy']; candles?: number; costBps?: number; stopType?: AgentConfig['stopType']; stopPct?: number }): Promise<BacktestResult> {
    const symbol = String(input.symbol || '').trim().toUpperCase();
    const count = Math.min(1000, Math.max(300, Number(input.candles) || 1000));
    const candles = await this.rates(input.broker, symbol, input.timeframe, count);
    const info = await this.symbolInfo(input.broker, symbol);
    const c = this.state.config;
    const result = runBacktest({ symbol, timeframe: input.timeframe, strategy: input.strategy, candles, riskPct: c.riskPct, atrStopMult: c.atrStopMult, rr: c.rr, breakeven: c.breakeven, trailing: c.trailing, exitOnOpposite: c.exitOnOpposite, stopType: input.stopType ?? c.stopType, stopPct: input.stopType === 'percent' ? Math.min(20, Math.max(0.1, Number(input.stopPct) || c.stopPct)) : c.stopPct, costBps: Math.min(50, Math.max(0, Number(input.costBps) ?? 4)), startingEquity: 10_000, info });
    this.record('info', symbol, result.ok ? `Backtest ${input.strategy} on ${result.candles} bars: ${result.stats.trades} trades, win rate ${result.stats.winRate.toFixed(1)}%, net ${result.stats.netProfitPct.toFixed(2)}%, max DD ${result.stats.maxDrawdownPct.toFixed(2)}%` : `Backtest failed: ${result.error}`);
    return result;
  }

  allowLive(phrase: string): boolean {
    if (String(phrase ?? '').trim().toUpperCase() !== LIVE_UNLOCK_PHRASE) return false;
    this.state.liveAllowed = true;
    this.record('halt', undefined, 'Live trading on real-money accounts UNLOCKED for this server session by the owner');
    this.emit({ type: 'state' });
    return true;
  }

  revokeLive(): void {
    this.state.liveAllowed = false;
    this.record('info', undefined, 'Live trading locked again');
    this.emit({ type: 'state' });
  }

  updateConfig(raw: Record<string, unknown>): AgentConfig {
    this.state.config = sanitizeConfig(raw);
    this.mt5.deviation = this.state.config.deviation;
    this.save();
    this.emit({ type: 'state' });
    return this.state.config;
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.save();
  }
}

function trackedInfo(t: Tracked | undefined, p: Position): { initialRisk: number } {
  if (t && t.initialRisk > 0) return t;
  // Positions opened elsewhere (or after a restart): infer the initial risk from the current stop.
  return { initialRisk: Math.abs(p.openPrice - p.sl) || Math.abs(p.openPrice - p.currentPrice) * 0.5 };
}

const getLanguageName = (): string => getLanguage().aiName;

const fmt = (v: number, digits?: number): string => {
  if (!Number.isFinite(v)) return 'n/a';
  const d = digits ?? (Math.abs(v) < 1 ? 5 : Math.abs(v) < 100 ? 3 : 2);
  return v.toFixed(d);
};

export { paperSymbolInfo };
