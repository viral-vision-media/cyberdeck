import { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, Clock, Copy, ExternalLink, Layers, Loader2, Send, Sparkles, Trash2 } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { LongRunMissionPanel } from '../components/LongRunMissionPanel';
import { executeUnifiedAgentActions, type UnifiedAgentAction } from '../lib/agentExecutor';
import { streamChat } from '../lib/aiStream';
import { getLanguage } from '../lib/i18n';

type CopilotMode = 'summarize' | 'briefing' | 'draft' | 'code' | 'chat';
type AgentAction = UnifiedAgentAction & { status?: 'done' | 'skipped'; detail?: string };

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  mode: CopilotMode;
  text: string;
  usage?: { inputTokens: number; outputTokens: number };
  streaming?: boolean;
}

interface ParallelLaneResult {
  id: string;
  title: string;
  mode: string;
  text: string;
  latencyMs: number;
  ok: boolean;
  error: string | null;
}

const MODE_OPTIONS: Array<{ id: CopilotMode; label: string; hint: string }> = [
  { id: 'summarize', label: 'Summarize', hint: 'Paste an article, docs, or video transcript to extract key points.' },
  { id: 'briefing', label: 'Briefing', hint: 'Combines your open container tab notes into one daily intelligence report.' },
  { id: 'draft', label: 'Draft Copy', hint: 'Write replies, Instagram captions, or posts with natural human tone.' },
  { id: 'code', label: 'Code Helper', hint: 'Debug Linux, Termux, Python, or TypeScript snippets and error logs.' },
  { id: 'chat', label: 'Assistant', hint: 'General Cyberdeck workstation questions and workflow planning.' },
];

