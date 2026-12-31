import { useEffect, useMemo, useRef, useState } from 'react';
import { bollinger, ema, ichimoku, macd, psar, rsi, supertrend, vwap } from '../../server/trading/indicators';
import type { Candle, Side } from '../../server/trading/types';

const UP = '#22C55E';
const DOWN = '#EF4444';
const EMA20 = '#22D3EE';
const EMA50 = '#FBBF24';
const EMA200 = '#A78BFA';
const TENKAN = '#38BDF8';
const KIJUN = '#F472B6';
const BAND = '#475569';
const SUPPORT = '#34D399';
const RESISTANCE = '#FB7185';
const TEXT = '#94A3B8';
const GRID = '#1E2A3A';

export interface ChartSignal {
  action: Side | 'hold';
  stop?: number;
  targets?: number[];
}

export interface ChartOverlays {
  ema200?: boolean;
  ichimoku?: boolean;
  supertrend?: boolean;
  psar?: boolean;
  vwap?: boolean;
  bb?: boolean;
}

export const DEFAULT_OVERLAYS: ChartOverlays = { bb: true, supertrend: true };

interface Props {
  candles: Candle[];
  signal?: ChartSignal;
  supports?: number[];
  resistances?: number[];
  height?: number;
  visibleBars?: number;
  overlays?: ChartOverlays;
  subPane?: 'rsi' | 'macd' | 'none';
}

const priceDigits = (v: number) => (Math.abs(v) < 1 ? 6 : Math.abs(v) < 100 ? 4 : 2);

