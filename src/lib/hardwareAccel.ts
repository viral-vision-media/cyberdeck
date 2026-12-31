export interface GpuHardwareInfo {
  supported: boolean;
  renderer: string;
  vendor: string;
  maxTextureSize: number;
  cores: number;
  memoryGb: number | null;
}

export interface MultiCoreBenchResult {
  workersUsed: number;
  elapsedMs: number;
  itemsProcessed: number;
  throughputPerSec: number;
}

let cachedGpu: GpuHardwareInfo | null = null;

export function probeGpuAdapter(): GpuHardwareInfo {
  if (cachedGpu) return cachedGpu;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = Math.max(1, navigator.hardwareConcurrency || 4);
  const memoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;

  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2', { powerPreference: 'high-performance' }) as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl', { powerPreference: 'high-performance' }) as WebGLRenderingContext | null);
    if (!gl) {
      cachedGpu = { supported: false, renderer: 'Software / No WebGL', vendor: 'N/A', maxTextureSize: 0, cores, memoryGb };
      return cachedGpu;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'WebGL2 GPU') : String(gl.getParameter(gl.RENDERER) || 'WebGL2 GPU');
    const vendor = dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || 'GPU') : String(gl.getParameter(gl.VENDOR) || 'GPU');
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0);
    cachedGpu = { supported: true, renderer, vendor, maxTextureSize, cores, memoryGb };
    return cachedGpu;
  } catch {
    cachedGpu = { supported: false, renderer: 'Unavailable', vendor: 'N/A', maxTextureSize: 0, cores, memoryGb };
    return cachedGpu;
  }
}

// Inline Web Worker kernel so all logical CPU cores execute heavy text/hash/search chunks off the UI thread
const WORKER_SCRIPT = `
self.onmessage = async (e) => {
  const { id, op, items, query } = e.data;
  try {
    if (op === 'search') {
      const q = String(query || '').toLowerCase();
      const hits = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if ((it.haystack || '').toLowerCase().includes(q)) hits.push(it.id);
      }
      self.postMessage({ id, ok: true, result: hits });
    } else if (op === 'bench') {
      const count = Number(items || 250000);
      let acc = 0;
      for (let i = 1; i <= count; i++) {
        acc = (acc + ((i * 2654435761) >>> 0)) % 1000000007;
      }
      self.postMessage({ id, ok: true, result: acc });
    } else if (op === 'hashBatch') {
      const enc = new TextEncoder();
      const out = [];
      for (let i = 0; i < items.length; i++) {
        const buf = await crypto.subtle.digest('SHA-256', enc.encode(String(items[i])));
        const arr = Array.from(new Uint8Array(buf));
        out.push(arr.map((b) => b.toString(16).padStart(2, '0')).join(''));
      }
      self.postMessage({ id, ok: true, result: out });
    } else {
      self.postMessage({ id, ok: false, error: 'Unsupported op' });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : 'Worker error' });
  }
};
`;

class MultiCoreWorkerPool {
  private workers: Worker[] = [];
  private workerUrl: string | null = null;
  private rr = 0;
  private seq = 0;
  private idleTimer: number | null = null;
  private pending = new Map<number, { resolve: (val: unknown) => void; reject: (err: Error) => void }>();

  public readonly size: number;

  constructor() {
    const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 2;
    this.size = Math.max(1, Math.min(8, hw));
  }

  private scheduleIdleRelease(): void {
    if (typeof window === 'undefined') return;
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
    }
    this.idleTimer = window.setTimeout(() => {
      if (this.pending.size === 0) {
        this.releaseWorkers();
      }
    }, 30_000);
  }

  public releaseWorkers(): void {
    if (this.idleTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    for (const w of this.workers) {
      w.terminate();
    }
    this.workers = [];
    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }
  }

  private ensureInit(): void {
    if (this.workers.length > 0 || typeof Worker === 'undefined') return;
    const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
    this.workerUrl = URL.createObjectURL(blob);
    for (let i = 0; i < this.size; i++) {
      const w = new Worker(this.workerUrl);
      w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if (this.pending.size === 0) this.scheduleIdleRelease();
        if (e.data.ok) p.resolve(e.data.result);
        else p.reject(new Error(e.data.error || 'Worker failure'));
      };
      w.onerror = (err) => {
        console.error('[worker-pool] worker error:', err.message);
      };
      this.workers.push(w);
    }
  }

  public dispatch<T>(op: 'search' | 'bench' | 'hashBatch', items: unknown, query?: string): Promise<T> {
    this.ensureInit();
    if (this.workers.length === 0) {
      return Promise.reject(new Error('Web Workers unavailable'));
    }
    if (this.idleTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    const id = ++this.seq;
    const worker = this.workers[this.rr % this.workers.length];
    this.rr = (this.rr + 1) % this.workers.length;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ id, op, items, query });
    });
  }

  public async runBenchmark(): Promise<MultiCoreBenchResult> {
    this.ensureInit();
    const workersUsed = Math.max(1, this.workers.length);
    const perWorker = 1_500_000;
    const started = performance.now();
    await Promise.all(Array.from({ length: workersUsed }, () => this.dispatch<number>('bench', perWorker)));
    const elapsedMs = Math.max(1, Math.round(performance.now() - started));
    const itemsProcessed = workersUsed * perWorker;
    return {
      workersUsed,
      elapsedMs,
      itemsProcessed,
      throughputPerSec: Math.round((itemsProcessed / elapsedMs) * 1000),
    };
  }
}

let sharedPool: MultiCoreWorkerPool | null = null;

export function getWorkerPool(): MultiCoreWorkerPool {
  if (!sharedPool) sharedPool = new MultiCoreWorkerPool();
  return sharedPool;
}

export interface ParallelHashBatchResult {
  items: Array<{ input: string; sha256: string }>;
  workersUsed: number;
  elapsedMs: number;
}

export async function parallelSha256Batch(rawLines: string[]): Promise<ParallelHashBatchResult> {
  const cleanLines = rawLines.map((l) => l.trim()).filter(Boolean);
  if (cleanLines.length === 0) {
    return { items: [], workersUsed: 0, elapsedMs: 0 };
  }

  const pool = getWorkerPool();
  const started = performance.now();

  if (typeof Worker !== 'undefined') {
    const workerCount = Math.min(pool.size, cleanLines.length);
    const chunkSize = Math.ceil(cleanLines.length / workerCount);
    const chunks: string[][] = [];
    for (let i = 0; i < cleanLines.length; i += chunkSize) {
      chunks.push(cleanLines.slice(i, i + chunkSize));
    }

    try {
      const digestChunks = await Promise.all(chunks.map((chunk) => pool.dispatch<string[]>('hashBatch', chunk)));
      const flatDigests = digestChunks.flat();
      return {
        items: cleanLines.map((input, idx) => ({ input, sha256: flatDigests[idx] || '' })),
        workersUsed: chunks.length,
        elapsedMs: Math.max(1, Math.round(performance.now() - started)),
      };
    } catch {
      // Fall through cleanly to single-thread Web Crypto fallback
    }
  }

  const enc = new TextEncoder();
  const items = await Promise.all(
    cleanLines.map(async (input) => {
      const buf = await crypto.subtle.digest('SHA-256', enc.encode(input));
      const sha256 = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return { input, sha256 };
    })
  );

  return {
    items,
    workersUsed: 1,
    elapsedMs: Math.max(1, Math.round(performance.now() - started)),
  };
}