export function NeuralCopilotModule() {
  const {
    containers,
    addContainer,
    setActiveProfileFilter,
    saveSessionSnapshot,
    tabs,
    activeTabId,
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
    sendToInspector,
    setActiveModule,
    intent,
    clearIntent,
    copyText,
    notify,
  } = useDeck();
  const [view, setView] = useState<'mission' | 'agent' | 'single' | 'parallel'>('mission');
  const [mode, setMode] = useState<CopilotMode>('summarize');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // Agent Control state
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null;
  const [agentGoal, setAgentGoal] = useState('');
  const [agentContainer, setAgentContainer] = useState(activeTab?.containerId || 'G1');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentError, setAgentError] = useState('');
  const [agentSummary, setAgentSummary] = useState('');
  const [agentActions, setAgentActions] = useState<AgentAction[]>([]);
  // Model-proposed actions wait here for explicit user approval; nothing runs automatically.
  const [pendingActions, setPendingActions] = useState<AgentAction[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const [pendingSelected, setPendingSelected] = useState<Set<number>>(new Set());
  const HIGH_RISK_ACTIONS = new Set(['add_extension', 'update_browser_settings', 'close_profile_tabs', 'block_domain']);

  // Parallel Multi-Lane Agent Runner
  const [sharedInput, setSharedInput] = useState('');
  const [laneConfigs, setLaneConfigs] = useState([
    { id: 'l1', title: 'Executive Summary', mode: 'summarize' as CopilotMode, instruction: 'Summarize the core facts and key points.' },
    { id: 'l2', title: 'Action Plan', mode: 'briefing' as CopilotMode, instruction: 'List concrete next steps prioritized by impact.' },
    { id: 'l3', title: 'Reply / Post Draft', mode: 'draft' as CopilotMode, instruction: 'Write a concise response or social summary based on this.' },
    { id: 'l4', title: 'Technical Notes', mode: 'code' as CopilotMode, instruction: 'Identify any technical details, commands, or risks.' },
  ]);
  const [parallelBusy, setParallelBusy] = useState(false);
  const [parallelError, setParallelError] = useState('');
  const [parallelResults, setParallelResults] = useState<ParallelLaneResult[]>([]);
  const [parallelTotalMs, setParallelTotalMs] = useState<number | null>(null);

  useEffect(() => {
    if (intent.copilotPrompt) {
      setView('single');
      if (intent.copilotMode) setMode(intent.copilotMode);
      setPrompt(intent.copilotPrompt);
      clearIntent();
    }
  }, [clearIntent, intent.copilotMode, intent.copilotPrompt]);

  const loadBriefingContext = () => {
    const digest = tabs
      .map((t) => `[${t.containerId}] ${t.title} (${t.url})${t.notes ? `\nNotes: ${t.notes}` : ''}`)
      .join('\n\n');
    if (view === 'parallel') {
      setSharedInput(digest);
    } else {
      setMode('briefing');
      setPrompt(`Build my Morning Briefing from these active container tabs:\n\n${digest}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      mode,
      text: clean,
    };
    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setLoading(true);

    // Stream the answer so the first tokens appear immediately; the user can cancel mid-response.
    const assistantId = `a-${Date.now()}`;
    setMessages((prev) => [...prev, { id: assistantId, role: 'assistant', mode, text: '', streaming: true }]);
    const controller = new AbortController();
    abortRef.current = controller;
    const patchAssistant = (patch: Partial<ChatMessage>) =>
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)));
    try {
      const result = await streamChat('/api/ai/copilot/stream', { mode, prompt: clean, ...(getLanguage().code !== 'en' ? { language: getLanguage().aiName } : {}) }, {
        onDelta: (delta) =>
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + delta } : m))),
        signal: controller.signal,
      });
      patchAssistant({ streaming: false, text: result.text, usage: result.usage ? { inputTokens: Number(result.usage.inputTokens) || 0, outputTokens: Number(result.usage.outputTokens) || 0 } : undefined });
      if (!result.text) patchAssistant({ text: '(empty response)', streaming: false });
    } catch (err: unknown) {
      if (controller.signal.aborted) {
        patchAssistant({ streaming: false });
        setMessages((prev) => prev.filter((m) => !(m.id === assistantId && !m.text)));
      } else {
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== assistantId),
          { id: `e-${Date.now()}`, role: 'error', mode, text: err instanceof Error ? err.message : 'Network error.' },
        ]);
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  };

  const cancelStream = () => abortRef.current?.abort();
  useEffect(() => () => abortRef.current?.abort(), []);

  const handleRunParallel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sharedInput.trim() || parallelBusy) return;
    setParallelBusy(true);
    setParallelError('');
    setParallelResults([]);
    setParallelTotalMs(null);
    try {
      const resp = await fetch('/api/ai/parallel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tasks: laneConfigs.map((l) => ({
            id: l.id,
            title: l.title,
            mode: l.mode,
            prompt: `${l.instruction}\n\nInput:\n${sharedInput.trim()}`,
          })),
        }),
      });
      const data = (await resp.json()) as { totalMs?: number; results?: ParallelLaneResult[]; error?: string };
      if (!resp.ok || !data.results) {
        setParallelError(data.error ?? 'Parallel run failed.');
      } else {
        setParallelResults(data.results);
        setParallelTotalMs(data.totalMs ?? null);
      }
    } catch (err: unknown) {
      setParallelError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setParallelBusy(false);
    }
  };

  const executeAgentActions = (planned: AgentAction[]): AgentAction[] =>
    executeUnifiedAgentActions(planned, {
      defaultContainerId: agentContainer || 'G1',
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

  const applyPendingActions = () => {
    const chosen = pendingActions.filter((_, i) => pendingSelected.has(i));
    if (chosen.length === 0) return;
    const executed = executeAgentActions(chosen);
    setAgentActions((prev) => [...executed, ...prev]);
    setPendingActions([]);
    notify(`Applied ${executed.filter((a) => a.status === 'done').length} of ${chosen.length} actions.`, 'success');
  };

  const handleRunAgent = async (e?: React.FormEvent, overrideGoal?: string) => {
    e?.preventDefault();
    const task = (overrideGoal ?? agentGoal).trim();
    if (!task || agentBusy) return;
    setAgentBusy(true);
    setAgentError('');
    setAgentSummary('');
    setAgentActions([]);
    setPendingActions([]);
    try {
      const resp = await fetch('/api/ai/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: task,
          activeContainer: agentContainer,
          containers: containers.map((c) => c.id),
          openTabs: tabs.map((t) => ({ containerId: t.containerId, title: t.title, url: t.url })),
        }),
      });
      const data = (await resp.json()) as { summary?: string; actions?: AgentAction[]; error?: string };
      if (!resp.ok || data.error) {
        setAgentError(data.error ?? 'Agent run failed.');
      } else {
        setAgentSummary(data.summary ?? 'Completed.');
        const proposed = (data.actions ?? []).slice(0, 12);
        setPendingActions(proposed);
        setPendingSelected(new Set(proposed.map((a, i) => (HIGH_RISK_ACTIONS.has(a.type) ? -1 : i)).filter((i) => i >= 0)));
        if (proposed.length > 0) {
          notify(`Agent proposed ${proposed.length} action${proposed.length === 1 ? '' : 's'} — review them below before applying.`, 'info');
        }
      }
    } catch (err: unknown) {
      setAgentError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setAgentBusy(false);
    }
  };

  const currentHint = MODE_OPTIONS.find((m) => m.id === mode)?.hint ?? '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-[#1E2736] rounded-lg">
            <button
              type="button"
              onClick={() => setView('mission')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                view === 'mission' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> Long-Run (Hours)
            </button>
            <button
              type="button"
              onClick={() => setView('agent')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                view === 'agent' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              <Bot className="w-3.5 h-3.5" /> Quick Agent
            </button>
            <button
              type="button"
              onClick={() => setView('single')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                view === 'single' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              Single Stream
            </button>
            <button
              type="button"
              onClick={() => setView('parallel')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 ${
                view === 'parallel' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" /> Parallel 4-Lane
            </button>
          </div>

          {view === 'single' && (
            <div className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
              {MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === opt.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadBriefingContext}
            className="h-9 px-3 text-xs font-medium text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg hover:border-[#22D3EE] whitespace-nowrap"
          >
            Load Tab Notes
          </button>
          {view === 'single' && messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="h-9 px-3 text-xs text-[#8B9BB0] bg-[#131922] border border-[#1E2736] rounded-lg hover:text-white inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
        </div>
      </div>

      {view === 'mission' ? (
        <LongRunMissionPanel />
      ) : view === 'agent' ? (
        <div className="space-y-4">
          <form onSubmit={(e) => handleRunAgent(e)} className="deck-surface rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Co-Pilot Browser Agent</h3>
                <p className="text-xs text-[#8B9BB0]">
                  Give a task and Co-Pilot opens tabs, searches web/YouTube, saves profile bookmarks, queues media rips, and saves social drafts.
                </p>
              </div>
              <select
                value={agentContainer}
                onChange={(e) => setAgentContainer(e.target.value)}
                className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#22D3EE] outline-none"
                aria-label="Target container profile"
              >
                {containers.map((c) => (
                  <option key={c.id} value={c.id}>
                    Profile: {c.id}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              value={agentGoal}
              onChange={(e) => setAgentGoal(e.target.value)}
              placeholder="Example: Inside G1, open Gmail, Facebook, and YouTube tabs together, focus G1, draft a Facebook post for review, and save a workspace snapshot."
              rows={3}
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-sm text-white placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  'In G1, open Gmail, Facebook, and YouTube tabs together, focus G1, and save a snapshot called G1 Daily',
                  'Create a new Social account profile called FB_Work, open Facebook and Instagram inside it, and draft 2 post ideas to notes',
                  'Search YouTube for Linux Cyberdeck setups and save a bookmark in G2',
                ].map((preset, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setAgentGoal(preset);
                      handleRunAgent(undefined, preset);
                    }}
                    className="px-2.5 py-1 text-[11px] text-[#9BA8BA] hover:text-white bg-[#0A0E14] border border-[#1E2736] rounded-lg"
                  >
                    {i === 0 ? 'G1: Gmail + FB + YT' : i === 1 ? 'New Account + Drafts' : 'YT + Bookmark'}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={agentBusy || !agentGoal.trim()}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg whitespace-nowrap"
              >
                {agentBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                Execute Task
              </button>
            </div>
            <p className="text-[11px] text-[#5C6B80]">
              API token is configured securely on the server via <span className="font-mono text-[#9BA8BA]">GEMINI_API_KEY</span> in Settings → Secrets. Account passwords stay locked in Blackbox Vault for your manual login.
            </p>
          </form>

          {agentError && (
            <div className="p-3 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">
              {agentError}
            </div>
          )}

          {agentSummary && (
            <div className="deck-surface rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-white">Agent Summary</h4>
                <button
                  type="button"
                  onClick={() => setActiveModule('ghostshell')}
                  className="text-xs text-[#22D3EE] hover:underline inline-flex items-center gap-1"
                >
                  Open GhostShell <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <p className="text-sm text-[#D8E1EB] leading-relaxed whitespace-pre-wrap">{agentSummary}</p>

              {pendingActions.length > 0 && (
                <div className="border border-[#FACC15]/30 bg-[#1D1A12] rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#FACC15]">Review proposed actions ({pendingActions.length})</span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setPendingActions([])} className="px-2.5 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded hover:border-[#EF4444]">
                        Discard all
                      </button>
                      <button type="button" onClick={applyPendingActions} disabled={pendingSelected.size === 0} className="px-2.5 py-1 text-[11px] font-medium bg-[#22D3EE] text-[#06080B] rounded disabled:opacity-40">
                        Apply selected ({pendingSelected.size})
                      </button>
                    </div>
                  </div>
                  {pendingActions.map((act, idx) => {
                    const checked = pendingSelected.has(idx);
                    return (
                      <label key={`${act.type}-${idx}`} className="flex items-start gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setPendingSelected((prev) => {
                              const next = new Set(prev);
                              if (next.has(idx)) next.delete(idx);
                              else next.add(idx);
                              return next;
                            })
                          }
                          className="mt-0.5 accent-[#22D3EE]"
                        />
                        <div className="min-w-0">
                          <div className="text-white font-medium">
                            {act.title || act.label || act.type}
                            {HIGH_RISK_ACTIONS.has(act.type) && <span className="ml-2 text-[10px] text-[#FCA5A5]">high impact</span>}
                          </div>
                          <div className="text-[11px] font-mono text-[#8B9BB0] break-all">
                            {act.type}
                            {act.containerId ? ` · ${act.containerId}` : ''}
                            {act.url ? ` · ${act.url}` : ''}
                            {act.query ? ` · ${act.query}` : ''}
                            {act.format ? ` · ${act.format}` : ''}
                          </div>
                          {act.content && <pre className="mt-1 max-h-24 overflow-auto p-2 bg-[#06080B] rounded text-[10px] text-[#9BA8BA] whitespace-pre-wrap">{act.content.slice(0, 600)}</pre>}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {agentActions.length > 0 && (
                <div className="divide-y divide-[#1E2736] border-t border-[#1E2736] pt-2">
                  {agentActions.map((act, idx) => (
                    <div key={`${act.type}-${idx}`} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-start gap-2 min-w-0">
                        <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${act.status === 'done' ? 'text-[#10B981]' : 'text-[#5C6B80]'}`} />
                        <div className="min-w-0">
                          <div className="text-white font-medium truncate">{act.label}</div>
                          <div className="text-[11px] font-mono text-[#5C6B80]">
                            {act.type} · {act.detail}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {act.type === 'inspect_url' && act.url && (
                          <button
                            type="button"
                            onClick={() => sendToInspector(act.url)}
                            className="px-2 py-1 text-[11px] text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded"
                          >
                            Audit
                          </button>
                        )}
                        {act.type === 'save_note' && (
                          <button
                            type="button"
                            onClick={() => setActiveModule('blackout')}
                            className="px-2 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded"
                          >
                            View Doc
                          </button>
                        )}
                        {(act.type === 'open_tab' || act.type === 'search_web' || act.type === 'search_youtube' || act.type === 'search_social' || act.type === 'focus_profile' || act.type === 'create_profile' || act.type === 'add_extension' || act.type === 'block_domain') && (
                          <button
                            type="button"
                            onClick={() => setActiveModule('ghostshell')}
                            className="px-2 py-1 text-[11px] text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded"
                          >
                            Open GhostShell
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : view === 'single' ? (
        <>
          <div className="deck-surface rounded-xl min-h-[340px] max-h-[54vh] overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-[280px] flex flex-col items-center justify-center text-center px-4">
                <Sparkles className="w-6 h-6 text-[#22D3EE] mb-2" />
                <h3 className="text-sm font-semibold text-white">Neural Co-Pilot Ready</h3>
                <p className="text-xs text-[#8B9BB0] max-w-md mt-1">{currentHint}</p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-4 border ${
                    m.role === 'user'
                      ? 'bg-[#131922] border-[#1E2736] ml-auto max-w-2xl'
                      : m.role === 'error'
                      ? 'bg-[#1D1215] border-[#3B1D22] text-[#FECACA]'
                      : 'bg-[#0A0E14] border-[#1E2736]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-mono text-[#5C6B80]">
                      {m.role === 'user' ? 'You' : m.role === 'error' ? 'Error' : `Co-Pilot · ${m.mode}`}
                      {m.usage ? ` · ${m.usage.inputTokens + m.usage.outputTokens} tokens` : ''}
                    </span>
                    {m.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => copyText(m.text, 'Response copied')}
                        className="text-xs text-[#8B9BB0] hover:text-[#22D3EE] inline-flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" /> Copy
                      </button>
                    )}
                  </div>
                  <pre className="text-sm font-sans text-[#E6EDF3] whitespace-pre-wrap leading-relaxed break-words">
                    {m.text}
                    {m.streaming ? '▍' : ''}
                  </pre>
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-[#22D3EE] px-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Streaming from Gemini…
                <button type="button" onClick={cancelStream} className="px-2 py-0.5 text-[11px] text-[#FCA5A5] bg-[#1D1215] border border-[#3B1D22] rounded hover:border-[#EF4444]">
                  Cancel
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="deck-surface rounded-xl p-3 space-y-2.5">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={currentHint}
              rows={3}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-sm text-white placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE] resize-y"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#5C6B80]">Ctrl+Enter to send · Vault secrets are never sent</span>
              <button
                type="submit"
                disabled={loading || !prompt.trim()}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg transition-colors"
              >
                <Send className="w-3.5 h-3.5" /> Run Co-Pilot
              </button>
            </div>
          </form>
        </>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleRunParallel} className="deck-surface rounded-xl p-4 space-y-3">
            <textarea
              value={sharedInput}
              onChange={(e) => setSharedInput(e.target.value)}
              placeholder="Paste source text, logs, article, or tab notes to analyze across 4 AI lanes simultaneously..."
              rows={4}
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-sm text-white placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE]"
              required
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {laneConfigs.map((lane, idx) => (
                <div key={lane.id} className="bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      value={lane.title}
                      onChange={(e) =>
                        setLaneConfigs((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                        )
                      }
                      className="flex-1 bg-transparent text-xs font-semibold text-white outline-none"
                    />
                    <select
                      value={lane.mode}
                      onChange={(e) =>
                        setLaneConfigs((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, mode: e.target.value as CopilotMode } : x))
                        )
                      }
                      className="bg-[#0D1117] border border-[#1E2736] rounded px-1.5 py-0.5 text-[11px] text-[#22D3EE] outline-none"
                    >
                      {MODE_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    value={lane.instruction}
                    onChange={(e) =>
                      setLaneConfigs((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, instruction: e.target.value } : x))
                      )
                    }
                    className="w-full bg-transparent text-xs text-[#8B9BB0] outline-none"
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-[#5C6B80]">
                {parallelTotalMs !== null ? `Completed in ${parallelTotalMs}ms` : 'Executes all 4 lanes in parallel on the server'}
              </span>
              <button
                type="submit"
                disabled={parallelBusy || !sharedInput.trim()}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg"
              >
                {parallelBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
                Run 4 Lanes
              </button>
            </div>
          </form>

          {parallelError && (
            <div className="p-3 rounded-lg bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">
              {parallelError}
            </div>
          )}

          {parallelResults.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {parallelResults.map((res) => (
                <div key={res.id} className="deck-surface rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white">{res.title}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[#5C6B80] tabular-nums">
                        {res.ok ? `${res.latencyMs}ms` : 'Failed'}
                      </span>
                      {res.ok && (
                        <button
                          type="button"
                          onClick={() => copyText(res.text, `${res.title} copied`)}
                          className="text-xs text-[#22D3EE] hover:underline"
                        >
                          Copy
                        </button>
                      )}
                    </div>
                  </div>
                  {res.ok ? (
                    <pre className="text-xs font-sans text-[#D0D9E4] whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                      {res.text}
                    </pre>
                  ) : (
                    <p className="text-xs text-[#FCA5A5]">{res.error}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
