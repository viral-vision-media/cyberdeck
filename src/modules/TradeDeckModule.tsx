import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, Bot, Cable, Eye, FileDown, Play, RefreshCw, ShieldCheck, Square, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { CandleChart, LineChart } from '../components/CandleChart';
import { tradingApi, type AiReview, type TradingStatus } from '../lib/tradingApi';
import { STRATEGIES, TIMEFRAMES, type Action, type Analysis, type AgentConfig, type BacktestResult, type BrokerMode, type Candle, type JournalEntry, type Position, type Side, type StrategyId, type Timeframe } from '../../server/trading/types';

type Tab = 'trading' | 'backtest' | 'journal' | 'connection';

const PANEL = 'deck-surface rounded-xl border border-[#1E2736] p-4';
const LABEL = 'text-[11px] uppercase tracking-wide text-[#5C6B80] font-semibold';
const INPUT = 'bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-sm font-mono text-white outline-none focus:border-[#22D3EE] w-full';
const BTN = 'px-3 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';
const BTN_PRIMARY = `${BTN} bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B]`;
const BTN_GHOST = `${BTN} bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white`;
const BTN_DANGER = `${BTN} bg-[#7F1D1D] hover:bg-[#991B1B] text-white`;

const priceDigits = (v: number) => (Math.abs(v) < 1 ? 6 : Math.abs(v) < 100 ? 4 : 2);
const fmtPrice = (v?: number) => (v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(priceDigits(v)));
const fmtMoney = (v?: number) => (v === undefined || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtTime = (ms?: number | null) => (ms ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : '—');

const ACTION_STYLE: Record<Action, string> = { buy: 'text-[#22C55E] border-[#22C55E]/40 bg-[#22C55E]/10', sell: 'text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10', hold: 'text-[#8B9BB0] border-[#1E2736] bg-[#131922]' };

function SignalBadge({ action, confidence }: { action: Action; confidence: number }) {
  return (
    <span className={`inline-flex items-center gap-1 border rounded-md px-2 py-0.5 text-xs font-mono font-semibold ${ACTION_STYLE[action]}`}>
      {action === 'buy' ? <TrendingUp className="w-3.5 h-3.5" /> : action === 'sell' ? <TrendingDown className="w-3.5 h-3.5" /> : null}
      {action.toUpperCase()}
      <span className="opacity-70">{(confidence * 100).toFixed(0)}%</span>
    </span>
  );
}

export function TradeDeckModule() {
  const { notify } = useDeck();
  const [tab, setTab] = useState<Tab>('trading');
  const [status, setStatus] = useState<TradingStatus | null>(null);
  const [draft, setDraft] = useState<Partial<AgentConfig>>({});
  const [symbols, setSymbols] = useState<string[]>([]);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [positions, setPositions] = useState<Position[]>([]);
  const [review, setReview] = useState<AiReview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lots, setLots] = useState('');
  const [riskPct, setRiskPct] = useState('1');
  const [manualStop, setManualStop] = useState('');
  const [manualTp, setManualTp] = useState('');
  const [livePhrase, setLivePhrase] = useState('');
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [btStrategy, setBtStrategy] = useState<StrategyId>('trend');
  const [btCandles, setBtCandles] = useState('1000');
  const [btCost, setBtCost] = useState('4');
  const [bridgeLog, setBridgeLog] = useState<string[]>([]);

  const config = status?.config;
  const broker: BrokerMode = config?.broker ?? 'paper';
  const symbol = draft.symbols?.[0] ?? config?.symbols?.[0] ?? 'BTCUSDT';
  const timeframe = draft.timeframe ?? config?.timeframe ?? '1h';
  const strategy = draft.strategy ?? config?.strategy ?? 'confluence';

  const refreshStatus = useCallback(async () => {
    try {
      const s = await tradingApi.status();
      setStatus(s);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the trading engine.');
    }
  }, []);

  const refreshPositions = useCallback(async () => {
    try {
      const r = await tradingApi.positions(broker);
      setPositions(r.positions);
    } catch {
      /* keep the previous list */
    }
  }, [broker]);

  const refreshAnalysis = useCallback(async () => {
    try {
      const r = await tradingApi.analyze(broker, symbol, timeframe);
      setCandles(r.candles);
      setAnalysis(r.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    }
  }, [broker, symbol, timeframe]);

  // Initial load + polling
  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);
  useEffect(() => {
    if (!config) return;
    setDraft((d) => (Object.keys(d).length ? d : { symbols: config.symbols, timeframe: config.timeframe, strategy: config.strategy, broker: config.broker }));
  }, [config]);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return;
      void refreshStatus();
      void refreshPositions();
    }, 4000);
    return () => clearInterval(id);
  }, [refreshStatus, refreshPositions]);
  useEffect(() => {
    void refreshAnalysis();
    const id = setInterval(() => {
      if (!document.hidden) void refreshAnalysis();
    }, 30_000);
    return () => clearInterval(id);
  }, [refreshAnalysis]);
  useEffect(() => {
    tradingApi
      .symbols(broker)
      .then((r) => setSymbols(r.symbols))
      .catch(() => setSymbols(status?.paperSymbols ?? []));
  }, [broker, status?.paperSymbols]);
  useEffect(() => {
    if (tab !== 'connection') return;
    tradingApi.bridgeLog().then((r) => setBridgeLog(r.log)).catch(() => undefined);
  }, [tab]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Request failed.';
      setError(message);
      notify(message, 'error');
    } finally {
      setBusy(null);
      void refreshStatus();
      void refreshPositions();
    }
  };

  const applyConfig = async () => {
    await tradingApi.updateConfig({ ...draft, symbols: [symbol] });
    notify('Settings saved.', 'success');
  };

  const startAgent = () =>
    run('start', async () => {
      await tradingApi.startAgent({ ...draft, symbols: [symbol], timeframe, strategy });
      notify('Agent started. It decides once per completed candle.', 'success');
    });

  const stopAgent = () =>
    run('stop', async () => {
      await tradingApi.stopAgent();
    });

  const takeSignal = (side: Side, stop?: number, tp?: number) =>
    run('order', async () => {
      const r = await tradingApi.order({ broker, symbol, side, riskPct: Number(riskPct) || 1, stop, tp });
      if (!r.ok) throw new Error(r.message);
      notify(`${side.toUpperCase()} ${symbol} filled at ${fmtPrice(r.price)} with stop ${fmtPrice(stop)}.`, 'success');
    });

  const manualOrder = (side: Side) =>
    run('order', async () => {
      const r = await tradingApi.order({ broker, symbol, side, lots: Number(lots) || undefined, riskPct: Number(riskPct) || undefined, stop: Number(manualStop) || undefined, tp: Number(manualTp) || undefined });
      if (!r.ok) throw new Error(r.message);
      notify(`${side.toUpperCase()} ${symbol} placed at ${fmtPrice(r.price)}.`, 'success');
    });

  const closePosition = (ticket: number) =>
    run('close', async () => {
      const r = await tradingApi.close(broker, ticket);
      if (!r.ok) throw new Error(r.message);
    });

  const closeAll = () => {
    if (!window.confirm(`Close every ${broker === 'mt5' ? 'Cyberdeck' : 'paper'} position and stop the agent?`)) return;
    void run('closeall', async () => {
      const r = await tradingApi.closeAll(broker);
      notify(`Closed ${r.closed} position(s)${r.failed ? `, ${r.failed} failed` : ''}.`, r.failed ? 'error' : 'success');
    });
  };

  const aiReview = () =>
    run('review', async () => {
      const r = await tradingApi.review(broker, symbol, timeframe);
      setReview(r);
      if (!r.available) throw new Error(r.error ?? 'AI review unavailable');
    });

  const runBacktest = () =>
    run('backtest', async () => {
      const r = await tradingApi.backtest({ broker, symbol, timeframe, strategy: btStrategy, candles: Number(btCandles) || 1000, costBps: Number(btCost) || 4 });
      setBacktest(r);
      if (!r.ok) throw new Error(r.error ?? 'Backtest failed');
    });

  const journalCsv = useMemo(() => (status?.journal ?? []).map((e) => [new Date(e.time).toISOString(), e.type, e.broker, e.symbol, e.side ?? '', e.volume ?? '', e.price ?? '', e.sl ?? '', e.tp ?? '', e.profit ?? '', e.message.replace(/"/g, '""')].join(',')).join('\n'), [status]);

  const exportJournal = () => {
    const blob = new Blob([`time,type,broker,symbol,side,volume,price,sl,tp,profit,message\n${journalCsv}`], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cyberdeck-journal-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const account = status?.account;
  const bridge = status?.bridge;
  const isReal = account?.tradeMode === 'real';
  const liveUnlocked = Boolean(status?.liveAllowed);
  const floating = positions.reduce((a, p) => a + (p.profit || 0) + (p.swap || 0), 0);
  const signal = analysis?.signals[strategy];

  return (
    <div className="space-y-4">
      {/* header */}
      <div className={`${PANEL} flex flex-col lg:flex-row gap-4 lg:items-center`}>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-white">Trade Deck</h2>
            <span className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${broker === 'mt5' ? 'text-[#22D3EE] border-[#22D3EE]/40 bg-[#22D3EE]/10' : 'text-[#FBBF24] border-[#FBBF24]/40 bg-[#FBBF24]/10'}`}>
              {broker === 'mt5' ? 'METATRADER 5' : 'PAPER'}
            </span>
            {account && (
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${isReal ? 'text-[#EF4444] border-[#EF4444]/50 bg-[#EF4444]/15' : 'text-[#22C55E] border-[#22C55E]/40 bg-[#22C55E]/10'}`}>
                {isReal ? `REAL MONEY${liveUnlocked ? ' · UNLOCKED' : ' · LOCKED'}` : account.tradeMode === 'contest' ? 'CONTEST' : 'DEMO'}
              </span>
            )}
            {status?.running && <span className="text-[11px] font-mono px-2 py-0.5 rounded-md border text-[#22C55E] border-[#22C55E]/40 bg-[#22C55E]/10">AGENT RUNNING</span>}
            {status?.halted && <span className="text-[11px] font-mono px-2 py-0.5 rounded-md border text-[#F59E0B] border-[#F59E0B]/40 bg-[#F59E0B]/10">HALTED</span>}
          </div>
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div><div className={LABEL}>Balance</div><div className="font-mono text-white">{fmtMoney(account?.balance)} {account?.currency}</div></div>
            <div><div className={LABEL}>Equity</div><div className="font-mono text-white">{fmtMoney(account?.equity)}</div></div>
            <div><div className={LABEL}>Floating P&L</div><div className={`font-mono ${floating >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>{floating >= 0 ? '+' : ''}{fmtMoney(floating)}</div></div>
            <div><div className={LABEL}>Open positions</div><div className="font-mono text-white">{positions.length}</div></div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN_GHOST} onClick={() => void run('refresh', async () => { await refreshAnalysis(); await refreshPositions(); })} disabled={busy !== null}>
            <RefreshCw className={`w-3.5 h-3.5 ${busy === 'refresh' ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button type="button" className={BTN_DANGER} onClick={closeAll} disabled={positions.length === 0 && !status?.running}>
            <Trash2 className="w-3.5 h-3.5" /> Close all
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 text-[12px] text-[#8B9BB0] bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg px-3 py-2">
        <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <span>
          No strategy wins every trade. Backtests describe the past, not the future. Cyberdeck enforces the risk limits you set (stop-loss on every order, per-trade risk, daily loss and drawdown halts) — it cannot guarantee profit and nothing here is financial advice. Start on the paper broker or a <b>demo</b> account.
        </span>
      </div>

      {error && (
        <div className="text-[12px] text-[#FCA5A5] bg-[#7F1D1D]/30 border border-[#EF4444]/40 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
        </div>
      )}

      {/* tabs */}
      <div className="flex gap-1 border-b border-[#1E2736]">
        {(['trading', 'backtest', 'journal', 'connection'] as Tab[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px capitalize ${tab === id ? 'text-[#22D3EE] border-[#22D3EE]' : 'text-[#8B9BB0] border-transparent hover:text-white'}`}
          >
            {id}
          </button>
        ))}
      </div>

      {tab === 'trading' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 space-y-4">
            <div className={`${PANEL} space-y-3`}>
              <div className="flex flex-wrap gap-2 items-end">
                <label className="flex-1 min-w-[150px]">
                  <div className={LABEL}>Symbol</div>
                  <input list="tradedeck-symbols" className={INPUT} value={symbol} onChange={(e) => setDraft((d) => ({ ...d, symbols: [e.target.value.toUpperCase()] }))} />
                  <datalist id="tradedeck-symbols">{symbols.map((s) => <option key={s} value={s} />)}</datalist>
                </label>
                <label className="w-24">
                  <div className={LABEL}>Timeframe</div>
                  <select className={INPUT} value={timeframe} onChange={(e) => setDraft((d) => ({ ...d, timeframe: e.target.value as Timeframe }))}>
                    {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
                  </select>
                </label>
                <label className="flex-1 min-w-[160px]">
                  <div className={LABEL}>Strategy</div>
                  <select className={INPUT} value={strategy} onChange={(e) => setDraft((d) => ({ ...d, strategy: e.target.value as StrategyId }))}>
                    {STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
                <button type="button" className={BTN_GHOST} onClick={() => void run('save', applyConfig)}>Save as default</button>
              </div>
              {candles.length >= 60 ? (
                <CandleChart candles={candles} signal={signal ? { action: signal.action, stop: signal.stop, targets: signal.targets } : undefined} supports={analysis?.supports} resistances={analysis?.resistances} height={380} />
              ) : (
                <div className="h-40 flex items-center justify-center text-sm text-[#8B9BB0]">{busy ? 'Loading candles…' : 'Not enough candles yet.'}</div>
              )}
              {analysis && (
                <ul className="text-[12px] text-[#B6C2D2] space-y-1 font-mono">
                  {analysis.summary.map((line) => <li key={line}>· {line}</li>)}
                </ul>
              )}
            </div>

            <div className={`${PANEL} space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Agent</h3>
                <span className="text-[11px] font-mono text-[#8B9BB0]">cycle {status?.cycles ?? 0} · last {fmtTime(status?.lastCycleAt)} · risk/trade {config?.riskPct}% · max {config?.maxPositions} positions · daily-loss halt {config?.maxDailyLossPct}% · drawdown halt {config?.maxDrawdownPct}%</span>
              </div>
              {status?.halted && <div className="text-[12px] text-[#FCD34D] bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg px-3 py-2">Halted: {status.halted}. Fix the cause, then press Start again.</div>}
              {status?.lastError && <div className="text-[12px] text-[#FCA5A5]">Last cycle error: {status.lastError}</div>}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <label><div className={LABEL}>Risk % per trade</div><input type="number" step="0.1" min="0.05" max={status?.limits.riskPctMax ?? 2} className={INPUT} value={draft.riskPct ?? config?.riskPct ?? 0.5} onChange={(e) => setDraft((d) => ({ ...d, riskPct: Number(e.target.value) }))} /></label>
                <label><div className={LABEL}>Stop (× ATR)</div><input type="number" step="0.5" min="0.5" max="6" className={INPUT} value={draft.atrStopMult ?? config?.atrStopMult ?? 2} onChange={(e) => setDraft((d) => ({ ...d, atrStopMult: Number(e.target.value) }))} /></label>
                <label><div className={LABEL}>Reward : risk</div><input type="number" step="0.5" min="0.5" max="10" className={INPUT} value={draft.rr ?? config?.rr ?? 1.5} onChange={(e) => setDraft((d) => ({ ...d, rr: Number(e.target.value) }))} /></label>
                <label><div className={LABEL}>AI review</div>
                  <select className={INPUT} value={draft.aiMode ?? config?.aiMode ?? 'advisor'} onChange={(e) => setDraft((d) => ({ ...d, aiMode: e.target.value as AgentConfig['aiMode'] }))}>
                    <option value="off">Off (rules only)</option>
                    <option value="advisor">Advisor (AI can veto)</option>
                    <option value="required">Required (AI must agree)</option>
                  </select>
                </label>
                <label><div className={LABEL}>Max positions</div><input type="number" min="1" max="10" className={INPUT} value={draft.maxPositions ?? config?.maxPositions ?? 3} onChange={(e) => setDraft((d) => ({ ...d, maxPositions: Number(e.target.value) }))} /></label>
                <label><div className={LABEL}>Daily loss halt %</div><input type="number" step="0.5" min="0.5" max="25" className={INPUT} value={draft.maxDailyLossPct ?? config?.maxDailyLossPct ?? 3} onChange={(e) => setDraft((d) => ({ ...d, maxDailyLossPct: Number(e.target.value) }))} /></label>
                <label><div className={LABEL}>Drawdown halt %</div><input type="number" min="1" max="50" className={INPUT} value={draft.maxDrawdownPct ?? config?.maxDrawdownPct ?? 10} onChange={(e) => setDraft((d) => ({ ...d, maxDrawdownPct: Number(e.target.value) }))} /></label>
                <label><div className={LABEL}>Cooldown after losses</div><input type="number" min="0" max="10" className={INPUT} value={draft.cooldownAfterLosses ?? config?.cooldownAfterLosses ?? 3} onChange={(e) => setDraft((d) => ({ ...d, cooldownAfterLosses: Number(e.target.value) }))} /></label>
              </div>
              <div className="flex flex-wrap gap-3 items-center">
                <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={draft.breakeven ?? config?.breakeven ?? true} onChange={(e) => setDraft((d) => ({ ...d, breakeven: e.target.checked }))} /> Break-even at 1R</label>
                <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={draft.trailing ?? config?.trailing ?? true} onChange={(e) => setDraft((d) => ({ ...d, trailing: e.target.checked }))} /> ATR trailing stop</label>
                <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={draft.exitOnOpposite ?? config?.exitOnOpposite ?? false} onChange={(e) => setDraft((d) => ({ ...d, exitOnOpposite: e.target.checked }))} /> Exit on opposite signal</label>
              </div>
              <div className="flex gap-2">
                {status?.running ? (
                  <button type="button" className={BTN_DANGER} onClick={stopAgent} disabled={busy !== null}><Square className="w-3.5 h-3.5" /> Stop agent</button>
                ) : (
                  <button type="button" className={BTN_PRIMARY} onClick={startAgent} disabled={busy !== null || (broker === 'mt5' && !bridge?.connected)}>
                    <Play className="w-3.5 h-3.5" /> Start agent {broker === 'mt5' ? '(only trades the unlocked account)' : '(paper money)'}
                  </button>
                )}
                <button type="button" className={BTN_GHOST} onClick={() => void run('save', applyConfig)}><ShieldCheck className="w-3.5 h-3.5" /> Save settings</button>
              </div>
              <p className="text-[11px] text-[#8B9BB0]">The agent evaluates once per completed candle, manages stops on every cycle ({config?.intervalSec ?? 15}s), and never sends an order without a stop-loss.</p>
            </div>

            <div className={`${PANEL} space-y-2`}>
              <h3 className="text-sm font-semibold text-white">Open positions ({positions.length})</h3>
              {positions.length === 0 ? <p className="text-xs text-[#8B9BB0]">Nothing open.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px] font-mono">
                    <thead className="text-[#5C6B80] text-left">
                      <tr><th className="py-1 pr-3">Ticket</th><th>Symbol</th><th>Side</th><th className="text-right">Lots</th><th className="text-right">Open</th><th className="text-right">Now</th><th className="text-right">Stop</th><th className="text-right">Target</th><th className="text-right">P&L</th><th></th></tr>
                    </thead>
                    <tbody>
                      {positions.map((p) => (
                        <tr key={p.ticket} className="border-t border-[#1E2736]">
                          <td className="py-1.5 pr-3 text-[#8B9BB0]">{p.ticket}</td>
                          <td>{p.symbol}</td>
                          <td className={p.side === 'buy' ? 'text-[#22C55E]' : 'text-[#EF4444]'}>{p.side.toUpperCase()}</td>
                          <td className="text-right">{p.volume}</td>
                          <td className="text-right">{fmtPrice(p.openPrice)}</td>
                          <td className="text-right">{fmtPrice(p.currentPrice)}</td>
                          <td className="text-right text-[#FB7185]">{fmtPrice(p.sl)}</td>
                          <td className="text-right text-[#34D399]">{p.tp ? fmtPrice(p.tp) : '—'}</td>
                          <td className={`text-right ${(p.profit || 0) >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>{fmtMoney((p.profit || 0) + (p.swap || 0))}</td>
                          <td className="pl-3 text-right"><button type="button" className={BTN_GHOST} onClick={() => closePosition(p.ticket)} disabled={busy !== null}>Close</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className={`${PANEL} space-y-3`}>
              <h3 className="text-sm font-semibold text-white">Signals</h3>
              {analysis ? Object.entries(analysis.signals).map(([id, s]) => (
                <div key={id} className={`rounded-lg border p-3 space-y-2 ${id === strategy ? 'border-[#22D3EE]/50 bg-[#22D3EE]/5' : 'border-[#1E2736]'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{STRATEGIES.find((x) => x.id === id)?.label ?? id}</span>
                    <SignalBadge action={s.action} confidence={s.confidence} />
                  </div>
                  <ul className="text-[11px] text-[#B6C2D2] space-y-0.5">{s.reasons.slice(0, 4).map((r) => <li key={r}>· {r}</li>)}</ul>
                  {s.action !== 'hold' && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-[#8B9BB0]">SL {fmtPrice(s.stop)} · TP {s.targets?.map((t) => fmtPrice(t)).join(' / ')}</span>
                      <button type="button" className={BTN_GHOST} onClick={() => takeSignal(s.action as Side, s.stop, s.targets?.[0])} disabled={busy !== null || (broker === 'mt5' && isReal && !liveUnlocked)}>Trade this</button>
                    </div>
                  )}
                </div>
              )) : <p className="text-xs text-[#8B9BB0]">Run an analysis to see strategy signals.</p>}
            </div>

            <div className={`${PANEL} space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">AI chart review</h3>
                <button type="button" className={BTN_GHOST} onClick={aiReview} disabled={busy !== null}><Eye className="w-3.5 h-3.5" /> {busy === 'review' ? 'Reviewing…' : 'Review chart'}</button>
              </div>
              {review ? (
                <div className="space-y-2 text-[12px]">
                  <div className="flex items-center gap-2"><SignalBadge action={review.action} confidence={review.confidence} /><span className="text-[#8B9BB0] font-mono">{review.model}</span></div>
                  {review.available ? (
                    <>
                      <p className="text-[#B6C2D2]">{review.rationale}</p>
                      {review.risks.length > 0 && <ul className="text-[#FCD34D] space-y-0.5">{review.risks.map((r) => <li key={r}>⚠ {r}</li>)}</ul>}
                      {review.invalidation && <p className="text-[#8B9BB0]">Invalidation: {review.invalidation}</p>}
                      <p className="text-[11px] text-[#5C6B80]">The vision model reads the rendered chart together with the indicator snapshot. It can agree, disagree or abstain; the risk rules still decide position size and stops.</p>
                    </>
                  ) : <p className="text-[#FCA5A5]">{review.error}</p>}
                </div>
              ) : <p className="text-xs text-[#8B9BB0]">Sends the chart and indicator snapshot to Gemini (needs GEMINI_API_KEY on the server) for a second opinion.</p>}
            </div>

            <div className={`${PANEL} space-y-3`}>
              <h3 className="text-sm font-semibold text-white">Manual ticket</h3>
              <p className="text-[11px] text-[#8B9BB0]">Leave lots empty to size by risk. Without a stop, Cyberdeck places one 2 ATR away — every order has a stop.</p>
              <div className="grid grid-cols-2 gap-2">
                <label><div className={LABEL}>Lots (optional)</div><input className={INPUT} value={lots} onChange={(e) => setLots(e.target.value)} placeholder="auto" /></label>
                <label><div className={LABEL}>Risk % (if no lots)</div><input type="number" step="0.1" className={INPUT} value={riskPct} onChange={(e) => setRiskPct(e.target.value)} /></label>
                <label><div className={LABEL}>Stop (optional)</div><input className={INPUT} value={manualStop} onChange={(e) => setManualStop(e.target.value)} placeholder="auto (2 ATR)" /></label>
                <label><div className={LABEL}>Target (optional)</div><input className={INPUT} value={manualTp} onChange={(e) => setManualTp(e.target.value)} placeholder="none" /></label>
              </div>
              <div className="flex gap-2">
                <button type="button" className={`${BTN} flex-1 justify-center bg-[#14532D] hover:bg-[#166534] text-white`} onClick={() => manualOrder('buy')} disabled={busy !== null || (broker === 'mt5' && isReal && !liveUnlocked)}><TrendingUp className="w-3.5 h-3.5" /> Buy / Long</button>
                <button type="button" className={`${BTN} flex-1 justify-center bg-[#7F1D1D] hover:bg-[#991B1B] text-white`} onClick={() => manualOrder('sell')} disabled={busy !== null || (broker === 'mt5' && isReal && !liveUnlocked)}><TrendingDown className="w-3.5 h-3.5" /> Sell / Short</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'backtest' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className={`${PANEL} space-y-3 xl:col-span-2`}>
            <h3 className="text-sm font-semibold text-white">Backtest a strategy</h3>
            <div className="flex flex-wrap gap-2 items-end">
              <label className="w-40"><div className={LABEL}>Symbol</div><input className={INPUT} value={symbol} onChange={(e) => setDraft((d) => ({ ...d, symbols: [e.target.value.toUpperCase()] }))} /></label>
              <label className="w-24"><div className={LABEL}>Timeframe</div><select className={INPUT} value={timeframe} onChange={(e) => setDraft((d) => ({ ...d, timeframe: e.target.value as Timeframe }))}>{TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}</select></label>
              <label className="w-44"><div className={LABEL}>Strategy</div><select className={INPUT} value={btStrategy} onChange={(e) => setBtStrategy(e.target.value as StrategyId)}>{STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
              <label className="w-28"><div className={LABEL}>Candles</div><input type="number" className={INPUT} value={btCandles} onChange={(e) => setBtCandles(e.target.value)} /></label>
              <label className="w-28"><div className={LABEL}>Cost (bps)</div><input type="number" className={INPUT} value={btCost} onChange={(e) => setBtCost(e.target.value)} /></label>
              <button type="button" className={BTN_PRIMARY} onClick={runBacktest} disabled={busy !== null}><Activity className="w-3.5 h-3.5" /> {busy === 'backtest' ? 'Running…' : 'Run backtest'}</button>
            </div>
            {backtest && backtest.ok ? (
              <>
                <LineChart points={backtest.equityCurve} height={200} />
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 text-xs">
                  <Stat label="Trades" value={String(backtest.stats.trades)} />
                  <Stat label="Win rate" value={`${backtest.stats.winRate.toFixed(1)}%`} />
                  <Stat label="Profit factor" value={Number.isFinite(backtest.stats.profitFactor) ? backtest.stats.profitFactor.toFixed(2) : '∞'} />
                  <Stat label="Net result" value={`${backtest.stats.netProfitPct >= 0 ? '+' : ''}${backtest.stats.netProfitPct.toFixed(2)}%`} tone={backtest.stats.netProfitPct >= 0 ? 'up' : 'down'} />
                  <Stat label="Max drawdown" value={`${backtest.stats.maxDrawdownPct.toFixed(2)}%`} tone="down" />
                  <Stat label="Expectancy" value={`${backtest.stats.expectancyR >= 0 ? '+' : ''}${backtest.stats.expectancyR.toFixed(2)}R`} tone={backtest.stats.expectancyR >= 0 ? 'up' : 'down'} />
                  <Stat label="Avg win / loss" value={`${backtest.stats.avgWinR.toFixed(2)}R / ${backtest.stats.avgLossR.toFixed(2)}R`} />
                  <Stat label="Avg bars in trade" value={String(Math.round(backtest.stats.avgBarsInTrade))} />
                </div>
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-[12px] font-mono">
                    <thead className="text-[#5C6B80] text-left"><tr><th className="py-1 pr-3">Opened</th><th className="pr-3">Side</th><th className="text-right px-2">Entry</th><th className="text-right px-2">Exit</th><th className="text-right px-2">P&L</th><th className="text-right px-2">R</th><th className="pl-3">Exit reason</th></tr></thead>
                    <tbody>
                      {backtest.trades.slice(-60).reverse().map((t, i) => (
                        <tr key={i} className="border-t border-[#1E2736]">
                          <td className="py-1 pr-3 text-[#8B9BB0]">{new Date(t.openTime * 1000).toISOString().slice(0, 16).replace('T', ' ')}</td>
                          <td className={`pr-3 ${t.side === 'buy' ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>{t.side.toUpperCase()}</td>
                          <td className="text-right px-2">{fmtPrice(t.openPrice)}</td>
                          <td className="text-right px-2">{fmtPrice(t.closePrice)}</td>
                          <td className={`text-right px-2 ${t.profit >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>{fmtMoney(t.profit)}</td>
                          <td className={`text-right px-2 ${t.rMultiple >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>{t.rMultiple.toFixed(2)}</td>
                          <td className="pl-3">{t.exitReason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : backtest ? <p className="text-[#FCA5A5] text-xs">{backtest.error}</p> : <p className="text-xs text-[#8B9BB0]">Rule-based simulation with next-bar entries, intrabar stop/target checks (stops first) and proportional costs. Past performance does not predict future results.</p>}
          </div>
          <div className={`${PANEL} space-y-2 text-[12px] text-[#B6C2D2]`}>
            <h3 className="text-sm font-semibold text-white">How to read it</h3>
            <p><b className="text-white">Win rate</b> alone means little: a 40% win rate can be profitable with a reward:risk above 1.5, and a 70% win rate can lose money with tiny wins.</p>
            <p><b className="text-white">Expectancy (R)</b> is the average outcome per trade in units of your risk. Above +0.1R over hundreds of trades is good; below 0 loses money over time.</p>
            <p><b className="text-white">Max drawdown</b> is the worst peak-to-trough fall of the equity curve — the pain you would have had to sit through.</p>
            <p><b className="text-white">Costs</b> matter: raise the bps to see how spread, slippage and commissions eat into frequent strategies.</p>
          </div>
        </div>
      )}

      {tab === 'journal' && (
        <div className={`${PANEL} space-y-3`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Journal ({status?.journal.length ?? 0} most recent)</h3>
            <button type="button" className={BTN_GHOST} onClick={exportJournal}><FileDown className="w-3.5 h-3.5" /> Export CSV</button>
          </div>
          <div className="overflow-x-auto max-h-[32rem] overflow-y-auto">
            <table className="w-full text-[12px] font-mono">
              <thead className="text-[#5C6B80] text-left"><tr><th className="py-1 pr-3">Time (UTC)</th><th>Type</th><th>Broker</th><th>Symbol</th><th className="text-right">Side</th><th className="text-right">Lots</th><th className="text-right">Price</th><th className="text-right">P&L</th><th>Message</th></tr></thead>
              <tbody>
                {(status?.journal ?? []).map((e: JournalEntry) => (
                  <tr key={e.id} className="border-t border-[#1E2736] align-top">
                    <td className="py-1.5 pr-3 text-[#8B9BB0]">{fmtTime(e.time)}</td>
                    <td className={e.type === 'error' || e.type === 'halt' ? 'text-[#F59E0B]' : e.type === 'open' || e.type === 'close' ? 'text-[#22D3EE]' : 'text-[#8B9BB0]'}>{e.type}</td>
                    <td>{e.broker}</td>
                    <td>{e.symbol}</td>
                    <td className={`text-right ${e.side === 'buy' ? 'text-[#22C55E]' : e.side === 'sell' ? 'text-[#EF4444]' : ''}`}>{e.side?.toUpperCase()}</td>
                    <td className="text-right">{e.volume ?? ''}</td>
                    <td className="text-right">{fmtPrice(e.price)}</td>
                    <td className={`text-right ${(e.profit ?? 0) >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>{e.profit !== undefined ? fmtMoney(e.profit) : ''}</td>
                    <td className="text-[#B6C2D2]">{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'connection' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={`${PANEL} space-y-3`}>
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2"><Cable className="w-4 h-4 text-[#22D3EE]" /> MetaTrader 5 bridge</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><div className={LABEL}>Listening</div><div className="font-mono text-white">{bridge?.listening ? `${bridge.host}:${bridge.port}` : 'not listening'}</div></div>
              <div><div className={LABEL}>Terminal</div><div className="font-mono text-white">{bridge?.connected ? bridge.terminal ?? 'connected' : 'not connected'}</div></div>
              <div><div className={LABEL}>Account</div><div className="font-mono text-white">{bridge?.account ? `${bridge.account.login} · ${bridge.account.server}` : '—'}</div></div>
              <div><div className={LABEL}>Last seen</div><div className="font-mono text-white">{bridge?.lastSeen ? `${Math.max(0, Math.round((Date.now() - bridge.lastSeen) / 1000))}s ago` : '—'}</div></div>
            </div>
            <div>
              <div className={LABEL}>EA token (paste into the Expert Advisor)</div>
              <div className="mt-1 flex gap-2">
                <code className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#22D3EE] break-all">{bridge?.token ?? '—'}</code>
                <button type="button" className={BTN_GHOST} onClick={() => { void navigator.clipboard?.writeText(bridge?.token ?? ''); notify('Token copied.', 'success'); }}>Copy</button>
              </div>
            </div>
            <ol className="text-[12px] text-[#B6C2D2] space-y-1.5 list-decimal pl-4">
              <li>Open MetaTrader 5 (Windows, or Linux via Wine) and log in to a <b>demo</b> account.</li>
              <li>Tools → Options → Expert Advisors: tick <i>Allow algorithmic trading</i> and add <code className="text-[#22D3EE]">{bridge?.host ?? '127.0.0.1'}</code> to the allowed URL list (the same list is used for sockets).</li>
              <li>Open <code className="text-[#22D3EE]">mql5/CyberdeckBridge.mq5</code> from the Cyberdeck folder in MetaEditor and press F7 to compile.</li>
              <li>Drag the EA onto any chart. Set Host <code>{bridge?.host}</code>, Port <code>{bridge?.port}</code> and the Token above. Enable <i>Algo Trading</i> in the toolbar.</li>
              <li>Switch the broker to <b>Metatrader 5</b> below once the terminal shows as connected.</li>
            </ol>
            <div>
              <div className={LABEL}>Active broker</div>
              <div className="mt-1 flex gap-2">
                <button type="button" className={broker === 'paper' ? BTN_PRIMARY : BTN_GHOST} onClick={() => void run('broker', async () => { await tradingApi.updateConfig({ broker: 'paper' }); })}>Paper (public crypto data)</button>
                <button type="button" className={broker === 'mt5' ? BTN_PRIMARY : BTN_GHOST} onClick={() => void run('broker', async () => { await tradingApi.updateConfig({ broker: 'mt5', symbols: [symbol] }); })} disabled={!bridge?.connected}>Metatrader 5</button>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className={`${PANEL} space-y-3`}>
              <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2"><Bot className="w-4 h-4 text-[#22D3EE]" /> Live-trading lock</h3>
              <p className="text-[12px] text-[#B6C2D2]">On a real-money account the agent and manual tickets stay locked until you type the confirmation phrase. The unlock lasts for this server session only and is never saved.</p>
              {liveUnlocked ? (
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="text-[#EF4444] font-semibold">Live trading is UNLOCKED.</span>
                  <button type="button" className={BTN_DANGER} onClick={() => void run('revoke', async () => { await tradingApi.revokeLive(); notify('Live trading locked.', 'success'); })}>Lock again</button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input className={INPUT} value={livePhrase} onChange={(e) => setLivePhrase(e.target.value)} placeholder={status?.limits.liveUnlockPhrase ?? 'I UNDERSTAND THE RISKS OF LIVE TRADING'} />
                  <button type="button" className={BTN_DANGER} disabled={!livePhrase} onClick={() => void run('live', async () => { const r = await tradingApi.allowLive(livePhrase); if (r.ok) { setLivePhrase(''); notify('Live trading unlocked for this session.', 'success'); } })}>Unlock</button>
                </div>
              )}
            </div>
            <div className={`${PANEL} space-y-2`}>
              <h3 className="text-sm font-semibold text-white">Bridge log</h3>
              <pre className="text-[11px] font-mono text-[#8B9BB0] bg-[#06080B] border border-[#1E2736] rounded-lg p-2 max-h-48 overflow-auto">{bridgeLog.length ? bridgeLog.join('\n') : 'No bridge activity yet.'}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' }) {
  return (
    <div className="bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5">
      <div className={LABEL}>{label}</div>
      <div className={`font-mono text-base text-white ${tone === 'up' ? 'text-[#22C55E]!' : tone === 'down' ? 'text-[#EF4444]!' : ''}`}>{value}</div>
    </div>
  );
}
