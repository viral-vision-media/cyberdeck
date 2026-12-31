import { useEffect, useRef, useState } from 'react';
import { Camera, Cpu, Mic, MicOff, ShieldAlert, ShieldCheck, VideoOff, Zap } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { getWorkerPool, probeGpuAdapter, type MultiCoreBenchResult } from '../lib/hardwareAccel';
import { checkUrlSafety } from '../lib/safety';

interface BatteryInfo {
  level: number;
  charging: boolean;
}

export function FieldHudModule() {
  const { blocklist, lanDevices, sendToInspector, openTab, addClip, setActiveModule, notify } = useDeck();

  const [online, setOnline] = useState(navigator.onLine);
  const [battery, setBattery] = useState<BatteryInfo | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const [sensorErr, setSensorErr] = useState('');
  const [qrPayload, setQrPayload] = useState('');
  const [gpuInfo] = useState(() => probeGpuAdapter());
  const [benchBusy, setBenchBusy] = useState(false);
  const [benchResult, setBenchResult] = useState<MultiCoreBenchResult | null>(null);

  const specCanvasRef = useRef<HTMLCanvasElement>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);

  // Track online/offline & Battery Status API when available
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (e: string, cb: () => void) => void;
        removeEventListener: (e: string, cb: () => void) => void;
      }>;
    };
    let attached: { removeEventListener: (e: string, cb: () => void) => void } | null = null;
    let update: (() => void) | null = null;
    if (nav.getBattery) {
      nav.getBattery()
        .then((bat) => {
          attached = bat;
          update = () => setBattery({ level: Math.round(bat.level * 100), charging: bat.charging });
          update();
          bat.addEventListener('levelchange', update);
          bat.addEventListener('chargingchange', update);
        })
        .catch(() => undefined);
    }
    return () => {
      if (attached && update) {
        attached.removeEventListener('levelchange', update);
        attached.removeEventListener('chargingchange', update);
      }
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Radar canvas animation (subtle sweep)
  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let angle = 0;
    let animId = 0;

    const blips = lanDevices.slice(0, 10).map((dev, idx) => {
      const oct = Number(dev.ip.split('.').slice(-1)[0] || idx + 1) || idx + 1;
      const r = 0.25 + ((oct % 65) / 100);
      const a = ((idx * 1.37 + (oct % 17) * 0.29) % (Math.PI * 2));
      return {
        r: Math.min(0.88, r),
        a,
        label: dev.name.slice(0, 8),
        blocked: Boolean(dev.blocked),
      };
    });

    const render = () => {
      if (document.hidden) {
        animId = 0;
        return;
      }
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const maxR = Math.min(cx, cy) - 16;

      ctx.clearRect(0, 0, w, h);

      // Rings
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.16)';
      ctx.lineWidth = 1;
      for (const f of [0.25, 0.5, 0.75, 1]) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * f, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Crosshairs
      ctx.beginPath();
      ctx.moveTo(cx - maxR, cy);
      ctx.lineTo(cx + maxR, cy);
      ctx.moveTo(cx, cy - maxR);
      ctx.lineTo(cx, cy + maxR);
      ctx.stroke();

      // Sweep wedge
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, angle - 0.35, angle);
      ctx.closePath();
      ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.fill();

      ctx.strokeStyle = 'rgba(34, 211, 238, 0.8)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * maxR, cy + Math.sin(angle) * maxR);
      ctx.stroke();

      if (blips.length === 0) {
        ctx.font = '11px JetBrains Mono, monospace';
        ctx.fillStyle = '#5C6B80';
        ctx.textAlign = 'center';
        ctx.fillText('No LAN devices logged', cx, cy - 8);
        ctx.textAlign = 'left';
      } else {
        blips.forEach((b) => {
          const bx = cx + Math.cos(b.a) * (maxR * b.r);
          const by = cy + Math.sin(b.a) * (maxR * b.r);
          ctx.fillStyle = b.blocked ? '#EF4444' : '#22D3EE';
          ctx.beginPath();
          ctx.arc(bx, by, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = '10px JetBrains Mono, monospace';
          ctx.fillStyle = b.blocked ? '#FCA5A5' : '#9BA8BA';
          ctx.fillText(b.label, bx + 7, by + 3);
        });
      }

      angle = (angle + 0.015) % (Math.PI * 2);
      animId = requestAnimationFrame(render);
    };

    const onVisibility = () => {
      if (!document.hidden && animId === 0) {
        animId = requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) {
      animId = requestAnimationFrame(render);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [lanDevices]);

  // Cleanup streams on unmount
  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, []);

  const toggleMic = async () => {
    setSensorErr('');
    if (micActive) {
      cancelAnimationFrame(rafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => undefined);
      setMicActive(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      setMicActive(true);

      const draw = () => {
        const canvas = specCanvasRef.current;
        if (canvas) {
          const g = canvas.getContext('2d');
          if (g) {
            analyser.getByteFrequencyData(data);
            g.clearRect(0, 0, canvas.width, canvas.height);
            const barW = canvas.width / data.length;
            for (let i = 0; i < data.length; i++) {
              const val = data[i] / 255;
              const h = val * canvas.height;
              g.fillStyle = val > 0.72 ? '#10B981' : '#22D3EE';
              g.fillRect(i * barW, canvas.height - h, Math.max(2, barW - 2), h);
            }
          }
        }
        rafRef.current = requestAnimationFrame(draw);
      };
      draw();
    } catch {
      setSensorErr('Microphone permission denied or unavailable in this browser.');
    }
  };

  const toggleCamera = async () => {
    setSensorErr('');
    if (camActive) {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
      setCamActive(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      camStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCamActive(true);
    } catch {
      setSensorErr('Camera permission denied or unavailable in this browser.');
    }
  };

  const captureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !camActive || video.videoWidth === 0) return;
    const snap = document.createElement('canvas');
    snap.width = video.videoWidth;
    snap.height = video.videoHeight;
    const ctx = snap.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, snap.width, snap.height);
    const dataUrl = snap.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `cyberdeck-cam-${Date.now()}.png`;
    a.click();
    notify('Saved camera snapshot PNG.', 'success');
  };

  const navAny = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; downlink?: number };
  };
  const qrSafety = qrPayload.trim() ? checkUrlSafety(qrPayload, blocklist) : null;

  return (
    <div className="space-y-5">
      {/* Real Hardware & Browser Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">Network Link</div>
          <div className={`font-mono text-xl font-semibold mt-1 ${online ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
            {online ? 'Online' : 'Offline'}
          </div>
          <div className="text-[11px] font-mono text-[#5C6B80]">
            {navAny.connection?.effectiveType ? `${navAny.connection.effectiveType} · ${navAny.connection.downlink ?? '?'} Mbps` : 'Standard link'}
          </div>
        </div>
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">CPU Threads</div>
          <div className="font-mono text-xl font-semibold text-white tabular-nums mt-1">
            {navigator.hardwareConcurrency || 'N/A'}
          </div>
          <div className="text-[11px] font-mono text-[#5C6B80]">
            {navAny.deviceMemory ? `~${navAny.deviceMemory} GB RAM` : 'Browser sandbox'}
          </div>
        </div>
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">Battery</div>
          <div className="font-mono text-xl font-semibold text-white tabular-nums mt-1">
            {battery ? `${battery.level}%` : 'Desktop'}
          </div>
          <div className="text-[11px] font-mono text-[#5C6B80]">
            {battery ? (battery.charging ? 'Charging' : 'On battery') : 'API unavailable'}
          </div>
        </div>
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">Viewport</div>
          <div className="font-mono text-xl font-semibold text-white tabular-nums mt-1">
            {window.innerWidth}×{window.innerHeight}
          </div>
          <div className="text-[11px] font-mono text-[#5C6B80]">DPR {window.devicePixelRatio || 1}</div>
        </div>
      </div>

      {/* Multi-Core CPU Worker Pool & Integrated GPU Accelerator */}
      <div className="deck-surface rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-[#22D3EE]" /> Multi-Core Worker Pool &amp; GPU Compositor
          </div>
          <div className="text-xs text-[#8B9BB0] truncate">
            GPU: <span className="font-mono text-[#E6EDF3]">{gpuInfo.renderer}</span>
            {gpuInfo.maxTextureSize > 0 ? ` · Max Tex ${gpuInfo.maxTextureSize}px` : ''}
          </div>
          <div className="text-[11px] font-mono text-[#5C6B80]">
            Worker Pool Ready: {getWorkerPool().size} parallel threads
            {benchResult
              ? ` · Last Bench: ${benchResult.workersUsed} cores · ${(benchResult.throughputPerSec / 1_000_000).toFixed(1)}M ops/s (${benchResult.elapsedMs}ms)`
              : ''}
          </div>
        </div>
        <button
          type="button"
          disabled={benchBusy}
          onClick={async () => {
            setBenchBusy(true);
            try {
              const res = await getWorkerPool().runBenchmark();
              setBenchResult(res);
            } finally {
              setBenchBusy(false);
            }
          }}
          className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium bg-[#132230] border border-[#22D3EE]/40 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg shrink-0 disabled:opacity-50"
        >
          <Zap className="w-3.5 h-3.5" />
          {benchBusy ? 'Testing All Cores...' : 'Run Multi-Core Test'}
        </button>
      </div>

      {sensorErr && (
        <div className="p-3 rounded-lg bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">
          {sensorErr}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Radar Canvas */}
        <div className="deck-surface rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">Proximity Radar View</h3>
              <p className="text-xs text-[#8B9BB0]">Preview canvas for native Android Wi-Fi & BLE RSSI data</p>
            </div>
          </div>
          <div className="flex justify-center bg-[#06080B] border border-[#1E2736] rounded-xl p-4">
            <canvas ref={radarCanvasRef} width={280} height={280} className="max-w-full h-auto" />
          </div>
        </div>

        {/* Live Acoustic Spectrum Visualizer */}
        <div className="deck-surface rounded-xl p-4 space-y-3 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">Acoustic Spectrum</h3>
              <p className="text-xs text-[#8B9BB0]">Real Web Audio API microphone FFT visualizer</p>
            </div>
            <button
              type="button"
              onClick={toggleMic}
              className={`h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border transition-colors ${
                micActive
                  ? 'bg-[#EF4444]/15 border-[#EF4444] text-[#FCA5A5]'
                  : 'bg-[#132230] border-[#22D3EE]/30 text-[#22D3EE]'
              }`}
            >
              {micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {micActive ? 'Stop Mic' : 'Enable Mic'}
            </button>
          </div>
          <div className="flex-1 min-h-[220px] bg-[#06080B] border border-[#1E2736] rounded-xl flex items-center justify-center p-3">
            {micActive ? (
              <canvas ref={specCanvasRef} width={480} height={200} className="w-full h-[200px]" />
            ) : (
              <span className="text-xs text-[#5C6B80]">Click Enable Mic to display live frequency bars</span>
            )}
          </div>
        </div>
      </div>

      {/* Optic Camera HUD & QR Payload Safety Inspector */}
      <div className="deck-surface rounded-xl p-4 grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">Optic Camera HUD</h3>
              <p className="text-xs text-[#8B9BB0]">Live camera viewfinder for labels and receipts</p>
            </div>
            <div className="flex items-center gap-1.5">
              {camActive && (
                <button
                  type="button"
                  onClick={captureCameraFrame}
                  className="h-9 px-3 text-xs font-medium bg-[#132230] border border-[#22D3EE]/30 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg"
                >
                  Capture PNG
                </button>
              )}
              <button
                type="button"
                onClick={toggleCamera}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded-lg"
              >
                {camActive ? <VideoOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                {camActive ? 'Stop Camera' : 'Open Camera'}
              </button>
            </div>
          </div>
          <div className="bg-[#06080B] border border-[#1E2736] rounded-xl overflow-hidden h-52 flex items-center justify-center">
            <video ref={videoRef} playsInline muted className={`w-full h-full object-cover ${camActive ? 'block' : 'hidden'}`} />
            {!camActive && <span className="text-xs text-[#5C6B80]">Camera inactive</span>}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-white">QR Payload Inspector</h3>
            <p className="text-xs text-[#8B9BB0]">Check a decoded QR URL for phishing patterns before opening</p>
          </div>
          <textarea
            value={qrPayload}
            onChange={(e) => setQrPayload(e.target.value)}
            placeholder="Paste scanned QR link or text payload..."
            rows={4}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
          />
          {qrSafety && (
            <div className={`p-3 rounded-lg border text-xs ${qrSafety.safe ? 'bg-[#0A1314] border-[#10B981]/30 text-[#A7F3D0]' : 'bg-[#1D1215] border-[#EF4444]/40 text-[#FECACA]'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium inline-flex items-center gap-1.5">
                  {qrSafety.safe ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                  {qrSafety.safe ? 'Passed local blocklist check' : 'Flagged as unsafe'}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      addClip(qrPayload.trim());
                      notify('QR payload saved to Memory Bank.', 'success');
                    }}
                    className="text-[#C9D4E0] hover:text-white underline"
                  >
                    Save Clip
                  </button>
                  {qrSafety.safe && /^https?:\/\//i.test(qrPayload.trim()) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          openTab('G1', { title: 'QR Link', url: qrPayload.trim() });
                          setActiveModule('ghostshell');
                        }}
                        className="text-[#10B981] underline"
                      >
                        Open
                      </button>
                      <button type="button" onClick={() => sendToInspector(qrPayload.trim())} className="text-[#22D3EE] underline">
                        Audit Headers
                      </button>
                    </>
                  )}
                </div>
              </div>
              {qrSafety.reasons.length > 0 && (
                <div className="mt-1 text-[#FDE68A]">{qrSafety.reasons.join(' · ')}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
