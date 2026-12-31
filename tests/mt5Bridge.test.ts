import assert from 'node:assert/strict';
import test from 'node:test';
import * as net from 'net';
import { Mt5Bridge, encodeCommand, parseCommand, toAccountInfo, toCandles, toOrderResult, toSymbolInfo } from '../server/trading/mt5Bridge.js';

const ACCOUNT = { login: 5012345678, name: 'Demo', server: 'MetaQuotes-Demo', currency: 'USD', balance: 10000, equity: 10012.5, marginFree: 9500, leverage: 500, tradeMode: 0, tradeAllowed: 1 };

/** Minimal stand-in for the Expert Advisor: speaks the wire protocol, answers from a canned table. */
type MockAnswer = Record<string, unknown> | 'ignore' | null;
function mockEa(port: number, token: string, onCommand?: (cmd: { id: string; method: string; params: Record<string, string> }) => MockAnswer) {
  const socket = net.connect(port, '127.0.0.1');
  let buffer = '';
  const send = (obj: unknown) => socket.write(`${JSON.stringify(obj)}\n`);
  const received: Array<{ id: string; method: string; params: Record<string, string> }> = [];
  socket.on('connect', () => send({ t: 'hello', token, terminal: 'MetaTrader 5 build 4410', account: ACCOUNT }));
  socket.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    let nl = buffer.indexOf('\n');
    while (nl >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      nl = buffer.indexOf('\n');
      const cmd = parseCommand(line);
      if (!cmd) continue;
      received.push(cmd);
      const canned = cannedAnswer(cmd);
      if (canned) send({ t: 'r', id: cmd.id, ok: true, result: canned });
      else if (onCommand) {
        const custom = onCommand(cmd);
        if (custom === 'ignore') continue;
        if (custom) send({ t: 'r', id: cmd.id, ok: true, result: custom });
        else send({ t: 'r', id: cmd.id, ok: false, error: 'unsupported method' });
      } else send({ t: 'r', id: cmd.id, ok: false, error: 'unsupported method' });
    }
  });
  return { socket, received, send };
}

function cannedAnswer(cmd: { method: string; params: Record<string, string> }): Record<string, unknown> | null {
  switch (cmd.method) {
    case 'account':
      return ACCOUNT;
    case 'symbols':
      return { symbols: ['EURUSD', 'XAUUSD', 'US30'] };
    case 'symbol':
      return { symbol: cmd.params.symbol, digits: 5, point: 0.00001, tickSize: 0.00001, tickValue: 1, contractSize: 100000, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, stopsLevelPoints: 20, spreadPoints: 12 };
    case 'rates':
      return {
        candles: [
          { t: 1700000200, o: 1.1, h: 1.101, l: 1.099, c: 1.1005, v: 120 },
          { t: 1700000100, o: 1.1, h: 1.101, l: 1.099, c: 1.1005, v: 100 },
          { t: 1700000100, o: 1.1, h: 1.101, l: 1.099, c: 1.1005, v: 100 },
          { t: 0, o: 1, h: 1, l: 1, c: 1, v: 1 },
        ],
      };
    case 'tick':
      return { bid: 1.1001, ask: 1.1003, time: 1700000300 };
    case 'positions':
      return { positions: [{ ticket: 777, symbol: 'EURUSD', side: 'buy', type: 0, volume: 0.2, openPrice: 1.099, sl: 1.095, tp: 1.11, profit: 22, swap: 0, openTime: 1700000000, comment: 'cyberdeck' }] };
    case 'order':
      return { retcode: 10009, message: 'Done', deal: 9001, order: 9002, price: 1.1003, volume: Number(cmd.params.lots), position: 9003 };
    case 'close':
      return { retcode: 10009, message: 'Done', deal: 9004 };
    case 'calendar':
      return { events: [{ time: 1760000000, currency: 'USD', name: 'Nonfarm Payrolls', importance: 'high', forecast: 180000, previous: 175000 }, { time: 1760003600, currency: 'EUR', name: 'CPI Flash', importance: 'medium', actual: 2.1 }] };
    case 'modify':
      return { retcode: 10016, message: 'Invalid stops' };
    case 'closeall':
      return { closed: 2, failed: 1 };
    default:
      return null;
  }
}

async function waitFor(fn: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > ms) throw new Error('timed out waiting for bridge state');
    await new Promise((r) => setTimeout(r, 15));
  }
}

test('command encoding is unambiguous and strips characters that would break the format', () => {
  const line = encodeCommand('a1', 'order', { symbol: 'EURUSD', side: 'buy', lots: 0.1, sl: 1.09, tp: undefined, comment: 'a|b;c=d\n' });
  assert.equal(line, 'a1|order|symbol=EURUSD;side=buy;lots=0.1;sl=1.09;comment=abcd\n');
  assert.deepEqual(parseCommand('a1|order|symbol=EURUSD;lots=0.1'), { id: 'a1', method: 'order', params: { symbol: 'EURUSD', lots: '0.1' } });
  assert.equal(parseCommand('garbage'), null);
});

test('bridge rejects a wrong token and admits the EA with the right one', async () => {
  const bridge = new Mt5Bridge();
  const events: string[] = [];
  bridge.on((ev) => events.push(ev.type));
  await bridge.listen('127.0.0.1', 0, 'secret');
  const port = (bridge as unknown as { server: { address: () => { port: number } } }).server.address().port;
  const wrong = mockEa(port, 'nope');
  await waitFor(() => wrong.socket.destroyed);
  assert.equal(bridge.status().connected, false);
  assert.equal(bridge.status().listening, true);
  const right = mockEa(port, 'secret');
  await waitFor(() => bridge.status().connected);
  assert.equal(bridge.status().terminal, 'MetaTrader 5 build 4410');
  assert.equal(bridge.account?.tradeMode, 'demo');
  assert.ok(events.includes('account') && events.includes('connected'));
  right.socket.destroy();
  await waitFor(() => !bridge.status().connected);
  await bridge.shutdown();
});

