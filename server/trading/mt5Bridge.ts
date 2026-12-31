// Local TCP bridge for the Cyberdeck MetaTrader 5 Expert Advisor (mql5/CyberdeckBridge.mq5).
//
// Transport: one message per line.
//   EA  -> server : JSON objects (hello, responses, events, heartbeats)
//   server -> EA  : compact text commands  `id|method|key=value;key=value`
// MQL5 has no built-in JSON parser, so the direction that needs parsing in the terminal is the
// trivially splittable one; the data-heavy direction is produced with a tiny JSON writer in the EA.
import * as net from 'net';
import { randomUUID } from 'crypto';
import { normalizeCalendar } from './fundamentals.js';
import type { AccountInfo, Candle, OrderResult, Position, Side, SymbolInfo, Tick, Timeframe } from './types.js';

export type Mt5Method = 'account' | 'symbols' | 'symbol' | 'rates' | 'tick' | 'positions' | 'orders' | 'order' | 'close' | 'modify' | 'closeall' | 'calendar';

export interface BridgeStatus {
  listening: boolean;
  host: string;
  port: number;
  connected: boolean;
  connectedAt: number | null;
  lastSeen: number | null;
  terminal: string | null;
  account: AccountInfo | null;
  tokenRequired: boolean;
  /** Shared secret the Expert Advisor must present (shown in the UI so it can be copied into the EA). */
  token: string;
}

export type BridgeEvent =
  | { type: 'connected'; account: AccountInfo | null; terminal: string | null }
  | { type: 'disconnected'; reason: string }
  | { type: 'deal'; data: Record<string, unknown> }
  | { type: 'account'; account: AccountInfo }
  | { type: 'log'; message: string };

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout>; method: string };

const TF_CODES: Record<Timeframe, string> = { '1m': 'm1', '5m': 'm5', '15m': 'm15', '30m': 'm30', '1h': 'h1', '4h': 'h4', '1d': 'd1', '1w': 'w1' };

/** Remove characters that would break the compact command format. */
const clean = (v: unknown): string => String(v ?? '').replace(/[|=;\r\n]/g, '');

