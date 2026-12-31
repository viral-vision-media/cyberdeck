// AI review for Trade Deck: the rendered charts (trading timeframe + higher timeframe) and the numeric
// snapshot — including fundamentals — go to Gemini, which answers with strict JSON. The model can only
// agree, disagree or abstain; the engine's risk rules decide everything else. Also provides a text-only
// market brief and an open-position review.
import { AI_MODEL, describeAiError, getGeminiClient } from '../aiClient.js';
import type { Fundamentals } from './fundamentals.js';
import type { Action, Analysis, Position, Signal, StrategyId } from './types.js';

export interface AiReview {
  available: boolean;
  action: Action;
  confidence: number;
  agreement: 'agree' | 'disagree' | 'neutral';
  rationale: string;
  risks: string[];
  invalidation: string;
  model: string;
  error?: string;
  patternsSeen?: string[];
  keySupport?: number;
  keyResistance?: number;
  timeframeAlignment?: 'aligned' | 'conflicting' | 'neutral';
}

export interface AiReviewInput {
  symbol: string;
  timeframe: string;
  strategy: StrategyId;
  analysis: Analysis;
  signal: Signal;
  chartPng: Buffer;
  chartPngHtf?: Buffer;
  htfTimeframe?: string | null;
  fundamentals?: Fundamentals | null;
  language?: string;
}

export interface AiBrief {
  available: boolean;
  text: string;
  model: string;
  error?: string;
}

export interface AiPositionVerdict {
  available: boolean;
  verdict: 'hold' | 'close' | 'tighten';
  confidence: number;
  rationale: string;
  model: string;
  error?: string;
}

const SYSTEM = `You are a disciplined, risk-averse technical and fundamental analyst reviewing a trade idea for an algorithmic trading tool.
You receive one or two candlestick chart images (the trading timeframe and a higher timeframe; each shows EMA20, EMA50, volume, support/resistance lines and the proposed stop and target)
plus a numeric snapshot: indicators, divergences, market structure, the higher-timeframe trend, and fundamental context (economic calendar, sentiment and positioning).
Evaluate trend structure across timeframes, momentum, volatility regime, key price levels, candlestick behaviour and event risk.
Never promise or imply a guaranteed outcome. Prefer "hold" when the evidence is mixed, timeframes conflict, a high-impact event is imminent or the risk/reward is poor.
Respond with STRICT JSON only, no markdown, matching exactly:
{"action":"buy"|"sell"|"hold","confidence":0.0-1.0,"rationale":"max 70 words","risks":["max 3 short strings"],"invalidation":"what would prove the idea wrong","patterns_seen":["chart patterns you can actually see, max 3"],"key_support":number|null,"key_resistance":number|null,"timeframe_alignment":"aligned"|"conflicting"|"neutral"}`;

const BRIEF_SYSTEM = `You are a concise, cautious market analyst writing a briefing for a trader. Combine the technical snapshot and the fundamental context you are given.
Never promise outcomes; describe scenarios, risks and what would invalidate each view. Use short paragraphs with the headings Trend, Momentum, Levels, Fundamentals, Event risk, What to watch.
Maximum 220 words. Output plain text only.`;

const POSITION_SYSTEM = `You are a risk manager reviewing an open position for an algorithmic trading tool. Given the position, the current technical snapshot and the fundamental context, decide whether the position should be held, closed, or kept with a tighter stop.
Never promise outcomes. Respond with STRICT JSON only: {"verdict":"hold"|"close"|"tighten","confidence":0.0-1.0,"rationale":"max 50 words"}`;

const clamp01 = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

function parseJson(text: string): Record<string, unknown> | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(cleaned.slice(start, end + 1));
    return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function parseReview(text: string): Omit<AiReview, 'available' | 'model'> | null {
  const raw = parseJson(text);
  if (!raw) return null;
  const action: Action = raw.action === 'buy' || raw.action === 'sell' ? raw.action : 'hold';
  const alignment = raw.timeframe_alignment === 'aligned' || raw.timeframe_alignment === 'conflicting' ? raw.timeframe_alignment : 'neutral';
  return {
    action,
    confidence: clamp01(raw.confidence),
    agreement: 'neutral',
    rationale: typeof raw.rationale === 'string' ? raw.rationale.slice(0, 700) : '',
    risks: Array.isArray(raw.risks) ? raw.risks.map((r) => String(r).slice(0, 200)).slice(0, 3) : [],
    invalidation: typeof raw.invalidation === 'string' ? raw.invalidation.slice(0, 300) : '',
    patternsSeen: Array.isArray(raw.patterns_seen) ? raw.patterns_seen.map((r) => String(r).slice(0, 80)).slice(0, 3) : [],
    keySupport: typeof raw.key_support === 'number' && Number.isFinite(raw.key_support) ? raw.key_support : undefined,
    keyResistance: typeof raw.key_resistance === 'number' && Number.isFinite(raw.key_resistance) ? raw.key_resistance : undefined,
    timeframeAlignment: alignment,
  };
}

