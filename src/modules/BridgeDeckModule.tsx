import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Flame,
  Lock,
  Pause,
  Play,
  Plus,
  Power,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { MODULE_REGISTRY } from '../modules/registry';
import { ModuleIcon } from '../components/ModuleIcon';

export function BridgeDeckModule() {
  const {
    containers,
    tabs,
    setActiveTabId,
    setActiveProfileFilter,
    setActiveModule,
    browserSettings,
    openTab,
    closeTab,
    macros,
    addMacro,
    removeMacro,
    runMacro,
    vaultUnlocked,
    clips,
    blocklist,
    mediaQueue,
    killSwitchFrozen,
    toggleKillSwitch,
    triggerPanicLock,
    notify,
  } = useDeck();

  const [showMacroForm, setShowMacroForm] = useState(false);
  const [macroName, setMacroName] = useState('');
  const [macroDesc, setMacroDesc] = useState('');
  const [macroSteps, setMacroSteps] = useState('');
  const [macroTarget, setMacroTarget] = useState('G1');

  // Local Scratchpad & Focus Session Timer
  const [scratchpad, setScratchpad] = useState(() => {
    try {
      return localStorage.getItem('cyberdeck.scratchpad.v1') ?? '';
    } catch {
      return '';
    }
  });
  const [timerSec, setTimerSec] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('cyberdeck.scratchpad.v1', scratchpad);
      } catch {
        notify('Could not save the scratchpad (browser storage is full).', 'error');
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [scratchpad, notify]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setTimerSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const formatTimer = (s: number) => {
    const m = Math.floor(s / 60).toString().padStart(2, '0');
    const sec = (s % 60).toString().padStart(2, '0');
    return `${m}:${sec}`;
  };

  const handleCreateMacro = (e: React.FormEvent) => {
    e.preventDefault();
    if (!macroName.trim()) return;
    addMacro({
      name: macroName.trim(),
      description: macroDesc.trim() || 'Custom chained workflow.',
      steps: macroSteps
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      targetContainerId: macroTarget,
      delaySeconds: '2-5s',
      enabled: true,
    });
    setMacroName('');
    setMacroDesc('');
    setMacroSteps('');
    setShowMacroForm(false);
  };

  const getContainer = (id: string) => containers.find((c) => c.id === id);

  return (
    <div className="space-y-6">
      {/* Compact Command Banner & Global Kill-Switch */}
      <section className="deck-surface rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="font-display text-xl lg:text-2xl font-semibold text-white tracking-tight text-balance">
            Modular Command Deck
          </h2>
          <p className="text-sm text-[#8B9BB0]">
            Manage isolated container profiles, encrypted credentials, clipboard memory, DNS checks, and offline guides from one workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openTab('Burner', { burner: true, title: 'Burner Session', url: 'https://html.duckduckgo.com/html/' })}
            className="h-9 px-3.5 inline-flex items-center gap-2 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#EF4444]/60 text-[#E6EDF3] rounded-lg transition-colors whitespace-nowrap"
          >
            <Flame className="w-3.5 h-3.5 text-[#EF4444]" />
            Burner Tab
          </button>
          <button
            type="button"
            onClick={toggleKillSwitch}
            className={`h-9 px-3.5 inline-flex items-center gap-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
              killSwitchFrozen
                ? 'bg-[#F59E0B]/15 border-[#F59E0B] text-[#FDE68A]'
                : 'bg-[#131922] border-[#1E2736] hover:border-[#F59E0B]/60 text-[#E6EDF3]'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {killSwitchFrozen ? 'Resume Controls' : 'Pause Agents'}
          </button>
          <button
            type="button"
            onClick={triggerPanicLock}
            className="h-9 px-3.5 inline-flex items-center gap-2 text-xs font-medium bg-[#EF4444] hover:bg-[#DC2626] text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            Panic Lock
          </button>
        </div>
      </section>

      {/* Clean Single-Level Key Metrics Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">Open Tabs</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{tabs.length}</span>
            <span className="text-xs text-[#5C6B80]">{containers.length} profiles</span>
          </div>
        </div>
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">Blackbox Vault</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className={`font-mono text-2xl font-semibold ${vaultUnlocked ? 'text-[#10B981]' : 'text-white'}`}>
              {vaultUnlocked ? 'Open' : 'Locked'}
            </span>
            <span className="text-xs text-[#5C6B80]">AES-256</span>
          </div>
        </div>
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">Memory Bank</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{clips.length}/20</span>
            <span className="text-xs text-[#5C6B80]">rolling clips</span>
          </div>
        </div>
        <div className="deck-surface rounded-xl p-4">
          <div className="text-xs text-[#8B9BB0]">Shield Blocklist</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{blocklist.length}</span>
            <span className="text-xs text-[#5C6B80]">{mediaQueue.length} media jobs</span>
          </div>
        </div>
      </section>

      {/* Main Split: Active Container Tab Matrix & Automation Macros */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Live Tab Grid */}
        <section className="xl:col-span-7 deck-surface rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#1E2736] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Active Container Tabs</h3>
              <p className="text-xs text-[#8B9BB0]">Color-coded sessions across your isolated browser profiles</p>
            </div>
            <button
              type="button"
              onClick={() => openTab('G1', { title: 'New Workspace Tab', url: browserSettings.homepageUrl })}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#22D3EE] hover:bg-[#131D29] border border-[#1E2736] rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> New Tab
            </button>
          </div>

          {tabs.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-[#8B9BB0] mb-3">No active container tabs.</p>
              <button
                type="button"
                onClick={() => openTab('G1', { title: 'Gmail 1', url: 'https://mail.google.com' })}
                className="px-4 py-2 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg hover:bg-[#38BDF8]"
              >
                Open First Tab
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#1E2736]">
              {tabs.map((tab) => {
                const c = getContainer(tab.containerId);
                return (
                  <div
                    key={tab.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#11161F] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveProfileFilter(tab.containerId);
                        setActiveTabId(tab.id);
                        setActiveModule('ghostshell');
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-3"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: tab.burner ? '#EF4444' : c?.color ?? '#22D3EE' }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-white truncate">{tab.title}</div>
                        <div className="text-xs font-mono text-[#5C6B80] truncate">
                          {tab.containerId} · {tab.routing} · {tab.url}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="hidden sm:inline text-xs text-[#8B9BB0]">{tab.userAgent}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProfileFilter(tab.containerId);
                          setActiveTabId(tab.id);
                          setActiveModule('ghostshell');
                        }}
                        className="p-1.5 text-[#8B9BB0] hover:text-[#22D3EE] rounded hover:bg-[#18202C]"
                        title="Open tab"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => closeTab(tab.id)}
                        className="p-1.5 text-[#5C6B80] hover:text-[#EF4444] rounded hover:bg-[#18202C]"
                        title="Close tab"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Automation Macro Builder */}
        <section className="xl:col-span-5 deck-surface rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#1E2736] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Automation Macros</h3>
              <p className="text-xs text-[#8B9BB0]">Chain tabs, media commands, and AI steps</p>
            </div>
            <button
              type="button"
              onClick={() => setShowMacroForm((s) => !s)}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#E6EDF3] hover:bg-[#18202C] border border-[#1E2736] rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>

          {showMacroForm && (
            <form onSubmit={handleCreateMacro} className="p-4 border-b border-[#1E2736] bg-[#0A0E14] space-y-2.5">
              <input
                value={macroName}
                onChange={(e) => setMacroName(e.target.value)}
                placeholder="Macro name (e.g., Daily Research Sweep)"
                className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
                required
              />
              <input
                value={macroDesc}
                onChange={(e) => setMacroDesc(e.target.value)}
                placeholder="Short description"
                className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
              />
              <div className="flex flex-wrap items-center gap-1">
                {[
                  { label: '+ open', snippet: 'open https://news.ycombinator.com' },
                  { label: '+ search', snippet: 'search open source ai tools' },
                  { label: '+ yt', snippet: 'yt linux cyberdeck' },
                  { label: '+ social', snippet: 'social reddit selfhosted' },
                  { label: '+ bookmark', snippet: 'bookmark HN | https://news.ycombinator.com' },
                  { label: '+ snapshot', snippet: 'snapshot Daily Stack' },
                  { label: '+ copilot', snippet: 'copilot Summarize top trends' },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => setMacroSteps((prev) => (prev ? `${prev}\n${chip.snippet}` : chip.snippet))}
                    className="px-2 py-0.5 text-[10px] font-mono bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#9BA8BA] hover:text-white rounded"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <textarea
                value={macroSteps}
                onChange={(e) => setMacroSteps(e.target.value)}
                placeholder="Executable steps (one per line): open <url>, search <q>, yt <q>, social reddit <q>, snapshot <name>, copilot <task>"
                rows={3}
                className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE] resize-y"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={macroTarget}
                  onChange={(e) => setMacroTarget(e.target.value)}
                  className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
                >
                  {containers.map((c) => (
                    <option key={c.id} value={c.id}>
                      Target: {c.id}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium text-xs rounded-lg transition-colors"
                >
                  Save Macro
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-[#1E2736]">
            {macros.map((macro) => (
              <div key={macro.id} className="p-4 hover:bg-[#11161F] transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-sm font-medium text-white">{macro.name}</h4>
                    <p className="text-xs text-[#8B9BB0] mt-0.5">{macro.description}</p>
                    {macro.steps.length > 0 && (
                      <div className="mt-1.5 space-y-0.5">
                        {macro.steps.slice(0, 3).map((st, idx) => (
                          <div key={idx} className="text-[11px] font-mono text-[#9BA8BA] truncate">
                            {idx + 1}. {st}
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-[11px] font-mono text-[#5C6B80] mt-1.5">
                      Profile {macro.targetContainerId} · {macro.steps.length} step{macro.steps.length === 1 ? '' : 's'}
                      {macro.lastRunAt ? ` · Ran ${new Date(macro.lastRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => runMacro(macro.id)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg hover:border-[#22D3EE] transition-colors"
                    >
                      <Play className="w-3 h-3" /> Run
                    </button>
                    <button
                      type="button"
                      onClick={() => removeMacro(macro.id)}
                      className="p-1.5 text-[#5C6B80] hover:text-[#EF4444] rounded hover:bg-[#18202C]"
                      title="Delete macro"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Scratchpad & Focus Session Timer */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 deck-surface rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Quick Scratchpad</h3>
            <span className="text-[11px] font-mono text-[#5C6B80]">Saved locally · Alt+1..0 switches modules</span>
          </div>
          <textarea
            value={scratchpad}
            onChange={(e) => setScratchpad(e.target.value)}
            placeholder="Jot down IPs, commands, TODOs, or snippets..."
            rows={4}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-[#E6EDF3] placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE]"
          />
        </div>

        <div className="lg:col-span-4 deck-surface rounded-xl p-4 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Focus Timer</h3>
            <p className="text-xs text-[#8B9BB0] mt-0.5">Deep-work session countdown</p>
          </div>
          <div className="font-mono text-4xl font-semibold text-[#22D3EE] tabular-nums tracking-tight">
            {formatTimer(timerSec)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="flex-1 h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] rounded-lg"
            >
              {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {timerRunning ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerSec(25 * 60);
              }}
              className="h-9 px-2.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE]"
              title="Reset 25m"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerSec(50 * 60);
              }}
              className="h-9 px-2.5 text-xs font-mono text-[#8B9BB0] bg-[#131922] border border-[#1E2736] rounded-lg hover:text-white"
            >
              50m
            </button>
          </div>
        </div>
      </section>

      {/* Modular Launcher Grid */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-white">Installed Modules</h3>
          <span className="text-xs text-[#5C6B80] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" /> Local-first architecture
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MODULE_REGISTRY.filter((m) => m.id !== 'bridge').map((mod) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => setActiveModule(mod.id)}
              className="deck-surface rounded-xl p-4 text-left hover:border-[#2B384D] hover:bg-[#11161F] transition-colors group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[#22D3EE]">
                  <ModuleIcon id={mod.id} className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-mono text-[#5C6B80]">{mod.group}</span>
              </div>
              <div className="text-sm font-semibold text-white group-hover:text-[#22D3EE] transition-colors">
                {mod.label}
              </div>
              <p className="text-xs text-[#8B9BB0] mt-1 line-clamp-2">{mod.description}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