export function encodeCommand(id: string, method: string, params: Record<string, unknown> = {}): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${clean(k)}=${clean(v)}`);
  return `${clean(id)}|${clean(method)}|${parts.join(';')}\n`;
}

export function parseCommand(line: string): { id: string; method: string; params: Record<string, string> } | null {
  const [id, method, rest = ''] = line.split('|');
  if (!id || !method) return null;
  const params: Record<string, string> = {};
  for (const pair of rest.split(';')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    if (eq < 0) continue;
    params[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return { id, method, params };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() ? Number(v) : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const sideOf = (v: unknown): Side => (Number(v) === 0 || v === 'buy' ? 'buy' : 'sell');

export function toAccountInfo(raw: Record<string, unknown> | undefined): AccountInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const mode = Number(raw.tradeMode);
  return {
    login: num(raw.login),
    name: str(raw.name),
    server: str(raw.server),
    currency: str(raw.currency) || 'USD',
    balance: num(raw.balance),
    equity: num(raw.equity),
    marginFree: num(raw.marginFree),
    leverage: num(raw.leverage),
    tradeMode: mode === 2 ? 'real' : mode === 1 ? 'contest' : 'demo',
    tradeAllowed: raw.tradeAllowed === true || raw.tradeAllowed === 1,
  };
}

export function toSymbolInfo(raw: Record<string, unknown>): SymbolInfo {
  return {
    symbol: str(raw.symbol),
    digits: num(raw.digits),
    point: num(raw.point),
    tickSize: num(raw.tickSize) || num(raw.point),
    tickValue: num(raw.tickValue),
    contractSize: num(raw.contractSize),
    volumeMin: num(raw.volumeMin) || 0.01,
    volumeMax: num(raw.volumeMax) || 100,
    volumeStep: num(raw.volumeStep) || 0.01,
    stopsLevelPoints: num(raw.stopsLevelPoints),
    spreadPoints: num(raw.spreadPoints),
    ...(typeof raw.swapLong === 'number' ? { swapLong: raw.swapLong } : {}),
    ...(typeof raw.swapShort === 'number' ? { swapShort: raw.swapShort } : {}),
  };
}

export function toPosition(raw: Record<string, unknown>): Position {
  return {
    ticket: num(raw.ticket),
    symbol: str(raw.symbol),
    side: sideOf(raw.side ?? raw.type),
    volume: num(raw.volume),
    openPrice: num(raw.openPrice),
    sl: num(raw.sl),
    tp: num(raw.tp),
    profit: num(raw.profit),
    swap: num(raw.swap),
    openTime: num(raw.openTime),
    comment: str(raw.comment),
    currentPrice: num(raw.currentPrice),
  };
}

export function toCandles(raw: Record<string, unknown> | undefined): Candle[] {
  const list = Array.isArray(raw?.candles) ? (raw!.candles as unknown[]) : [];
  const out: Candle[] = [];
  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    const o = c as Record<string, unknown>;
    const time = num(o.t);
    const open = num(o.o);
    const high = num(o.h);
    const low = num(o.l);
    const close = num(o.c);
    if (!(time > 0) || !(open > 0) || !(high > 0) || !(low > 0) || !(close > 0)) continue;
    out.push({ time, open, high, low, close, volume: num(o.v) });
  }
  // Chronological order, one bar per timestamp.
  out.sort((a, b) => a.time - b.time);
  const deduped: Candle[] = [];
  for (const c of out) if (!deduped.length || deduped[deduped.length - 1].time !== c.time) deduped.push(c);
  return deduped;
}

export function toOrderResult(raw: Record<string, unknown> | undefined): OrderResult {
  const retcode = num(raw?.retcode);
  const ok = retcode === 10009 || retcode === 10008 || retcode === 0 || raw?.ok === true;
  return {
    ok: Boolean(ok),
    retcode,
    message: str(raw?.message) || (ok ? 'Done' : `Trade server returned code ${retcode}`),
    deal: num(raw?.deal) || undefined,
    order: num(raw?.order) || undefined,
    price: num(raw?.price) || undefined,
    volume: num(raw?.volume) || undefined,
    positionTicket: num(raw?.position) || undefined,
  };
}

export class Mt5Bridge {
  private server: net.Server | null = null;
  private client: net.Socket | null = null;
  private buffer = '';
  private pending = new Map<string, Pending>();
  private listeners = new Set<(ev: BridgeEvent) => void>();
  private host = '127.0.0.1';
  private port = 7700;
  private token = '';
  private logLines: string[] = [];

  connectedAt: number | null = null;
  lastSeen: number | null = null;
  terminal: string | null = null;
  account: AccountInfo | null = null;

  on(fn: (ev: BridgeEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(ev: BridgeEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(ev);
      } catch (err) {
        console.error('[mt5-bridge] listener error:', err instanceof Error ? err.message : err);
      }
    }
  }

  private log(message: string): void {
    const line = `${new Date().toISOString().slice(11, 19)} ${message}`;
    this.logLines.push(line);
    if (this.logLines.length > 200) this.logLines.shift();
    console.log(`[mt5-bridge] ${message}`);
  }

  recentLog(): string[] {
    return this.logLines.slice(-50);
  }

  status(): BridgeStatus {
    return {
      listening: Boolean(this.server?.listening),
      host: this.host,
      port: this.port,
      connected: Boolean(this.client && !this.client.destroyed && this.account !== null),
      connectedAt: this.connectedAt,
      lastSeen: this.lastSeen,
      terminal: this.terminal,
      account: this.account,
      tokenRequired: this.token.length > 0,
      token: this.token,
    };
  }

  /** Start listening. The token authenticates the EA; one is generated when none is configured. */
  listen(host: string, port: number, token: string): Promise<void> {
    this.host = host;
    this.port = port;
    this.token = token;
    return new Promise((resolve, reject) => {
      const server = net.createServer((socket) => this.onConnection(socket));
      server.on('error', (err: Error) => {
        this.log(`listen error: ${err.message}`);
        reject(err);
      });
      server.listen(port, host, () => {
        this.server = server;
        this.log(`listening on ${host}:${port}`);
        resolve();
      });
    });
  }

  private onConnection(socket: net.Socket): void {
    const peer = `${socket.remoteAddress}:${socket.remotePort}`;
    // A terminal reconnects on every restart; drop a stale predecessor.
    if (this.client && !this.client.destroyed) {
      this.log(`new connection from ${peer}; closing the previous one`);
      this.client.destroy();
    }
    this.client = socket;
    this.buffer = '';
    let authenticated = this.token.length === 0;
    this.log(`connection from ${peer}`);
    socket.setNoDelay(true);
    socket.on('data', (chunk: Buffer) => this.onData(socket, chunk, () => authenticated, () => (authenticated = true)));
    socket.on('error', (err: Error) => this.log(`socket error: ${err.message}`));
    socket.on('close', () => {
      if (this.client === socket) this.drop(`terminal disconnected (${peer})`);
    });
  }

  private drop(reason: string): void {
    const had = this.account !== null;
    this.client = null;
    this.account = null;
    this.terminal = null;
    this.connectedAt = null;
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(`MetaTrader bridge disconnected (${reason})`));
      this.pending.delete(id);
    }
    if (had) this.emit({ type: 'disconnected', reason });
  }

  private onData(socket: net.Socket, chunk: Buffer, isAuthenticated: () => boolean, markAuthenticated: () => void): void {
    this.buffer += chunk.toString('utf8');
    if (this.buffer.length > 4 * 1024 * 1024) {
      this.buffer = '';
      socket.destroy();
      return;
    }
    let nl = this.buffer.indexOf('\n');
    while (nl >= 0) {
      const line = this.buffer.slice(0, nl).trim();
      this.buffer = this.buffer.slice(nl + 1);
      nl = this.buffer.indexOf('\n');
      if (!line) continue;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!isAuthenticated()) {
        if (msg.t === 'hello' && (this.token.length === 0 || str(msg.token) === this.token)) {
          markAuthenticated();
          this.terminal = str(msg.terminal) || 'MetaTrader 5';
          this.connectedAt = Date.now();
          this.log(`terminal authenticated (${this.terminal})`);
          this.handleMessage(msg);
        } else {
          this.log('rejected a connection with a missing or wrong token');
          socket.destroy();
        }
        continue;
      }
      this.handleMessage(msg);
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    this.lastSeen = Date.now();
    const type = str(msg.t);
    if (type === 'r') {
      const id = str(msg.id);
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      clearTimeout(p.timer);
      if (msg.ok === true) p.resolve(msg.result ?? {});
      else p.reject(new Error(`${p.method} failed: ${str(msg.error) || 'unknown terminal error'}`));
      return;
    }
    if (type === 'hello' || type === 'hb') {
      const account = toAccountInfo(msg.account as Record<string, unknown> | undefined);
      if (account) {
        this.account = account;
        this.emit({ type: 'account', account });
      }
      if (type === 'hello') this.emit({ type: 'connected', account: this.account, terminal: this.terminal });
      return;
    }
    if (type === 'ev') {
      const ev = str(msg.ev);
      if (ev === 'deal' || ev === 'trade') this.emit({ type: 'deal', data: (msg.data as Record<string, unknown>) ?? {} });
      else if (ev === 'log') this.emit({ type: 'log', message: str(msg.message) });
      return;
    }
  }

  /** Send a command to the terminal and wait for its response. */
  call<T = Record<string, unknown>>(method: Mt5Method, params: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<T> {
    const socket = this.client;
    if (!socket || socket.destroyed || !this.account) {
      return Promise.reject(new Error('MetaTrader is not connected. Attach the Cyberdeck Bridge EA in MT5 and check the token.'));
    }
    const id = randomUUID().slice(0, 12);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out — the terminal did not answer within ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject, timer, method });
      socket.write(encodeCommand(id, method, params), (err) => {
        if (err) {
          const p = this.pending.get(id);
          if (p) {
            clearTimeout(p.timer);
            this.pending.delete(id);
          }
          reject(new Error(`${method} could not be sent: ${err.message}`));
        }
      });
    });
  }

  // ---- typed helpers used by the broker ---------------------------------------------------------

  async getAccount(): Promise<AccountInfo> {
    const r = await this.call<Record<string, unknown>>('account');
    return toAccountInfo(r) ?? this.account ?? ({} as AccountInfo);
  }

  async symbols(): Promise<string[]> {
    const r = await this.call<{ symbols?: unknown }>('symbols');
    return Array.isArray(r.symbols) ? r.symbols.map((s) => String(s)) : [];
  }

  async symbolInfo(symbol: string): Promise<SymbolInfo> {
    return toSymbolInfo(await this.call<Record<string, unknown>>('symbol', { symbol }));
  }

  async rates(symbol: string, timeframe: Timeframe, count = 400): Promise<Candle[]> {
    const r = await this.call<Record<string, unknown>>('rates', { symbol, tf: TF_CODES[timeframe] ?? 'h1', count });
    return toCandles(r);
  }

  async tick(symbol: string): Promise<Tick> {
    const r = await this.call<Record<string, unknown>>('tick', { symbol });
    return { bid: num(r.bid), ask: num(r.ask), time: num(r.time) || Math.floor(Date.now() / 1000) };
  }

  async positions(): Promise<Position[]> {
    const r = await this.call<{ positions?: unknown }>('positions');
    return Array.isArray(r.positions) ? (r.positions as unknown[]).map((p) => toPosition(p as Record<string, unknown>)) : [];
  }

  async orders(): Promise<Record<string, unknown>[]> {
    const r = await this.call<{ orders?: unknown }>('orders');
    return Array.isArray(r.orders) ? (r.orders as Record<string, unknown>[]) : [];
  }

  async marketOrder(p: { symbol: string; side: Side; lots: number; sl: number; tp: number; magic: number; comment: string; deviation?: number }): Promise<OrderResult> {
    const r = await this.call<Record<string, unknown>>('order', {
      symbol: p.symbol,
      side: p.side,
      lots: p.lots,
      sl: p.sl,
      tp: p.tp,
      magic: p.magic,
      comment: p.comment.slice(0, 24).replace(/[^A-Za-z0-9 _-]/g, ''),
      deviation: p.deviation && p.deviation > 0 ? Math.min(500, Math.round(p.deviation)) : undefined,
    });
    return toOrderResult(r);
  }

  async close(ticket: number, lots?: number): Promise<OrderResult> {
    return toOrderResult(await this.call<Record<string, unknown>>('close', { ticket, lots: lots && lots > 0 ? lots : undefined }));
  }

  async modify(ticket: number, sl: number, tp: number): Promise<OrderResult> {
    return toOrderResult(await this.call<Record<string, unknown>>('modify', { ticket, sl, tp }));
  }

  /** MetaTrader's built-in economic calendar for the given currencies. */
  async calendar(currencies: string[], hoursAhead = 72, hoursBack = 24): Promise<Array<{ time: number; currency: string; name: string; importance: 'high' | 'medium' | 'low'; actual?: number; forecast?: number; previous?: number; country?: string }>> {
    const r = await this.call<{ events?: unknown }>('calendar', { currencies: currencies.join(','), ahead: hoursAhead, back: hoursBack }, 20_000);
    return normalizeCalendar(r?.events);
  }

  async closeAll(magic: number): Promise<{ closed: number; failed: number }> {
    const r = await this.call<{ closed?: unknown; failed?: unknown }>('closeall', { magic });
    return { closed: num(r.closed), failed: num(r.failed) };
  }

  /** Stop the bridge server and drop the terminal connection. */
  async shutdown(): Promise<void> {
    const client = this.client;
    this.drop('server shutdown');
    client?.destroy();
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }
}
