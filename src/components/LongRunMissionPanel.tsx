import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FastForward,
  FileText,
  Globe,
  HardDrive,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Square,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { executeUnifiedAgentActions, type UnifiedAgentAction } from '../lib/agentExecutor';
import { sanitizeHttpUrl } from '../lib/safety';

export type MissionStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'awaiting_input'
  | 'completed'
  | 'stopped'
  | 'budget_reached'
  | 'error';

interface MissionPlanItem {
  id: string;
  text: string;
  status: 'todo' | 'doing' | 'done';
}

export type MissionPowerMode = 'economy' | 'balanced' | 'max';

interface MissionTelemetry {
  llmCalls: number;
  toolCalls: number;
  parallelBatches: number;
  cacheHits: number;
  dedupedActions: number;
  estInputTokens: number;
  estOutputTokens: number;
  estSavedCalls: number;
  watchUnchangedSkips: number;
}

interface MissionStepLog {
  index: number;
  at: number;
  thought: string;
  action: string;
  target: string;
  ok: boolean;
  summary: string;
  durationMs: number;
  batchId?: number;
  batchSize?: number;
  cached?: boolean;
  error?: string;
}

interface MissionFinding {
  id: string;
  title: string;
  url: string;
  category: string;
  content: string;
  createdAt: number;
}

interface QueuedBrowserAction {
  id: string;
  type: UnifiedAgentAction['type'];
  containerId: string;
  title: string;
  url: string;
  query: string;
  content: string;
  format: string;
  createdAt: number;
  applied: boolean;
}

interface MissionSteeringMessage {
  id: string;
  text: string;
  at: number;
  consumed: boolean;
}

interface AgentMission {
  id: string;
  title: string;
  goal: string;
  containerId: string;
  powerMode?: MissionPowerMode;
  maxParallelTools?: number;
  status: MissionStatus;
  createdAt: number;
  updatedAt: number;
  elapsedRunMs: number;
  durationBudgetMinutes: number;
  maxSteps: number;
  stepDelaySeconds: number;
  compactEvery: number;
  stepCount: number;
  consecutiveErrors: number;
  nextStepAt: number | null;
  workingMemory: string;
  finalReport: string;
  pendingQuestion: string;
  lastError: string;
  telemetry?: MissionTelemetry;
  plan: MissionPlanItem[];
  steps: MissionStepLog[];
  findings: MissionFinding[];
  queuedBrowserActions: QueuedBrowserAction[];
  steering: MissionSteeringMessage[];
}

const DURATION_PRESETS = [
  { label: '30m', minutes: 30, defaultSteps: 40 },
  { label: '1h', minutes: 60, defaultSteps: 80 },
  { label: '2h', minutes: 120, defaultSteps: 140 },
  { label: '4h', minutes: 240, defaultSteps: 240 },
  { label: '8h', minutes: 480, defaultSteps: 360 },
  { label: '12h', minutes: 720, defaultSteps: 500 },
];

const STARTER_TEMPLATES = [
  {
    label: 'Deep Research Sweep',
    goal: 'Research the best lightweight self-hosted Linux/Termux automation tools, search the web and GitHub trending, read official docs pages, save key findings with URLs, queue the best bookmarks for GhostShell, and compile a structured comparison report.',
    minutes: 120,
    maxSteps: 120,
    delay: 25,
  },
  {
    label: 'Tech Trend Monitor',
    goal: 'Monitor Hacker News, GitHub trending, and r/selfhosted for notable open-source AI and security tools. Read linked articles/repos, verify HTTP security headers on key sites, save concise findings, and produce a curated briefing.',
    minutes: 240,
    maxSteps: 180,
    delay: 45,
  },
  {
    label: 'Content & Link Curation',
    goal: 'Find 10 high-signal tutorials and reference pages about building portable Linux cyberdecks and offline knowledge libraries. Save bookmarks under my profile, draft 3 short social post ideas in findings, and write a complete reading list report.',
    minutes: 60,
    maxSteps: 80,
    delay: 20,
  },
];

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function statusMeta(status: MissionStatus): { label: string; colorClass: string; dotClass: string } {
  switch (status) {
    case 'running':
      return { label: 'Running', colorClass: 'text-[#10B981]', dotClass: 'bg-[#10B981] animate-pulse' };
    case 'paused':
      return { label: 'Paused', colorClass: 'text-[#F59E0B]', dotClass: 'bg-[#F59E0B]' };
    case 'awaiting_input':
      return { label: 'Needs Input', colorClass: 'text-[#F59E0B]', dotClass: 'bg-[#F59E0B] animate-pulse' };
    case 'completed':
      return { label: 'Completed', colorClass: 'text-[#22D3EE]', dotClass: 'bg-[#22D3EE]' };
    case 'budget_reached':
      return { label: 'Budget Reached', colorClass: 'text-[#A78BFA]', dotClass: 'bg-[#A78BFA]' };
    case 'stopped':
      return { label: 'Stopped', colorClass: 'text-[#8B9BB0]', dotClass: 'bg-[#5C6B80]' };
    case 'error':
      return { label: 'Error', colorClass: 'text-[#EF4444]', dotClass: 'bg-[#EF4444]' };
    default:
      return { label: 'Idle', colorClass: 'text-[#8B9BB0]', dotClass: 'bg-[#5C6B80]' };
  }
}

