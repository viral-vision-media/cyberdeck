// Rule-based backtester over historical candles: next-bar entries, intrabar stop/target checks with
// conservative ordering, break-even and trailing management, and proportional costs.
import { evaluate } from './analysis.js';
import { sizePosition } from './risk.js';
import type { AgentConfig, BacktestResult, BacktestTrade, Candle, SymbolInfo } from './types.js';

export interface BacktestParams {
  symbol: string;
  timeframe: AgentConfig['timeframe'];
  strategy: AgentConfig['strategy'];
  candles: Candle[];
  riskPct: number;
  atrStopMult: number;
  rr: number;
  breakeven: boolean;
  trailing: boolean;
  exitOnOpposite: boolean;
  stopType?: 'blend' | 'atr' | 'swing' | 'percent';
  stopPct?: number;
  /** Cost in basis points applied adversely on entry and on exit (spread + slippage + commission). */
  costBps: number;
  startingEquity: number;
  info: Pick<SymbolInfo, 'tickSize' | 'tickValue'>;
}

interface OpenTrade {
  side: 'buy' | 'sell';
  entry: number;
  sl: number;
  tp: number;
  lots: number;
  openTime: number;
  openIndex: number;
  initialRisk: number;
  reasons: string[];
  stopKind: 'initial' | 'breakeven' | 'trailing';
}

