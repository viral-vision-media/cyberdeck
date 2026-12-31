// Broker abstraction: MetaTrader 5 (through the EA bridge) and an in-memory paper broker.
import { Mt5Bridge, toAccountInfo } from './mt5Bridge.js';
import type { AccountInfo, Candle, OrderResult, Position, Side, SymbolInfo, Tick, Timeframe } from './types.js';

export const AGENT_MAGIC = 770077;

export interface OpenRequest {
  symbol: string;
  side: Side;
  lots: number;
  sl: number;
  tp: number;
  comment: string;
}

export interface Broker {
  readonly mode: 'paper' | 'mt5';
  account(): Promise<AccountInfo>;
  symbolInfo(symbol: string): Promise<SymbolInfo>;
  positions(symbol?: string): Promise<Position[]>;
  rates(symbol: string, timeframe: Timeframe, count: number): Promise<Candle[]>;
  tick(symbol: string): Promise<Tick>;
  open(req: OpenRequest): Promise<OrderResult>;
  close(ticket: number): Promise<OrderResult>;
  /** Close part of a position (banking profit while the rest keeps running). */
  closePartial(ticket: number, lots: number): Promise<OrderResult>;
  modify(ticket: number, sl: number, tp: number): Promise<OrderResult>;
  closeAll(): Promise<{ closed: number; failed: number }>;
}

/** Checks that a stop and target sit on the correct sides of the entry price. */
export function validateStops(side: Side, entry: number, sl: number, tp: number): string | null {
  if (!(sl > 0)) return 'A stop-loss is required for every order';
  if (side === 'buy' && sl >= entry) return 'Stop-loss must be below the entry for a buy';
  if (side === 'sell' && sl <= entry) return 'Stop-loss must be above the entry for a sell';
  if (tp > 0) {
    if (side === 'buy' && tp <= entry) return 'Take-profit must be above the entry for a buy';
    if (side === 'sell' && tp >= entry) return 'Take-profit must be below the entry for a sell';
  }
  return null;
}

export class Mt5Broker implements Broker {
  readonly mode = 'mt5' as const;
  /** Maximum slippage in points accepted on orders. */
  deviation = 30;
  constructor(private bridge: Mt5Bridge) {}

  async account(): Promise<AccountInfo> {
    const acc = toAccountInfo(await this.bridge.call<Record<string, unknown>>('account'));
    if (acc) return acc;
    return this.bridge.getAccount();
  }
  symbolInfo(symbol: string): Promise<SymbolInfo> {
    return this.bridge.symbolInfo(symbol);
  }
  positions(symbol?: string): Promise<Position[]> {
    return this.bridge.positions().then((list) => (symbol ? list.filter((p) => p.symbol === symbol) : list));
  }
  rates(symbol: string, timeframe: Timeframe, count: number): Promise<Candle[]> {
    return this.bridge.rates(symbol, timeframe, count);
  }
  tick(symbol: string): Promise<Tick> {
    return this.bridge.tick(symbol);
  }
  open(req: OpenRequest): Promise<OrderResult> {
    return this.bridge.marketOrder({ ...req, magic: AGENT_MAGIC, deviation: this.deviation });
  }
  close(ticket: number): Promise<OrderResult> {
    return this.bridge.close(ticket);
  }
  closePartial(ticket: number, lots: number): Promise<OrderResult> {
    return this.bridge.close(ticket, lots);
  }
  modify(ticket: number, sl: number, tp: number): Promise<OrderResult> {
    return this.bridge.modify(ticket, sl, tp);
  }
  closeAll(): Promise<{ closed: number; failed: number }> {
    return this.bridge.closeAll(AGENT_MAGIC);
  }
}

export interface PaperFillOptions {
  /** Basis points of adverse fill on each side (spread + slippage). */
  costBps: number;
  /** Latest prices used for equity when no tick has been fetched yet. */
  onDeal?: (deal: Record<string, unknown>) => void;
}