test('typed helpers round-trip through a mock terminal and errors surface as rejected promises', async () => {
  const bridge = new Mt5Bridge();
  await bridge.listen('127.0.0.1', 0, '');
  const port = (bridge as unknown as { server: { address: () => { port: number } } }).server.address().port;
  const ea = mockEa(port, '');
  try {
  await waitFor(() => bridge.status().connected);
  assert.equal(bridge.status().tokenRequired, false);
  assert.deepEqual(await bridge.symbols(), ['EURUSD', 'XAUUSD', 'US30']);
  const info = await bridge.symbolInfo('XAUUSD');
  assert.equal(info.tickValue, 1);
  assert.equal(info.symbol, 'XAUUSD');
  const rates = await bridge.rates('EURUSD', '1h');
  assert.equal(rates.length, 2, 'sorted chronologically, duplicate timestamps and invalid bars removed');
  assert.equal(rates[0].time, 1700000100);
  assert.equal(ea.received.find((c) => c.method === 'rates')?.params.tf, 'h1');
  const tick = await bridge.tick('EURUSD');
  assert.equal(tick.ask, 1.1003);
  const positions = await bridge.positions();
  assert.equal(positions[0].side, 'buy');
  assert.equal(positions[0].ticket, 777);
  const order = await bridge.marketOrder({ symbol: 'EURUSD', side: 'buy', lots: 0.2, sl: 1.09, tp: 1.11, magic: 770077, comment: 'very long comment with symbols !!!' });
  assert.equal(order.ok, true);
  assert.equal(order.positionTicket, 9003);
  assert.equal(ea.received.find((c) => c.method === 'order')?.params.comment, 'very long comment with s', 'comments are shortened and sanitised');
  const rejectedByServer = await bridge.modify(777, 1.1, 1.12);
  assert.equal(rejectedByServer.ok, false, 'a refused trade-server request resolves with ok:false and the server message');
  assert.match(rejectedByServer.message, /Invalid stops/);
  assert.equal(toOrderResult({ retcode: 10016 }).ok, false);
  assert.deepEqual(await bridge.closeAll(770077), { closed: 2, failed: 1 });
  const sent = ea.received.find((c) => c.method === 'closeall');
  assert.equal(sent?.params.magic, '770077');
  // v1.2 additions: partial close, slippage deviation, swap data and the terminal calendar.
  assert.equal((await bridge.close(777, 0.05)).ok, true);
  assert.equal(ea.received.filter((c) => c.method === 'close').at(-1)?.params.lots, '0.05', 'a partial close carries the volume');
  assert.equal((await bridge.close(777)).ok, true);
  assert.equal(ea.received.filter((c) => c.method === 'close').at(-1)?.params.lots, undefined, 'a full close sends no volume');
  await bridge.marketOrder({ symbol: 'EURUSD', side: 'sell', lots: 0.1, sl: 1.12, tp: 1.09, magic: 770077, comment: 'x', deviation: 45 });
  assert.equal(ea.received.filter((c) => c.method === 'order').at(-1)?.params.deviation, '45');
  assert.equal(toSymbolInfo({ symbol: 'EURUSD', swapLong: -2.5, swapShort: 1.25 }).swapLong, -2.5);
  assert.equal(toSymbolInfo({ symbol: 'EURUSD' }).swapShort, undefined, 'paper symbols carry no swap');
  const calendar = await bridge.calendar(['USD', 'EUR'], 48, 12);
  const cal = ea.received.find((c) => c.method === 'calendar');
  assert.equal(cal?.params.currencies, 'USD,EUR');
  assert.equal(cal?.params.ahead, '48');
  assert.equal(cal?.params.back, '12');
  assert.equal(calendar.length, 2);
  assert.equal(calendar[0].importance, 'high');
  assert.equal(calendar[0].currency, 'USD');
  assert.equal(calendar[0].actual, undefined, 'unset values stay undefined');
  assert.equal(calendar[1].actual, 2.1);
  assert.equal(calendar[1].importance, 'medium');
  ea.socket.destroy();
  await waitFor(() => !bridge.status().connected);
  await assert.rejects(bridge.getAccount(), /not connected/);
  } finally {
    ea.socket.destroy();
    await bridge.shutdown();
  }
});

test('a request that is never answered times out with a clear error', async () => {
  const bridge = new Mt5Bridge();
  await bridge.listen('127.0.0.1', 0, '');
  const port = (bridge as unknown as { server: { address: () => { port: number } } }).server.address().port;
  const ea = mockEa(port, '', () => 'ignore');
  try {
    await waitFor(() => bridge.status().connected);
    await assert.rejects(bridge.call('orders', {}, 150), /timed out/);
  } finally {
    ea.socket.destroy();
    await bridge.shutdown();
  }
});

test('account trade mode maps MT5 constants: 0 demo, 1 contest, 2 real', () => {
  assert.equal(toAccountInfo({ tradeMode: 2 })?.tradeMode, 'real');
  assert.equal(toAccountInfo({ tradeMode: 1 })?.tradeMode, 'contest');
  assert.equal(toAccountInfo({ tradeMode: 0 })?.tradeMode, 'demo');
  assert.equal(toAccountInfo(undefined), null);
  assert.deepEqual(toCandles({ candles: 'nope' }), []);
  assert.equal(toSymbolInfo({ symbol: 'X', point: 0.01 }).tickSize, 0.01, 'tick size falls back to the point size');
});