const f = (v: number | undefined | null, digits = 4) => (typeof v === 'number' && Number.isFinite(v) ? v.toPrecision(digits) : 'n/a');

export function describeFundamentals(fu: Fundamentals | null | undefined): string {
  if (!fu) return 'Fundamentals: no data available.';
  const lines = [`Fundamentals (${fu.assetClass}, currencies ${fu.currencies.join('/') || 'n/a'}): sentiment score ${fu.score >= 0 ? '+' : ''}${fu.score.toFixed(2)}`, ...fu.summary];
  if (fu.crypto) {
    const c = fu.crypto;
    lines.push(`Crypto detail: funding ${f(c.annualizedFundingPct, 3)}% annualised, open interest ${f(c.openInterestChange24hPct, 3)}% / 24h, long/short ${f(c.longShortRatio, 3)}, taker buy/sell ${f(c.takerBuySell24h, 3)} (24h avg), Fear & Greed ${c.fearGreed} (7d avg ${f(c.fearGreedAvg7, 3)}).`);
  }
  if (fu.nextHighImpact) lines.push(`Next high-impact event: ${fu.nextHighImpact.currency} ${fu.nextHighImpact.name} in ${fu.minutesToHighImpact} minutes${fu.newsRisk ? ' (inside the news blackout window)' : ''}.`);
  if (fu.warnings.length) lines.push(`Data warnings: ${fu.warnings.join('; ')}`);
  return lines.join('\n');
}

export function describeAnalysis(input: Pick<AiReviewInput, 'symbol' | 'timeframe' | 'strategy' | 'analysis' | 'signal'>): string {
  const { analysis, signal } = input;
  const ind = analysis.indicators;
  return [
    `Symbol: ${input.symbol} | Timeframe: ${input.timeframe} | Strategy: ${input.strategy}`,
    `Close ${f(ind.close)} | EMA20 ${f(ind.ema20)} | EMA50 ${f(ind.ema50)} | EMA200 ${f(ind.ema200)}`,
    `RSI14 ${f(ind.rsi14, 3)} | MACD hist ${ind.macdHist?.toExponential(3)} | ADX ${f(ind.adx, 3)} (+DI ${f(ind.adxPlus, 3)} / -DI ${f(ind.adxMinus, 3)}) | Stoch RSI ${f(ind.stochRsi, 3)} | Williams %R ${f(ind.williamsR, 3)} | CCI ${f(ind.cci, 3)} | MFI ${f(ind.mfi, 3)}`,
    `ATR14 ${f(ind.atr14, 4)} (${f(ind.atrPct, 3)}% of price, percentile ${f(ind.atrPercentile, 3)}) | Bollinger ${f(ind.bbLower)} / ${f(ind.bbMid)} / ${f(ind.bbUpper)}${ind.squeeze ? ' | volatility squeeze' : ''} | Donchian ${f(ind.donchianLower)} – ${f(ind.donchianUpper)}`,
    `Supertrend ${ind.supertrendDir === 1 ? 'bullish' : 'bearish'} (${f(ind.supertrend)}) | Parabolic SAR ${ind.psarDir === 1 ? 'below' : 'above'} price | Ichimoku Tenkan ${f(ind.ichimokuTenkan)} Kijun ${f(ind.ichimokuKijun)} cloud ${ind.ichimokuCloud} chikou ${ind.ichimokuChikouAbove ? 'above' : 'below'}`,
    `Structure: ${analysis.structure.state} (${analysis.structure.note}) | OBV ${ind.obvTrend} | VWAP ${f(ind.vwap)}`,
    `Supports: ${analysis.supports.map((s) => f(s)).join(', ') || 'none'} | Resistances: ${analysis.resistances.map((r) => f(r)).join(', ') || 'none'}`,
    `Patterns: ${analysis.patterns.map((p) => `${p.name} (${p.bias})`).join(', ') || 'none'}`,
    `Divergences: ${analysis.divergences.map((d) => d.detail).join('; ') || 'none'}`,
    analysis.mtf ? `Higher timeframe (${analysis.mtf.timeframe}): trend ${analysis.mtf.trend}, EMA20 ${f(analysis.mtf.ema20)} vs EMA50 ${f(analysis.mtf.ema50)}, RSI ${f(analysis.mtf.rsi, 3)}` : 'Higher timeframe: unavailable',
    `Rule-based signal: ${signal.action.toUpperCase()} confidence ${signal.confidence.toFixed(2)} — ${signal.reasons.join('; ')}`,
    `Proposed stop ${signal.stop ?? 'n/a'} | target ${signal.targets?.[0] ?? 'n/a'}`,
  ].join('\n');
}