export function LongRunMissionPanel() {
  const {
    containers,
    addContainer,
    setActiveProfileFilter,
    openTab,
    closeProfileTabs,
    addBookmark,
    addBlockDomain,
    addExtension,
    updateBrowserSettings,
    addDownload,
    addMediaJob,
    addMacro,
    addOfflineDoc,
    addClip,
    saveSessionSnapshot,
    setActiveModule,
    copyText,
    notify,
  } = useDeck();

  const [missions, setMissions] = useState<AgentMission[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [detailTab, setDetailTab] = useState<'timeline' | 'memory' | 'findings' | 'actions'>('timeline');
  const [nowTick, setNowTick] = useState(() => Date.now());

  // New mission composer state
  const [showComposer, setShowComposer] = useState(false);
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [targetContainer, setTargetContainer] = useState(containers[0]?.id || 'G1');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [maxSteps, setMaxSteps] = useState(140);
  const [stepDelaySec, setStepDelaySec] = useState(25);
  const [compactEvery, setCompactEvery] = useState(8);
  const [powerMode, setPowerMode] = useState<MissionPowerMode>('balanced');
  const [maxParallelTools, setMaxParallelTools] = useState(4);

  // Live steering
  const [steerText, setSteerText] = useState('');

  // Screen Wake Lock (optional toggle for keeping phone/laptop awake)
  const [wakeActive, setWakeActive] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const selected = useMemo(
    () => missions.find((m) => m.id === selectedId) ?? missions[0] ?? null,
    [missions, selectedId]
  );

  const hasRunning = useMemo(() => missions.some((m) => m.status === 'running'), [missions]);

  const fetchInFlight = useRef(false);
  const fetchMissions = useCallback(async (quiet = false) => {
    if (fetchInFlight.current) return; // never let slow responses overlap and arrive out of order
    fetchInFlight.current = true;
    if (!quiet) setLoading(true);
    try {
      const resp = await fetch('/api/ai/missions');
      const data = (await resp.json()) as { missions?: AgentMission[]; error?: string };
      if (!resp.ok) throw new Error(data.error ?? 'Failed to load missions.');
      const list = data.missions ?? [];
      setMissions(list);
      setSelectedId((prev) => {
        if (prev && list.some((m) => m.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
      if (list.length === 0) setShowComposer(true);
    } catch (err: unknown) {
      if (!quiet) setError(err instanceof Error ? err.message : 'Unable to reach mission engine.');
    } finally {
      fetchInFlight.current = false;
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMissions(false);
  }, [fetchMissions]);

  // Poll after each completed request (no overlap), slower when idle, paused while the tab is hidden.
  useEffect(() => {
    let timer: number | null = null;
    let stopped = false;
    const schedule = () => {
      if (stopped) return;
      timer = window.setTimeout(async () => {
        if (!document.hidden) await fetchMissions(true);
        schedule();
      }, hasRunning ? 3000 : 10000);
    };
    schedule();
    const onResume = () => {
      if (!document.hidden) void fetchMissions(true);
    };
    document.addEventListener('visibilitychange', onResume);
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [hasRunning, fetchMissions]);

  useEffect(() => {
    if (!hasRunning) return;
    const tick = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [hasRunning]);

  useEffect(() => {
    return () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => undefined);
      }
    };
  }, []);

  const toggleWakeLock = async () => {
    if (wakeActive && wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => undefined);
      wakeLockRef.current = null;
      setWakeActive(false);
      return;
    }
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener: (e: string, cb: () => void) => void }> };
    };
    if (!nav.wakeLock) {
      notify('Screen Wake Lock is not supported in this browser; keep screen awake via OS settings.', 'info');
      return;
    }
    try {
      const sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener('release', () => setWakeActive(false));
      wakeLockRef.current = sentinel;
      setWakeActive(true);
      notify('Screen Wake Lock enabled for long run.', 'success');
    } catch {
      notify('Could not acquire Wake Lock (browser blocked or tab hidden).', 'error');
    }
  };

  const upsertMission = (m: AgentMission) => {
    setMissions((prev) => {
      const rest = prev.filter((x) => x.id !== m.id);
      return [m, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    });
    setSelectedId(m.id);
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const resp = await fetch('/api/ai/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || undefined,
          goal: goal.trim(),
          containerId: targetContainer,
          availableContainers: containers.map((c) => c.id),
          powerMode,
          maxParallelTools,
          durationBudgetMinutes: durationMinutes,
          maxSteps,
          stepDelaySeconds: stepDelaySec,
          compactEvery,
          autoStart: true,
        }),
      });
      const data = (await resp.json()) as { mission?: AgentMission; error?: string };
      if (!resp.ok || !data.mission) throw new Error(data.error ?? 'Could not launch mission.');
      upsertMission(data.mission);
      setTitle('');
      setGoal('');
      setShowComposer(false);
      setDetailTab('timeline');
      notify(`Mission started (${durationMinutes >= 60 ? `${durationMinutes / 60}h` : `${durationMinutes}m`} budget).`, 'success');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Launch failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleControl = async (id: string, command: 'start' | 'pause' | 'resume' | 'stop' | 'step_now') => {
    setBusy(true);
    setError('');
    try {
      const resp = await fetch(`/api/ai/missions/${encodeURIComponent(id)}/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      });
      const data = (await resp.json()) as { mission?: AgentMission; error?: string };
      if (!resp.ok || !data.mission) throw new Error(data.error ?? 'Control failed.');
      upsertMission(data.mission);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Control failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePowerSwitch = async (id: string, nextMode: MissionPowerMode) => {
    setBusy(true);
    try {
      const resp = await fetch(`/api/ai/missions/${encodeURIComponent(id)}/power`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ powerMode: nextMode }),
      });
      const data = (await resp.json()) as { mission?: AgentMission; error?: string };
      if (!resp.ok || !data.mission) throw new Error(data.error ?? 'Failed to switch mode.');
      upsertMission(data.mission);
      notify(`Switched mission to ${nextMode.toUpperCase()} mode.`, 'success');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Power switch failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !steerText.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const resp = await fetch(`/api/ai/missions/${encodeURIComponent(selected.id)}/steer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: steerText.trim(), resumeIfPaused: true }),
      });
      const data = (await resp.json()) as { mission?: AgentMission; error?: string };
      if (!resp.ok || !data.mission) throw new Error(data.error ?? 'Could not send steering note.');
      upsertMission(data.mission);
      setSteerText('');
      notify('Guidance queued for next agent step.', 'success');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Steer failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      await fetch(`/api/ai/missions/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setMissions((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) setSelectedId(null);
      notify('Mission deleted.', 'info');
    } catch {
      notify('Failed to delete mission.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const syncPendingActions = async (mission: AgentMission) => {
    const pending = mission.queuedBrowserActions.filter((a) => !a.applied);
    if (!pending.length) return;
    executeUnifiedAgentActions(pending, {
      defaultContainerId: mission.containerId || 'G1',
      addContainer,
      setActiveProfileFilter,
      openTab,
      closeProfileTabs,
      addBookmark,
      addBlockDomain,
      addExtension,
      updateBrowserSettings,
      addDownload,
      addMediaJob,
      addMacro,
      addOfflineDoc,
      addClip,
      saveSessionSnapshot,
    });
    const appliedIds = pending.map((a) => a.id);

    try {
      const resp = await fetch(`/api/ai/missions/${encodeURIComponent(mission.id)}/ack-actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionIds: appliedIds }),
      });
      const data = (await resp.json()) as { mission?: AgentMission };
      if (data.mission) upsertMission(data.mission);
      notify(`Synced ${appliedIds.length} action(s) to Cyberdeck workspace.`, 'success');
    } catch {
      notify('Applied locally; failed to acknowledge on server.', 'error');
    }
  };

  const buildMarkdownReport = (m: AgentMission): string => {
    const lines = [
      `# ${m.title}`,
      '',
      `- Status: ${m.status}`,
      `- Steps: ${m.stepCount} / ${m.maxSteps}`,
      `- Elapsed: ${formatDuration(m.elapsedRunMs)} / ${m.durationBudgetMinutes} min`,
      `- Goal: ${m.goal}`,
      '',
    ];
    if (m.finalReport) {
      lines.push('## Executive Report', '', m.finalReport, '');
    }
    if (m.plan.length) {
      lines.push('## Plan', ...m.plan.map((p) => `- [${p.status === 'done' ? 'x' : ' '}] (${p.status}) ${p.text}`), '');
    }
    if (m.findings.length) {
      lines.push('## Saved Findings', '');
      for (const f of m.findings) {
        lines.push(`### [${f.category}] ${f.title}`, f.url ? `Source: ${f.url}` : '', '', f.content, '');
      }
    }
    if (m.workingMemory) {
      lines.push('## Working Memory Digest', '', m.workingMemory, '');
    }
    return lines.join('\n');
  };

  const downloadReport = (m: AgentMission) => {
    const md = buildMarkdownReport(m);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${m.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'mission-report'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pendingActionCount = selected ? selected.queuedBrowserActions.filter((a) => !a.applied).length : 0;
  const nextStepCountdownSec =
    selected && selected.status === 'running' && selected.nextStepAt
      ? Math.max(0, Math.ceil((selected.nextStepAt - nowTick) / 1000))
      : null;

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Autonomous Long-Run Missions</h3>
          <p className="text-xs text-[#8B9BB0]">
            Runs server-side step by step for hours with disk checkpoints, memory compaction, retry backoff, and live steering.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleWakeLock}
            className={`h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border transition-colors ${
              wakeActive
                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/60 text-[#FDE68A]'
                : 'bg-[#0D1117] border-[#1E2736] text-[#9BA8BA] hover:text-white'
            }`}
            title="Prevent device screen from sleeping while this tab stays open"
          >
            <Sun className="w-3.5 h-3.5" />
            {wakeActive ? 'Awake On' : 'Keep Awake'}
          </button>
          <button
            type="button"
            onClick={() => void fetchMissions(false)}
            className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#9BA8BA] hover:text-white bg-[#0D1117] border border-[#1E2736] rounded-lg"
            title="Refresh missions"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowComposer((s) => !s)}
            className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> New Mission
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA] flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-[#FCA5A5] hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* New Mission Composer */}
      {showComposer && (
        <form onSubmit={handleLaunch} className="deck-surface rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Launch Long-Running Mission</span>
            <div className="flex flex-wrap gap-1.5">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => {
                    setTitle(tpl.label);
                    setGoal(tpl.goal);
                    setDurationMinutes(tpl.minutes);
                    setMaxSteps(tpl.maxSteps);
                    setStepDelaySec(tpl.delay);
                  }}
                  className="px-2 py-1 text-[11px] text-[#9BA8BA] hover:text-white bg-[#0A0E14] border border-[#1E2736] rounded-md"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Mission title (optional)"
              className="md:col-span-2 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE]"
            />
            <select
              value={targetContainer}
              onChange={(e) => setTargetContainer(e.target.value)}
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs font-mono text-[#22D3EE] outline-none"
            >
              {containers.map((c) => (
                <option key={c.id} value={c.id}>
                  Profile: {c.id}
                </option>
              ))}
            </select>
          </div>

          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Describe the long-term mission (e.g., research a topic thoroughly across web, GitHub, and HN over 4 hours, verify links, save structured findings, queue bookmarks for GhostShell, and compile a final report)..."
            rows={3}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-sm text-white placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE]"
            required
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1">
                <span className="text-[#5C6B80]">Mode:</span>
                {(['economy', 'balanced', 'max'] as const).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => {
                      setPowerMode(pm);
                      setMaxParallelTools(pm === 'max' ? 5 : 4);
                    }}
                    className={`px-2 py-1 rounded font-mono text-[11px] capitalize border ${
                      powerMode === pm
                        ? 'bg-[#132230] border-[#10B981] text-[#10B981]'
                        : 'bg-[#06080B] border-[#1E2736] text-[#8B9BB0] hover:text-white'
                    }`}
                    title={pm === 'economy' ? 'Lowest token cost + 4x parallel batching' : pm === 'max' ? '5x parallel tools + deepest page reads' : 'Balanced depth, speed & token savings'}
                  >
                    {pm === 'economy' ? 'Eco' : pm === 'max' ? 'Max 5x' : 'Balanced 4x'}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[#5C6B80]">Budget:</span>
                {DURATION_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setDurationMinutes(p.minutes);
                      setMaxSteps(p.defaultSteps);
                    }}
                    className={`px-2 py-1 rounded font-mono text-[11px] border ${
                      durationMinutes === p.minutes
                        ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]'
                        : 'bg-[#06080B] border-[#1E2736] text-[#8B9BB0] hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-1.5 text-[#8B9BB0]">
                Max steps
                <input
                  type="number"
                  min={3}
                  max={500}
                  value={maxSteps}
                  onChange={(e) => setMaxSteps(Number(e.target.value) || 60)}
                  className="w-16 bg-[#06080B] border border-[#1E2736] rounded px-2 py-1 text-[11px] font-mono text-white outline-none"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#8B9BB0]">
                Pace (s)
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={stepDelaySec}
                  onChange={(e) => setStepDelaySec(Number(e.target.value) || 25)}
                  className="w-14 bg-[#06080B] border border-[#1E2736] rounded px-2 py-1 text-[11px] font-mono text-white outline-none"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#8B9BB0]" title="Auto-compress older steps into Working Memory every N steps">
                Compact /
                <input
                  type="number"
                  min={4}
                  max={25}
                  value={compactEvery}
                  onChange={(e) => setCompactEvery(Number(e.target.value) || 8)}
                  className="w-12 bg-[#06080B] border border-[#1E2736] rounded px-2 py-1 text-[11px] font-mono text-white outline-none"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={busy || !goal.trim()}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Start Parallel Run
            </button>
          </div>
          <p className="text-[11px] text-[#5C6B80]">
            State saves to disk (<span className="font-mono text-[#9BA8BA]">.cyberdeck/agent-missions.json</span>). Uses server <span className="font-mono text-[#9BA8BA]">GEMINI_API_KEY</span> with automatic backoff on rate limits and public-web SSRF protection.
          </p>
        </form>
      )}

      {/* Main Split: Mission List + Live Control Room */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Sidebar: Mission Queue */}
        <aside className="xl:col-span-4 deck-surface rounded-xl overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[#1E2736] flex items-center justify-between text-xs">
            <span className="font-semibold text-white">Missions ({missions.length})</span>
            <span className="font-mono text-[11px] text-[#5C6B80]">
              {missions.filter((m) => m.status === 'running').length} active
            </span>
          </div>

          {loading ? (
            <div className="p-6 text-center text-xs text-[#8B9BB0] inline-flex items-center justify-center gap-2 w-full">
              <Loader2 className="w-4 h-4 animate-spin text-[#22D3EE]" /> Loading missions...
            </div>
          ) : missions.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5C6B80]">
              No long-running missions yet. Launch one above to run autonomously across hours.
            </div>
          ) : (
            <div className="divide-y divide-[#1E2736] max-h-[540px] overflow-y-auto">
              {missions.map((m) => {
                const st = statusMeta(m.status);
                const isSel = selected?.id === m.id;
                const pct = Math.min(100, Math.round((m.stepCount / Math.max(1, m.maxSteps)) * 100));
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedId(m.id)}
                    className={`w-full text-left px-3.5 py-3 transition-colors space-y-1.5 ${
                      isSel ? 'bg-[#111924]' : 'hover:bg-[#0D131B]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">{m.title}</span>
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-mono shrink-0 ${st.colorClass}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${st.dotClass}`} />
                        {st.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#5C6B80] tabular-nums">
                      <span>
                        Step {m.stepCount}/{m.maxSteps} · {m.findings.length} findings
                      </span>
                      <span>{formatDuration(m.elapsedRunMs)}</span>
                    </div>
                    <div className="h-1 bg-[#06080B] rounded-full overflow-hidden">
                      <div className="h-full bg-[#22D3EE]" style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Termux / Linux Keep-Alive Command */}
          <div className="px-3.5 py-3 border-t border-[#1E2736] bg-[#080B10] space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8B9BB0] font-medium">Overnight Linux / Termux Keep-Alive</span>
              <button
                type="button"
                onClick={() => copyText('termux-wake-lock && nohup npm start > cyberdeck.log 2>&1 &', 'Keep-alive command copied')}
                className="text-[#22D3EE] hover:underline inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
            </div>
            <p className="font-mono text-[10px] text-[#5C6B80] break-all">
              termux-wake-lock &amp;&amp; nohup npm start &gt; cyberdeck.log 2&gt;&amp;1 &amp;
            </p>
          </div>
        </aside>

        {/* Main Detail & Control Room */}
        <section className="xl:col-span-8 deck-surface rounded-xl overflow-hidden">
          {!selected ? (
            <div className="p-10 text-center space-y-2">
              <Activity className="w-6 h-6 text-[#5C6B80] mx-auto" />
              <p className="text-sm text-white font-medium">Select or launch a mission</p>
              <p className="text-xs text-[#8B9BB0]">
                The agent loops on the server: plan → search/read public web → save findings → compact memory → repeat.
              </p>
            </div>
          ) : (
            <div>
              {/* Mission Header */}
              <div className="p-4 border-b border-[#1E2736] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-semibold text-white truncate">{selected.title}</h4>
                      <span className={`inline-flex items-center gap-1.5 text-xs font-mono ${statusMeta(selected.status).colorClass}`}>
                        <span className={`w-2 h-2 rounded-full ${statusMeta(selected.status).dotClass}`} />
                        {statusMeta(selected.status).label}
                      </span>
                    </div>
                    <p className="text-xs text-[#8B9BB0] leading-relaxed">{selected.goal}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {selected.status === 'running' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleControl(selected.id, 'pause')}
                        className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium bg-[#F59E0B]/15 border border-[#F59E0B]/50 text-[#FDE68A] rounded-lg"
                      >
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </button>
                    ) : (selected.status === 'paused' || selected.status === 'idle' || selected.status === 'awaiting_input' || selected.status === 'error') ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleControl(selected.id, 'resume')}
                        className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium bg-[#10B981] hover:bg-[#059669] text-[#04140E] rounded-lg"
                      >
                        <Play className="w-3.5 h-3.5" /> Resume
                      </button>
                    ) : null}

                    {selected.status !== 'completed' && selected.status !== 'stopped' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleControl(selected.id, 'step_now')}
                          className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
                          title="Run next step immediately"
                        >
                          <FastForward className="w-3.5 h-3.5" /> Step
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleControl(selected.id, 'stop')}
                          className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#FCA5A5] bg-[#1D1215] border border-[#3B1D22] rounded-lg"
                          title="Stop mission"
                        >
                          <Square className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadReport(selected)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
                      title="Download Markdown report"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        addOfflineDoc({
                          title: `Mission: ${selected.title}`,
                          category: 'Reference',
                          content: buildMarkdownReport(selected),
                        });
                        notify('Saved mission report to Blackout Core Offline Docs.', 'success');
                      }}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
                      title="Save report to Offline Docs"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(selected.id)}
                      className="h-8 px-2 text-[#5C6B80] hover:text-[#EF4444] rounded-lg hover:bg-[#18202C]"
                      title="Delete mission"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Live Telemetry & Token Efficiency Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2">
                    <div className="text-[11px] text-[#5C6B80]">Tools / Budget</div>
                    <div className="font-mono font-semibold text-white tabular-nums">
                      {selected.stepCount} / {selected.maxSteps}
                    </div>
                  </div>
                  <div className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2">
                    <div className="text-[11px] text-[#5C6B80]">Elapsed / Budget</div>
                    <div className="font-mono font-semibold text-white tabular-nums">
                      {formatDuration(selected.elapsedRunMs)} / {selected.durationBudgetMinutes >= 60 ? `${selected.durationBudgetMinutes / 60}h` : `${selected.durationBudgetMinutes}m`}
                    </div>
                  </div>
                  <div className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2">
                    <div className="text-[11px] text-[#5C6B80]">Next Batch</div>
                    <div className="font-mono font-semibold text-[#22D3EE] tabular-nums inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {nextStepCountdownSec !== null ? (nextStepCountdownSec === 0 ? 'Running...' : `${nextStepCountdownSec}s`) : `${selected.stepDelaySeconds}s pace`}
                    </div>
                  </div>
                  <div className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2">
                    <div className="text-[11px] text-[#5C6B80]">Power Mode</div>
                    <div className="flex items-center gap-1 mt-0.5">
                      {(['economy', 'balanced', 'max'] as const).map((pm) => (
                        <button
                          key={pm}
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePowerSwitch(selected.id, pm)}
                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] capitalize ${
                            (selected.powerMode ?? 'balanced') === pm
                              ? 'bg-[#10B981]/20 text-[#10B981]'
                              : 'text-[#5C6B80] hover:text-white'
                          }`}
                        >
                          {pm === 'economy' ? 'Eco' : pm === 'max' ? 'Max' : 'Bal'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {selected.telemetry && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#8B9BB0] px-1 tabular-nums">
                    <span>LLM calls: <strong className="text-white">{selected.telemetry.llmCalls}</strong></span>
                    <span>Parallel saved: <strong className="text-[#10B981]">{selected.telemetry.estSavedCalls} calls</strong></span>
                    <span>Cache/dedupe: <strong className="text-[#22D3EE]">{selected.telemetry.cacheHits + selected.telemetry.dedupedActions}</strong></span>
                    <span>Watch skips: <strong className="text-[#22D3EE]">{selected.telemetry.watchUnchangedSkips}</strong></span>
                    <span>Est. tokens: <strong className="text-white">{((selected.telemetry.estInputTokens + selected.telemetry.estOutputTokens) / 1000).toFixed(1)}k</strong></span>
                  </div>
                )}

                {/* Human Checkpoint / Error Alerts */}
                {selected.status === 'awaiting_input' && selected.pendingQuestion && (
                  <div className="p-3 rounded-lg bg-[#231B0E] border border-[#59411A] text-xs text-[#FDE68A] space-y-1">
                    <div className="font-semibold">Agent Checkpoint — Waiting for your reply</div>
                    <p>{selected.pendingQuestion}</p>
                  </div>
                )}

                {selected.lastError && selected.status !== 'completed' && (
                  <div className="p-2.5 rounded-lg bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">
                    {selected.lastError}
                  </div>
                )}

                {/* Pending Browser Actions Banner */}
                {pendingActionCount > 0 && (
                  <div className="p-2.5 rounded-lg bg-[#0D1E28] border border-[#22D3EE]/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#BAE6FD]">
                      Agent queued <strong className="text-white">{pendingActionCount}</strong> browser/workspace action(s) (tabs, bookmarks, media, or notes).
                    </span>
                    <button
                      type="button"
                      onClick={() => void syncPendingActions(selected)}
                      className="px-3 py-1 bg-[#22D3EE] text-[#06080B] font-medium rounded-md hover:bg-[#38BDF8]"
                    >
                      Sync to Workspace
                    </button>
                  </div>
                )}

                {/* Live Steering Input */}
                <form onSubmit={handleSteer} className="flex gap-2">
                  <div className="flex-1 flex items-center gap-2 bg-[#06080B] border border-[#1E2736] focus-within:border-[#22D3EE] rounded-lg px-3 h-9">
                    <MessageSquare className="w-3.5 h-3.5 text-[#5C6B80] shrink-0" />
                    <input
                      value={steerText}
                      onChange={(e) => setSteerText(e.target.value)}
                      placeholder={
                        selected.status === 'awaiting_input'
                          ? 'Answer the agent question to resume...'
                          : 'Send live guidance mid-run (e.g., "Focus on Termux scripts, finish report soon")'
                      }
                      className="flex-1 bg-transparent text-xs text-white placeholder:text-[#5C6B80] outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !steerText.trim()}
                    className="h-9 px-3 text-xs font-medium bg-[#132230] border border-[#22D3EE]/40 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    {selected.status === 'awaiting_input' ? 'Reply & Resume' : 'Steer'}
                  </button>
                </form>
              </div>

              {/* Detail Sub-tabs */}
              <div className="px-4 py-2 border-b border-[#1E2736] flex items-center gap-1 overflow-x-auto bg-[#080B10]">
                {(
                  [
                    { id: 'timeline', label: `Timeline (${selected.steps.length})` },
                    { id: 'memory', label: `Plan & Memory (${selected.plan.length})` },
                    { id: 'findings', label: `Findings (${selected.findings.length})` },
                    { id: 'actions', label: `Browser Actions (${selected.queuedBrowserActions.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                      detailTab === t.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Detail Content */}
              <div className="p-4 max-h-[500px] overflow-y-auto space-y-3">
                {detailTab === 'timeline' && (
                  <>
                    {selected.finalReport && (
                      <div className="p-4 rounded-xl bg-[#0B1720] border border-[#22D3EE]/40 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#22D3EE] inline-flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5" /> Final Executive Report
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(selected.finalReport, 'Report copied')}
                            className="text-xs text-[#22D3EE] hover:underline"
                          >
                            Copy
                          </button>
                        </div>
                        <pre className="text-xs font-sans text-[#E6EDF3] whitespace-pre-wrap leading-relaxed">
                          {selected.finalReport}
                        </pre>
                      </div>
                    )}

                    {selected.steps.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[#5C6B80]">
                        Waiting for step #1 to finish...
                      </div>
                    ) : (
                      <div className="divide-y divide-[#1E2736]">
                        {[...selected.steps].reverse().map((s) => (
                          <div key={s.index} className="py-3 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                {s.ok ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                                )}
                                <span className="font-mono text-[#22D3EE]">#{s.index}</span>
                                <span className="font-semibold text-white">{s.action}</span>
                                {s.batchSize && s.batchSize > 1 && (
                                  <span className="font-mono text-[10px] text-[#10B981]">×{s.batchSize}∥</span>
                                )}
                                {s.cached && (
                                  <span className="font-mono text-[10px] text-[#22D3EE]">cache</span>
                                )}
                                {s.target && (
                                  <span className="font-mono text-[11px] text-[#8B9BB0] truncate max-w-[260px]">
                                    {s.target}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-[11px] text-[#5C6B80] tabular-nums">
                                {s.durationMs}ms · {new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-xs text-[#9BA8BA] italic pl-5">{s.thought}</p>
                            <pre className="pl-5 text-[11px] font-mono text-[#C9D4E0] whitespace-pre-wrap break-words max-h-36 overflow-y-auto">
                              {s.summary}
                            </pre>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {detailTab === 'memory' && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <h5 className="text-xs font-semibold text-white">Live Checklist</h5>
                      {selected.plan.length === 0 ? (
                        <p className="text-xs text-[#5C6B80]">No checklist saved yet.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {selected.plan.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg bg-[#06080B] border border-[#1E2736]"
                            >
                              <span
                                className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded ${
                                  item.status === 'done'
                                    ? 'bg-[#10B981]/15 text-[#10B981]'
                                    : item.status === 'doing'
                                    ? 'bg-[#22D3EE]/15 text-[#22D3EE]'
                                    : 'bg-[#1E2736] text-[#8B9BB0]'
                                }`}
                              >
                                {item.status}
                              </span>
                              <span className={item.status === 'done' ? 'text-[#8B9BB0] line-through' : 'text-[#E6EDF3]'}>
                                {item.text}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h5 className="text-xs font-semibold text-white">
                        Compacted Working Memory (auto-refreshed every {selected.compactEvery} steps)
                      </h5>
                      <pre className="p-3 rounded-lg bg-[#06080B] border border-[#1E2736] text-xs font-sans text-[#D0D9E4] whitespace-pre-wrap leading-relaxed">
                        {selected.workingMemory || 'Memory digest will appear automatically after the first compaction cycle.'}
                      </pre>
                    </div>

                    {selected.steering.length > 0 && (
                      <div className="space-y-1.5">
                        <h5 className="text-xs font-semibold text-white">User Steering Log</h5>
                        {selected.steering.map((st) => (
                          <div key={st.id} className="text-xs px-3 py-2 rounded-lg bg-[#06080B] border border-[#1E2736] flex items-center justify-between gap-2">
                            <span className="text-[#E6EDF3]">{st.text}</span>
                            <span className="font-mono text-[10px] text-[#5C6B80] shrink-0">
                              {st.consumed ? 'Applied' : 'Pending'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'findings' && (
                  selected.findings.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#5C6B80]">
                      No findings saved yet. The agent saves key discoveries here continuously.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {selected.findings.map((f) => {
                        const safe = sanitizeHttpUrl(f.url);
                        return (
                          <article key={f.id} className="p-3.5 rounded-xl bg-[#06080B] border border-[#1E2736] space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-mono text-[10px] uppercase text-[#22D3EE] mr-2">[{f.category}]</span>
                                <span className="text-xs font-semibold text-white">{f.title}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => copyText(f.content, 'Finding copied')}
                                  className="text-[#8B9BB0] hover:text-white"
                                >
                                  Copy
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    addOfflineDoc({
                                      title: f.title,
                                      category: 'Reference',
                                      content: f.url ? `Source: ${f.url}\n\n${f.content}` : f.content,
                                    });
                                    notify('Saved finding to Offline Docs.', 'success');
                                  }}
                                  className="text-[#22D3EE] hover:underline"
                                >
                                  Save Doc
                                </button>
                              </div>
                            </div>
                            {safe && (
                              <a
                                href={safe}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-mono text-[#5C6B80] hover:text-[#22D3EE] break-all"
                              >
                                <Globe className="w-3 h-3 shrink-0" /> {safe}
                              </a>
                            )}
                            <pre className="text-xs font-sans text-[#D0D9E4] whitespace-pre-wrap leading-relaxed">
                              {f.content}
                            </pre>
                          </article>
                        );
                      })}
                    </div>
                  )
                )}

                {detailTab === 'actions' && (
                  selected.queuedBrowserActions.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#5C6B80]">
                      No browser actions queued yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {pendingActionCount > 0 && (
                        <div className="flex justify-end pb-1">
                          <button
                            type="button"
                            onClick={() => void syncPendingActions(selected)}
                            className="h-8 px-3 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg hover:bg-[#38BDF8]"
                          >
                            Apply All Pending ({pendingActionCount})
                          </button>
                        </div>
                      )}
                      {selected.queuedBrowserActions.map((act) => (
                        <div
                          key={act.id}
                          className="p-3 rounded-lg bg-[#06080B] border border-[#1E2736] flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="text-white font-medium truncate">{act.title}</div>
                            <div className="font-mono text-[11px] text-[#5C6B80] truncate">
                              {act.type} · {act.containerId} {act.url || act.query || ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`font-mono text-[11px] ${act.applied ? 'text-[#10B981]' : 'text-[#F59E0B]'}`}>
                              {act.applied ? 'Synced' : 'Pending'}
                            </span>
                            {act.applied && (act.type === 'open_tab' || act.type === 'search_web' || act.type === 'search_youtube') && (
                              <button
                                type="button"
                                onClick={() => setActiveModule('ghostshell')}
                                className="text-[#22D3EE] hover:underline inline-flex items-center gap-1 text-[11px]"
                              >
                                View <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
