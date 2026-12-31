import type { Express, Request, Response } from 'express';
import type { TradingEngine } from './engine.js';
import type { AgentConfig, BrokerMode, Side, StrategyId, Timeframe } from './types.js';
import { TIMEFRAMES } from './types.js';
import { setLanguage } from './language.js';

type AsyncHandler = (req: Request, res: Response) => Promise<void>;
const h =
  (fn: AsyncHandler): AsyncHandler =>
  async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Trading request failed.';
      res.status(400).json({ error: message });
    }
  };

const brokerOf = (v: unknown): BrokerMode => (v === 'mt5' ? 'mt5' : 'paper');
const symbolOf = (v: unknown): string => String(v ?? '').trim().toUpperCase().slice(0, 20);
const tfOf = (v: unknown): Timeframe => (TIMEFRAMES.includes(v as Timeframe) ? (v as Timeframe) : '1h');


/** All Trade Deck endpoints (mounted under /api/trading, behind the app's auth + rate limiter). */
export function mountTrading(app: Express, engine: TradingEngine): void {
  // Every request may carry the UI language so AI texts match it.
  app.use('/api/trading', (req: Request, _res: Response, next: () => void) => {
    setLanguage((req.query.language as string) ?? (req.body?.language as string) ?? null);
    next();
  });
  app.get(
    '/api/trading/status',
    h(async (_req, res) => {
      const status = engine.status();
      const account = await engine.account(status.config.broker);
      res.json({ ...status, account });
    })
  );

  app.post('/api/trading/config', (_req: Request, res: Response) => {
    res.json({ config: engine.updateConfig(_req.body ?? {}) });
  });

  app.post(
    '/api/trading/agent/start',
    h(async (req, res) => {
      await engine.start({ ...(engine.state.config as unknown as Record<string, unknown>), ...(req.body?.config ?? {}) });
      res.json({ ok: true, state: engine.status() });
    })
  );

  app.post('/api/trading/agent/stop', (_req: Request, res: Response) => {
    engine.stop();
    res.json({ ok: true, state: engine.status() });
  });

  app.post('/api/trading/allow-live', (req: Request, res: Response) => {
    const ok = engine.allowLive(String(req.body?.phrase ?? ''));
    if (!ok) {
      res.status(403).json({ ok: false, error: 'Confirmation phrase did not match. Live trading stays locked.' });
      return;
    }
    res.json({ ok: true, liveAllowed: true });
  });

  app.post('/api/trading/revoke-live', (_req: Request, res: Response) => {
    engine.revokeLive();
    res.json({ ok: true, liveAllowed: false });
  });

  app.get(
    '/api/trading/account',
    h(async (req, res) => {
      res.json({ account: await engine.account(brokerOf(req.query.broker)) });
    })
  );

  app.get(
    '/api/trading/symbols',
    h(async (req, res) => {
      res.json({ symbols: await engine.symbols(brokerOf(req.query.broker)) });
    })
  );

  app.get(
    '/api/trading/analyze',
    h(async (req, res) => {
      const symbol = symbolOf(req.query.symbol);
      if (!symbol) throw new Error('symbol is required');
      const result = await engine.analyze(brokerOf(req.query.broker), symbol, tfOf(req.query.timeframe));
      res.json(result);
    })
  );

  app.get(
    '/api/trading/positions',
    h(async (req, res) => {
      res.json({ positions: await engine.positions(brokerOf(req.query.broker), symbolOf(req.query.symbol) || undefined) });
    })
  );

  app.post(
    '/api/trading/order',
    h(async (req, res) => {
      const side = req.body?.side === 'sell' ? 'sell' : req.body?.side === 'buy' ? 'buy' : null;
      if (!side) throw new Error('side must be buy or sell');
      const result = await engine.placeManual({
        broker: brokerOf(req.body?.broker),
        symbol: symbolOf(req.body?.symbol),
        side: side as Side,
        lots: Number(req.body?.lots) || undefined,
        riskPct: Number(req.body?.riskPct) || undefined,
        stop: Number(req.body?.stop) || undefined,
        tp: Number(req.body?.tp) || undefined,
      });
      res.json(result);
    })
  );

  app.post(
    '/api/trading/close',
    h(async (req, res) => {
      res.json(await engine.closePosition(brokerOf(req.body?.broker), Number(req.body?.ticket)));
    })
  );

  app.post(
    '/api/trading/closeall',
    h(async (req, res) => {
      res.json(await engine.closeAll(brokerOf(req.body?.broker)));
    })
  );

  app.post(
    '/api/trading/backtest',
    h(async (req, res) => {
      const strategy = ['confluence', 'trend', 'mean-reversion', 'breakout'].includes(String(req.body?.strategy)) ? (req.body.strategy as StrategyId) : engine.state.config.strategy;
      const stopType = ['blend', 'atr', 'swing', 'percent'].includes(String(req.body?.stopType)) ? (req.body.stopType as AgentConfig['stopType']) : undefined;
      res.json(await engine.backtest({ broker: brokerOf(req.body?.broker), symbol: symbolOf(req.body?.symbol), timeframe: tfOf(req.body?.timeframe), strategy, candles: Number(req.body?.candles) || undefined, costBps: Number(req.body?.costBps) || undefined, stopType, stopPct: stopType === 'percent' ? Number(req.body?.stopPct) || undefined : undefined }));
    })
  );

  app.get(
    '/api/trading/fundamentals',
    h(async (req, res) => {
      const symbol = symbolOf(req.query.symbol);
      if (!symbol) throw new Error('symbol is required');
      res.json(await engine.fundamentals(symbol));
    })
  );

  app.post(
    '/api/trading/brief',
    h(async (req, res) => {
      res.json(await engine.marketBrief(brokerOf(req.body?.broker), symbolOf(req.body?.symbol), tfOf(req.body?.timeframe)));
    })
  );

  app.post(
    '/api/trading/position-review',
    h(async (req, res) => {
      res.json(await engine.positionReview(brokerOf(req.body?.broker), Number(req.body?.ticket)));
    })
  );

  app.post(
    '/api/trading/review',
    h(async (req, res) => {
      res.json(await engine.reviewNow(brokerOf(req.body?.broker), symbolOf(req.body?.symbol), tfOf(req.body?.timeframe)));
    })
  );

  app.get(
    '/api/trading/chart.png',
    h(async (req, res) => {
      const png = await engine.chartPng(brokerOf(req.query.broker), symbolOf(req.query.symbol), tfOf(req.query.timeframe));
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      res.send(png);
    })
  );

  app.get('/api/trading/bridge-log', (_req: Request, res: Response) => {
    res.json({ log: engine.bridgeLog() });
  });

  // Live events for the UI (journal entries, state changes, deals).
  app.get('/api/trading/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    let gone = false;
    req.on('close', () => {
      gone = true;
    });
    const send = (payload: unknown) => {
      if (!gone && !res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    const unsubscribe = engine.on((ev) => send(ev));
    const heartbeat = setInterval(() => send({ type: 'ping', time: Date.now() }), 20_000);
    send({ type: 'state' });
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });
}