type CreateFn = (params: Record<string, unknown>) => Promise<{ output_text?: string }>;
const creator = (ai: NonNullable<ReturnType<typeof getGeminiClient>>): CreateFn => ai.interactions.create as unknown as CreateFn;

export async function aiChartReview(input: AiReviewInput): Promise<AiReview> {
  const ai = getGeminiClient();
  if (!ai) return { available: false, action: 'hold', confidence: 0, agreement: 'neutral', rationale: '', risks: [], invalidation: '', model: AI_MODEL, error: 'AI not configured (set GEMINI_API_KEY)' };
  const promptText = `${describeAnalysis(input)}\n${describeFundamentals(input.fundamentals)}\n\nReview the proposed trade using the chart image${input.chartPngHtf ? 's (first: trading timeframe, second: higher timeframe)' : ''}.`;
  const language = (input.language || '').replace(/[^a-zA-Z \-()]/g, '').trim().slice(0, 40);
  const system = language && language.toLowerCase() !== 'english' ? `${SYSTEM} Write rationale, risks and invalidation in ${language}; keep the JSON keys and the action value in English.` : SYSTEM;
  const image = input.chartPng.toString('base64');
  const imageHtf = input.chartPngHtf?.toString('base64');
  type ContentPart = { type: string; text?: string; data?: string; mime_type?: string; mimeType?: string };
  const shapes: ContentPart[][] = [
    [{ type: 'text', text: promptText }, { type: 'image', data: image, mime_type: 'image/png' }, ...(imageHtf ? [{ type: 'image', data: imageHtf, mime_type: 'image/png' }] : [])],
    [{ type: 'text', text: promptText }, { type: 'image', data: image, mimeType: 'image/png' }, ...(imageHtf ? [{ type: 'image', data: imageHtf, mimeType: 'image/png' }] : [])],
  ];
  let lastError = '';
  const create = creator(ai);
  for (const content of shapes) {
    try {
      const interaction = await create({ model: AI_MODEL, input: content, system_instruction: system, generation_config: { thinking_level: 'low', temperature: 0.2 }, store: false });
      const parsed = parseReview(interaction.output_text ?? '');
      if (!parsed) {
        lastError = 'The model did not return valid JSON';
        continue;
      }
      const agreement = parsed.action === 'hold' || input.signal.action === 'hold' ? 'neutral' : parsed.action === input.signal.action ? 'agree' : 'disagree';
      return { ...parsed, agreement, available: true, model: AI_MODEL };
    } catch (err) {
      const info = describeAiError(err);
      lastError = info.message;
      // Only a malformed request justifies retrying with the alternate content shape.
      if (info.status !== 400 && info.status !== 422) break;
    }
  }
  return { available: false, action: 'hold', confidence: 0, agreement: 'neutral', rationale: '', risks: [], invalidation: '', model: AI_MODEL, error: lastError || 'AI request failed' };
}

/** Decide whether the AI review allows the rule-based trade under the configured mode. */
export function combineReview(signal: Signal, review: AiReview, mode: 'off' | 'advisor' | 'required'): { proceed: boolean; note: string } {
  if (mode === 'off') return { proceed: true, note: 'AI review disabled' };
  if (!review.available) {
    return mode === 'required' ? { proceed: false, note: `AI review unavailable: ${review.error ?? 'unknown error'}` } : { proceed: true, note: `AI review unavailable (${review.error ?? 'unknown error'}); rule-based signal used alone` };
  }
  if (signal.action === 'hold') return { proceed: false, note: 'No rule-based signal' };
  const agrees = review.action === signal.action;
  const alignment = review.timeframeAlignment ?? 'neutral';
  if (mode === 'required') {
    return agrees && review.confidence >= 0.5 && alignment !== 'conflicting' ? { proceed: true, note: `AI agreed (${review.confidence.toFixed(2)}, timeframes ${alignment})` } : { proceed: false, note: `AI did not confirm the trade (${review.action}, ${review.confidence.toFixed(2)}, timeframes ${alignment})` };
  }
  if (!agrees && review.confidence >= 0.6) return { proceed: false, note: `AI vetoed the trade (${review.action}, ${review.confidence.toFixed(2)}): ${review.rationale}` };
  if (agrees && alignment === 'conflicting' && review.confidence < 0.7) return { proceed: false, note: `AI flagged conflicting timeframes (${alignment}, ${review.confidence.toFixed(2)})` };
  return { proceed: true, note: agrees ? `AI agreed (${review.confidence.toFixed(2)}, timeframes ${alignment})` : `AI neutral (${review.action}, ${review.confidence.toFixed(2)})` };
}

