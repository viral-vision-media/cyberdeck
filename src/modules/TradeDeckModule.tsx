import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, AlertTriangle, Bot, Brain, Cable, CalendarDays, Eye, FileDown, Gauge, Play, RefreshCw, ShieldCheck, Square, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { CandleChart, LineChart, type ChartOverlays } from '../components/CandleChart';
import { tradingApi, type AiBrief, type AiPositionVerdict, type AiReview, type TradingStatus } from '../lib/tradingApi';
import type { Fundamentals } from '../../server/trading/fundamentals';
import { STRATEGIES, TIMEFRAMES, type Action, type Analysis, type AgentConfig, type BacktestResult, type BrokerMode, type Candle, type JournalEntry, type Position, type Side, type StrategyId, type Timeframe } from '../../server/trading/types';

type Tab = 'trading' | 'backtest' | 'journal' | 'connection';
type Bias = 'bullish' | 'bearish' | 'neutral' | 'warn';

const PANEL = 'deck-surface rounded-xl border border-[#1E2736] p-4';
const LABEL = 'text-[11px] uppercase tracking-wide text-[#5C6B80] font-semibold';
const INPUT = 'bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-sm font-mono text-white outline-none focus:border-[#22D3EE] w-full';
const BTN = 'px-3 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';
const BTN_PRIMARY = `${BTN} bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B]`;
const BTN_GHOST = `${BTN} bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white`;
const BTN_DANGER = `${BTN} bg-[#7F1D1D] hover:bg-[#991B1B] text-white`;
const BIAS_CLASS: Record<Bias, string> = { bullish: 'text-[#22C55E]', bearish: 'text-[#EF4444]', neutral: 'text-[#B6C2D2]', warn: 'text-[#FBBF24]' };

