// Dependency-free candlestick chart renderer producing a PNG for the vision-model review.
// A tiny 3x5 bitmap font labels the axes so the model can read prices and timestamps.
import zlib from 'zlib';
import type { Candle, IndicatorSnapshot, Side } from './types.js';

type Rgba = [number, number, number, number];

const FONT: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['..#', '.##', '..#', '..#', '.##'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  A: ['#.#', '###', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '###'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#.#', '###', '###', '#.#', '#.#'],
  N: ['#.#', '###', '###', '###', '#.#'],
  O: ['###', '#.#', '#.#', '#.#', '###'],
  P: ['###', '#.#', '###', '#..', '#..'],
  Q: ['.##', '#.#', '#.#', '###', '.##'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '###', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  W: ['#.#', '#.#', '###', '###', '#.#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  '.': ['...', '...', '...', '...', '.#.'],
  ',': ['...', '...', '...', '.#.', '#..'],
  '-': ['...', '...', '###', '...', '...'],
  ':': ['...', '.#.', '...', '.#.', '...'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
  '%': ['#.#', '..#', '.#.', '#..', '#.#'],
  '+': ['...', '.#.', '###', '.#.', '...'],
  '(': ['..#', '.#.', '#..', '.#.', '..#'],
  ')': ['#..', '.#.', '..#', '.#.', '#..'],
  ' ': ['...', '...', '...', '...', '...'],
};

const COLORS = {
  bg: [6, 8, 11, 255] as Rgba,
  panel: [13, 27, 42, 255] as Rgba,
  grid: [30, 42, 58, 255] as Rgba,
  text: [148, 163, 184, 255] as Rgba,
  textBright: [230, 237, 243, 255] as Rgba,
  up: [34, 197, 94, 255] as Rgba,
  down: [239, 68, 68, 255] as Rgba,
  ema20: [34, 211, 238, 255] as Rgba,
  ema50: [251, 191, 36, 255] as Rgba,
  ema200: [192, 132, 252, 255] as Rgba,
  band: [71, 85, 105, 255] as Rgba,
  support: [52, 211, 153, 255] as Rgba,
  resistance: [251, 113, 133, 255] as Rgba,
  lastPrice: [226, 232, 240, 255] as Rgba,
  volumeUp: [34, 197, 94, 110] as Rgba,
  volumeDown: [239, 68, 68, 110] as Rgba,
};

class Canvas {
  readonly data: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number
  ) {
    this.data = new Uint8Array(width * height * 4);
  }
  fill(color: Rgba): void {
    for (let i = 0; i < this.data.length; i += 4) this.data.set(color, i);
  }
  set(x: number, y: number, color: Rgba): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return;
    const i = (yi * this.width + xi) * 4;
    const a = color[3] / 255;
    const d = this.data;
    if (a >= 1) {
      d.set(color, i);
      return;
    }
    d[i] = Math.round(d[i] * (1 - a) + color[0] * a);
    d[i + 1] = Math.round(d[i + 1] * (1 - a) + color[1] * a);
    d[i + 2] = Math.round(d[i + 2] * (1 - a) + color[2] * a);
    d[i + 3] = 255;
  }
  rect(x: number, y: number, w: number, h: number, color: Rgba): void {
    const x0 = Math.round(Math.min(x, x + w));
    const y0 = Math.round(Math.min(y, y + h));
    const x1 = Math.round(Math.max(x, x + w));
    const y1 = Math.round(Math.max(y, y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.set(xx, yy, color);
  }
  line(x0: number, y0: number, x1: number, y1: number, color: Rgba, thickness = 1): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    for (let s = 0; s <= steps; s++) {
      const x = x0 + (dx * s) / steps;
      const y = y0 + (dy * s) / steps;
      if (thickness <= 1) this.set(x, y, color);
      else this.rect(x - thickness / 2, y - thickness / 2, thickness, thickness, color);
    }
  }
  dashedH(y: number, x0: number, x1: number, color: Rgba): void {
    for (let x = x0; x < x1; x += 6) this.rect(x, y, 3, 1, color);
  }
  text(x: number, y: number, str: string, color: Rgba, scale = 2): void {
    let cx = x;
    for (const ch of String(str).toUpperCase()) {
      const glyph = FONT[ch] ?? FONT['?'] ?? FONT[' '];
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          if (glyph[row][col] === '#') this.rect(cx + col * scale, y + row * scale, scale, scale, color);
        }
      }
      cx += 4 * scale;
    }
  }
  textWidth(str: string, scale = 2): number {
    return str.length * 4 * scale;
  }
}

// ---------------------------------------------------------------- PNG encoding

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, Buffer.from(data)])), 0);
  return Buffer.concat([len, typeBuf, Buffer.from(data), crc]);
}

