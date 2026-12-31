import { useEffect, useRef, useState } from 'react';
import { bollinger, ema } from '../../server/trading/indicators';
import type { Candle, Side } from '../../server/trading/types';

const UP = '#22C55E';
const DOWN = '#EF4444';
const EMA20 = '#22D3EE';
const EMA50 = '#FBBF24';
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

interface Props {
  candles: Candle[];
  signal?: ChartSignal;
  supports?: number[];
  resistances?: number[];
  height?: number;
  visibleBars?: number;
}

const priceDigits = (v: number) => (Math.abs(v) < 1 ? 6 : Math.abs(v) < 100 ? 4 : 2);

/** Canvas candlestick chart with EMA/Bollinger overlays, levels and a hover crosshair. */
export function CandleChart({ candles, signal, supports = [], resistances = [], height = 360, visibleBars = 140 }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null);
  const [width, setWidth] = useState(800);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#06080B';
    ctx.fillRect(0, 0, width, height);

    const visible = candles.slice(-visibleBars);
    const n = visible.length;
    const padR = 78;
    const padL = 8;
    const padT = 10;
    const padB = 22;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    if (n < 2 || plotW < 50) return;

    const closes = candles.map((c) => c.close);
    const e20 = ema(closes, 20);
    const e50 = ema(closes, 50);
    const bb = bollinger(closes, 20, 2);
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

    // levels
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

    // Bollinger band fill
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < n; i++) {
      const v = bb.upper[i + offset];
      if (!Number.isFinite(v)) continue;
      if (!started) { ctx.moveTo(x(i), y(v)); started = true; } else ctx.lineTo(x(i), y(v));
    }
    for (let i = n - 1; i >= 0; i--) {
      const v = bb.lower[i + offset];
      if (!Number.isFinite(v)) continue;
      ctx.lineTo(x(i), y(v));
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(71, 85, 105, 0.12)';
    ctx.fill();
    const line = (series: number[], color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      let open = false;
      for (let i = 0; i < n; i++) {
        const v = series[i + offset];
        if (!Number.isFinite(v)) { open = false; continue; }
        if (!open) { ctx.moveTo(x(i), y(v)); open = true; } else ctx.lineTo(x(i), y(v));
      }
      ctx.stroke();
    };
    line(e20, EMA20);
    line(e50, EMA50);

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
      ctx.moveTo(padL, hover.y + 0.5);
      ctx.lineTo(padL + plotW, hover.y + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [candles, signal, supports, resistances, width, height, visibleBars, hover]);

  const hoverCandle = hover ? candles[candles.length - Math.min(candles.length, visibleBars) + hover.index] : null;

  return (
    <div>
      <div ref={wrapRef} className="relative w-full rounded-lg overflow-hidden border border-[#1E2736]">
        <canvas
          ref={canvasRef}
          style={{ width, height, display: 'block', cursor: 'crosshair' }}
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
        <span><i className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: BAND }} />Bollinger 20·2</span>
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
