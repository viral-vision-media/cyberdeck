// Shared Gemini configuration for every AI endpoint and the mission engine.
//
// - Model is configurable (GEMINI_MODEL) with a fallback chain (GEMINI_FALLBACK_MODELS)
// - Every call has a hard timeout (GEMINI_TIMEOUT_MS, default 60s) — the SDK has none by default
// - Transient failures (429 / 503 / network) are retried once with backoff, then the next
//   fallback model is tried; "model not found" jumps straight to the fallback chain.
// - The retry logic is installed by wrapping `interactions.create` on the shared client,
//   so all existing call sites (and MissionEngine) benefit without changes.
import { GoogleGenAI } from '@google/genai';

export const AI_MODEL = (process.env.GEMINI_MODEL || 'gemini-helium').trim() || 'gemini-helium';
export const AI_FALLBACK_MODELS: string[] = (process.env.GEMINI_FALLBACK_MODELS || 'gemini-flash-latest,gemini-2.5-flash')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s && s !== AI_MODEL);
export const AI_TIMEOUT_MS = Math.max(5_000, Number(process.env.GEMINI_TIMEOUT_MS) || 60_000);
export const AI_THINKING_LEVEL = (['minimal', 'low', 'medium', 'high'] as const).includes(
  (process.env.GEMINI_THINKING_LEVEL || 'low') as 'low'
)
  ? (process.env.GEMINI_THINKING_LEVEL as 'minimal' | 'low' | 'medium' | 'high')
  : 'low';

const RETRYABLE = /\b429\b|resource_exhausted|overloaded|\b503\b|unavailable|timeout|timed out|ECONNRESET|ECONNREFUSED|ETIMEDOUT|fetch failed|network/i;
const MODEL_NOT_FOUND = /\b404\b|not found|does not exist|NOT_FOUND|is not supported|not supported/i;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function describeAiError(err: unknown): { status: number; code: string; message: string } {
  const e = err as { status?: number; code?: string; message?: string; error?: { code?: string; message?: string } } | null;
  const message = (e?.message || e?.error?.message || (typeof err === 'string' ? err : 'AI request failed.')).toString();
  const status = Number(e?.status) || 0;
  const code = String(e?.code || e?.error?.code || '');
  return { status, code, message };
}

let sharedClient: GoogleGenAI | null = null;
let sharedClientKey = '';

type CreateParams = Record<string, unknown>;
type CreateResult = Promise<unknown>;
type CreateFn = (params: CreateParams, options?: unknown) => CreateResult;

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (sharedClient && sharedClientKey === apiKey) return sharedClient;
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'cyberdeck-server' }, timeout: AI_TIMEOUT_MS },
  });
  const originalCreate = client.interactions.create.bind(client.interactions) as unknown as CreateFn;
  const models = [AI_MODEL, ...AI_FALLBACK_MODELS];
  const wrapped: CreateFn = (params, options) => {
    const streaming = Boolean(params?.stream);
    if (streaming) return originalCreate(params, options);
    return (async () => {
      let lastError: unknown = null;
      for (const model of models) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            return await originalCreate({ ...(params as object), model } as CreateParams, options);
          } catch (err) {
            lastError = err;
            const info = describeAiError(err);
            if (info.status === 400 || info.status === 401 || info.status === 403) throw err;
            if (MODEL_NOT_FOUND.test(info.message) || info.status === 404) break;
            if (attempt === 0 && RETRYABLE.test(info.message)) {
              await sleep(400 + Math.floor(Math.random() * 400));
              continue;
            }
            break;
          }
        }
      }
      throw lastError instanceof Error ? lastError : new Error('AI request failed.');
    })();
  };
  (client.interactions as unknown as { create: CreateFn }).create = wrapped;
  sharedClient = client;
  sharedClientKey = apiKey;
  return client;
}

export function aiConfigured(): boolean {
  return Boolean(getGeminiClient());
}

/** Public, key-free configuration summary for the UI. */
export function aiConfig(): { configured: boolean; model: string; fallbacks: string[]; timeoutMs: number; thinkingLevel: string } {
  return { configured: aiConfigured(), model: AI_MODEL, fallbacks: AI_FALLBACK_MODELS, timeoutMs: AI_TIMEOUT_MS, thinkingLevel: AI_THINKING_LEVEL };
}

let modelListCache: { at: number; ok: boolean; models: string[]; error?: string } | null = null;

/** Validate the key and list available model names (cached 10 minutes). */
export async function aiModelList(): Promise<{ ok: boolean; models: string[]; error?: string }> {
  if (modelListCache && Date.now() - modelListCache.at < 10 * 60_000) return modelListCache;
  const ai = getGeminiClient();
  if (!ai) {
    modelListCache = { at: Date.now(), ok: false, models: [], error: 'not configured' };
    return modelListCache;
  }
  try {
    const pager = await ai.models.list();
    const names: string[] = [];
    for await (const m of pager as AsyncIterable<{ name?: string }>) {
      if (typeof m?.name === 'string') names.push(m.name.replace(/^models\//, ''));
      if (names.length >= 200) break;
    }
    modelListCache = { at: Date.now(), ok: true, models: names };
  } catch (err) {
    modelListCache = { at: Date.now(), ok: false, models: [], error: describeAiError(err).message };
  }
  return modelListCache;
}

/** Wrap any promise with a timeout (used for body reads and list calls). */
export async function withTimeout<T>(promise: Promise<T>, ms: number, label = 'operation'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