export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))]);
}

// ---------------------------------------------------------------- chart

export interface ChartOptions {
  symbol: string;
  timeframe: string;
  /** Optional signal drawn on the last bar. */
  signal?: { action: Side | 'hold'; stop?: number; targets?: number[] };
  supports?: number[];
  resistances?: number[];
  /** Base64 PNG instead of a Buffer. */
  base64?: boolean;
}

const fmtPrice = (v: number, digits: number) => v.toFixed(digits);
const priceDigits = (v: number) => (v < 1 ? 6 : v < 100 ? 4 : 2);

export function renderChart(candles: Candle[], ind: IndicatorSnapshot, opts: ChartOptions): Buffer {
  const width = 960;
  const height = 600;
  const cv = new Canvas(width, height);
  cv.fill(COLORS.bg);
  const padL = 14;
  const padR = 84;
  const padT = 40;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const volH = Math.round(plotH * 0.22);
  const priceH = plotH - volH - 8;
  const visible = candles.slice(-110);
  const n = visible.length;
  const digits = priceDigits(ind.close);
  const title = `${opts.symbol} ${opts.timeframe.toUpperCase()} CYBERDECK CHART`;
  cv.text(padL, 12, title, COLORS.textBright, 2);
  cv.text(padL + cv.textWidth(title) + 24, 12, `CLOSE ${fmtPrice(ind.close, digits)}`, COLORS.text, 2);

  if (n < 2) return opts.base64 ? Buffer.from(encodePng(width, height, cv.data).toString('base64')) : encodePng(width, height, cv.data);

  let min = Infinity;
  let max = -Infinity;
  let maxVol = 0;
  for (const c of visible) {
    min = Math.min(min, c.low);
    max = Math.max(max, c.high);
    maxVol = Math.max(maxVol, c.volume);
  }
  const padding = (max - min || max * 0.01 || 1) * 0.06;
  min -= padding;
  max += padding;
  const x = (i: number) => padL + ((i + 0.5) / n) * plotW;
  const y = (price: number) => padT + priceH - ((price - min) / (max - min)) * priceH;
  const candleW = Math.max(2, Math.floor(plotW / n) - 2);

  // grid + price labels
  for (let g = 0; g <= 5; g++) {
    const gy = padT + (priceH * g) / 5;
    cv.rect(padL, gy, plotW, 1, COLORS.grid);
    const price = max - ((max - min) * g) / priceH / (1 / priceH);
    cv.text(padL + plotW + 8, gy - 5, fmtPrice(max - ((max - min) * g) / 5, digits), COLORS.text, 2);
    void price;
  }

  // Bollinger band area (drawn as thin guides) and EMAs recomputed over the visible window for display.
  const closes = visible.map((c) => c.close);
  const emaSeries = (period: number): number[] => {
    const out = new Array<number>(closes.length).fill(NaN);
    if (closes.length < period) return out;
    let prev = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
    out[period - 1] = prev;
    const k = 2 / (period + 1);
    for (let i = period; i < closes.length; i++) {
      prev = closes[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  };
  const e20 = emaSeries(20);
  const e50 = emaSeries(50);
  const plotLine = (series: number[], color: Rgba) => {
    let px = -1;
    let py = -1;
    for (let i = 0; i < n; i++) {
      const v = series[i];
      if (!Number.isFinite(v)) continue;
      const cx = x(i);
      const cy = y(v);
      if (px >= 0) cv.line(px, py, cx, cy, color, 2);
      px = cx;
      py = cy;
    }
  };
  plotLine(e20, COLORS.ema20);
  plotLine(e50, COLORS.ema50);

  // levels
  for (const s of opts.supports ?? []) if (s >= min && s <= max) cv.dashedH(y(s), padL, padL + plotW, COLORS.support);
  for (const r of opts.resistances ?? []) if (r >= min && r <= max) cv.dashedH(y(r), padL, padL + plotW, COLORS.resistance);

  // candles
  for (let i = 0; i < n; i++) {
    const c = visible[i];
    const color = c.close >= c.open ? COLORS.up : COLORS.down;
    const cx = x(i);
    cv.line(cx, y(c.high), cx, y(c.low), color, 1);
    const top = y(Math.max(c.open, c.close));
    const bottom = y(Math.min(c.open, c.close));
    cv.rect(cx - candleW / 2, top, candleW, Math.max(1, bottom - top), color);
    const volHgt = maxVol > 0 ? (c.volume / maxVol) * (volH - 4) : 0;
    cv.rect(cx - candleW / 2, padT + priceH + 8 + (volH - 4 - volHgt), candleW, volHgt, c.close >= c.open ? COLORS.volumeUp : COLORS.volumeDown);
  }

  // signal marker on the last bar
  const last = visible[n - 1];
  const lx = x(n - 1);
  if (opts.signal && opts.signal.action !== 'hold') {
    const buy = opts.signal.action === 'buy';
    const ay = buy ? y(last.low) + 10 : y(last.high) - 22;
    for (let r = 0; r < 8; r++) {
      const half = buy ? (8 - r) / 2 : r / 2;
      cv.rect(lx - half, ay + r, half * 2, 1, buy ? COLORS.up : COLORS.down);
    }
    const tag = (label: string, yy: number, color: Rgba, above: boolean) => {
      cv.dashedH(yy, Math.max(padL, lx - 160), padL + plotW, color);
      const w = cv.textWidth(label, 2) + 10;
      const tx = padL + plotW - w;
      const ty = above ? yy - 24 : yy + 6;
      cv.rect(tx, ty, w, 16, COLORS.panel);
      cv.text(tx + 5, ty + 3, label, color, 2);
    };
    if (opts.signal.stop !== undefined && opts.signal.stop >= min && opts.signal.stop <= max) tag(`SL ${fmtPrice(opts.signal.stop, digits)}`, y(opts.signal.stop), COLORS.resistance, opts.signal.action === 'buy');
    for (const t of (opts.signal.targets ?? []).slice(0, 2)) {
      if (t < min || t > max) continue;
      tag(`TP ${fmtPrice(t, digits)}`, y(t), COLORS.support, opts.signal.action !== 'buy');
    }
  }

  // last price line + tag
  const ly = y(ind.close);
  cv.dashedH(ly, padL, padL + plotW, COLORS.lastPrice);
  cv.rect(padL + plotW, ly - 8, padR - 2, 16, COLORS.panel);
  cv.text(padL + plotW + 6, ly - 5, fmtPrice(ind.close, digits), COLORS.textBright, 2);

  // time labels (UTC)
  for (let g = 0; g <= 3; g++) {
    const idx = Math.min(n - 1, Math.round(((n - 1) * g) / 3));
    const d = new Date(visible[idx].time * 1000);
    const label = `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    cv.text(x(idx) - cv.textWidth(label, 2) / 2, height - 22, label, COLORS.text, 2);
  }
  const png = encodePng(width, height, cv.data);
  return opts.base64 ? Buffer.from(png.toString('base64')) : png;
}
