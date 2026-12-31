// Vision-model review of a trade idea: the rendered chart plus the numeric snapshot go to Gemini,
// which answers with strict JSON. The model can only agree, disagree or abstain — the engine's
// risk rules decide the rest.
import { AI_MODEL, describeAiError, getGeminiClient } from '../aiClient.js';
import type { Action, Analysis, Signal, StrategyId } from './types.js';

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
}

export interface AiReviewInput {
  symbol: string;
  timeframe: string;
  strategy: StrategyId;
  analysis: Analysis;
  signal: Signal;
  chartPng: Buffer;
  language?: string;
}

const SYSTEM = `You are a disciplined, risk-averse technical analyst reviewing a chart for an algorithmic trading tool.
You will receive a candlestick chart image (with EMA20, EMA50, volume, support/resistance lines and the proposed trade's stop and target)
and a numeric indicator snapshot with the rule-based signal that triggered the review.
Evaluate trend structure, momentum, volatility, key price levels and candlestick behaviour.
Never promise or imply a guaranteed outcome. Prefer "hold" when the evidence is mixed or the risk/reward is poor.
Respond with STRICT JSON only, no markdown, matching exactly:
{"action":"buy"|"sell"|"hold","confidence":0.0-1.0,"rationale":"max 60 words","risks":["max 3 short strings"],"invalidation":"what would prove the idea wrong"}`;

const clamp01 = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

function parseReview(text: string): Omit<AiReview, 'available' | 'model'> | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    const action: Action = raw.action === 'buy' || raw.action === 'sell' ? raw.action : 'hold';
    return {
      action,
      confidence: clamp01(raw.confidence),
      agreement: 'neutral',
      rationale: typeof raw.rationale === 'string' ? raw.rationale.slice(0, 600) : '',
      risks: Array.isArray(raw.risks) ? raw.risks.map((r) => String(r).slice(0, 200)).slice(0, 3) : [],
      invalidation: typeof raw.invalidation === 'string' ? raw.invalidation.slice(0, 300) : '',
    };
  } catch {
    return null;
  }
}

export async function aiChartReview(input: AiReviewInput): Promise<AiReview> {
  const ai = getGeminiClient();
  if (!ai) return { available: false, action: 'hold', confidence: 0, agreement: 'neutral', rationale: '', risks: [], invalidation: '', model: AI_MODEL, error: 'AI not configured (set GEMINI_API_KEY)' };
  const ind = input.analysis.indicators;
  const snapshot = [
    `Symbol: ${input.symbol} | Timeframe: ${input.timeframe} | Strategy: ${input.strategy}`,
    `Close ${ind.close} | EMA20 ${ind.ema20} | EMA50 ${ind.ema50} | EMA200 ${ind.ema200}`,
    `RSI14 ${ind.rsi14?.toFixed(2)} | MACD hist ${ind.macdHist?.toExponential(3)} | ADX ${ind.adx?.toFixed(2)} (+DI ${ind.adxPlus?.toFixed(1)} / -DI ${ind.adxMinus?.toFixed(1)})`,
    `ATR14 ${ind.atr14?.toExponential(3)} | Bollinger upper ${ind.bbUpper} mid ${ind.bbMid} lower ${ind.bbLower} | Stoch %K ${ind.stochK?.toFixed(1)} | VWAP ${ind.vwap?.toFixed(5)}`,
    `Supports: ${input.analysis.supports.join(', ') || 'none'} | Resistances: ${input.analysis.resistances.join(', ') || 'none'}`,
    `Patterns: ${input.analysis.patterns.map((p) => `${p.name} (${p.bias})`).join(', ') || 'none'}`,
    `Rule-based signal: ${input.signal.action.toUpperCase()} confidence ${input.signal.confidence.toFixed(2)} — ${input.signal.reasons.join('; ')}`,
    `Proposed stop ${input.signal.stop ?? 'n/a'} | target ${input.signal.targets?.[0] ?? 'n/a'}`,
  ].join('\n');
  const image = input.chartPng.toString('base64');
  const language = (input.language || '').replace(/[^a-zA-Z \-()]/g, '').trim().slice(0, 40);
  const system = language && language.toLowerCase() !== 'english' ? `${SYSTEM} Write rationale, risks and invalidation in ${language}; keep the JSON keys and the action value in English.` : SYSTEM;
  type ContentPart = { type: string; text?: string; data?: string; mime_type?: string; mimeType?: string };
  const shapes: ContentPart[][] = [
    [
      { type: 'text', text: `${snapshot}\n\nReview the proposed trade using the chart image.` },
      { type: 'image', data: image, mime_type: 'image/png' },
    ],
    [
      { type: 'text', text: `${snapshot}\n\nReview the proposed trade using the chart image.` },
      { type: 'image', data: image, mimeType: 'image/png' },
    ],
  ];
  let lastError = '';
  // The Interactions API is typed loosely in the SDK; call it through a minimal local signature.
  const create = ai.interactions.create as unknown as (params: Record<string, unknown>) => Promise<{ output_text?: string }>;
  for (const content of shapes) {
    try {
      const interaction = await create({
        model: AI_MODEL,
        input: content,
        system_instruction: system,
        generation_config: { thinking_level: 'low', temperature: 0.2 },
        store: false,
      });
      const parsed = parseReview(interaction.output_text ?? '');
      if (!parsed) {
        lastError = 'The model did not return valid JSON';
        continue;
      }
      const agreement = parsed.action === 'hold' || input.signal.action === 'hold' ? 'neutral' : parsed.action === input.signal.action ? 'agree' : 'disagree';
      return { ...parsed, agreement, available: true, model: AI_MODEL };
    } catch (err) {
      lastError = describeAiError(err).message;
      const status = describeAiError(err).status;
      // Only a malformed request justifies retrying with the alternate content shape.
      if (status !== 400 && status !== 422) break;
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
  if (mode === 'required') {
    return agrees && review.confidence >= 0.5 ? { proceed: true, note: `AI agreed (${review.confidence.toFixed(2)})` } : { proceed: false, note: `AI did not confirm the trade (${review.action}, ${review.confidence.toFixed(2)})` };
  }
  if (!agrees && review.confidence >= 0.6) return { proceed: false, note: `AI vetoed the trade (${review.action}, ${review.confidence.toFixed(2)}): ${review.rationale}` };
  return { proceed: true, note: agrees ? `AI agreed (${review.confidence.toFixed(2)})` : `AI neutral (${review.action}, ${review.confidence.toFixed(2)})` };
}