/** Canvas candlestick chart with selectable overlays, levels, an optional RSI/MACD pane and a hover crosshair. */
export function CandleChart({ candles, signal, supports = [], resistances = [], height = 360, visibleBars = 140, overlays = DEFAULT_OVERLAYS, subPane = 'rsi' }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null);
  const [width, setWidth] = useState(800);
  const paneH = subPane === 'none' ? 0 : 72;

  const series = useMemo(() => {
    const closes = candles.map((c) => c.close);
    const need = overlays.ema200 || overlays.ichimoku || overlays.supertrend || overlays.psar || overlays.vwap || subPane !== 'none';
    return {
      e20: ema(closes, 20),
      e50: ema(closes, 50),
      bb: bollinger(closes, 20, 2),
      e200: need && overlays.ema200 ? ema(closes, 200) : null,
      ichi: need && overlays.ichimoku ? ichimoku(candles) : null,
      st: need && overlays.supertrend ? supertrend(candles) : null,
      sar: need && overlays.psar ? psar(candles) : null,
      vwapValue: need && overlays.vwap ? vwap(candles) : NaN,
      rsi: subPane === 'rsi' ? rsi(closes, 14) : null,
      macd: subPane === 'macd' ? macd(closes) : null,
    };
  }, [candles, overlays.ema200, overlays.ichimoku, overlays.supertrend, overlays.psar, overlays.vwap, subPane]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totalH = height + (paneH ? paneH + 6 : 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(totalH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, totalH);
    ctx.fillStyle = '#06080B';
    ctx.fillRect(0, 0, width, totalH);

    const visible = candles.slice(-visibleBars);
    const n = visible.length;
    const padR = 78;
    const padL = 8;
    const padT = 10;
    const padB = 22;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    if (n < 2 || plotW < 50) return;

    const { e20, e50, bb, e200, ichi, st, sar, vwapValue, rsi: rsiSeries, macd: macdSeries } = series;
    const offset = candles.length - n;
    let min = Infinity;
    let max = -Infinity;
    for (const c of visible) {
      min = Math.min(min, c.low);
      max = Math.max(max, c.high);
    }
    for (const l of [...supports, ...resistances]) if (l > min * 0.9 && l < max * 1.1) { min = Math.min(min, l); max = Math.max(max, l); }
    const pad = (max - min || max * 0.01 || 1) * 0.07;
    min -= pad;
    max += pad;
    const x = (i: number) => padL + ((i + 0.5) / n) * plotW;
    const y = (p: number) => padT + plotH - ((p - min) / (max - min)) * plotH;
    const cw = Math.max(2, Math.floor(plotW / n) - 2);
    const digits = priceDigits(visible[n - 1].close);
    const clip = (v: number) => Math.max(min, Math.min(max, v));

    // grid + price scale
    ctx.font = '11px ui-monospace, Menlo, monospace';
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= 5; g++) {
      const gy = padT + (plotH * g) / 5;
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, gy + 0.5);
      ctx.lineTo(padL + plotW, gy + 0.5);
      ctx.stroke();
      ctx.fillStyle = TEXT;
      ctx.textAlign = 'left';
      ctx.fillText((max - ((max - min) * g) / 5).toFixed(digits), padL + plotW + 8, gy);
    }

    const dashed = (yy: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yy + 0.5);
      ctx.lineTo(padL + plotW, yy + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    for (const s of supports) if (s >= min && s <= max) dashed(y(s), SUPPORT);
    for (const r of resistances) if (r >= min && r <= max) dashed(y(r), RESISTANCE);

    const line = (values: number[], color: string, widthPx = 1.5) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx;
      ctx.beginPath();
      let open = false;
      for (let i = 0; i < n; i++) {
        const v = values[i + offset];
        if (!Number.isFinite(v)) { open = false; continue; }
        if (!open) { ctx.moveTo(x(i), y(clip(v))); open = true; } else ctx.lineTo(x(i), y(clip(v)));
      }
      ctx.stroke();
    };
    /** Filled band between two series (Ichimoku cloud / Bollinger), coloured segment by segment. */
    const band = (upper: number[], lower: number[], colorA: string, colorB: string, fill: (a: number, b: number) => string) => {
      for (let i = 1; i < n; i++) {
        const a0 = upper[i - 1 + offset], b0 = lower[i - 1 + offset], a1 = upper[i + offset], b1 = lower[i + offset];
        if (![a0, b0, a1, b1].every(Number.isFinite)) continue;
        if (a0 === a1 && b0 === b1) continue;
        ctx.fillStyle = fill(a1, b1);
        ctx.beginPath();
        ctx.moveTo(x(i - 1), y(clip(a0)));
        ctx.lineTo(x(i), y(clip(a1)));
        ctx.lineTo(x(i), y(clip(b1)));
        ctx.lineTo(x(i - 1), y(clip(b0)));
        ctx.closePath();
        ctx.fill();
      }
      if (colorA) line(upper, colorA, 1);
      if (colorB) line(lower, colorB, 1);
    };

    if (overlays.bb) band(bb.upper, bb.lower, '', '', () => 'rgba(71, 85, 105, 0.14)');
    if (ichi) {
      band(ichi.senkouA, ichi.senkouB, 'rgba(56, 189, 248, 0.5)', 'rgba(244, 114, 182, 0.5)', (a, b) => (a >= b ? 'rgba(34, 197, 94, 0.10)' : 'rgba(239, 68, 68, 0.10)'));
      line(ichi.tenkan, TENKAN, 1);
      line(ichi.kijun, KIJUN, 1);
    }
    if (e200) line(e200, EMA200, 1.5);
    line(e20, EMA20);
    line(e50, EMA50);
    if (Number.isFinite(vwapValue) && vwapValue > 0) dashed(y(clip(vwapValue)), 'rgba(167, 139, 250, 0.9)');
    if (st) {
      // Supertrend: drawn in two passes so the colour flips with the direction.
      for (const dir of [1, -1]) {
        ctx.strokeStyle = dir === 1 ? 'rgba(34, 197, 94, 0.9)' : 'rgba(239, 68, 68, 0.9)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let open = false;
        for (let i = 0; i < n; i++) {
          const k = i + offset;
          const v = st.value[k];
          if (!Number.isFinite(v) || st.direction[k] !== dir) { open = false; continue; }
          if (!open) { ctx.moveTo(x(i), y(clip(v))); open = true; } else ctx.lineTo(x(i), y(clip(v)));
        }
        ctx.stroke();
      }
    }

    // candles
    for (let i = 0; i < n; i++) {
      const c = visible[i];
      const color = c.close >= c.open ? UP : DOWN;
      const cx = x(i);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, y(c.high));
      ctx.lineTo(cx, y(c.low));
      ctx.stroke();
      const top = y(Math.max(c.open, c.close));
      const bottom = y(Math.min(c.open, c.close));
      ctx.fillStyle = color;
      ctx.fillRect(cx - cw / 2, top, cw, Math.max(1, bottom - top));
    }
    if (sar) {
      for (let i = 0; i < n; i++) {
        const v = sar.value[i + offset];
        if (!Number.isFinite(v)) continue;
        ctx.fillStyle = sar.trend[i + offset] === 1 ? 'rgba(34, 197, 94, 0.9)' : 'rgba(239, 68, 68, 0.9)';
        ctx.beginPath();
        ctx.arc(x(i), y(clip(v)), 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // signal marker
    if (signal && signal.action !== 'hold') {
      const buy = signal.action === 'buy';
      const lx = x(n - 1);
      const ly = buy ? y(visible[n - 1].low) + 8 : y(visible[n - 1].high) - 8;
      ctx.fillStyle = buy ? UP : DOWN;
      ctx.beginPath();
      if (buy) {
        ctx.moveTo(lx, ly + 10);
        ctx.lineTo(lx - 6, ly);
        ctx.lineTo(lx + 6, ly);
      } else {
        ctx.moveTo(lx, ly - 10);
        ctx.lineTo(lx - 6, ly);
        ctx.lineTo(lx + 6, ly);
      }
      ctx.closePath();
      ctx.fill();
      if (signal.stop !== undefined && signal.stop >= min && signal.stop <= max) dashed(y(signal.stop), RESISTANCE);
      for (const t of signal.targets ?? []) if (t >= min && t <= max) dashed(y(t), SUPPORT);
    }

    // last price tag
    const last = visible[n - 1].close;
    const ly = y(last);
    ctx.fillStyle = '#0D1B2A';
    ctx.fillRect(padL + plotW, ly - 9, padR - 2, 18);
    ctx.fillStyle = '#E6EDF3';
    ctx.textAlign = 'left';
    ctx.fillText(last.toFixed(digits), padL + plotW + 8, ly);

    // sub pane (RSI or MACD)
    if (paneH) {
      const top = height + 6;
      ctx.fillStyle = '#06080B';
      ctx.fillRect(0, top, width, paneH);
      const py = (v: number, lo: number, hi: number) => top + 4 + (paneH - 8) - ((v - lo) / (hi - lo)) * (paneH - 8);
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      ctx.moveTo(padL, top + 0.5);
      ctx.lineTo(padL + plotW, top + 0.5);
      ctx.stroke();
      ctx.font = '10px ui-monospace, Menlo, monospace';
      if (rsiSeries) {
        for (const lvl of [30, 50, 70]) {
          ctx.strokeStyle = lvl === 50 ? GRID : 'rgba(148, 163, 184, 0.35)';
          ctx.setLineDash(lvl === 50 ? [] : [3, 3]);
          ctx.beginPath();
          ctx.moveTo(padL, py(lvl, 0, 100) + 0.5);
          ctx.lineTo(padL + plotW, py(lvl, 0, 100) + 0.5);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = '#C084FC';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        let open = false;
        for (let i = 0; i < n; i++) {
          const v = rsiSeries[i + offset];
          if (!Number.isFinite(v)) { open = false; continue; }
          if (!open) { ctx.moveTo(x(i), py(v, 0, 100)); open = true; } else ctx.lineTo(x(i), py(v, 0, 100));
        }
        ctx.stroke();
        ctx.fillStyle = TEXT;
        ctx.textAlign = 'left';
        ctx.fillText('RSI 14', padL + 4, top + 9);
        const lastRsi = rsiSeries[candles.length - 1];
        if (Number.isFinite(lastRsi)) ctx.fillText(lastRsi.toFixed(1), padL + plotW + 8, py(lastRsi, 0, 100));
      } else if (macdSeries) {
        let m = 0;
        for (let i = 0; i < n; i++) {
          const h = macdSeries.histogram[i + offset];
          if (Number.isFinite(h)) m = Math.max(m, Math.abs(h));
        }
        m = m || 1;
        ctx.strokeStyle = GRID;
        ctx.beginPath();
        ctx.moveTo(padL, py(0, -m * 1.2, m * 1.2) + 0.5);
        ctx.lineTo(padL + plotW, py(0, -m * 1.2, m * 1.2) + 0.5);
        ctx.stroke();
        const bw = Math.max(1, Math.floor(plotW / n) - 1);
        for (let i = 0; i < n; i++) {
          const h = macdSeries.histogram[i + offset];
          if (!Number.isFinite(h)) continue;
          const y0 = py(0, -m * 1.2, m * 1.2);
          const y1 = py(h, -m * 1.2, m * 1.2);
          ctx.fillStyle = h >= 0 ? 'rgba(34, 197, 94, 0.7)' : 'rgba(239, 68, 68, 0.7)';
          ctx.fillRect(x(i) - bw / 2, Math.min(y0, y1), bw, Math.max(1, Math.abs(y1 - y0)));
        }
        ctx.strokeStyle = EMA20;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        let open = false;
        for (let i = 0; i < n; i++) {
          const v = macdSeries.signal[i + offset];
          if (!Number.isFinite(v)) { open = false; continue; }
          if (!open) { ctx.moveTo(x(i), py(v, -m * 1.2, m * 1.2)); open = true; } else ctx.lineTo(x(i), py(v, -m * 1.2, m * 1.2));
        }
        ctx.stroke();
        ctx.fillStyle = TEXT;
        ctx.textAlign = 'left';
        ctx.fillText('MACD 12·26·9', padL + 4, top + 9);
      }
    }

    // time labels
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'center';
    for (let g = 0; g <= 3; g++) {
      const idx = Math.round(((n - 1) * g) / 3);
      const d = new Date(visible[idx].time * 1000);
      const label = `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      ctx.fillText(label, x(idx), height - 10);
    }

    // crosshair
    if (hover && hover.index >= 0 && hover.index < n) {
      const hx = x(hover.index);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx + 0.5, padT);
      ctx.lineTo(hx + 0.5, padT + plotH);
      if (paneH) {
        ctx.moveTo(hx + 0.5, height + 6);
        ctx.lineTo(hx + 0.5, totalH);
      }
      if (hover.y <= height) {
        ctx.moveTo(padL, hover.y + 0.5);
        ctx.lineTo(padL + plotW, hover.y + 0.5);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [candles, signal, supports, resistances, width, height, visibleBars, hover, series, overlays, paneH, totalH]);

  const hoverCandle = hover ? candles[candles.length - Math.min(candles.length, visibleBars) + hover.index] : null;

  return (
    <div>
      <div ref={wrapRef} className="relative w-full rounded-lg overflow-hidden border border-[#1E2736]">
        <canvas
          ref={canvasRef}
          style={{ width, height: totalH, display: 'block', cursor: 'crosshair' }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const plotW = width - 8 - 78;
            const n = Math.min(candles.length, visibleBars);
            const ratio = (e.clientX - rect.left - 8) / plotW;
            const index = Math.max(0, Math.min(n - 1, Math.floor(ratio * n)));
            setHover({ index, x: e.clientX - rect.left, y: e.clientY - rect.top });
          }}
          onMouseLeave={() => setHover(null)}
        />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] font-mono text-[#8B9BB0]">
        <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: EMA20 }} />EMA20</span>
        <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: EMA50 }} />EMA50</span>
        {overlays.bb && <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: BAND }} />Bollinger 20·2</span>}
        {overlays.ema200 && <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: EMA200 }} />EMA200</span>}
        {overlays.ichimoku && <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: TENKAN }} />Tenkan</span>}
        {overlays.ichimoku && <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: KIJUN }} />Kijun</span>}
        {overlays.supertrend && <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: UP }} />Supertrend</span>}
        {overlays.psar && <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: DOWN }} />Parabolic SAR</span>}
        {overlays.vwap && <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: EMA200 }} />VWAP</span>}
        <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: SUPPORT }} />support / target</span>
        <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: RESISTANCE }} />resistance / stop</span>
        {hoverCandle && (
          <span className="text-[#E6EDF3]">
            {new Date(hoverCandle.time * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC · O {hoverCandle.open.toPrecision(6)} H {hoverCandle.high.toPrecision(6)} L {hoverCandle.low.toPrecision(6)} C {hoverCandle.close.toPrecision(6)}
          </span>
        )}
      </div>
    </div>
  );
}

/** Simple equity / line chart used for backtest results. */
export function LineChart({ points, height = 180, color = '#22D3EE' }: { points: Array<{ time: number; equity: number }>; height?: number; color?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const width = canvas.clientWidth || 600;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (points.length < 2) return;
    let min = Infinity;
    let max = -Infinity;
    for (const p of points) { min = Math.min(min, p.equity); max = Math.max(max, p.equity); }
    const pad = (max - min || 1) * 0.1;
    min -= pad;
    max += pad;
    const baseline = points[0].equity;
    ctx.strokeStyle = GRID;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, height - 8 - ((baseline - min) / (max - min)) * (height - 16));
    ctx.lineTo(width, height - 8 - ((baseline - min) / (max - min)) * (height - 16));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    points.forEach((p, i) => {
      const px = (i / (points.length - 1)) * width;
      const py = height - 8 - ((p.equity - min) / (max - min)) * (height - 16);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.font = '11px ui-monospace, Menlo, monospace';
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'left';
    ctx.fillText(max.toFixed(0), 4, 12);
    ctx.fillText(min.toFixed(0), 4, height - 4);
  }, [points, height, color]);
  return <canvas ref={ref} style={{ width: '100%', height, display: 'block' }} />;
}