export function runBacktest(p: BacktestParams): BacktestResult {
  const { candles } = p;
  const start = 210;
  const empty: BacktestResult = {
    ok: false,
    symbol: p.symbol,
    timeframe: p.timeframe,
    strategy: p.strategy,
    candles: candles.length,
    start: candles[0]?.time ?? 0,
    end: candles[candles.length - 1]?.time ?? 0,
    trades: [],
    equityCurve: [],
    stats: { trades: 0, wins: 0, losses: 0, winRate: 0, profitFactor: 0, netProfit: 0, netProfitPct: 0, maxDrawdownPct: 0, expectancyR: 0, avgWinR: 0, avgLossR: 0, avgBarsInTrade: 0 },
  };
  if (candles.length <= start + 2) return { ...empty, error: `Not enough candles (${candles.length}); at least ${start + 3} are needed` };
  const cost = 1 + p.costBps / 10_000;
  const costDown = 1 - p.costBps / 10_000;
  const equityStart = p.startingEquity;
  let equity = equityStart;
  let open: OpenTrade | null = null;
  const trades: BacktestTrade[] = [];
  const barsInTrade: number[] = [];
  const equityCurve: BacktestResult['equityCurve'] = [];
  const info = { tickSize: p.info.tickSize, tickValue: p.info.tickValue, volumeMin: 0.000001, volumeMax: 1e9, volumeStep: 0.000001, contractSize: 1 };
  const money = (trade: Pick<OpenTrade, 'lots'>, distance: number) => (p.info.tickSize > 0 && p.info.tickValue > 0 ? (distance / p.info.tickSize) * p.info.tickValue * trade.lots : distance * trade.lots);

  const closeTrade = (t: OpenTrade, j: number, price: number, reason: BacktestTrade['exitReason']) => {
    const exit = price * (t.side === 'buy' ? costDown : cost);
    const distance = (exit - t.entry) * (t.side === 'buy' ? 1 : -1);
    const profit = money(t, distance);
    const riskMoney = money(t, t.initialRisk);
    equity += profit;
    barsInTrade.push(j - t.openIndex);
    trades.push({ symbol: p.symbol, side: t.side, openTime: t.openTime, closeTime: candles[j].time, openPrice: t.entry, closePrice: exit, volume: t.lots, profit, rMultiple: riskMoney > 0 ? profit / riskMoney : 0, exitReason: reason, reasons: t.reasons });
    open = null;
  };

  for (let i = start; i < candles.length; i++) {
    const bar = candles[i];
    // Intrabar exits are checked before anything decided at this bar's close.
    if (open) {
      const hitStop = open.side === 'buy' ? bar.low <= open.sl : bar.high >= open.sl;
      const hitTp = open.tp > 0 && (open.side === 'buy' ? bar.high >= open.tp : bar.low <= open.tp);
      if (hitStop) closeTrade(open, i, open.sl, open.stopKind === 'initial' ? 'stop-loss' : open.stopKind === 'breakeven' ? 'break-even' : 'trailing-stop');
      else if (hitTp) closeTrade(open, i, open.tp, 'take-profit');
    }
    const ev = evaluate(candles.slice(Math.max(0, i - 349), i + 1), { atrStopMult: p.atrStopMult, rr: p.rr, stopType: p.stopType, stopPct: p.stopPct });
    if (!ev) continue;
    const signal = ev.signals[p.strategy];
    if (open) {
      // Manage the stop at the close: never loosened, break-even after 1R, then trailed by 1.5 ATR.
      const sign = open.side === 'buy' ? 1 : -1;
      const profit = (bar.close - open.entry) * sign;
      if (profit >= open.initialRisk) {
        let sl = open.sl;
        let kind = open.stopKind;
        if (p.breakeven && (sl - open.entry) * sign < 0) {
          sl = open.entry + sign * ev.ind.atr14 * 0.1;
          kind = 'breakeven';
        }
        if (p.trailing) {
          const trailed = open.side === 'buy' ? bar.close - ev.ind.atr14 * 1.5 : bar.close + ev.ind.atr14 * 1.5;
          if ((trailed - sl) * sign > 0) {
            sl = trailed;
            kind = 'trailing';
          }
        }
        open.sl = sl;
        open.stopKind = kind;
      }
      if (p.exitOnOpposite && (open.side === 'buy' ? signal.action === 'sell' : signal.action === 'buy')) closeTrade(open, i, bar.close, 'signal');
    } else if (signal.action !== 'hold' && i + 1 < candles.length && signal.stop !== undefined) {
      const next = candles[i + 1];
      const entry = next.open * (signal.action === 'buy' ? cost : costDown);
      const stop = signal.stop;
      if ((signal.action === 'buy' && stop < entry) || (signal.action === 'sell' && stop > entry)) {
        const sized = sizePosition({ balance: equity, riskPct: p.riskPct, entry, stop, info });
        if (sized.ok && sized.lots > 0) {
          open = { side: signal.action, entry, sl: stop, tp: signal.targets?.[0] ?? 0, lots: sized.lots, openTime: next.time, openIndex: i + 1, initialRisk: Math.abs(entry - stop), reasons: signal.reasons, stopKind: 'initial' };
        }
      }
    }
    let floating = 0;
    if (open) floating = money(open, (bar.close - open.entry) * (open.side === 'buy' ? 1 : -1));
    equityCurve.push({ time: bar.time, equity: equity + floating });
    if (open && i === candles.length - 1) closeTrade(open, i, bar.close, 'end');
  }

  // Stats
  const wins = trades.filter((t) => t.profit > 0);
  const losses = trades.filter((t) => t.profit <= 0);
  const grossWin = wins.reduce((a, t) => a + t.profit, 0);
  const grossLoss = Math.abs(losses.reduce((a, t) => a + t.profit, 0));
  let peak = equityStart;
  let maxDd = 0;
  for (const point of equityCurve) {
    peak = Math.max(peak, point.equity);
    if (peak > 0) maxDd = Math.max(maxDd, ((peak - point.equity) / peak) * 100);
  }
  const rValues = trades.map((t) => t.rMultiple);
  const avgR = (list: BacktestTrade[]) => (list.length ? list.reduce((a, t) => a + t.rMultiple, 0) / list.length : 0);
  const avgWin = avgR(wins);
  const avgLoss = avgR(losses);
  const expectancy = rValues.length ? rValues.reduce((a, b) => a + b, 0) / rValues.length : 0;
  return {
    ok: true,
    symbol: p.symbol,
    timeframe: p.timeframe,
    strategy: p.strategy,
    candles: candles.length,
    start: candles[start].time,
    end: candles[candles.length - 1].time,
    trades,
    equityCurve,
    stats: {
      trades: trades.length,
      wins: wins.length,
      losses: losses.length,
      winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
      netProfit: equity - equityStart,
      netProfitPct: ((equity - equityStart) / equityStart) * 100,
      maxDrawdownPct: maxDd,
      expectancyR: expectancy,
      avgWinR: avgWin,
      avgLossR: avgLoss,
      avgBarsInTrade: barsInTrade.length ? barsInTrade.reduce((a, b) => a + b, 0) / barsInTrade.length : 0,
    },
  };
}