const priceDigits = (v: number) => (Math.abs(v) < 1 ? 6 : Math.abs(v) < 100 ? 4 : 2);
const fmtPrice = (v?: number) => (v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(priceDigits(v)));
const fmtMoney = (v?: number) => (v === undefined || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtTime = (ms?: number | null) => (ms ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : '—');
const fmtNum = (v?: number, digits = 2) => (v === undefined || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(digits));
const fmtSigned = (v?: number, digits = 2) => (v === undefined || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`);
/** "in 2h 05m" for future minutes, "12m ago" for negative ones. */
const fmtIn = (minutes: number | null) => {
  if (minutes === null || !Number.isFinite(minutes)) return '—';
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const span = h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
  return minutes >= 0 ? `in ${span}` : `${span} ago`;
};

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

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' }) {
  return (
    <div className="bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5">
      <div className={LABEL}>{label}</div>
      <div className={`font-mono text-base text-white ${tone === 'up' ? 'text-[#22C55E]!' : tone === 'down' ? 'text-[#EF4444]!' : ''}`}>{value}</div>
    </div>
  );
}

function Tile({ label, value, bias = 'neutral', hint }: { label: string; value: string; bias?: Bias; hint?: string }) {
  return (
    <div className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5">
      <div className={`${LABEL} truncate`}>{label}</div>
      <div className={`font-mono text-[12px] ${BIAS_CLASS[bias]}`}>{value}</div>
      {hint && <div className="text-[10px] text-[#5C6B80] truncate">{hint}</div>}
    </div>
  );
}

/** Toggle chip for chart overlays. */
function Chip({ on, onClick, children, color }: { on: boolean; onClick: () => void; children: ReactNode; color?: string }) {
  return (
    <button type="button" onClick={onClick} className={`px-2 py-0.5 rounded-md border text-[11px] font-mono inline-flex items-center gap-1 ${on ? 'border-[#22D3EE]/60 bg-[#22D3EE]/10 text-[#E6EDF3]' : 'border-[#1E2736] bg-[#06080B] text-[#8B9BB0] hover:text-white'}`}>
      {color && <i className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: color, opacity: on ? 1 : 0.35 }} />}
      {children}
    </button>
  );
}

/** Renders the AI brief's plain text, bolding the heading words the model was asked to use. */
function BriefText({ text }: { text: string }) {
  return (
    <div className="text-[12px] text-[#B6C2D2] space-y-1.5">
      {text.split(/\n{2,}/).map((para, i) => {
        const lines = para.split('\n');
        return (
          <p key={i} className="space-y-0.5">
            {lines.map((line, j) => {
              const m = /^(Trend|Momentum|Levels|Fundamentals|Event risk|What to watch|Key risks|Scenario)s?:\s*(.*)$/i.exec(line.trim());
              if (m) return <span key={j} className="block"><b className="text-white">{m[1]}:</b> {m[2]}</span>;
              return <span key={j} className="block">{line}</span>;
            })}
          </p>
        );
      })}
    </div>
  );
}

const importanceColor: Record<string, string> = { high: '#EF4444', medium: '#FBBF24', low: '#5C6B80' };

export function TradeDeckModule() {
  const { notify } = useDeck();
  const [tab, setTab] = useState<Tab>('trading');
  const [status, setStatus] = useState<TradingStatus | null>(null);
  const [draft, setDraft] = useState<Partial<AgentConfig>>({});
  const [symbols, setSymbols] = useState<string[]>([]);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [fundamentals, setFundamentals] = useState<Fundamentals | null>(null);
  const [htfCandles, setHtfCandles] = useState<Candle[] | null>(null);
  const [htfTimeframe, setHtfTimeframe] = useState<string | null>(null);
  const [positions, setPositions] = useState<Position[]>([]);
  const [review, setReview] = useState<AiReview | null>(null);
  const [brief, setBrief] = useState<AiBrief | null>(null);
  const [verdicts, setVerdicts] = useState<Record<number, AiPositionVerdict>>({});
  const [overlays, setOverlays] = useState<ChartOverlays>({ bb: true, supertrend: true, ema200: false, ichimoku: false, psar: false, vwap: false });
  const [subPane, setSubPane] = useState<'rsi' | 'macd' | 'none'>('rsi');
  const [showHtf, setShowHtf] = useState(true);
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
  const [btStopType, setBtStopType] = useState<AgentConfig['stopType']>('blend');
  const [btStopPct, setBtStopPct] = useState('1.5');
  const [bridgeLog, setBridgeLog] = useState<string[]>([]);

  const config = status?.config;
  const broker: BrokerMode = config?.broker ?? 'paper';
  const symbol = draft.symbols?.[0] ?? config?.symbols?.[0] ?? 'BTCUSDT';
  const timeframe = draft.timeframe ?? config?.timeframe ?? '1h';
  const strategy = draft.strategy ?? config?.strategy ?? 'confluence';

  const cfg = <K extends keyof AgentConfig>(key: K): AgentConfig[K] => (draft[key] ?? config?.[key]) as AgentConfig[K];
  const setNum = (key: keyof AgentConfig, raw: string) => setDraft((d) => ({ ...d, [key]: Number(raw) }));
  const setBool = (key: keyof AgentConfig, v: boolean) => setDraft((d) => ({ ...d, [key]: v }));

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
      setFundamentals(r.fundamentals ?? null);
      setHtfCandles(r.htfCandles ?? null);
      setHtfTimeframe(r.htfTimeframe ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    }
  }, [broker, symbol, timeframe]);

  const refreshFundamentals = useCallback(async () => {
    try {
      setFundamentals(await tradingApi.fundamentals(symbol));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fundamentals request failed.');
    }
  }, [symbol]);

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

  const aiBrief = () =>
    run('brief', async () => {
      const r = await tradingApi.brief(broker, symbol, timeframe);
      setBrief(r);
      if (!r.available) throw new Error(r.error ?? 'AI brief unavailable');
    });

  const aiCheckPosition = (ticket: number) =>
    run(`pos-${ticket}`, async () => {
      const r = await tradingApi.positionReview(broker, ticket);
      setVerdicts((v) => ({ ...v, [ticket]: r }));
      if (!r.available) throw new Error(r.error ?? 'AI review unavailable');
    });

  const runBacktest = () =>
    run('backtest', async () => {
      const r = await tradingApi.backtest({ broker, symbol, timeframe, strategy: btStrategy, candles: Number(btCandles) || 1000, costBps: Number(btCost) || 4, stopType: btStopType, stopPct: btStopType === 'percent' ? Number(btStopPct) || 1.5 : undefined });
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
  const ind = analysis?.indicators;
  const htf = analysis?.mtf;
  const fu = fundamentals;
  const sentimentBias: Bias = !fu ? 'neutral' : fu.score >= 0.15 ? 'bullish' : fu.score <= -0.15 ? 'bearish' : 'neutral';
  const mtfBias: Bias = !htf || htf.trend === 'flat' ? 'neutral' : htf.trend === 'up' ? 'bullish' : 'bearish';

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
            {fu?.newsRisk && <span className="text-[11px] font-mono px-2 py-0.5 rounded-md border text-[#F59E0B] border-[#F59E0B]/40 bg-[#F59E0B]/10 inline-flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> NEWS BLACKOUT</span>}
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
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`${LABEL} mr-1`}>Overlays</span>
                <Chip on={!!overlays.bb} onClick={() => setOverlays((o) => ({ ...o, bb: !o.bb }))} color="#475569">Bollinger</Chip>
                <Chip on={!!overlays.ema200} onClick={() => setOverlays((o) => ({ ...o, ema200: !o.ema200 }))} color="#A78BFA">EMA200</Chip>
                <Chip on={!!overlays.supertrend} onClick={() => setOverlays((o) => ({ ...o, supertrend: !o.supertrend }))} color="#22C55E">Supertrend</Chip>
                <Chip on={!!overlays.ichimoku} onClick={() => setOverlays((o) => ({ ...o, ichimoku: !o.ichimoku }))} color="#38BDF8">Ichimoku</Chip>
                <Chip on={!!overlays.psar} onClick={() => setOverlays((o) => ({ ...o, psar: !o.psar }))} color="#EF4444">PSAR</Chip>
                <Chip on={!!overlays.vwap} onClick={() => setOverlays((o) => ({ ...o, vwap: !o.vwap }))} color="#A78BFA">VWAP</Chip>
                <span className={`${LABEL} ml-2 mr-1`}>Pane</span>
                {(['rsi', 'macd', 'none'] as const).map((p) => (
                  <Chip key={p} on={subPane === p} onClick={() => setSubPane(p)}>{p === 'none' ? 'off' : p.toUpperCase()}</Chip>
                ))}
                <button type="button" className={`${BTN_GHOST} !py-0.5 !px-2 ml-auto`} onClick={() => setShowHtf((v) => !v)}>{showHtf ? 'Hide' : 'Show'} higher timeframe</button>
              </div>
              {candles.length >= 60 ? (
                <CandleChart candles={candles} signal={signal ? { action: signal.action, stop: signal.stop, targets: signal.targets } : undefined} supports={analysis?.supports} resistances={analysis?.resistances} height={380} overlays={overlays} subPane={subPane} />
              ) : (
                <div className="h-40 flex items-center justify-center text-sm text-[#8B9BB0]">{busy ? 'Loading candles…' : 'Not enough candles yet.'}</div>
              )}
              {showHtf && htfCandles && htfCandles.length >= 30 && (
                <div>
                  <div className="flex items-center gap-2 mb-2 text-[11px] font-mono">
                    <span className={LABEL}>Higher timeframe</span>
                    <span className="text-white">{htfTimeframe}</span>
                    {htf && <span className={BIAS_CLASS[mtfBias]}>trend {htf.trend} · EMA20 {fmtPrice(htf.ema20)} vs EMA50 {fmtPrice(htf.ema50)} · RSI {fmtNum(htf.rsi, 1)}</span>}
                  </div>
                  <CandleChart candles={htfCandles} height={170} visibleBars={90} subPane="none" overlays={{ supertrend: true, ema200: false, ichimoku: false, psar: false, vwap: false, bb: false }} />
                </div>
              )}
              {analysis && (
                <ul className="text-[12px] text-[#B6C2D2] space-y-1 font-mono">
                  {analysis.summary.map((line) => <li key={line}>· {line}</li>)}
                </ul>
              )}
            </div>

            {ind && analysis && (
              <div className={`${PANEL} space-y-3`}>
                <h3 className="text-sm font-semibold text-white">Technical analysis</h3>
                <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
                  <Tile label="RSI 14" value={fmtNum(ind.rsi14, 1)} bias={ind.rsi14 <= 30 ? 'bullish' : ind.rsi14 >= 70 ? 'bearish' : 'neutral'} hint={ind.rsi14 <= 30 ? 'oversold' : ind.rsi14 >= 70 ? 'overbought' : `${ind.rsi14 >= 50 ? 'bullish' : 'bearish'} zone`} />
                  <Tile label="MACD hist" value={fmtSigned(ind.macdHist, 3)} bias={ind.macdHist > 0 ? 'bullish' : ind.macdHist < 0 ? 'bearish' : 'neutral'} hint={`line ${fmtSigned(ind.macd, 3)} / signal ${fmtSigned(ind.macdSignal, 3)}`} />
                  <Tile label="ADX 14" value={fmtNum(ind.adx, 1)} bias={ind.adx >= 25 ? (ind.adxPlus > ind.adxMinus ? 'bullish' : 'bearish') : 'neutral'} hint={ind.adx >= 25 ? 'strong trend' : ind.adx >= 20 ? 'trend forming' : 'ranging'} />
                  <Tile label="Stoch RSI" value={fmtNum(ind.stochRsi, 2)} bias={ind.stochRsi <= 0.2 ? 'bullish' : ind.stochRsi >= 0.8 ? 'bearish' : 'neutral'} />
                  <Tile label="Williams %R" value={fmtNum(ind.williamsR, 0)} bias={ind.williamsR <= -80 ? 'bullish' : ind.williamsR >= -20 ? 'bearish' : 'neutral'} />
                  <Tile label="CCI 20" value={fmtNum(ind.cci, 0)} bias={ind.cci <= -100 ? 'bullish' : ind.cci >= 100 ? 'bearish' : 'neutral'} />
                  <Tile label="MFI 14" value={fmtNum(ind.mfi, 1)} bias={ind.mfi <= 20 ? 'bullish' : ind.mfi >= 80 ? 'bearish' : 'neutral'} hint="volume-weighted RSI" />
                  <Tile label="OBV" value={ind.obvTrend === 'up' ? 'rising' : ind.obvTrend === 'down' ? 'falling' : 'flat'} bias={ind.obvTrend === 'up' ? 'bullish' : ind.obvTrend === 'down' ? 'bearish' : 'neutral'} hint="on-balance volume" />
                  <Tile label="ATR 14" value={`${fmtNum(ind.atrPct, 2)}%`} bias={ind.atrPercentile >= 80 ? 'warn' : ind.atrPercentile <= 20 ? 'neutral' : 'neutral'} hint={`percentile ${fmtNum(ind.atrPercentile * 100, 0)} · ${ind.squeeze ? 'squeeze' : ind.atrPercentile >= 80 ? 'high volatility' : 'normal volatility'}`} />
                  <Tile label="Bollinger %B" value={fmtNum((ind.close - ind.bbLower) / (ind.bbUpper - ind.bbLower || 1), 2)} bias={ind.close > ind.bbUpper ? 'bearish' : ind.close < ind.bbLower ? 'bullish' : 'neutral'} hint={ind.squeeze ? 'volatility squeeze' : `band ${fmtNum(((ind.bbUpper - ind.bbLower) / ind.bbMid) * 100, 2)}% wide`} />
                  <Tile label="Donchian 20" value={`${fmtPrice(ind.donchianLower)} – ${fmtPrice(ind.donchianUpper)}`} hint={ind.close >= ind.donchianUpper ? 'at the upper band' : ind.close <= ind.donchianLower ? 'at the lower band' : `${fmtNum(((ind.close - ind.donchianLower) / (ind.donchianUpper - ind.donchianLower || 1)) * 100, 0)}% of range`} />
                  <Tile label="Supertrend" value={ind.supertrendDir === 1 ? 'bullish' : 'bearish'} bias={ind.supertrendDir === 1 ? 'bullish' : 'bearish'} hint={`line ${fmtPrice(ind.supertrend)}`} />
                  <Tile label="Parabolic SAR" value={ind.psarDir === 1 ? 'below price' : 'above price'} bias={ind.psarDir === 1 ? 'bullish' : 'bearish'} hint={fmtPrice(ind.psar)} />
                  <Tile label="Ichimoku" value={ind.ichimokuCloud === 'bullish' ? 'green cloud' : ind.ichimokuCloud === 'bearish' ? 'red cloud' : 'thin cloud'} bias={ind.ichimokuCloud === 'bullish' ? 'bullish' : ind.ichimokuCloud === 'bearish' ? 'bearish' : 'neutral'} hint={`TK ${fmtPrice(ind.ichimokuTenkan)} / KJ ${fmtPrice(ind.ichimokuKijun)} · chikou ${ind.ichimokuChikouAbove ? 'above' : 'below'}`} />
                  <Tile label="VWAP" value={fmtPrice(ind.vwap)} bias={ind.close > ind.vwap ? 'bullish' : ind.close < ind.vwap ? 'bearish' : 'neutral'} hint={ind.close > ind.vwap ? 'price above' : 'price below'} />
                  <Tile label="EMA stack" value={ind.ema20 > ind.ema50 && ind.ema50 > ind.ema200 ? '20 > 50 > 200' : ind.ema20 < ind.ema50 && ind.ema50 < ind.ema200 ? '20 < 50 < 200' : 'mixed'} bias={ind.ema20 > ind.ema50 && ind.ema50 > ind.ema200 ? 'bullish' : ind.ema20 < ind.ema50 && ind.ema50 < ind.ema200 ? 'bearish' : 'neutral'} hint={`200 at ${fmtPrice(ind.ema200)}`} />
                  <Tile label={`Structure (${timeframe})`} value={analysis.structure.state} bias={analysis.structure.state === 'uptrend' ? 'bullish' : analysis.structure.state === 'downtrend' ? 'bearish' : 'neutral'} hint={analysis.structure.labels.slice(-6).join(' ') || 'no swing labels'} />
                  <Tile label={`Higher timeframe${htf ? ` (${htf.timeframe})` : ''}`} value={htf ? htf.trend : 'unavailable'} bias={mtfBias} hint={htf ? `close ${fmtPrice(htf.close)} · RSI ${fmtNum(htf.rsi, 1)}` : undefined} />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
                  <div>
                    <div className={LABEL}>Divergences</div>
                    {analysis.divergences.length ? (
                      <ul className="mt-1 space-y-0.5 font-mono">
                        {analysis.divergences.slice(-4).map((d) => <li key={d.detail} className={d.kind === 'bullish' ? 'text-[#22C55E]' : 'text-[#EF4444]'}>· {d.detail}</li>)}
                      </ul>
                    ) : <p className="mt-1 text-[#8B9BB0] font-mono">None detected in the last 90 bars (RSI and MACD versus price swings).</p>}
                  </div>
                  <div>
                    <div className={LABEL}>Candlestick patterns</div>
                    {analysis.patterns.length ? (
                      <ul className="mt-1 flex flex-wrap gap-1.5">
                        {analysis.patterns.slice(-6).map((p, i) => <li key={`${p.name}-${i}`} className={`px-2 py-0.5 rounded-md border text-[11px] font-mono ${p.bias === 'bullish' ? 'text-[#22C55E] border-[#22C55E]/40 bg-[#22C55E]/10' : p.bias === 'bearish' ? 'text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10' : 'text-[#8B9BB0] border-[#1E2736]'}`}>{p.name} · {Math.round(p.confidence * 100)}%</li>)}
                      </ul>
                    ) : <p className="mt-1 text-[#8B9BB0] font-mono">No named pattern in the last 12 bars.</p>}
                  </div>
                </div>
              </div>
            )}

            <div className={`${PANEL} space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Agent</h3>
                <span className="text-[11px] font-mono text-[#8B9BB0]">cycle {status?.cycles ?? 0} · last {fmtTime(status?.lastCycleAt)} · trades today {status?.tradesToday ?? 0}{config?.maxTradesPerDay ? ` / ${config.maxTradesPerDay}` : ''} · risk/trade {config?.riskPct}% · max {config?.maxPositions} positions · daily-loss halt {config?.maxDailyLossPct}% · drawdown halt {config?.maxDrawdownPct}%</span>
              </div>
              {status?.halted && <div className="text-[12px] text-[#FCD34D] bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg px-3 py-2">Halted: {status.halted}. Fix the cause, then press Start again.</div>}
              {status?.lastError && <div className="text-[12px] text-[#FCA5A5]">Last cycle error: {status.lastError}</div>}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <label><div className={LABEL}>Risk % per trade</div><input type="number" step="0.1" min="0.05" max={status?.limits.riskPctMax ?? 2} className={INPUT} value={cfg('riskPct')} onChange={(e) => setNum('riskPct', e.target.value)} /></label>
                <label><div className={LABEL}>Stop (× ATR)</div><input type="number" step="0.5" min="0.5" max="6" className={INPUT} value={cfg('atrStopMult')} onChange={(e) => setNum('atrStopMult', e.target.value)} /></label>
                <label><div className={LABEL}>Reward : risk</div><input type="number" step="0.5" min="0.5" max="10" className={INPUT} value={cfg('rr')} onChange={(e) => setNum('rr', e.target.value)} /></label>
                <label><div className={LABEL}>AI review</div>
                  <select className={INPUT} value={cfg('aiMode')} onChange={(e) => setDraft((d) => ({ ...d, aiMode: e.target.value as AgentConfig['aiMode'] }))}>
                    <option value="off">Off (rules only)</option>
                    <option value="advisor">Advisor (AI can veto)</option>
                    <option value="required">Required (AI must agree)</option>
                  </select>
                </label>
                <label><div className={LABEL}>Max positions</div><input type="number" min="1" max="10" className={INPUT} value={cfg('maxPositions')} onChange={(e) => setNum('maxPositions', e.target.value)} /></label>
                <label><div className={LABEL}>Daily loss halt %</div><input type="number" step="0.5" min="0.5" max="25" className={INPUT} value={cfg('maxDailyLossPct')} onChange={(e) => setNum('maxDailyLossPct', e.target.value)} /></label>
                <label><div className={LABEL}>Drawdown halt %</div><input type="number" min="1" max="50" className={INPUT} value={cfg('maxDrawdownPct')} onChange={(e) => setNum('maxDrawdownPct', e.target.value)} /></label>
                <label><div className={LABEL}>Cooldown after losses</div><input type="number" min="0" max="10" className={INPUT} value={cfg('cooldownAfterLosses')} onChange={(e) => setNum('cooldownAfterLosses', e.target.value)} /></label>
              </div>

              <details className="group" open>
                <summary className="cursor-pointer text-xs font-semibold text-white select-none inline-flex items-center gap-1"><Gauge className="w-3.5 h-3.5 text-[#22D3EE]" /> Trade management, filters & fundamentals</summary>
                <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3">
                  <label><div className={LABEL}>Stop type</div>
                    <select className={INPUT} value={cfg('stopType')} onChange={(e) => setDraft((d) => ({ ...d, stopType: e.target.value as AgentConfig['stopType'] }))}>
                      <option value="blend">Blend (ATR + swing)</option>
                      <option value="atr">ATR only</option>
                      <option value="swing">Swing point</option>
                      <option value="percent">Fixed percent</option>
                    </select>
                  </label>
                  <label className={cfg('stopType') === 'percent' ? '' : 'opacity-50'}><div className={LABEL}>Stop % (percent type)</div><input type="number" step="0.1" min="0.1" max="20" className={INPUT} value={cfg('stopPct')} onChange={(e) => setNum('stopPct', e.target.value)} /></label>
                  <label><div className={LABEL}>Break-even at (R)</div><input type="number" step="0.1" min="0.3" max="5" className={INPUT} value={cfg('breakevenTriggerR')} onChange={(e) => setNum('breakevenTriggerR', e.target.value)} /></label>
                  <label><div className={LABEL}>Trail start (R)</div><input type="number" step="0.1" min="0.3" max="5" className={INPUT} value={cfg('trailStartR')} onChange={(e) => setNum('trailStartR', e.target.value)} /></label>
                  <label><div className={LABEL}>Trail distance (× ATR)</div><input type="number" step="0.1" min="0.5" max="6" className={INPUT} value={cfg('trailAtrMult')} onChange={(e) => setNum('trailAtrMult', e.target.value)} /></label>
                  <label><div className={LABEL}>Partial close at (R)</div><input type="number" step="0.1" min="0.3" max="5" className={INPUT} value={cfg('partialTriggerR')} onChange={(e) => setNum('partialTriggerR', e.target.value)} /></label>
                  <label><div className={LABEL}>Partial close %</div><input type="number" step="5" min="5" max="90" className={INPUT} value={cfg('partialPct')} onChange={(e) => setNum('partialPct', e.target.value)} /></label>
                  <label><div className={LABEL}>Time stop (bars, 0 = off)</div><input type="number" min="0" max="500" className={INPUT} value={cfg('maxBarsInTrade')} onChange={(e) => setNum('maxBarsInTrade', e.target.value)} /></label>
                  <label><div className={LABEL}>Daily profit target % (0 = off)</div><input type="number" step="0.5" min="0" max="100" className={INPUT} value={cfg('maxDailyProfitPct')} onChange={(e) => setNum('maxDailyProfitPct', e.target.value)} /></label>
                  <label><div className={LABEL}>Max trades / day (0 = off)</div><input type="number" min="0" max="100" className={INPUT} value={cfg('maxTradesPerDay')} onChange={(e) => setNum('maxTradesPerDay', e.target.value)} /></label>
                  <label><div className={LABEL}>Min ATR % (0 = off)</div><input type="number" step="0.05" min="0" max="10" className={INPUT} value={cfg('minAtrPct')} onChange={(e) => setNum('minAtrPct', e.target.value)} /></label>
                  <label><div className={LABEL}>Max ATR % (0 = off)</div><input type="number" step="0.05" min="0" max="20" className={INPUT} value={cfg('maxAtrPct')} onChange={(e) => setNum('maxAtrPct', e.target.value)} /></label>
                  <label><div className={LABEL}>News blackout (minutes)</div><input type="number" step="5" min="0" max="240" className={INPUT} value={cfg('newsBlackoutMin')} onChange={(e) => setNum('newsBlackoutMin', e.target.value)} /></label>
                  <label><div className={LABEL}>Fundamentals weight</div><input type="number" step="0.05" min="0" max="0.5" className={INPUT} value={cfg('fundamentalWeight')} onChange={(e) => setNum('fundamentalWeight', e.target.value)} /></label>
                  <label><div className={LABEL}>Slippage (points, MT5)</div><input type="number" min="1" max="500" className={INPUT} value={cfg('deviation')} onChange={(e) => setNum('deviation', e.target.value)} /></label>
                </div>
                <div className="mt-3 flex flex-wrap gap-3 items-center">
                  <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={!!cfg('breakeven')} onChange={(e) => setBool('breakeven', e.target.checked)} /> Break-even stop</label>
                  <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={!!cfg('trailing')} onChange={(e) => setBool('trailing', e.target.checked)} /> ATR trailing stop</label>
                  <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={!!cfg('partialClose')} onChange={(e) => setBool('partialClose', e.target.checked)} /> Partial close at the trigger</label>
                  <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={!!cfg('exitOnOpposite')} onChange={(e) => setBool('exitOnOpposite', e.target.checked)} /> Exit on opposite signal</label>
                  <label className="text-xs text-[#B6C2D2] inline-flex items-center gap-2"><input type="checkbox" checked={!!cfg('useFundamentals')} onChange={(e) => setBool('useFundamentals', e.target.checked)} /> Use fundamentals (sentiment, news blackout)</label>
                </div>
              </details>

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
              <p className="text-[11px] text-[#8B9BB0]">The agent evaluates once per completed candle, manages stops on every cycle ({config?.intervalSec ?? 15}s), and never sends an order without a stop-loss. Stops only move in the trade's favour: break-even, ATR trailing, partial profit at {cfg('partialTriggerR')}R and a time stop when configured.</p>
            </div>

            <div className={`${PANEL} space-y-2`}>
              <h3 className="text-sm font-semibold text-white">Open positions ({positions.length})</h3>
              {positions.length === 0 ? <p className="text-xs text-[#8B9BB0]">Nothing open.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px] font-mono">
                    <thead className="text-[#5C6B80] text-left">
                      <tr><th className="py-1 pr-3">Ticket</th><th>Symbol</th><th>Side</th><th className="text-right">Lots</th><th className="text-right">Open</th><th className="text-right">Now</th><th className="text-right">Stop</th><th className="text-right">Target</th><th className="text-right">P&L</th><th></th><th></th></tr>
                    </thead>
                    <tbody>
                      {positions.map((p) => {
                        const verdict = verdicts[p.ticket];
                        return (
                          <Fragment key={p.ticket}>
                            <tr className="border-t border-[#1E2736]">
                              <td className="py-1.5 pr-3 text-[#8B9BB0]">{p.ticket}</td>
                              <td>{p.symbol}</td>
                              <td className={p.side === 'buy' ? 'text-[#22C55E]' : 'text-[#EF4444]'}>{p.side.toUpperCase()}</td>
                              <td className="text-right">{p.volume}</td>
                              <td className="text-right">{fmtPrice(p.openPrice)}</td>
                              <td className="text-right">{fmtPrice(p.currentPrice)}</td>
                              <td className="text-right text-[#FB7185]">{fmtPrice(p.sl)}</td>
                              <td className="text-right text-[#34D399]">{p.tp ? fmtPrice(p.tp) : '—'}</td>
                              <td className={`text-right ${(p.profit || 0) >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>{fmtMoney((p.profit || 0) + (p.swap || 0))}</td>
                              <td className="pl-3 text-right"><button type="button" className={BTN_GHOST} onClick={() => aiCheckPosition(p.ticket)} disabled={busy !== null}><Brain className="w-3.5 h-3.5" /> {busy === `pos-${p.ticket}` ? 'Checking…' : 'AI check'}</button></td>
                              <td className="pl-2 text-right"><button type="button" className={BTN_GHOST} onClick={() => closePosition(p.ticket)} disabled={busy !== null}>Close</button></td>
                            </tr>
                            {verdict && (
                              <tr className="border-t border-[#1E2736]/60 bg-[#06080B]">
                                <td colSpan={11} className="py-1.5 px-2 text-[11px]">
                                  {verdict.available ? (
                                    <span>
                                      <span className={`font-semibold ${verdict.verdict === 'close' ? 'text-[#EF4444]' : verdict.verdict === 'tighten' ? 'text-[#FBBF24]' : 'text-[#22C55E]'}`}>{verdict.verdict.toUpperCase()}</span>
                                      <span className="text-[#8B9BB0]"> · confidence {(verdict.confidence * 100).toFixed(0)}% · </span>
                                      <span className="text-[#B6C2D2]">{verdict.rationale}</span>
                                    </span>
                                  ) : <span className="text-[#FCA5A5]">{verdict.error}</span>}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className={`${PANEL} space-y-3`}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2"><CalendarDays className="w-4 h-4 text-[#22D3EE]" /> Fundamentals</h3>
                <button type="button" className={BTN_GHOST} onClick={() => void run('fund', refreshFundamentals)} disabled={busy !== null}><RefreshCw className={`w-3.5 h-3.5 ${busy === 'fund' ? 'animate-spin' : ''}`} /> Refresh</button>
              </div>
              {fu ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${sentimentBias === 'bullish' ? 'text-[#22C55E] border-[#22C55E]/40 bg-[#22C55E]/10' : sentimentBias === 'bearish' ? 'text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10' : 'text-[#8B9BB0] border-[#1E2736] bg-[#131922]'}`}>
                      SENTIMENT {fmtSigned(fu.score)} {sentimentBias === 'bullish' ? '· leans long' : sentimentBias === 'bearish' ? '· leans short' : '· neutral'}
                    </span>
                    <span className="text-[11px] font-mono text-[#8B9BB0] uppercase">{fu.assetClass} · {fu.currencies.join('/') || 'no calendar currencies'}</span>
                  </div>
                  {fu.nextHighImpact && (
                    <div className={`text-[12px] font-mono rounded-lg border px-3 py-2 ${fu.newsRisk ? 'text-[#FCD34D] bg-[#F59E0B]/10 border-[#F59E0B]/30' : 'text-[#B6C2D2] bg-[#06080B] border-[#1E2736]'}`}>
                      {fu.newsRisk ? 'News blackout: ' : 'Next high-impact: '}{fu.nextHighImpact.currency} {fu.nextHighImpact.name} {fmtIn(fu.minutesToHighImpact)}
                      {fu.newsRisk && <span className="text-[#8B9BB0]"> — the agent will not open new trades until it passes.</span>}
                    </div>
                  )}
                  <ul className="text-[12px] text-[#B6C2D2] space-y-1">
                    {fu.summary.map((line) => <li key={line}>· {line}</li>)}
                  </ul>
                  {fu.crypto && (
                    <div className="grid grid-cols-2 gap-2">
                      <Tile label="Fear & Greed" value={`${fu.crypto.fearGreed} · ${fu.crypto.fearGreedLabel}`} bias={fu.crypto.fearGreed >= 75 ? 'bearish' : fu.crypto.fearGreed <= 25 ? 'bullish' : 'neutral'} hint={`7-day average ${fmtNum(fu.crypto.fearGreedAvg7, 0)}`} />
                      <Tile label="Funding (annualised)" value={`${fmtSigned(fu.crypto.annualizedFundingPct, 1)}%`} bias={fu.crypto.annualizedFundingPct >= 30 ? 'bearish' : fu.crypto.annualizedFundingPct <= -15 ? 'bullish' : 'neutral'} hint={`rate ${fmtSigned(fu.crypto.fundingRatePct, 4)}% / 8h`} />
                      <Tile label="Open interest 24h" value={`${fmtSigned(fu.crypto.openInterestChange24hPct, 2)}%`} bias={fu.crypto.openInterestChange24hPct > 3 ? 'bullish' : fu.crypto.openInterestChange24hPct < -3 ? 'bearish' : 'neutral'} hint={fmtNum(fu.crypto.openInterest, 0)} />
                      <Tile label="Long / short accounts" value={fmtNum(fu.crypto.longShortRatio, 2)} bias={fu.crypto.longShortRatio >= 2.5 ? 'bearish' : fu.crypto.longShortRatio <= 0.8 ? 'bullish' : 'neutral'} hint="crowded when extreme" />
                      <Tile label="Taker buy / sell 24h" value={fmtNum(fu.crypto.takerBuySell24h, 3)} bias={fu.crypto.takerBuySell24h > 1.05 ? 'bullish' : fu.crypto.takerBuySell24h < 0.95 ? 'bearish' : 'neutral'} hint={`1h ${fmtNum(fu.crypto.takerBuySell1h, 3)}`} />
                      <Tile label="Price 24h" value={`${fmtSigned(fu.crypto.priceChange24hPct, 2)}%`} bias={fu.crypto.priceChange24hPct > 0 ? 'bullish' : 'bearish'} hint={`volume ${fmtNum(fu.crypto.volume24hQuote / 1e9, 2)}B`} />
                    </div>
                  )}
                  <div>
                    <div className={LABEL}>Economic calendar ({fu.currencies.join(', ') || 'none'})</div>
                    {fu.calendar.length ? (
                      <table className="mt-1 w-full text-[11px] font-mono">
                        <thead className="text-[#5C6B80] text-left"><tr><th className="py-0.5 pr-2">When</th><th className="pr-2">Cur</th><th>Event</th><th className="text-right px-1">Actual</th><th className="text-right px-1">Fcst</th><th className="text-right">Prev</th></tr></thead>
                        <tbody>
                          {fu.calendar.filter((e) => e.importance !== 'low').slice(0, 10).map((e) => (
                            <tr key={`${e.time}-${e.name}`} className="border-t border-[#1E2736]/60">
                              <td className="py-1 pr-2 text-[#8B9BB0] whitespace-nowrap">{fmtIn((e.time * 1000 - fu.asOf) / 60000)}</td>
                              <td className="pr-2"><i className="inline-block w-1.5 h-1.5 rounded-full mr-1" style={{ background: importanceColor[e.importance] }} />{e.currency}</td>
                              <td className="text-[#B6C2D2]">{e.name}</td>
                              <td className="text-right px-1 text-[#E6EDF3]">{e.actual !== undefined ? fmtNum(e.actual, 1) : '—'}</td>
                              <td className="text-right px-1 text-[#8B9BB0]">{e.forecast !== undefined ? fmtNum(e.forecast, 1) : '—'}</td>
                              <td className="text-right text-[#8B9BB0]">{e.previous !== undefined ? fmtNum(e.previous, 1) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : <p className="mt-1 text-[11px] text-[#8B9BB0] font-mono">No calendar events. {broker === 'paper' ? 'Connect MetaTrader 5 (its terminal provides the calendar) or set FINNHUB_API_KEY on the server for paper mode.' : 'The broker does not provide MetaTrader\'s calendar data.'}</p>}
                  </div>
                  {(fu.warnings.length > 0 || fu.sources.length > 0) && (
                    <p className="text-[10px] text-[#5C6B80]">
                      Sources: {fu.sources.join(' · ')}. Updated {fmtTime(fu.asOf)} UTC.
                      {fu.warnings.length > 0 && <span className="text-[#FCD34D]"> Warnings: {fu.warnings.join('; ')}.</span>}
                    </p>
                  )}
                </>
              ) : <p className="text-xs text-[#8B9BB0]">Run an analysis to load sentiment, positioning and the economic calendar for {symbol}.</p>}
            </div>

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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2"><Brain className="w-4 h-4 text-[#22D3EE]" /> AI analyst</h3>
                <div className="flex gap-1.5">
                  <button type="button" className={BTN_GHOST} onClick={aiReview} disabled={busy !== null}><Eye className="w-3.5 h-3.5" /> {busy === 'review' ? 'Reviewing…' : 'Review chart'}</button>
                  <button type="button" className={BTN_GHOST} onClick={aiBrief} disabled={busy !== null}><FileDown className="w-3.5 h-3.5" /> {busy === 'brief' ? 'Writing…' : 'Market brief'}</button>
                </div>
              </div>
              {review && (
                <div className="space-y-2 text-[12px] border-t border-[#1E2736] pt-2">
                  <div className="text-[10px] uppercase tracking-wide text-[#5C6B80] font-semibold">Chart review</div>
                  <div className="flex items-center gap-2 flex-wrap"><SignalBadge action={review.action} confidence={review.confidence} /><span className="text-[#8B9BB0] font-mono">{review.model}</span>{review.timeframeAlignment && <span className={`text-[11px] font-mono ${review.timeframeAlignment === 'conflicting' ? 'text-[#FBBF24]' : review.timeframeAlignment === 'aligned' ? 'text-[#22C55E]' : 'text-[#8B9BB0]'}`}>timeframes {review.timeframeAlignment}</span>}</div>
                  {review.available ? (
                    <>
                      <p className="text-[#B6C2D2]">{review.rationale}</p>
                      {review.patternsSeen && review.patternsSeen.length > 0 && <p className="text-[#8B9BB0]">Patterns seen: {review.patternsSeen.join(', ')}</p>}
                      {(review.keySupport !== undefined || review.keyResistance !== undefined) && <p className="font-mono text-[#8B9BB0]">Key levels: support {fmtPrice(review.keySupport)} · resistance {fmtPrice(review.keyResistance)}</p>}
                      {review.risks.length > 0 && <ul className="text-[#FCD34D] space-y-0.5">{review.risks.map((r) => <li key={r}>⚠ {r}</li>)}</ul>}
                      {review.invalidation && <p className="text-[#8B9BB0]">Invalidation: {review.invalidation}</p>}
                    </>
                  ) : <p className="text-[#FCA5A5]">{review.error}</p>}
                </div>
              )}
              {brief && (
                <div className="space-y-2 text-[12px] border-t border-[#1E2736] pt-2">
                  <div className="text-[10px] uppercase tracking-wide text-[#5C6B80] font-semibold">Market brief</div>
                  {brief.available ? <BriefText text={brief.text} /> : <p className="text-[#FCA5A5]">{brief.error}</p>}
                </div>
              )}
              {!review && !brief && <p className="text-xs text-[#8B9BB0]">The vision model reads the rendered chart (trading and higher timeframe) with the indicator and fundamental snapshot; the brief is text-only and the per-position "AI check" gives a hold / close / tighten opinion. Needs GEMINI_API_KEY on the server.</p>}
            </div>

            <div className={`${PANEL} space-y-3`}>
              <h3 className="text-sm font-semibold text-white">Manual ticket</h3>
              <p className="text-[11px] text-[#8B9BB0]">Leave lots empty to size by risk. Without a stop, Cyberdeck places one using the configured stop type — every order has a stop.</p>
              <div className="grid grid-cols-2 gap-2">
                <label><div className={LABEL}>Lots (optional)</div><input className={INPUT} value={lots} onChange={(e) => setLots(e.target.value)} placeholder="auto" /></label>
                <label><div className={LABEL}>Risk % (if no lots)</div><input type="number" step="0.1" className={INPUT} value={riskPct} onChange={(e) => setRiskPct(e.target.value)} /></label>
                <label><div className={LABEL}>Stop (optional)</div><input className={INPUT} value={manualStop} onChange={(e) => setManualStop(e.target.value)} placeholder="auto" /></label>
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
              <label className="w-36"><div className={LABEL}>Stop type</div><select className={INPUT} value={btStopType} onChange={(e) => setBtStopType(e.target.value as AgentConfig['stopType'])}><option value="blend">Blend (ATR + swing)</option><option value="atr">ATR only</option><option value="swing">Swing point</option><option value="percent">Fixed percent</option></select></label>
              <label className="w-28"><div className={LABEL}>Stop %</div><input type="number" step="0.1" className={INPUT} value={btStopPct} onChange={(e) => setBtStopPct(e.target.value)} disabled={btStopType !== 'percent'} /></label>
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
            ) : backtest ? <p className="text-[#FCA5A5] text-xs">{backtest.error}</p> : <p className="text-xs text-[#8B9BB0]">Rule-based simulation with next-bar entries, intrabar stop/target checks (stops first) and proportional costs. The backtest uses the strategy rules and the selected stop type; the live agent adds the trade-management rules above. Past performance does not predict future results.</p>}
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
              <li>Switch the broker to <b>Metatrader 5</b> below once the terminal shows as connected. The terminal also supplies the economic calendar used for the news filter.</li>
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