/**
 * In-memory simulator with realistic frictions: orders fill at the adverse side of a
 * spread, every position must carry a stop, and P&L is marked to the latest price.
 */
export class PaperBroker implements Broker {
  readonly mode = 'paper' as const;
  private balanceValue: number;
  private positionsMap = new Map<number, Position>();
  private nextTicket = 1000;
  private prices = new Map<string, Tick>();
  costBps: number;
  onDeal?: (deal: Record<string, unknown>) => void;

  constructor(startingBalance = 10_000, opts: Partial<PaperFillOptions> = {}) {
    this.balanceValue = startingBalance;
    this.costBps = opts.costBps ?? 2;
    this.onDeal = opts.onDeal;
  }

  reset(balance = 10_000): void {
    this.balanceValue = balance;
    this.positionsMap.clear();
    this.prices.clear();
  }

  /** Paper symbols are quoted in units: one lot = one unit, one point = one tick worth the same. */
  async symbolInfo(symbol: string): Promise<SymbolInfo> {
    const price = this.prices.get(symbol)?.bid ?? 1;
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
      spreadPoints: Math.max(1, Math.round((this.costBps / 10_000) * 2 * (1 / point) * price)),
    };
  }

  setPrice(symbol: string, bid: number, ask = bid): void {
    this.prices.set(symbol, { bid, ask, time: Math.floor(Date.now() / 1000) });
  }

  async tick(symbol: string): Promise<Tick> {
    const t = this.prices.get(symbol);
    if (!t) throw new Error(`No price for ${symbol} yet`);
    return t;
  }

  async rates(): Promise<Candle[]> {
    throw new Error('Paper broker has no market data source');
  }

  async account(): Promise<AccountInfo> {
    let floating = 0;
    for (const p of this.positionsMap.values()) floating += this.unrealized(p);
    return {
      login: 0,
      name: 'Paper account',
      server: 'cyberdeck-paper',
      currency: 'USD',
      balance: this.balanceValue,
      equity: this.balanceValue + floating,
      marginFree: this.balanceValue,
      leverage: 1,
      tradeMode: 'demo',
      tradeAllowed: true,
    };
  }

  private unrealized(p: Position): number {
    const price = this.prices.get(p.symbol);
    if (!price) return 0;
    const exit = p.side === 'buy' ? price.bid : price.ask;
    return (exit - p.openPrice) * (p.side === 'buy' ? 1 : -1) * p.volume;
  }

  async positions(symbol?: string): Promise<Position[]> {
    const list: Position[] = [];
    for (const p of this.positionsMap.values()) {
      const price = this.prices.get(p.symbol);
      list.push({ ...p, profit: this.unrealized(p), currentPrice: price ? (p.side === 'buy' ? price.bid : price.ask) : p.openPrice });
    }
    return symbol ? list.filter((p) => p.symbol === symbol) : list;
  }

  async open(req: OpenRequest): Promise<OrderResult> {
    const price = this.prices.get(req.symbol);
    if (!price) return { ok: false, retcode: 0, message: `No price for ${req.symbol}` };
    const slip = req.side === 'buy' ? 1 + this.costBps / 10_000 : 1 - this.costBps / 10_000;
    const fill = (req.side === 'buy' ? price.ask : price.bid) * slip;
    const err = validateStops(req.side, fill, req.sl, req.tp);
    if (err) return { ok: false, retcode: 10016, message: err };
    const ticket = this.nextTicket++;
    const rounded = Number(fill.toFixed(8));
    this.positionsMap.set(ticket, {
      ticket,
      symbol: req.symbol,
      side: req.side,
      volume: req.lots,
      openPrice: rounded,
      sl: req.sl,
      tp: req.tp,
      profit: 0,
      swap: 0,
      openTime: Math.floor(Date.now() / 1000),
      comment: req.comment,
      currentPrice: rounded,
    });
    this.onDeal?.({ ticket, symbol: req.symbol, side: req.side, entry: 'in', volume: req.lots, price: rounded, profit: 0, magic: AGENT_MAGIC });
    return { ok: true, retcode: 10009, message: 'Paper fill', deal: ticket, order: ticket, price: rounded, volume: req.lots, positionTicket: ticket };
  }

  close(ticket: number): Promise<OrderResult> {
    return Promise.resolve(this.closeSync(ticket));
  }

  closeSync(ticket: number, lots?: number): OrderResult {
    const p = this.positionsMap.get(ticket);
    if (!p) return { ok: false, retcode: 10036, message: `Position ${ticket} not found` };
    const price = this.prices.get(p.symbol);
    if (!price) return { ok: false, retcode: 0, message: `No price for ${p.symbol}` };
    const slip = p.side === 'buy' ? 1 - this.costBps / 10_000 : 1 + this.costBps / 10_000;
    const exit = (p.side === 'buy' ? price.bid : price.ask) * slip;
    const partial = lots !== undefined && lots > 0 && lots < p.volume - 1e-12;
    const volume = partial ? lots : p.volume;
    const profit = (exit - p.openPrice) * (p.side === 'buy' ? 1 : -1) * volume;
    this.balanceValue += profit;
    if (partial) {
      p.volume = Number((p.volume - volume).toFixed(8));
      this.onDeal?.({ ticket, symbol: p.symbol, side: p.side, entry: 'partial', volume, price: exit, profit, magic: AGENT_MAGIC });
      return { ok: true, retcode: 10009, message: 'Paper partial close', deal: ticket, order: ticket, price: exit, volume, positionTicket: ticket };
    }
    this.positionsMap.delete(ticket);
    this.onDeal?.({ ticket, symbol: p.symbol, side: p.side, entry: 'out', volume, price: exit, profit, magic: AGENT_MAGIC });
    return { ok: true, retcode: 10009, message: 'Paper close', deal: ticket, order: ticket, price: exit, volume, positionTicket: ticket };
  }

  closePartial(ticket: number, lots: number): Promise<OrderResult> {
    return Promise.resolve(this.closeSync(ticket, lots));
  }

  async modify(ticket: number, sl: number, tp: number): Promise<OrderResult> {
    const p = this.positionsMap.get(ticket);
    if (!p) return { ok: false, retcode: 10036, message: `Position ${ticket} not found` };
    const err = validateStops(p.side, p.openPrice, sl, tp);
    if (err) return { ok: false, retcode: 10016, message: err };
    p.sl = sl;
    p.tp = tp;
    return { ok: true, retcode: 10009, message: 'Paper modify', deal: 0, order: 0, positionTicket: ticket };
  }

  async closeAll(): Promise<{ closed: number; failed: number }> {
    let closed = 0;
    let failed = 0;
    for (const ticket of [...this.positionsMap.keys()]) {
      const r = await this.close(ticket);
      if (r.ok) closed++;
      else failed++;
    }
    return { closed, failed };
  }

  /** Settle stops against a completed bar (used by the backtester and the paper feed). */
  applyBar(symbol: string, bar: Candle): { ticket: number; reason: 'stop-loss' | 'take-profit'; price: number }[] {
    const out: Array<{ ticket: number; reason: 'stop-loss' | 'take-profit'; price: number }> = [];
    for (const [ticket, p] of [...this.positionsMap.entries()]) {
      if (p.symbol !== symbol) continue;
      // Conservative: when a bar touches both levels, assume the stop was hit first.
      const hitStop = p.side === 'buy' ? bar.low <= p.sl : bar.high >= p.sl;
      const hitTp = p.tp > 0 && (p.side === 'buy' ? bar.high >= p.tp : bar.low <= p.tp);
      if (hitStop) {
        this.setPrice(symbol, p.sl, p.sl);
        this.closeSync(ticket);
        out.push({ ticket, reason: 'stop-loss', price: p.sl });
      } else if (hitTp) {
        this.setPrice(symbol, p.tp, p.tp);
        this.closeSync(ticket);
        out.push({ ticket, reason: 'take-profit', price: p.tp });
      }
    }
    return out;
  }
}