/** Text-only briefing combining technicals and fundamentals (no vision, cheap). */
export async function aiMarketBrief(input: { symbol: string; timeframe: string; analysis: Analysis; fundamentals: Fundamentals | null; openPositions: Position[]; language?: string }): Promise<AiBrief> {
  const ai = getGeminiClient();
  if (!ai) return { available: false, text: '', model: AI_MODEL, error: 'AI not configured (set GEMINI_API_KEY)' };
  const positions = input.openPositions.length ? `Open positions: ${input.openPositions.map((p) => `${p.side} ${p.volume} ${p.symbol} from ${f(p.openPrice)} (stop ${f(p.sl)}, P&L ${f(p.profit, 3)})`).join('; ')}` : 'Open positions: none';
  const language = (input.language || '').replace(/[^a-zA-Z \-()]/g, '').trim().slice(0, 40);
  const system = language && language.toLowerCase() !== 'english' ? `${BRIEF_SYSTEM} Write in ${language}.` : BRIEF_SYSTEM;
  try {
    const interaction = await creator(ai)({ model: AI_MODEL, input: `${describeAnalysis({ symbol: input.symbol, timeframe: input.timeframe, strategy: 'confluence', analysis: input.analysis, signal: input.analysis.signals.confluence })}\n${describeFundamentals(input.fundamentals)}\n${positions}`, system_instruction: system, generation_config: { thinking_level: 'low', temperature: 0.3 }, store: false });
    const text = (interaction.output_text ?? '').trim();
    if (!text) return { available: false, text: '', model: AI_MODEL, error: 'The model returned an empty brief' };
    return { available: true, text: text.slice(0, 2500), model: AI_MODEL };
  } catch (err) {
    return { available: false, text: '', model: AI_MODEL, error: describeAiError(err).message };
  }
}

/** Second opinion on an open position: hold, close or tighten. */
export async function aiPositionReview(input: { symbol: string; timeframe: string; position: Position; analysis: Analysis; fundamentals: Fundamentals | null }): Promise<AiPositionVerdict> {
  const ai = getGeminiClient();
  if (!ai) return { available: false, verdict: 'hold', confidence: 0, rationale: '', model: AI_MODEL, error: 'AI not configured (set GEMINI_API_KEY)' };
  try {
    const interaction = await creator(ai)({
      model: AI_MODEL,
      input: `Position: ${input.position.side} ${input.position.volume} ${input.position.symbol} opened at ${f(input.position.openPrice)}, current ${f(input.position.currentPrice)}, stop ${f(input.position.sl)}, target ${input.position.tp ? f(input.position.tp) : 'none'}, P&L ${f(input.position.profit, 3)}.\n${describeAnalysis({ symbol: input.symbol, timeframe: input.timeframe, strategy: 'confluence', analysis: input.analysis, signal: input.analysis.signals.confluence })}\n${describeFundamentals(input.fundamentals)}`,
      system_instruction: POSITION_SYSTEM,
      generation_config: { thinking_level: 'low', temperature: 0.2 },
      store: false,
    });
    const raw = parseJson(interaction.output_text ?? '');
    if (!raw) return { available: false, verdict: 'hold', confidence: 0, rationale: '', model: AI_MODEL, error: 'The model did not return valid JSON' };
    return { available: true, verdict: raw.verdict === 'close' || raw.verdict === 'tighten' ? raw.verdict : 'hold', confidence: clamp01(raw.confidence), rationale: typeof raw.rationale === 'string' ? raw.rationale.slice(0, 400) : '', model: AI_MODEL };
  } catch (err) {
    return { available: false, verdict: 'hold', confidence: 0, rationale: '', model: AI_MODEL, error: describeAiError(err).message };
  }
}
