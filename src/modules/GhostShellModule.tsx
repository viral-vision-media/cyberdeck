import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Zap,
  Languages,
  ArrowRight,
  Bookmark,
  BookOpen,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Flame,
  FolderPlus,
  Globe,
  HardDrive,
  Home,
  KeyRound,
  Link2,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  Pin,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Table2,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BrowserDevToolsDrawer,
  BrowserDownloadsView,
  BrowserExtensionsView,
  BrowserHistoryView,
  BrowserSettingsView,
} from '../components/BrowserExtras';
import { LiveFrame, type LiveCommand } from '../components/LiveFrame';
import { useDeck } from '../context/DeckContext';
import { apiFetch, readError, withToken } from '../lib/api';
import { streamChat } from '../lib/aiStream';
import { getLanguage, useT } from '../lib/i18n';
import { generateTotp } from '../lib/crypto';
import { getEngineBridge, getSearchUrl } from '../lib/engineBridge';
import { checkUrlSafety, sanitizeHttpUrl } from '../lib/safety';
import { stripTrackingParams } from '../lib/socialTools';
import type { DohProvider, RoutingMode, UserAgentProfile } from '../types/cyberdeck';

const BrowserSocialView = lazy(() =>
  import('../components/BrowserSocialView').then((m) => ({ default: m.BrowserSocialView }))
);

const UA_OPTIONS: UserAgentProfile[] = ['Android Mobile', 'iOS Safari', 'Linux Desktop', 'Windows Desktop'];
const ROUTING_OPTIONS: RoutingMode[] = ['Direct', 'WARP WireGuard', 'Tor SOCKS5'];
const DOH_OPTIONS: DohProvider[] = ['Quad9 9.9.9.9', 'Cloudflare 1.1.1.1', 'AdGuard DNS'];
const CONTAINER_COLORS = ['#22d3ee', '#34d399', '#f472b6', '#facc15', '#fb923c', '#c084fc', '#f87171', '#60a5fa'];

interface LoadedPage {
  url: string;
  title: string;
  description: string;
  text: string;
  wordCount: number;
  latencyMs: number;
  headings: Array<{ level: number; text: string }>;
  links: string[];
  emails: string[];
}

export function GhostShellModule() {
  const t = useT();
  const {
    containers,
    addContainer,
    updateContainer,
    activeProfileFilter,
    setActiveProfileFilter,
    sessionSnapshots,
    saveSessionSnapshot,
    restoreSessionSnapshot,
    deleteSessionSnapshot,
    lastSavedAt,
    tabs,
    activeTabId,
    setActiveTabId,
    openTab,
    updateTab,
    closeTab,
    closeProfileTabs,
    reopenClosedTab,
    recentlyClosedCount,
    togglePinTab,
    toggleMuteTab,
    browsingHistory,
    recordHistory,
    downloads,
    extensions,
    sitePermissions,
    browserSettings,
    updateBrowserSettings,
    bookmarks,
    addBookmark,
    removeBookmark,
    blocklist,
    addBlockDomain,
    removeBlockDomain,
    sendToInspector,
    sendToLeads,
    sendToMediaRipper,
    addOfflineDoc,
    vaultUnlocked,
    vaultData,
    setActiveModule,
    copyText,
    notify,
  } = useDeck();

  const [subView, setSubView] = useState<'browser' | 'history' | 'downloads' | 'extensions' | 'settings' | 'containers' | 'bookmarks' | 'shield'>('browser');
  const [paneMode, setPaneMode] = useState<'live' | 'visual' | 'direct' | 'speeddial' | 'reader' | 'links' | 'social' | 'notes'>('live');
  const [liveInfo, setLiveInfo] = useState<{ tor: boolean; warp: boolean } | null>(null);
  const [pageConsole, setPageConsole] = useState<Array<{ level: string; text: string; url: string; line: number }>>([]);
  const [readerScale, setReaderScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [urlDraft, setUrlDraft] = useState('');
  const [homeSearch, setHomeSearch] = useState('');
  const [batchOpenDraft, setBatchOpenDraft] = useState('');
  const [showBatchOpen, setShowBatchOpen] = useState(false);
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [sideAiOpen, setSideAiOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultTotpCodes, setVaultTotpCodes] = useState<Record<string, { code: string; remaining: number }>>({});
  const [sessionOpen, setSessionOpen] = useState(false);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  // Commands delivered into the Live frame (find in page, autofill from the Vault).
  const [liveCommand, setLiveCommand] = useState<LiveCommand | null>(null);
  const [liveFindState, setLiveFindState] = useState<'idle' | 'found' | 'none'>('idle');
  const [newAcctOpen, setNewAcctOpen] = useState(false);
  const [quickAcctLabel, setQuickAcctLabel] = useState('');
  const [quickAcctGroup, setQuickAcctGroup] = useState<'Gmail' | 'Social' | 'Finance' | 'Work' | 'Disposable'>('Gmail');
  const [snapshotName, setSnapshotName] = useState('');
  const [bmScope, setBmScope] = useState<'profile' | 'all'>('profile');
  const [expanded, setExpanded] = useState(false);
  const [frameReloadKey, setFrameReloadKey] = useState(0);
  const [frameLoading, setFrameLoading] = useState(true);

  // Safety timeout so the loading indicator never spins indefinitely on slow subresources
  useEffect(() => {
    if (!frameLoading) return;
    const timer = window.setTimeout(() => setFrameLoading(false), 5000);
    return () => window.clearTimeout(timer);
  }, [frameLoading, frameReloadKey, activeTabId]);

  // Server routing status (honest labels: Tor / WARP only work when the operator configured a proxy)
  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/browser/live-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.routing) setLiveInfo({ tor: Boolean(d.routing.tor), warp: Boolean(d.routing.warp) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Push enabled userscript / CSS rules to the proxy so they are injected into Live pages of the scoped containers
  useEffect(() => {
    const byContainer = new Map<string, Array<{ id: string; name: string; matchPattern: string; kind: 'css' | 'userscript'; code: string }>>();
    for (const ext of extensions) {
      if (!ext.enabled || !ext.code.trim()) continue;
      const targets = ext.containerScope === 'ALL' ? containers.map((c) => c.id) : [ext.containerScope];
      for (const target of targets) {
        const list = byContainer.get(target) ?? [];
        list.push({ id: ext.id, name: ext.name, matchPattern: ext.matchPattern || '*', kind: ext.kind === 'userscript' ? 'userscript' : 'css', code: ext.code });
        byContainer.set(target, list);
      }
    }
    for (const [containerId, list] of byContainer) {
      const safe = containerId.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
      apiFetch('/api/browser/live/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ container: safe, rules: list }),
      }).catch(() => undefined);
    }
  }, [extensions, containers]);

  // "Reload" from the breakout overlay re-navigates the Live frame
  useEffect(() => {
    const onReload = () => {
      setFrameLoading(true);
      setFrameReloadKey((k) => k + 1);
    };
    window.addEventListener('ghostshell:reload-live', onReload);
    return () => window.removeEventListener('ghostshell:reload-live', onReload);
  }, []);

  // Browser keyboard shortcuts inside GhostShell: Ctrl+Shift+T reopen tab, Ctrl+F find in page, F12 DevTools
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        reopenClosedTab();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen((o) => !o);
      } else if (e.key === 'F12') {
        e.preventDefault();
        setDevToolsOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reopenClosedTab]);

  // Per-tab cached loaded page contents capped at 6 tabs so switching stays fast without hoarding RAM
  const [pageCache, setPageCache] = useState<Record<string, LoadedPage>>({});
  const [loadingTabId, setLoadingTabId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<Record<string, string>>({});

  useEffect(() => {
    const openIds = new Set(tabs.map((t) => t.id));
    setPageCache((prev) => {
      const keys = Object.keys(prev);
      if (keys.every((k) => openIds.has(k))) return prev;
      const next: Record<string, LoadedPage> = {};
      for (const k of keys) {
        if (openIds.has(k)) next[k] = prev[k];
      }
      return next;
    });
    setLoadError((prev) => {
      const keys = Object.keys(prev);
      if (keys.every((k) => openIds.has(k))) return prev;
      const next: Record<string, string> = {};
      for (const k of keys) {
        if (openIds.has(k)) next[k] = prev[k];
      }
      return next;
    });
  }, [tabs]);

  // Integrated inline AI side-panel state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiMode, setAiMode] = useState<'summarize' | 'draft' | 'chat'>('summarize');
  const [aiOutput, setAiOutput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const aiAbortRef = useRef<AbortController | null>(null);
  // Reader translation (server-side AI)
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateTarget, setTranslateTarget] = useState('English');
  useEffect(() => () => aiAbortRef.current?.abort(), []);
  const handleTranslate = async () => {
    if (!activeLoadedPage || translating) return;
    setTranslating(true);
    setAiError('');
    try {
      const resp = await apiFetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: activeLoadedPage.text.slice(0, 12000), target: translateTarget }),
      });
      const data = (await resp.json()) as { text?: string; error?: string };
      if (!resp.ok || !data.text) throw new Error(await readError(resp, 'Translation failed.'));
      setTranslatedText(data.text);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Translation failed.', 'error');
    } finally {
      setTranslating(false);
    }
  };

  const [bmSearch, setBmSearch] = useState('');
  const [bmTitle, setBmTitle] = useState('');
  const [bmUrl, setBmUrl] = useState('');
  const [bmContainer, setBmContainer] = useState('global');
  const [newBlockDomain, setNewBlockDomain] = useState('');

  // New Container form
  const [newContainerId, setNewContainerId] = useState('');
  const [newContainerLabel, setNewContainerLabel] = useState('');
  const [newContainerColor, setNewContainerColor] = useState(CONTAINER_COLORS[0]);
  const [newContainerGroup, setNewContainerGroup] = useState<'Gmail' | 'Social' | 'Finance' | 'Work' | 'Disposable'>('Work');

  // Sandbox JS Snippet Inspector
  const [snippet, setSnippet] = useState(
    'return {\n  timestamp: new Date().toISOString(),\n  engine: "ghostshell-sandbox"\n};'
  );
  const [snippetOutput, setSnippetOutput] = useState<string | null>(null);

  const visibleTabs = useMemo(() => {
    if (activeProfileFilter === 'ALL') return tabs;
    return tabs.filter((t) => t.containerId === activeProfileFilter);
  }, [activeProfileFilter, tabs]);

  const activeTab = useMemo(() => {
    if (activeProfileFilter === 'ALL') {
      return tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null;
    }
    return visibleTabs.find((t) => t.id === activeTabId) ?? visibleTabs[0] ?? null;
  }, [activeProfileFilter, activeTabId, tabs, visibleTabs]);

  const secondaryTab = useMemo(() => {
    if (!splitEnabled) return null;
    const pool = visibleTabs.length > 1 ? visibleTabs : tabs;
    return pool.find((t) => t.id !== activeTab?.id) ?? null;
  }, [activeTab?.id, splitEnabled, tabs, visibleTabs]);

  // Live mode source URL (captured once per mount by LiveFrame; bump frameReloadKey to re-navigate)
  const activeLiveSrc = useMemo(() => {
    if (!activeTab) return null;
    const safe = sanitizeHttpUrl(activeTab.url);
    if (!safe) return null;
    const container = encodeURIComponent(activeTab.containerId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'default');
    const routing = encodeURIComponent(activeTab.routing);
    return withToken(
      `/api/browser/live/page?url=${encodeURIComponent(safe)}&ua=${encodeURIComponent(activeTab.userAgent)}&adShield=${activeTab.adShield ? '1' : '0'}&c=${container}&r=${routing}`
    );
  }, [activeTab?.id, activeTab?.url, activeTab?.userAgent, activeTab?.adShield, activeTab?.containerId, activeTab?.routing]);


  const targetProfileId = activeProfileFilter !== 'ALL' ? activeProfileFilter : activeTab?.containerId ?? containers[0]?.id ?? 'G1';

  const activeContainer = useMemo(
    () => containers.find((c) => c.id === targetProfileId) ?? containers[0],
    [containers, targetProfileId]
  );

  const tabCountByProfile = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of tabs) counts[t.containerId] = (counts[t.containerId] ?? 0) + 1;
    return counts;
  }, [tabs]);

  const profileLaunchCommand = useMemo(() => {
    const safeId = targetProfileId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const urls = (tabs.filter((t) => t.containerId === targetProfileId && !t.burner).map((t) => sanitizeHttpUrl(t.url)).filter(Boolean) as string[]);
    const urlArgs = urls.length ? urls.map((u) => `"${u}"`).join(' ') : '"https://mail.google.com" "https://www.facebook.com"';
    return `google-chrome --user-data-dir="$HOME/.cyberdeck/profiles/${safeId}" --no-first-run ${urlArgs}`;
  }, [tabs, targetProfileId]);

  const profileWinLaunchCommand = useMemo(() => {
    const safeId = targetProfileId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const urls = (tabs.filter((t) => t.containerId === targetProfileId && !t.burner).map((t) => sanitizeHttpUrl(t.url)).filter(Boolean) as string[]);
    const urlArgs = urls.length ? urls.map((u) => `"${u}"`).join(' ') : '"https://mail.google.com" "https://www.facebook.com"';
    return `chrome.exe --user-data-dir="%USERPROFILE%\\.cyberdeck\\profiles\\${safeId}" --no-first-run ${urlArgs}`;
  }, [tabs, targetProfileId]);

  const quickAppLinks = [
    { label: 'Gmail', url: 'https://mail.google.com' },
    { label: 'Facebook', url: 'https://www.facebook.com' },
    { label: 'Instagram', url: 'https://www.instagram.com' },
    { label: 'YouTube', url: 'https://www.youtube.com' },
    { label: 'X / Twitter', url: 'https://x.com' },
    { label: 'ChatGPT', url: 'https://chatgpt.com' },
    { label: 'Sheets', url: 'https://docs.google.com/spreadsheets' },
    { label: 'GitHub', url: 'https://github.com' },
  ];

  const handleQuickCreateAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const label = quickAcctLabel.trim();
    if (!label) return;
    const prefix = quickAcctGroup === 'Gmail' ? 'G' : quickAcctGroup === 'Social' ? 'SOC' : 'WK';
    const nextNum = containers.filter((c) => c.group === quickAcctGroup).length + 1;
    const color = CONTAINER_COLORS[containers.length % CONTAINER_COLORS.length];
    const newId = addContainer({
      id: `${prefix}${nextNum}`,
      label,
      group: quickAcctGroup,
      color,
      userAgent: quickAcctGroup === 'Social' ? 'Android Mobile' : 'Linux Desktop',
      routing: 'Direct',
      doh: 'Quad9 9.9.9.9',
      adShield: true,
      darkShader: true,
      notes: 'Persistent isolated account workspace.',
    });
    setActiveProfileFilter(newId);
    openTab(newId, {
      title: `${label} Home`,
      url: quickAcctGroup === 'Gmail' ? 'https://mail.google.com' : quickAcctGroup === 'Social' ? 'https://www.facebook.com' : 'https://news.ycombinator.com',
      switchView: false,
    });
    setQuickAcctLabel('');
    setNewAcctOpen(false);
    setPaneMode('speeddial');
  };

  const activeSafety = useMemo(
    () => (activeTab ? checkUrlSafety(activeTab.url, blocklist) : { safe: true, reasons: [], hostname: '' }),
    [activeTab, blocklist]
  );

  const activeLoadedPage = activeTab ? pageCache[activeTab.id] ?? null : null;
  useEffect(() => {
    setTranslatedText(null);
  }, [activeTab?.url]);

  const activeError = activeTab ? loadError[activeTab.id] ?? '' : '';

  const filteredBookmarks = useMemo(() => {
    const q = bmSearch.trim().toLowerCase();
    return bookmarks.filter((b) => {
      if (!q) return true;
      return b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q) || b.category.toLowerCase().includes(q);
    });
  }, [bmSearch, bookmarks]);

  const ribbonBookmarks = useMemo(() => {
    if (!activeTab || bmScope === 'all') return bookmarks;
    return bookmarks.filter((b) => b.containerId === activeTab.containerId || b.containerId === 'global');
  }, [activeTab, bmScope, bookmarks]);

  const profileLogins = useMemo(() => {
    if (!vaultData || !activeTab) return [];
    const matching = vaultData.logins.filter((l) => l.containerId === activeTab.containerId);
    return matching.length > 0 ? matching : vaultData.logins;
  }, [activeTab, vaultData]);

  const profileTotps = useMemo(() => {
    if (!vaultData || !activeTab) return [];
    const matching = vaultData.totp.filter((t) => t.containerId === activeTab.containerId);
    return matching.length > 0 ? matching : vaultData.totp;
  }, [activeTab, vaultData]);

  useEffect(() => {
    if (!vaultOpen || !vaultUnlocked || profileTotps.length === 0) return;
    let cancelled = false;
    const refresh = async () => {
      const now = Date.now();
      const entries = await Promise.all(
        profileTotps.map(async (item) => [item.id, await generateTotp(item.secret, now)] as const)
      );
      if (!cancelled) {
        setVaultTotpCodes(Object.fromEntries(entries));
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [profileTotps, vaultOpen, vaultUnlocked]);

  const fetchTabPage = async (tabId: string, url: string, switchToReader = true) => {
    setLoadingTabId(tabId);
    setLoadError((prev) => ({ ...prev, [tabId]: '' }));
    try {
      const resp = await fetch('/api/research/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = (await resp.json()) as LoadedPage & { error?: string };
      if (!resp.ok || data.error) {
        setLoadError((prev) => ({ ...prev, [tabId]: data.error ?? 'Could not load page reader view.' }));
      } else {
        setPageCache((prev) => {
          const entries = Object.entries(prev).filter(([k]) => k !== tabId);
          const trimmed = entries.slice(-5);
          return Object.fromEntries([...trimmed, [tabId, data]]);
        });
        updateTab(tabId, { title: data.title.slice(0, 40) || new URL(url).hostname });
        if (switchToReader) setPaneMode('reader');
      }
    } catch (err: unknown) {
      setLoadError((prev) => ({ ...prev, [tabId]: err instanceof Error ? err.message : 'Network error.' }));
    } finally {
      setLoadingTabId(null);
    }
  };

  const navigateWithHistory = (tabId: string, rawInput: string, openInReader = false) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    // Smart Omnibox: treat non-URL phrases using the configured search engine
    const looksLikeUrl = /^(https?:\/\/|[a-zA-Z0-9-]+\.[a-zA-Z]{2,})/i.test(trimmed) && !/\s/.test(trimmed);
    const resolved = looksLikeUrl
      ? trimmed
      : getSearchUrl(browserSettings.searchEngine, trimmed);

    const check = checkUrlSafety(resolved, blocklist);
    if (!check.safe) {
      notify(check.reasons[0] || 'Blocked unsafe URL.', 'error');
      return;
    }

    const clean = sanitizeHttpUrl(resolved);
    if (!clean) {
      notify('Enter a valid http:// or https:// URL or search query.', 'error');
      return;
    }

    const existingHist = target.history ?? [target.url];
    const existingIdx = target.historyIndex ?? existingHist.length - 1;
    const nextHist = [...existingHist.slice(0, existingIdx + 1), clean].slice(-20);

    let nextTitle = target.title;
    try {
      nextTitle = looksLikeUrl ? new URL(clean).hostname.replace(/^www\./, '') : `Search: ${trimmed.slice(0, 18)}`;
    } catch {
      // keep title
    }

    updateTab(target.id, {
      url: clean,
      title: nextTitle,
      history: nextHist,
      historyIndex: nextHist.length - 1,
    });
    if (!target.burner) {
      recordHistory(clean, nextTitle, target.containerId);
    }
    getEngineBridge().navigate(target, clean);
    setUrlDraft('');
    setHomeSearch('');
    setFrameLoading(true);
    setPageConsole([]);
    setFrameReloadKey((k) => k + 1);

    if (openInReader) {
      fetchTabPage(target.id, clean, true);
    } else if (paneMode === 'speeddial' || paneMode === 'links' || paneMode === 'notes' || paneMode === 'reader') {
      setPaneMode('live');
    }
  };

  const stepHistory = (dir: -1 | 1) => {
    if (!activeTab) return;
    const hist = activeTab.history ?? [activeTab.url];
    const idx = activeTab.historyIndex ?? hist.length - 1;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= hist.length) return;
    const nextUrl = hist[nextIdx];
    let nextTitle = activeTab.title;
    try {
      nextTitle = new URL(nextUrl).hostname.replace(/^www\./, '');
    } catch {
      // ignore
    }
    updateTab(activeTab.id, { url: nextUrl, title: nextTitle, historyIndex: nextIdx });
    setFrameLoading(true);
    setFrameReloadKey((k) => k + 1);
    if (paneMode === 'reader' || paneMode === 'links') {
      fetchTabPage(activeTab.id, nextUrl, paneMode === 'reader');
    }
  };

  const canGoBack = activeTab ? (activeTab.historyIndex ?? 0) > 0 : false;
  const canGoForward = activeTab
    ? (activeTab.historyIndex ?? 0) < (activeTab.history?.length ?? 1) - 1
    : false;

  const isBookmarked = activeTab ? bookmarks.some((b) => b.url === activeTab.url) : false;

  const handleToggleBookmark = () => {
    if (!activeTab) return;
    const existing = bookmarks.find((b) => b.url === activeTab.url);
    if (existing) {
      removeBookmark(existing.id);
      notify('Removed bookmark.', 'info');
    } else {
      addBookmark({
        title: activeLoadedPage?.title || activeTab.title,
        url: activeTab.url,
        containerId: activeTab.containerId,
        category: activeTab.containerId,
      });
    }
  };

  const handleDuplicateTab = () => {
    if (!activeTab) return;
    openTab(activeTab.containerId, {
      title: activeTab.title,
      url: activeTab.url,
      burner: activeTab.burner,
    });
  };

  const runInlineAi = async (customPrompt?: string, customMode?: 'summarize' | 'draft' | 'chat') => {
    const textToSend = (customPrompt ?? aiPrompt).trim();
    if (!textToSend || aiBusy) return;
    const useMode = customMode ?? aiMode;
    setSideAiOpen(true);
    setAiMode(useMode);
    setAiBusy(true);
    setAiError('');
    setAiOutput('');
    aiAbortRef.current?.abort();
    aiAbortRef.current = new AbortController();

    const sourceBody = activeLoadedPage?.text
      ? activeLoadedPage.text.slice(0, 12000)
      : activeTab?.notes || '';

    try {
      const result = await streamChat(
        '/api/ai/copilot/stream',
        {
          mode: useMode,
          prompt: textToSend,
          ...(getLanguage().code !== 'en' ? { language: getLanguage().aiName } : {}),
          context: activeTab
            ? `Active Tab: ${activeLoadedPage?.title || activeTab.title} (${activeTab.url})\nContainer: ${activeTab.containerId}\nContent:\n${sourceBody}`
            : '',
        },
        { onDelta: (delta) => setAiOutput((prev) => prev + delta), signal: aiAbortRef.current?.signal }
      );
      if (!result.text) setAiError('The model returned an empty response. Try rephrasing your prompt.');
    } catch (err: unknown) {
      if (aiAbortRef.current?.signal.aborted) {
        setAiOutput((prev) => `${prev}\n\n_(cancelled)_`);
      } else {
        setAiError(err instanceof Error ? err.message : 'Network error.');
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handleCreateContainer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContainerLabel.trim()) return;
    addContainer({
      id: newContainerId.trim() || undefined,
      label: newContainerLabel.trim(),
      group: newContainerGroup,
      color: newContainerColor,
      userAgent: 'Linux Desktop',
      routing: newContainerGroup === 'Disposable' ? 'Tor SOCKS5' : 'Direct',
      doh: 'Quad9 9.9.9.9',
      adShield: true,
      darkShader: true,
      notes: '',
    });
    setNewContainerId('');
    setNewContainerLabel('');
  };

  const handleAddBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bmTitle.trim() || !bmUrl.trim()) return;
    const check = checkUrlSafety(bmUrl, blocklist);
    if (!check.safe) {
      notify(check.reasons[0] || 'Blocked unsafe bookmark URL.', 'error');
      return;
    }
    const clean = sanitizeHttpUrl(bmUrl);
    if (!clean) {
      notify('Invalid URL.', 'error');
      return;
    }
    addBookmark({
      title: bmTitle.trim(),
      url: clean,
      containerId: bmContainer,
      category: bmContainer === 'global' ? 'General' : bmContainer,
    });
    setBmTitle('');
    setBmUrl('');
  };

  const handleRunSnippet = () => {
    try {
      const fn = new Function(`"use strict"; ${snippet}`);
      const res = fn();
      setSnippetOutput(typeof res === 'string' ? res : JSON.stringify(res, null, 2));
    } catch (err: unknown) {
      setSnippetOutput(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const safeHref = activeTab ? sanitizeHttpUrl(activeTab.url) : null;
  // Sites with a dedicated Lite renderer (or aggressive anti-bot protection) open in Lite by default; Live stays one click away.
  const prefersLite = useMemo(() => {
    if (!safeHref) return false;
    try {
      const host = new URL(safeHref).hostname.replace(/^www\./, '');
      return /(^|\.)(youtube\.com|youtu\.be|reddit\.com|bsky\.app)$/.test(host);
    } catch {
      return false;
    }
  }, [safeHref]);
  const jsBlockedForActive = useMemo(() => {
    if (!safeHref) return false;
    try {
      const origin = new URL(safeHref).origin;
      const record = sitePermissions.find((p) => p.origin === origin);
      return record?.javascript === 'block';
    } catch {
      return false;
    }
  }, [safeHref, sitePermissions]);
  const activeUrlCleaned = useMemo(
    () => (activeTab ? stripTrackingParams(activeTab.url) : { cleanUrl: '', removedParams: [] }),
    [activeTab]
  );
  const secondarySafeHref = secondaryTab ? sanitizeHttpUrl(secondaryTab.url) : null;
  const isCrossOriginDirect = useMemo(() => {
    if (!safeHref || typeof window === 'undefined') return false;
    try {
      return new URL(safeHref).origin !== window.location.origin;
    } catch {
      return false;
    }
  }, [safeHref]);
  const buildProxySrc = (url: string, ua: UserAgentProfile, adShield: boolean) =>
    `/api/browser/proxy?url=${encodeURIComponent(url)}&ua=${encodeURIComponent(ua)}&adShield=${adShield ? '1' : '0'}`;
  const activeProxySrc =
    activeTab && safeHref ? buildProxySrc(safeHref, activeTab.userAgent, activeTab.adShield) : null;
  const secondaryProxySrc =
    secondaryTab && secondarySafeHref
      ? buildProxySrc(secondarySafeHref, secondaryTab.userAgent, secondaryTab.adShield)
      : null;
  const readingMins = activeLoadedPage ? Math.max(1, Math.round(activeLoadedPage.wordCount / 220)) : 0;
  const activeZoom = Math.min(200, Math.max(50, Math.round((activeTab?.zoom ?? browserSettings.defaultZoom) / 10) * 10));
  const ZOOM_CLASS_MAP: Record<number, string> = {
    50: '[zoom:0.5]',
    60: '[zoom:0.6]',
    70: '[zoom:0.7]',
    80: '[zoom:0.8]',
    90: '[zoom:0.9]',
    100: '[zoom:1]',
    110: '[zoom:1.1]',
    120: '[zoom:1.2]',
    130: '[zoom:1.3]',
    140: '[zoom:1.4]',
    150: '[zoom:1.5]',
    160: '[zoom:1.6]',
    170: '[zoom:1.7]',
    180: '[zoom:1.8]',
    190: '[zoom:1.9]',
    200: '[zoom:2]',
  };
  const activeZoomClass = ZOOM_CLASS_MAP[activeZoom] ?? '[zoom:1]';
  const readerTextClass = readerScale === 'lg' ? 'text-base leading-8' : readerScale === 'sm' ? 'text-xs leading-6' : 'text-sm leading-7';
  const viewportHeightClass = expanded ? 'h-[80vh] min-h-[560px]' : 'h-[64vh] min-h-[460px]';

  return (
    <div className="space-y-4">
      {/* Sub-navigation Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
          {(
            [
              { id: 'browser', label: t('browser') },
              { id: 'history', label: `${t('history')} (${browsingHistory.length})` },
              { id: 'downloads', label: `${t('downloads')} (${downloads.length})` },
              { id: 'extensions', label: `${t('extensions')} (${extensions.filter((e) => e.enabled).length})` },
              { id: 'settings', label: t('settings') },
              { id: 'containers', label: `${t('profiles')} (${containers.length})` },
              { id: 'bookmarks', label: `${t('bookmarks')} (${bookmarks.length})` },
              { id: 'shield', label: `${t('blocklist')} (${blocklist.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubView(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subView === item.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {subView === 'browser' && (
            <>
              <button
                type="button"
                onClick={() => setSplitEnabled((s) => !s)}
                className={`hidden xl:inline-flex h-9 px-3 items-center gap-1.5 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
                  splitEnabled
                    ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]'
                    : 'bg-[#131922] border-[#1E2736] text-[#C9D4E0] hover:border-[#2B384D]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" /> {t('split')}
              </button>
              <button
                type="button"
                onClick={() => setSessionOpen((s) => !s)}
                className={`h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
                  sessionOpen
                    ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]'
                    : 'bg-[#131922] border-[#1E2736] text-[#C9D4E0] hover:border-[#2B384D]'
                }`}
                title="Save/restore multi-account sessions & launch real persistent browser profiles"
              >
                <Save className="w-3.5 h-3.5" /> {t('session')}
              </button>
              <button
                type="button"
                onClick={() => setVaultOpen((v) => !v)}
                className={`h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
                  vaultOpen
                    ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]'
                    : 'bg-[#131922] border-[#1E2736] text-[#C9D4E0] hover:border-[#2B384D]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" /> {t('vault')}
              </button>
              <button
                type="button"
                onClick={() => setSideAiOpen((s) => !s)}
                className={`h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
                  sideAiOpen
                    ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]'
                    : 'bg-[#131922] border-[#1E2736] text-[#C9D4E0] hover:border-[#2B384D]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" /> {t('aiPanel')}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              openTab(targetProfileId, { title: `${targetProfileId} Tab`, url: 'https://news.ycombinator.com' });
              setPaneMode('speeddial');
            }}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded-lg transition-colors whitespace-nowrap"
            title={`Open another page inside account ${targetProfileId}`}
          >
            <Plus className="w-3.5 h-3.5" /> {t('newTab')} ({targetProfileId})
          </button>
          <button
            type="button"
            onClick={() => {
              openTab('Burner', { burner: true, title: 'Burner Tab', url: 'https://html.duckduckgo.com/html/' });
              setPaneMode('speeddial');
            }}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium bg-[#1D1215] border border-[#3B1D22] hover:border-[#EF4444] text-[#FCA5A5] rounded-lg transition-colors whitespace-nowrap"
          >
            <Flame className="w-3.5 h-3.5" /> {t('burnerTab')}
          </button>
        </div>
      </div>

      {/* Main Browser Workspace */}
      {subView === 'browser' && (
        <div className="flex flex-col xl:flex-row gap-4 items-start">
          <div className="flex-1 min-w-0 w-full deck-surface rounded-xl overflow-hidden">
            {/* Account Workspace Switcher (Group multiple tabs inside ONE account, or switch accounts) */}
            <div className="px-2.5 py-2 bg-[#06080B] border-b border-[#1E2736] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setActiveProfileFilter('ALL')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    activeProfileFilter === 'ALL'
                      ? 'bg-[#182230] border-[#22D3EE]/60 text-[#22D3EE]'
                      : 'bg-[#0D1117] border-[#1E2736] text-[#8B9BB0] hover:text-white'
                  }`}
                >
                  All ({tabs.length})
                </button>
                {containers.map((c) => {
                  const count = tabCountByProfile[c.id] ?? 0;
                  const active = activeProfileFilter === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setActiveProfileFilter(c.id);
                        const firstInProfile = tabs.find((t) => t.containerId === c.id);
                        if (firstInProfile) {
                          setActiveTabId(firstInProfile.id);
                          setFrameLoading(true);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded-md border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        active
                          ? 'bg-[#131D29] text-white'
                          : count > 0
                          ? 'bg-[#0D1117] border-[#1E2736] text-[#C9D4E0] hover:border-[#2B384D]'
                          : 'bg-[#090C12] border-transparent text-[#5C6B80] hover:text-[#9BA8BA]'
                      }`}
                      style={active ? { borderColor: c.color } : undefined}
                      title={`${c.label} (${count} open tab${count === 1 ? '' : 's'})`}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                      <span>{c.id}</span>
                      {count > 0 && <span className="text-[10px] text-[#8B9BB0]">({count})</span>}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setNewAcctOpen((v) => !v)}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 hover:border-[#22D3EE] rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <FolderPlus className="w-3 h-3" /> {t('newAccount')}
                </button>
                <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-mono text-[#10B981] whitespace-nowrap tabular-nums">
                  Saved {new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            </div>

            {/* Inline Quick New Account Creator */}
            {newAcctOpen && (
              <form
                onSubmit={handleQuickCreateAccount}
                className="px-3 py-2.5 bg-[#0A0E14] border-b border-[#1E2736] flex flex-wrap items-center gap-2"
              >
                <input
                  value={quickAcctLabel}
                  onChange={(e) => setQuickAcctLabel(e.target.value)}
                  placeholder="Account name (e.g. Gmail Business or FB Main)"
                  className="flex-1 min-w-[200px] bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#22D3EE]"
                  required
                />
                <select
                  value={quickAcctGroup}
                  onChange={(e) => setQuickAcctGroup(e.target.value as typeof quickAcctGroup)}
                  className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2 py-1.5 text-xs text-white outline-none"
                >
                  <option value="Gmail">Gmail</option>
                  <option value="Social">Social</option>
                  <option value="Work">Work</option>
                  <option value="Finance">Finance</option>
                  <option value="Disposable">Burner</option>
                </select>
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] rounded-lg whitespace-nowrap"
                >
                  Create &amp; Open
                </button>
                <button
                  type="button"
                  onClick={() => setNewAcctOpen(false)}
                  className="px-2 py-1.5 text-xs text-[#8B9BB0] hover:text-white"
                >
                  Cancel
                </button>
              </form>
            )}

            {/* Multi-Tab Strip (Filtered by selected account, or ALL) */}
            <div className="flex items-center gap-1 px-2 pt-2 bg-[#080B10] border-b border-[#1E2736] overflow-x-auto">
              {visibleTabs.map((tab) => {
                const c = containers.find((x) => x.id === tab.containerId);
                const isSelected = activeTab?.id === tab.id;
                return (
                  <div
                    key={tab.id}
                    onClick={() => {
                      setActiveTabId(tab.id);
                      setFrameLoading(true);
                    }}
                    className={`group flex items-center gap-2 px-3 py-2 min-w-[140px] max-w-[220px] rounded-t-lg border-t border-x cursor-pointer transition-colors shrink-0 ${
                      isSelected
                        ? 'bg-[#0D1117] text-white'
                        : 'bg-[#0A0E14] text-[#8B9BB0] border-transparent hover:bg-[#10161F]'
                    }`}
                    style={{
                      borderTopColor: isSelected ? (tab.burner ? '#EF4444' : c?.color ?? '#22D3EE') : undefined,
                      borderTopWidth: isSelected ? '2px' : undefined,
                      borderLeftColor: isSelected ? '#1E2736' : undefined,
                      borderRightColor: isSelected ? '#1E2736' : undefined,
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: tab.burner ? '#EF4444' : c?.color ?? '#22D3EE' }}
                    />
                    {activeProfileFilter === 'ALL' && (
                      <span className="text-[10px] font-mono text-[#5C6B80] shrink-0">{tab.containerId}</span>
                    )}
                    <span className="text-xs font-medium truncate flex-1">{tab.title}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePinTab(tab.id);
                      }}
                      className={`shrink-0 ${tab.pinned ? 'text-[#22D3EE]' : 'text-[#5C6B80] opacity-0 group-hover:opacity-100 hover:text-white'}`}
                      title={tab.pinned ? 'Unpin tab' : 'Pin tab'}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMuteTab(tab.id);
                      }}
                      className={`shrink-0 ${tab.muted ? 'text-[#FACC15]' : 'text-[#5C6B80] opacity-0 group-hover:opacity-100 hover:text-white'}`}
                      title={tab.muted ? 'Unmute tab' : 'Mute tab'}
                    >
                      {tab.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className="text-[#5C6B80] hover:text-white shrink-0"
                      aria-label="Close tab"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  openTab(targetProfileId, { title: `${targetProfileId} Tab`, url: browserSettings.homepageUrl });
                  setPaneMode('speeddial');
                }}
                className="px-2.5 py-2 text-[11px] font-medium text-[#8B9BB0] hover:text-[#22D3EE] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                title={`Add another tab inside ${targetProfileId}`}
              >
                <Plus className="w-3.5 h-3.5" /> Tab in {targetProfileId}
              </button>
              {recentlyClosedCount > 0 && (
                <button
                  type="button"
                  onClick={reopenClosedTab}
                  className="px-2.5 py-2 text-[11px] font-medium text-[#9BA8BA] hover:text-[#22D3EE] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                  title="Reopen last closed tab (Ctrl+Shift+T)"
                >
                  <RotateCcw className="w-3 h-3" /> Reopen ({recentlyClosedCount})
                </button>
              )}
            </div>

            {activeTab ? (
              <div>
                {/* Omnibox & Browser Nav Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    navigateWithHistory(activeTab.id, urlDraft || activeTab.url, false);
                  }}
                  className="p-2.5 border-b border-[#1E2736] flex flex-col lg:flex-row gap-2 bg-[#0D1117]"
                >
                  <div className="flex items-center gap-1 flex-1 min-w-0">
                    <button
                      type="button"
                      disabled={!canGoBack}
                      onClick={() => stepHistory(-1)}
                      className="h-9 w-8 flex items-center justify-center rounded-lg text-[#9BA8BA] hover:text-white hover:bg-[#18202C] disabled:opacity-30 shrink-0"
                      title={t('back')}
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!canGoForward}
                      onClick={() => stepHistory(1)}
                      className="h-9 w-8 flex items-center justify-center rounded-lg text-[#9BA8BA] hover:text-white hover:bg-[#18202C] disabled:opacity-30 shrink-0"
                      title={t('forward')}
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (paneMode === 'reader' || paneMode === 'links') {
                          fetchTabPage(activeTab.id, activeTab.url, paneMode === 'reader');
                        } else {
                          setFrameLoading(true);
                          setFrameReloadKey((k) => k + 1);
                          if (paneMode === 'speeddial') setPaneMode('live');
                        }
                      }}
                      className="h-9 w-8 flex items-center justify-center rounded-lg text-[#9BA8BA] hover:text-white hover:bg-[#18202C] shrink-0"
                      title={t('reload')}
                    >
                      {loadingTabId === activeTab.id || (frameLoading && (paneMode === 'visual' || paneMode === 'direct' || paneMode === 'live')) ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#22D3EE]" />
                      ) : (
                        <RotateCw className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaneMode('speeddial')}
                      className="h-9 w-8 flex items-center justify-center rounded-lg text-[#9BA8BA] hover:text-white hover:bg-[#18202C] shrink-0"
                      title="Speed Dial Home"
                    >
                      <Home className="w-3.5 h-3.5" />
                    </button>

                    <select
                      value={activeTab.containerId}
                      onChange={(e) => updateTab(activeTab.id, { containerId: e.target.value })}
                      className="h-9 bg-[#06080B] border border-[#1E2736] rounded-lg px-2 text-xs font-mono text-white outline-none shrink-0"
                      style={{ borderColor: activeTab.burner ? '#EF4444' : activeContainer?.color }}
                      aria-label="Tab container profile"
                    >
                      {containers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id}
                        </option>
                      ))}
                    </select>

                    <div className="flex-1 min-w-0 flex items-center bg-[#06080B] border border-[#1E2736] focus-within:border-[#22D3EE] rounded-lg px-2.5 h-9 gap-2">
                      {activeSafety.safe ? (
                        <ShieldCheck className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                      )}
                      <input
                        value={urlDraft}
                        onChange={(e) => setUrlDraft(e.target.value)}
                        placeholder={activeTab.url}
                        className="flex-1 min-w-0 bg-transparent text-xs font-mono text-white placeholder:text-[#8B9BB0] outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleToggleBookmark}
                        className={isBookmarked ? 'text-[#FACC15]' : 'text-[#5C6B80] hover:text-white'}
                        title={isBookmarked ? 'Remove bookmark' : 'Bookmark page'}
                      >
                        <Star className="w-3.5 h-3.5" fill={isBookmarked ? '#FACC15' : 'none'} />
                      </button>
                    </div>

                    <button
                      type="submit"
                      className="h-9 px-3.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg hover:bg-[#38BDF8] transition-colors whitespace-nowrap shrink-0"
                    >
                      {t('go')}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeUrlCleaned.removedParams.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          navigateWithHistory(activeTab.id, activeUrlCleaned.cleanUrl, false);
                          copyText(activeUrlCleaned.cleanUrl, `Stripped ${activeUrlCleaned.removedParams.length} tracker param(s)`);
                        }}
                        className="h-9 px-2.5 text-xs font-medium text-[#10B981] bg-[#0B1D17] border border-[#10B981]/40 rounded-lg hover:border-[#10B981] inline-flex items-center gap-1 whitespace-nowrap"
                        title={`Clean URL (${activeUrlCleaned.removedParams.join(', ')})`}
                      >
                        <Scissors className="w-3.5 h-3.5" /> Clean
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyText(activeTab.url, 'Tab URL copied', false)}
                      className="h-9 px-2.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:text-white"
                      title="Copy URL"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleDuplicateTab}
                      className="h-9 px-2.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:text-white whitespace-nowrap"
                      title="Duplicate tab"
                    >{t('clone')}</button>
                    <button
                      type="button"
                      onClick={() => sendToInspector(activeTab.url)}
                      className="h-9 px-2.5 text-xs font-medium text-[#E6EDF3] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE] whitespace-nowrap"
                    >{t('audit')}</button>
                    <button
                      type="button"
                      onClick={() => sendToMediaRipper(activeTab.url)}
                      className="h-9 px-2.5 text-xs font-medium text-[#E6EDF3] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE] whitespace-nowrap"
                    >{t('rip')}</button>
                    {safeHref && activeSafety.safe && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg hover:border-[#22D3EE] whitespace-nowrap"
                        title="Open in external browser tab"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </form>

                {/* Per-Profile Instant Bookmark Ribbon */}
                <div className="px-3 py-1.5 bg-[#090C12] border-b border-[#1E2736] flex items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setBmScope((s) => (s === 'profile' ? 'all' : 'profile'))}
                    className="px-2 py-0.5 text-[10px] font-mono rounded border border-[#1E2736] text-[#22D3EE] bg-[#0D1117] hover:border-[#22D3EE] whitespace-nowrap shrink-0"
                    title="Toggle between active profile bookmarks and all bookmarks"
                  >
                    {bmScope === 'profile' ? `${activeTab.containerId}` : 'ALL'}
                  </button>
                  {ribbonBookmarks.length === 0 ? (
                    <span className="text-[11px] text-[#5C6B80] px-1">
                      No bookmarks for {activeTab.containerId} yet — click the star icon to save one.
                    </span>
                  ) : (
                    ribbonBookmarks.slice(0, 10).map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => navigateWithHistory(activeTab.id, bm.url, false)}
                        className="px-2.5 py-1 text-[11px] text-[#9BA8BA] hover:text-white hover:bg-[#131922] rounded transition-colors whitespace-nowrap shrink-0"
                      >
                        {bm.containerId === activeTab.containerId && bmScope === 'all' ? `${bm.containerId}: ` : ''}
                        {bm.title}
                      </button>
                    ))
                  )}
                </div>

                {/* Browser Viewport Mode Switch + Per-Tab Profile Controls */}
                <div className="px-3 py-2 bg-[#0A0E14] border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="inline-flex items-center gap-1 bg-[#06080B] border border-[#1E2736] rounded-lg p-0.5 overflow-x-auto max-w-full">
                    {(
                      [
                        { id: 'live', label: t('live') },
                        { id: 'visual', label: t('lite') },
                        { id: 'direct', label: t('direct') },
                        { id: 'speeddial', label: t('home') },
                        { id: 'reader', label: t('reader') },
                        { id: 'links', label: `${t('links')}${activeLoadedPage && activeLoadedPage.url === activeTab.url ? ` (${activeLoadedPage.links.length})` : ''}` },
                        { id: 'social', label: t('social') },
                        { id: 'notes', label: t('notes') },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setPaneMode(m.id);
                          if ((m.id === 'visual' || m.id === 'direct' || m.id === 'live') && activeTab) {
                            setFrameLoading(true);
                          }
                          if (
                            (m.id === 'reader' || m.id === 'links') &&
                            activeTab &&
                            (!activeLoadedPage || activeLoadedPage.url !== activeTab.url)
                          ) {
                            fetchTabPage(activeTab.id, activeTab.url, m.id === 'reader');
                          }
                        }}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          paneMode === m.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={activeTab.userAgent}
                      onChange={(e) => updateTab(activeTab.id, { userAgent: e.target.value as UserAgentProfile })}
                      className="bg-[#06080B] border border-[#1E2736] rounded px-2 py-1 text-[11px] text-white outline-none"
                    >
                      {UA_OPTIONS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <select
                      value={activeTab.routing}
                      onChange={(e) => updateTab(activeTab.id, { routing: e.target.value as RoutingMode })}
                      className="bg-[#06080B] border border-[#1E2736] rounded px-2 py-1 text-[11px] text-white outline-none"
                    >
                      {ROUTING_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                          {liveInfo && r === 'Tor SOCKS5' && !liveInfo.tor ? ' (not set up)' : ''}
                          {liveInfo && r === 'WARP WireGuard' && !liveInfo.warp ? ' (not set up)' : ''}
                        </option>
                      ))}
                    </select>
                    {activeContainer && (
                      <select
                        value={activeContainer.doh}
                        onChange={(e) => updateContainer(activeContainer.id, { doh: e.target.value as DohProvider })}
                        className="hidden sm:block bg-[#06080B] border border-[#1E2736] rounded px-2 py-1 text-[11px] text-white outline-none"
                      >
                        {DOH_OPTIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const next = !browserSettings.javascriptEnabled;
                        updateBrowserSettings({ javascriptEnabled: next });
                        getEngineBridge().setJavascriptEnabled(activeTab.containerId, next);
                        notify(`Default JavaScript ${next ? 'enabled' : 'disabled'} for native engine.`, 'info');
                      }}
                      className={`px-2 py-1 rounded border text-[11px] font-mono ${
                        browserSettings.javascriptEnabled
                          ? 'bg-[#132230] border-[#22D3EE]/40 text-[#22D3EE]'
                          : 'bg-[#1D1215] border-[#3B1D22] text-[#FCA5A5]'
                      }`}
                      title="Toggle JavaScript preference (enforced natively on Android/Linux engine)"
                    >
                      JS {browserSettings.javascriptEnabled ? 'On' : 'Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTab(activeTab.id, { adShield: !activeTab.adShield })}
                      className={`px-2 py-1 rounded border text-[11px] ${
                        activeTab.adShield
                          ? 'bg-[#10B981]/10 border-[#10B981]/40 text-[#6EE7B7]'
                          : 'bg-[#06080B] border-[#1E2736] text-[#8B9BB0]'
                      }`}
                    >
                      Shield {activeTab.adShield ? 'On' : 'Off'}
                    </button>
                    <div className="hidden sm:inline-flex items-center bg-[#06080B] border border-[#1E2736] rounded text-[11px] font-mono">
                      <button
                        type="button"
                        onClick={() => updateTab(activeTab.id, { zoom: Math.max(50, (activeTab.zoom ?? browserSettings.defaultZoom) - 10) })}
                        className="px-1.5 py-1 text-[#9BA8BA] hover:text-white"
                        title="Zoom out"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTab(activeTab.id, { zoom: 100 })}
                        className="px-1.5 py-1 text-[#E6EDF3] hover:text-[#22D3EE] tabular-nums"
                        title="Reset zoom to 100%"
                      >
                        {activeZoom}%
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTab(activeTab.id, { zoom: Math.min(200, (activeTab.zoom ?? browserSettings.defaultZoom) + 10) })}
                        className="px-1.5 py-1 text-[#9BA8BA] hover:text-white"
                        title="Zoom in"
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFindOpen((o) => !o)}
                      className={`px-2 py-1 rounded border text-[11px] ${
                        findOpen ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]' : 'border-[#1E2736] bg-[#06080B] text-[#9BA8BA] hover:text-white'
                      }`}
                      title={`${t('findInPage')} (Ctrl+F)`}
                    >
                      <Search className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="hidden sm:inline-flex px-2 py-1 rounded border border-[#1E2736] bg-[#06080B] text-[#9BA8BA] hover:text-white"
                      title={t('print')}
                    >
                      <Printer className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDevToolsOpen((o) => !o)}
                      className={`px-2 py-1 rounded border text-[11px] font-mono ${
                        devToolsOpen ? 'bg-[#132230] border-[#22D3EE] text-[#22D3EE]' : 'border-[#1E2736] bg-[#06080B] text-[#9BA8BA] hover:text-white'
                      }`}
                      title="Toggle DevTools (F12)"
                    >{t('devTools')}</button>
                    <button
                      type="button"
                      onClick={() => setExpanded((v) => !v)}
                      className="px-2 py-1 rounded border border-[#1E2736] bg-[#06080B] text-[#9BA8BA] hover:text-white inline-flex items-center gap-1 text-[11px]"
                      title={expanded ? 'Compact view' : 'Expand browser height'}
                    >
                      {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                {/* Find-in-Page Bar (Ctrl+F) */}
                {findOpen && (
                  <div className="px-3 py-1.5 bg-[#0A0E14] border-b border-[#1E2736] flex items-center gap-2 text-xs">
                    <Search className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                    <input
                      value={findQuery}
                      onChange={(e) => {
                        setFindQuery(e.target.value);
                        if (paneMode === 'live') {
                          const text = e.target.value.trim();
                          if (!text) {
                            setLiveFindState('idle');
                            return;
                          }
                          setLiveFindState('idle');
                          window.setTimeout(() => {
                            if (text) setLiveCommand({ id: Date.now(), cmd: 'find', text });
                          }, 350);
                        }
                      }}
                      placeholder={paneMode === 'live' ? 'Find in the live page (highlights the first match; search again for the next)...' : 'Find in Reader / Notes text...'}
                      className="flex-1 bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1 text-xs text-white outline-none focus:border-[#22D3EE]"
                      autoFocus
                    />
                    {findQuery.trim() && paneMode === 'live' && (
                      <span className="font-mono text-[11px] text-[#8B9BB0] tabular-nums">{liveFindState === 'found' ? 'match highlighted' : liveFindState === 'none' ? 'no match' : 'searching…'}</span>
                    )}
                    {findQuery.trim() && paneMode !== 'live' && (
                      <span className="font-mono text-[11px] text-[#8B9BB0] tabular-nums">
                        {((activeLoadedPage?.text || activeTab.notes || '').toLowerCase().split(findQuery.trim().toLowerCase()).length - 1)} match(es)
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setFindOpen(false)}
                      className="text-[#8B9BB0] hover:text-white"
                      aria-label="Close find bar"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Single or Split View Body */}
                <div className={`grid grid-cols-1 ${secondaryTab ? 'xl:grid-cols-2' : ''}`}>
                  <div className={paneMode === 'visual' || paneMode === 'direct' ? 'min-w-0 relative bg-[#080B10]' : 'p-4 lg:p-5 min-h-[420px]'}>
                    {/* LIVE MODE: JavaScript-capable proxy inside an opaque-origin sandbox */}
                    {paneMode === 'live' && activeLiveSrc && !jsBlockedForActive && !prefersLite && activeSafety.safe && (
                      <div className={`relative w-full ${viewportHeightClass} flex flex-col bg-[#0A0E14]`}>
                        <div className="px-3 py-1 bg-[#0A0E14] border-b border-[#1E2736] flex items-center justify-between gap-2 text-[11px] text-[#8B9BB0] shrink-0">
                          <span className="inline-flex items-center gap-1.5 truncate font-mono">
                            <Zap className="w-3 h-3 text-[#10B981] shrink-0" />
                            Live · JavaScript on · container {activeTab.containerId} · {activeTab.userAgent}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button type="button" onClick={() => setPaneMode('reader')} className="text-[#9BA8BA] hover:text-white">
                              Reader
                            </button>
                            <button type="button" onClick={() => setPaneMode('visual')} className="text-[#22D3EE] hover:underline">
                              Lite
                            </button>
                          </div>
                        </div>
                        <LiveFrame
                          key={`live-${activeTab.id}-${frameReloadKey}-${activeTab.containerId}-${activeTab.userAgent}-${activeTab.adShield}`}
                          command={liveCommand}
                          onCommandResult={(r) => {
                            if (r.cmd === 'find') setLiveFindState(r.found ? 'found' : 'none');
                            if (r.cmd === 'autofill') notify(r.message || (r.ok ? 'Filled' : 'Could not fill the login'), r.ok ? 'success' : 'error');
                          }}
                          src={activeLiveSrc}
                          title={activeTab.title}
                          zoomClass={activeZoomClass}
                          loading={frameLoading}
                          realUrl={safeHref ?? ''}
                          onNav={(url, title) => {
                            if (!activeTab) return;
                            updateTab(activeTab.id, {
                              ...(url && url !== activeTab.url ? { url } : {}),
                              ...(title ? { title: title.slice(0, 60) } : {}),
                            });
                            if (url && url !== activeTab.url && !activeTab.burner) recordHistory(url, title || activeTab.title, activeTab.containerId);
                          }}
                          onOpen={(url) => {
                            if (!activeTab) return;
                            const clean = sanitizeHttpUrl(url);
                            if (!clean) return;
                            openTab(activeTab.containerId, { title: new URL(clean).hostname.replace(/^www\./, ''), url: clean });
                          }}
                          onReady={() => setFrameLoading(false)}
                          onLite={() => setPaneMode('visual')}
                          onConsole={(entry) => {
                            setPageConsole((prev) => {
                              if (prev.length && prev[prev.length - 1].text === entry.text) return prev;
                              return [...prev.slice(-199), entry];
                            });
                            if (entry.level === 'error') console.warn('[ghostshell-live]', entry.text, entry.url);
                          }}
                        />
                      </div>
                    )}
                    {paneMode === 'live' && jsBlockedForActive && activeSafety.safe && (
                      <div className="p-4 text-xs text-[#FACC15] bg-[#1D1A12] border-b border-[#3B3418]">
                        JavaScript is blocked for this site (Settings &gt; Site permissions), so it opens in Lite mode.
                      </div>
                    )}

                    {/* LITE MODE (static, no scripts) */}
                    {(paneMode === 'visual' || (paneMode === 'live' && (jsBlockedForActive || prefersLite))) && activeProxySrc && (
                      <div className={`relative w-full ${viewportHeightClass} flex flex-col bg-[#0A0E14]`}>
                        {frameLoading && (
                          <div className="absolute inset-x-0 top-0 z-10 h-1 bg-[#0D1117] overflow-hidden">
                            <div className="h-full w-1/3 bg-[#22D3EE] animate-pulse" />
                          </div>
                        )}
                        <div className="px-3 py-1 bg-[#0A0E14] border-b border-[#1E2736] flex items-center justify-between gap-2 text-[11px] text-[#8B9BB0] shrink-0">
                          <span className="inline-flex items-center gap-1.5 truncate font-mono">
                            <Globe className="w-3 h-3 text-[#22D3EE] shrink-0" />
                            Lite · no scripts · {activeTab.userAgent}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setPaneMode('reader');
                                fetchTabPage(activeTab.id, activeTab.url, true);
                              }}
                              className="text-[#9BA8BA] hover:text-white"
                            >
                              Reader
                            </button>
                            <button type="button" onClick={() => setPaneMode('live')} className="text-[#22D3EE] hover:underline">
                              Live
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaneMode('direct')}
                              className="text-[#22D3EE] hover:underline"
                            >
                              Try Direct
                            </button>
                          </div>
                        </div>
                        <iframe
                          key={`${activeTab.id}-${activeTab.url}-${activeTab.userAgent}-${activeTab.adShield}-${frameReloadKey}`}
                          src={activeProxySrc}
                          title={`Live web view for ${activeTab.title}`}
                          sandbox="allow-forms allow-popups allow-popups-to-escape-sandbox"
                          referrerPolicy="no-referrer"
                          onLoad={() => setFrameLoading(false)}
                          className={`w-full flex-1 border-0 bg-[#0D1117] ${activeZoomClass}`}
                        />
                      </div>
                    )}

                    {/* DIRECT INTERACTIVE IFRAME (for JS sites/embeds that allow framing) */}
                    {paneMode === 'direct' && (
                      <div className={`relative w-full ${viewportHeightClass} flex flex-col bg-[#080B10]`}>
                        <div className="px-3 py-1 bg-[#0A0E14] border-b border-[#1E2736] flex items-center justify-between gap-2 text-[11px] text-[#8B9BB0] shrink-0">
                          <span className="truncate font-mono">
                            Direct embed · full interactive JS (some sites block framing)
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setFrameLoading(true);
                                setPaneMode('live');
                              }}
                              className="text-[#22D3EE] hover:underline"
                            >
                              Back to Live Web
                            </button>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#9BA8BA] hover:text-white inline-flex items-center gap-1"
                              >
                                Pop out <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                        {safeHref && isCrossOriginDirect && activeSafety.safe ? (
                          <iframe
                            key={`direct-${activeTab.id}-${activeTab.url}-${frameReloadKey}`}
                            src={safeHref}
                            title={`Direct view for ${activeTab.title}`}
                            sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
                            referrerPolicy="no-referrer"
                            onLoad={() => setFrameLoading(false)}
                            className={`w-full flex-1 border-0 bg-white ${activeZoomClass}`}
                          />
                        ) : (
                          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-2 text-xs text-[#8B9BB0]">
                            <p>Direct framing is only available for safe external public websites.</p>
                            <button
                              type="button"
                              onClick={() => setPaneMode('live')}
                              className="px-3 py-1.5 bg-[#22D3EE] text-[#06080B] font-medium rounded-lg"
                            >
                              Switch to Live Web
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* SPEED DIAL HOME */}
                    {paneMode === 'speeddial' && (
                      <div className="max-w-2xl mx-auto py-8 space-y-6">
                        <div className="text-center space-y-1.5">
                          <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
                            GhostShell Start
                          </h2>
                          <p className="text-xs text-[#8B9BB0]">
                            Search the web or open any public URL visually right inside Cyberdeck
                          </p>
                        </div>

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            navigateWithHistory(activeTab.id, homeSearch, false);
                          }}
                          className="flex gap-2"
                        >
                          <div className="flex-1 flex items-center gap-2.5 bg-[#06080B] border border-[#243044] focus-within:border-[#22D3EE] rounded-xl px-3.5 h-11">
                            <Search className="w-4 h-4 text-[#5C6B80]" />
                            <input
                              value={homeSearch}
                              onChange={(e) => setHomeSearch(e.target.value)}
                              placeholder="Search DuckDuckGo or paste https://..."
                              className="flex-1 bg-transparent text-sm text-white outline-none"
                            />
                          </div>
                          <button
                            type="submit"
                            className="h-11 px-5 bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-semibold rounded-xl whitespace-nowrap"
                          >
                            Go
                          </button>
                        </form>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {bookmarks.slice(0, 6).map((bm) => (
                            <button
                              key={bm.id}
                              type="button"
                              onClick={() => navigateWithHistory(activeTab.id, bm.url, false)}
                              className="bg-[#0A0E14] border border-[#1E2736] hover:border-[#22D3EE]/50 rounded-xl p-3 text-left transition-colors"
                            >
                              <div className="text-xs font-semibold text-white truncate">{bm.title}</div>
                              <div className="text-[11px] font-mono text-[#5C6B80] truncate mt-0.5">
                                {bm.url.replace(/^https?:\/\//, '')}
                              </div>
                            </button>
                          ))}
                        </div>

                        <div className="space-y-2 pt-2 border-t border-[#1E2736]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-mono text-[#8B9BB0]">Social Platforms &amp; Live Feeds</span>
                            <button
                              type="button"
                              onClick={() => setShowBatchOpen((v) => !v)}
                              className="text-[11px] text-[#22D3EE] hover:underline"
                            >
                              {showBatchOpen ? 'Hide Batch URLs' : '+ Batch Open URLs'}
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { label: 'YouTube', url: 'https://www.youtube.com' },
                              { label: 'Reddit', url: 'https://www.reddit.com' },
                              { label: 'Bluesky', url: 'https://bsky.app' },
                              { label: 'Instagram', url: 'https://www.instagram.com' },
                              { label: 'TikTok', url: 'https://www.tiktok.com' },
                              { label: 'X / Twitter', url: 'https://x.com' },
                              { label: 'Facebook', url: 'https://www.facebook.com' },
                              { label: 'LinkedIn', url: 'https://www.linkedin.com' },
                              { label: 'DuckDuckGo', url: 'https://html.duckduckgo.com/html/?q=linux+cyberdeck' },
                            ].map((s) => (
                              <button
                                key={s.label}
                                type="button"
                                onClick={() => navigateWithHistory(activeTab.id, s.url, false)}
                                className="px-3 py-1.5 text-xs text-[#9BA8BA] hover:text-white bg-[#0A0E14] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
                              >
                                {s.label}
                              </button>
                            ))}
                          </div>
                          {showBatchOpen && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const urls = Array.from(
                                  new Set(
                                    batchOpenDraft
                                      .split(/[\r\n]+/)
                                      .map((line) => sanitizeHttpUrl(line.trim()))
                                      .filter((u): u is string => Boolean(u))
                                  )
                                ).slice(0, 10);
                                if (urls.length === 0) {
                                  notify('Paste valid http:// or https:// URLs (one per line).', 'warn');
                                  return;
                                }
                                urls.forEach((u, idx) => {
                                  openTab(activeTab.containerId, {
                                    title: new URL(u).hostname.replace(/^www\./, ''),
                                    url: u,
                                    switchView: idx === 0,
                                  });
                                });
                                setBatchOpenDraft('');
                                setShowBatchOpen(false);
                                setPaneMode('live');
                                notify(`Opened ${urls.length} tabs in ${activeTab.containerId}.`, 'success');
                              }}
                              className="space-y-2 pt-2"
                            >
                              <textarea
                                value={batchOpenDraft}
                                onChange={(e) => setBatchOpenDraft(e.target.value)}
                                rows={3}
                                placeholder={'Paste up to 10 URLs (one per line) to launch in tabs:\nhttps://www.youtube.com/watch?v=...\nhttps://www.reddit.com/r/technology'}
                                className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
                              />
                              <div className="flex justify-end">
                                <button
                                  type="submit"
                                  className="px-3.5 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg"
                                >
                                  Launch Batch Tabs
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      </div>
                    )}

                    {/* LIVE BUILT-IN READER VIEW */}
                    {paneMode === 'reader' && (
                      <div className="space-y-4">
                        {loadingTabId === activeTab.id ? (
                          <div className="h-64 flex flex-col items-center justify-center gap-2 text-xs text-[#8B9BB0]">
                            <Loader2 className="w-5 h-5 animate-spin text-[#22D3EE]" />
                            Fetching clean reader view...
                          </div>
                        ) : activeError ? (
                          <div className="p-4 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA] space-y-2">
                            <p>{activeError}</p>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#22D3EE] underline"
                              >
                                Open directly in a browser tab <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        ) : activeLoadedPage ? (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1E2736]">
                              <div className="text-[11px] font-mono text-[#8B9BB0] tabular-nums">
                                {activeLoadedPage.wordCount} words · ~{readingMins} min read · {activeLoadedPage.latencyMs}ms
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <div className="inline-flex bg-[#06080B] border border-[#1E2736] rounded p-0.5 text-[11px]">
                                  {(['sm', 'md', 'lg'] as const).map((sz) => (
                                    <button
                                      key={sz}
                                      type="button"
                                      onClick={() => setReaderScale(sz)}
                                      className={`px-2 py-0.5 rounded uppercase ${
                                        readerScale === sz ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0]'
                                      }`}
                                    >
                                      {sz}
                                    </button>
                                  ))}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => runInlineAi('Summarize this page into crisp bullet points and key takeaways.', 'summarize')}
                                  className="px-2.5 py-1 text-[11px] font-medium text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded inline-flex items-center gap-1"
                                >
                                  <Sparkles className="w-3 h-3" /> Summarize
                                </button>
                                <select
                                  value={translateTarget}
                                  onChange={(e) => setTranslateTarget(e.target.value)}
                                  aria-label="Translation language"
                                  className="bg-[#06080B] border border-[#1E2736] rounded px-2 py-1 text-[11px] text-white outline-none"
                                >
                                  {['English', 'Español', 'Français', 'Deutsch', 'Português', 'Italiano', 'Русский', ' العربية', 'हिन्दी', 'বাংলা', '中文（简体）', '日本語', '한국어', 'Türkçe', 'Nederlands', 'Polski', 'Українська', 'Tiếng Việt', 'Indonesia', 'Swahili'].map((l) => (
                                    <option key={l} value={l}>
                                      {l}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => (translatedText ? setTranslatedText(null) : handleTranslate())}
                                  disabled={translating}
                                  className="px-2.5 py-1 text-[11px] font-medium text-[#A78BFA] bg-[#171226] border border-[#A78BFA]/30 rounded inline-flex items-center gap-1 disabled:opacity-50"
                                >
                                  {translating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Languages className="w-3 h-3" />}
                                  {translatedText ? 'Show original' : 'Translate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => sendToLeads(activeLoadedPage.text)}
                                  className="px-2.5 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded inline-flex items-center gap-1"
                                >
                                  <Table2 className="w-3 h-3" /> Leads
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    addOfflineDoc({
                                      title: activeLoadedPage.title,
                                      category: 'Reference',
                                      content: `Source: ${activeLoadedPage.url}\n\n${activeLoadedPage.text}`,
                                    })
                                  }
                                  className="px-2.5 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded inline-flex items-center gap-1"
                                >
                                  <HardDrive className="w-3 h-3" /> Save Offline
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const md = [
                                      `# ${activeLoadedPage.title}`,
                                      `Source: ${activeLoadedPage.url}`,
                                      activeLoadedPage.description ? `\n> ${activeLoadedPage.description}` : '',
                                      '',
                                      activeLoadedPage.text,
                                    ]
                                      .filter(Boolean)
                                      .join('\n');
                                    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                                    const href = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = href;
                                    a.download = `${activeLoadedPage.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'article'}.md`;
                                    a.click();
                                    URL.revokeObjectURL(href);
                                  }}
                                  className="px-2.5 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded inline-flex items-center gap-1"
                                >
                                  <Download className="w-3 h-3" /> .md
                                </button>
                              </div>
                            </div>

                            <article className={`max-w-[72ch] mx-auto py-2 space-y-3 ${activeZoomClass}`}>
                              <h2 className="font-display text-xl lg:text-2xl font-semibold text-white leading-tight">
                                {activeLoadedPage.title}
                              </h2>
                              {activeLoadedPage.description && (
                                <p className="text-sm text-[#9BA8BA] leading-relaxed">{activeLoadedPage.description}</p>
                              )}
                              <div className="pt-2 space-y-3">
                                {(translatedText ?? activeLoadedPage.text).split('\n').map((para, idx) => (
                                  <p key={idx} className={`${readerTextClass} text-[#D8E1EB] whitespace-pre-wrap`}>
                                    {para}
                                  </p>
                                ))}
                              </div>
                            </article>
                          </>
                        ) : (
                          <div className="h-60 flex flex-col items-center justify-center text-center gap-3">
                            <BookOpen className="w-6 h-6 text-[#5C6B80]" />
                            <p className="text-xs text-[#8B9BB0]">Click Read to load this URL into GhostShell&apos;s clean Reader View.</p>
                            <button
                              type="button"
                              onClick={() => fetchTabPage(activeTab.id, activeTab.url)}
                              className="px-4 py-2 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg"
                            >
                              Load Current URL
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* LINKS & HEADINGS EXPLORER (Click to follow links inside GhostShell!) */}
                    {paneMode === 'links' && (
                      <div className="space-y-4">
                        {!activeLoadedPage ? (
                          <div className="p-8 text-center text-xs text-[#5C6B80]">
                            Load a page in Reader View first to browse its headings and follow outbound links.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            <div className="space-y-2">
                              <h4 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                                <List className="w-3.5 h-3.5 text-[#22D3EE]" /> Page Outline ({activeLoadedPage.headings.length})
                              </h4>
                              <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-3 space-y-1.5 max-h-80 overflow-y-auto">
                                {activeLoadedPage.headings.length === 0 ? (
                                  <p className="text-xs text-[#5C6B80]">No headings detected.</p>
                                ) : (
                                  activeLoadedPage.headings.map((h, i) => (
                                    <div key={i} className="text-xs text-[#E6EDF3]" style={{ paddingLeft: `${(h.level - 1) * 12}px` }}>
                                      <span className="font-mono text-[#22D3EE] mr-2">H{h.level}</span>
                                      {h.text}
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>

                            <div className="space-y-2">
                              <h4 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5 text-[#22D3EE]" /> Outbound Links ({activeLoadedPage.links.length})
                              </h4>
                              <div className="bg-[#06080B] border border-[#1E2736] rounded-xl divide-y divide-[#1E2736] max-h-80 overflow-y-auto">
                                {activeLoadedPage.links.map((link) => (
                                  <div key={link} className="px-3 py-2 flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => navigateWithHistory(activeTab.id, link, false)}
                                      className="text-xs font-mono text-[#22D3EE] hover:underline truncate text-left"
                                    >
                                      {link}
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* INTEGRATED SOCIAL MEDIA SUITE (Social Intel, Cross-Search, Composer, Link Cleaner) */}
                    {paneMode === 'social' && (
                      <Suspense
                        fallback={
                          <div className="h-52 flex items-center justify-center gap-2 text-xs text-[#8B9BB0]">
                            <Loader2 className="w-4 h-4 animate-spin text-[#22D3EE]" /> Loading Social Studio...
                          </div>
                        }
                      >
                        <BrowserSocialView
                          activeTab={activeTab}
                          pageText={activeLoadedPage?.text}
                          onNavigate={(u) => navigateWithHistory(activeTab.id, u, false)}
                        />
                      </Suspense>
                    )}

                    {/* NOTES & JS SCRATCHPAD */}
                    {paneMode === 'notes' && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <label className="text-xs font-medium text-[#C9D4E0]">
                            Tab Notes ({activeTab.containerId})
                          </label>
                          <textarea
                            value={activeTab.notes}
                            onChange={(e) => updateTab(activeTab.id, { notes: e.target.value })}
                            placeholder="Keep session notes, copied details, or task checklists for this container tab..."
                            rows={5}
                            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-sm text-[#E6EDF3] placeholder:text-[#5C6B80] focus:border-[#22D3EE] outline-none resize-y"
                          />
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-[#C9D4E0]">Local JS Scratchpad</span>
                            <button
                              type="button"
                              onClick={handleRunSnippet}
                              className="px-2.5 py-1 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#22D3EE] rounded"
                            >
                              Run
                            </button>
                          </div>
                          <textarea
                            value={snippet}
                            onChange={(e) => setSnippet(e.target.value)}
                            rows={4}
                            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5 text-xs font-mono text-[#E6EDF3] outline-none focus:border-[#22D3EE]"
                          />
                          {snippetOutput !== null && (
                            <pre className="p-2.5 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-mono text-[#10B981] overflow-x-auto max-h-36 whitespace-pre-wrap">
                              {snippetOutput}
                            </pre>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Secondary Split-View Pane (Live visual webpage side-by-side!) */}
                  {secondaryTab && (
                    <div className={`border-t xl:border-t-0 xl:border-l border-[#1E2736] flex flex-col bg-[#090C12] ${viewportHeightClass}`}>
                      <div className="px-3 py-2 border-b border-[#1E2736] flex items-center justify-between gap-2 shrink-0">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-[#22D3EE]">Split · {secondaryTab.containerId}</div>
                          <div className="text-xs font-semibold text-white truncate">{secondaryTab.title}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTabId(secondaryTab.id)}
                          className="px-2.5 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE] shrink-0"
                        >
                          Focus
                        </button>
                      </div>
                      {secondaryProxySrc ? (
                        <iframe
                          key={`split-${secondaryTab.id}-${secondaryTab.url}-${secondaryTab.userAgent}-${secondaryTab.adShield}`}
                          src={secondaryProxySrc}
                          title={`Split view for ${secondaryTab.title}`}
                          sandbox="allow-forms allow-popups allow-popups-to-escape-sandbox"
                          referrerPolicy="no-referrer"
                          className="w-full flex-1 border-0 bg-[#0D1117]"
                        />
                      ) : (
                        <div className="flex-1 p-4 text-xs text-[#5C6B80]">Open a valid URL in this tab to preview side-by-side.</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-10 text-center space-y-4">
                <div>
                  <p className="text-sm font-medium text-white">
                    No open tabs inside <span className="font-mono text-[#22D3EE]">{targetProfileId}</span> yet
                  </p>
                  <p className="text-xs text-[#8B9BB0] mt-1">
                    Open multiple apps (Gmail, Facebook, YouTube, etc.) grouped inside this single account profile.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 max-w-lg mx-auto">
                  {quickAppLinks.map((app) => (
                    <button
                      key={app.label}
                      type="button"
                      onClick={() => {
                        openTab(targetProfileId, { title: app.label, url: app.url, switchView: false });
                        setPaneMode('live');
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded-lg"
                    >
                      + {app.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Session Persistence, Multi-App Launcher & Real Isolated Profile Drawer */}
          {sessionOpen && (
            <aside className="w-full xl:w-80 shrink-0 deck-surface rounded-xl overflow-hidden flex flex-col">
              <div className="px-3.5 py-3 border-b border-[#1E2736] flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Save className="w-3.5 h-3.5 text-[#22D3EE]" /> Session · {targetProfileId}
                </span>
                <button type="button" onClick={() => setSessionOpen(false)} className="text-[#5C6B80] hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 space-y-4 max-h-[75vh] overflow-y-auto">
                {/* Auto-Save Status */}
                <div className="p-2.5 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[#10B981] font-medium">Auto-Save Active</span>
                    <span className="text-[10px] font-mono text-[#5C6B80] tabular-nums">
                      {new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8B9BB0] leading-relaxed">
                    Your accounts, tabs, bookmarks, and notes stay saved on refresh. Burner tabs wipe on close.
                  </p>
                </div>

                {/* Add Multiple Pages Inside This Same Account */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-white">Add Pages to {targetProfileId}</span>
                    {tabCountByProfile[targetProfileId] > 0 && (
                      <button
                        type="button"
                        onClick={() => closeProfileTabs(targetProfileId)}
                        className="text-[10px] text-[#8B9BB0] hover:text-[#EF4444]"
                      >
                        Close all
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {quickAppLinks.map((app) => (
                      <button
                        key={app.label}
                        type="button"
                        onClick={() => {
                          openTab(targetProfileId, { title: app.label, url: app.url, switchView: false });
                          setFrameLoading(true);
                        }}
                        className="px-2.5 py-1.5 text-[11px] text-left bg-[#0A0E14] border border-[#1E2736] hover:border-[#22D3EE] text-[#E6EDF3] rounded-lg truncate"
                      >
                        + {app.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Saved Workspace Snapshots */}
                <div className="space-y-2 pt-2 border-t border-[#1E2736]">
                  <span className="text-[11px] font-semibold text-white">Saved Workspace Snapshots</span>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveSessionSnapshot(snapshotName);
                      setSnapshotName('');
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      value={snapshotName}
                      onChange={(e) => setSnapshotName(e.target.value)}
                      placeholder="Snapshot name..."
                      className="flex-1 min-w-0 bg-[#06080B] border border-[#1E2736] rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-[#22D3EE]"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg whitespace-nowrap"
                    >
                      Save
                    </button>
                  </form>
                  {sessionSnapshots.length === 0 ? (
                    <p className="text-[11px] text-[#5C6B80]">No snapshots yet. Save your current multi-account layout to restore anytime.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {sessionSnapshots.map((snap) => (
                        <div key={snap.id} className="p-2 bg-[#06080B] border border-[#1E2736] rounded-lg flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-white truncate">{snap.name}</div>
                            <div className="text-[10px] font-mono text-[#5C6B80] tabular-nums">{snap.tabs.length} tabs</div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => restoreSessionSnapshot(snap.id)}
                              className="p-1 text-[#22D3EE] hover:bg-[#132230] rounded"
                              title="Restore snapshot"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteSessionSnapshot(snap.id)}
                              className="p-1 text-[#5C6B80] hover:text-[#EF4444] rounded"
                              title="Delete snapshot"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Real Persistent Browser Profile Launcher (keeps real Gmail/Facebook cookies permanently logged in!) */}
                <div className="space-y-2 pt-2 border-t border-[#1E2736]">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                    <Terminal className="w-3.5 h-3.5 text-[#22D3EE]" /> Real Persistent Profile ({targetProfileId})
                  </div>
                  <p className="text-[11px] text-[#8B9BB0] leading-relaxed">
                    Launch all tabs in <span className="font-mono text-white">{targetProfileId}</span> inside its own isolated Chrome profile so Gmail &amp; Facebook stay signed in with zero auto-logout.
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText(profileLaunchCommand, `Copied Linux launcher for ${targetProfileId}`)}
                      className="flex-1 py-1.5 text-[11px] font-medium bg-[#132230] border border-[#22D3EE]/30 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg"
                    >
                      Copy Linux Cmd
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(profileWinLaunchCommand, `Copied Windows launcher for ${targetProfileId}`)}
                      className="flex-1 py-1.5 text-[11px] font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#E6EDF3] rounded-lg"
                    >
                      Copy Windows
                    </button>
                  </div>
                </div>
              </div>
            </aside>
          )}

          {/* Profile Credentials Drawer (from encrypted Blackbox Vault) */}
          {vaultOpen && (
            <aside className="w-full xl:w-72 shrink-0 deck-surface rounded-xl overflow-hidden flex flex-col">
              <div className="px-3.5 py-3 border-b border-[#1E2736] flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#22D3EE]" /> Profile Logins ({activeTab?.containerId || 'Vault'})
                </span>
                <button type="button" onClick={() => setVaultOpen(false)} className="text-[#5C6B80] hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 space-y-2.5">
                {!vaultUnlocked ? (
                  <div className="space-y-2 text-xs text-[#8B9BB0]">
                    <p>Your Gmail and social logins live encrypted inside Blackbox Vault.</p>
                    <button
                      type="button"
                      onClick={() => setActiveModule('blackbox')}
                      className="w-full h-9 bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium rounded-lg"
                    >
                      Open Blackbox Vault to Unlock / Add
                    </button>
                  </div>
                ) : profileLogins.length === 0 ? (
                  <div className="space-y-2 text-xs text-[#8B9BB0]">
                    <p>No logins saved yet for {activeTab?.containerId}.</p>
                    <button
                      type="button"
                      onClick={() => setActiveModule('blackbox')}
                      className="w-full h-9 bg-[#132230] border border-[#22D3EE]/40 text-[#22D3EE] font-medium rounded-lg"
                    >
                      Add Gmail Login in Blackbox
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {profileLogins.map((login) => (
                      <div key={login.id} className="p-2.5 bg-[#06080B] border border-[#1E2736] rounded-lg space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">{login.title}</span>
                          <span className="text-[10px] font-mono text-[#22D3EE]">{login.containerId}</span>
                        </div>
                        <div className="text-[11px] font-mono text-[#8B9BB0] truncate">{login.username}</div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyText(login.username, 'Username copied', false)}
                            className="flex-1 py-1 text-[11px] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#E6EDF3] rounded"
                          >
                            Copy Email
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(login.password, 'Password copied', false)}
                            className="flex-1 py-1 text-[11px] bg-[#132230] border border-[#22D3EE]/30 hover:border-[#22D3EE] text-[#22D3EE] rounded"
                          >
                            Copy Pass
                          </button>
                        </div>
                        {paneMode === 'live' && (
                          <button
                            type="button"
                            onClick={() => {
                              // Password managers only fill the site a login was saved for; ask before crossing domains.
                              let allowed = true;
                              try {
                                const saved = login.url ? new URL(login.url).hostname.replace(/^www\./, '') : '';
                                const here = activeTab?.url ? new URL(activeTab.url).hostname.replace(/^www\./, '') : '';
                                if (saved && here && saved !== here && !here.endsWith('.' + saved)) allowed = window.confirm(`This login was saved for ${saved}, but the page is ${here}. Fill it anyway?`);
                              } catch {
                                /* keep allowed */
                              }
                              if (allowed) setLiveCommand({ id: Date.now(), cmd: 'autofill', user: login.username, pass: login.password });
                            }}
                            className="w-full py-1 text-[11px] bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium rounded"
                          >
                            Fill into page
                          </button>
                        )}
                      </div>
                    ))}

                    {profileTotps.length > 0 && (
                      <div className="pt-2 border-t border-[#1E2736] space-y-2">
                        <div className="text-[11px] font-semibold text-white">Live 2FA / TOTP Codes</div>
                        {profileTotps.map((totp) => {
                          const live = vaultTotpCodes[totp.id];
                          return (
                            <div key={totp.id} className="p-2 bg-[#06080B] border border-[#1E2736] rounded-lg flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[11px] font-medium text-white truncate">{totp.issuer}</div>
                                <div className="text-[10px] font-mono text-[#5C6B80] truncate">{totp.account}</div>
                              </div>
                              <button
                                type="button"
                                onClick={() => live?.code && copyText(live.code, '2FA code copied', false)}
                                className="px-2 py-1 bg-[#132230] border border-[#22D3EE]/30 hover:border-[#22D3EE] rounded text-right shrink-0"
                                title="Click to copy 6-digit 2FA code"
                              >
                                <div className="font-mono text-xs font-semibold text-[#22D3EE] tabular-nums">
                                  {live?.code ?? '------'}
                                </div>
                                <div className="font-mono text-[9px] text-[#8B9BB0] tabular-nums">
                                  {live?.remaining ?? 30}s
                                </div>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setActiveModule('blackbox')}
                      className="w-full py-1.5 text-[11px] text-[#8B9BB0] hover:text-white"
                    >
                      Manage all accounts in Blackbox →
                    </button>
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Integrated AI Side Panel */}
          {sideAiOpen && (
            <aside className="w-full xl:w-80 shrink-0 deck-surface rounded-xl overflow-hidden flex flex-col">
              <div className="px-3.5 py-3 border-b border-[#1E2736] flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#22D3EE]" /> Inline Co-Pilot
                </span>
                <button type="button" onClick={() => setSideAiOpen(false)} className="text-[#5C6B80] hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runInlineAi();
                }}
                className="p-3 space-y-2.5"
              >
                <div className="grid grid-cols-3 gap-1 bg-[#06080B] p-1 rounded-lg border border-[#1E2736]">
                  {(['summarize', 'draft', 'chat'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAiMode(m)}
                      className={`py-1 text-[11px] rounded capitalize ${
                        aiMode === m ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  {[
                    { label: 'Summarize', mode: 'summarize' as const, prompt: 'Summarize the main points and takeaways of this page.' },
                    { label: 'Social Post', mode: 'draft' as const, prompt: 'Draft 2 natural social media captions + 5 hashtags based on this page.' },
                    { label: 'Human Reply', mode: 'draft' as const, prompt: 'Write 3 thoughtful, natural human replies to engage on this topic.' },
                  ].map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => runInlineAi(q.prompt, q.mode)}
                      className="px-2 py-0.5 text-[10px] bg-[#0D1117] border border-[#1E2736] hover:border-[#22D3EE] text-[#9BA8BA] hover:text-white rounded"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <textarea
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Ask AI or draft social copy from this tab..."
                  rows={3}
                  className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5 text-xs text-white outline-none focus:border-[#22D3EE]"
                />
                <button
                  type="submit"
                  disabled={aiBusy || !aiPrompt.trim()}
                  className="w-full h-9 bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] font-medium text-xs rounded-lg inline-flex items-center justify-center gap-1.5"
                >
                  {aiBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Ask About Page
                </button>
              </form>
              {aiError && <p className="px-3 pb-3 text-xs text-[#FCA5A5]">{aiError}</p>}
              {aiOutput && (
                <div className="px-3 pb-3 space-y-2">
                  <pre className="p-2.5 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs text-[#E6EDF3] whitespace-pre-wrap max-h-72 overflow-y-auto leading-relaxed">
                    {aiOutput}
                  </pre>
                  <button
                    type="button"
                    onClick={() => copyText(aiOutput, 'AI output copied')}
                    className="w-full py-1.5 text-xs text-[#22D3EE] bg-[#131922] border border-[#1E2736] rounded-lg"
                  >
                    Copy Output
                  </button>
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {/* Docked DevTools Drawer (Console, DOM, Network, Storage, Engine) */}
      {subView === 'browser' && devToolsOpen && activeTab && (
        <div className="deck-surface rounded-xl overflow-hidden">
          <BrowserDevToolsDrawer
            activeTab={activeTab}
            loadedPage={activeLoadedPage}
            onClose={() => setDevToolsOpen(false)}
            onFetchPage={() => fetchTabPage(activeTab.id, activeTab.url, false)}
          />
        </div>
      )}

      {/* Full Browser Manager Views */}
      {subView === 'history' && (
        <BrowserHistoryView
          onOpenUrl={(url, containerId) => {
            setActiveProfileFilter(containerId);
            openTab(containerId, { title: url.replace(/^https?:\/\//, '').slice(0, 26), url, switchView: false });
            setSubView('browser');
            setPaneMode('live');
          }}
        />
      )}
      {subView === 'downloads' && <BrowserDownloadsView activeProfileId={targetProfileId} />}
      {subView === 'extensions' && <BrowserExtensionsView />}
      {subView === 'settings' && <BrowserSettingsView />}

      {/* Identity Profiles Matrix */}
      {subView === 'containers' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateContainer} className="deck-surface rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input value={newContainerId} onChange={(e) => setNewContainerId(e.target.value)} placeholder="ID (e.g. G11)" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]" />
            <input value={newContainerLabel} onChange={(e) => setNewContainerLabel(e.target.value)} placeholder="Profile label" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]" required />
            <select value={newContainerGroup} onChange={(e) => setNewContainerGroup(e.target.value as typeof newContainerGroup)} className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none">
              <option value="Gmail">Gmail</option>
              <option value="Social">Social</option>
              <option value="Finance">Finance</option>
              <option value="Work">Work</option>
              <option value="Disposable">Disposable</option>
            </select>
            <div className="flex items-center gap-1.5">
              {CONTAINER_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setNewContainerColor(hex)}
                  className={`w-6 h-6 rounded-full border-2 transition-transform ${newContainerColor === hex ? 'border-white scale-110' : 'border-transparent'}`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Color ${hex}`}
                />
              ))}
            </div>
            <button type="submit" className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-medium rounded-lg px-4 py-2 whitespace-nowrap">
              Create Profile
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {containers.map((c) => (
              <div key={c.id} className="deck-surface rounded-xl p-4 flex flex-col justify-between gap-3" style={{ borderTopColor: c.color, borderTopWidth: '2px' }}>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-white">{c.id}</span>
                    <span className="text-[11px] text-[#8B9BB0]">{c.group}</span>
                  </div>
                  <div className="text-sm text-[#C9D4E0] mt-0.5">{c.label}</div>
                  <p className="text-[11px] font-mono text-[#5C6B80] mt-2">{c.userAgent} · {c.routing}</p>
                  <p className="text-[11px] font-mono text-[#5C6B80]">{c.doh}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    openTab(c.id, { title: c.label, url: c.group === 'Gmail' ? 'https://mail.google.com' : 'https://example.com' });
                    setSubView('browser');
                    setPaneMode('speeddial');
                  }}
                  className="w-full py-2 text-xs font-medium text-[#22D3EE] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg transition-colors"
                >
                  Open Tab in {c.id}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Smart Bookmarks */}
      {subView === 'bookmarks' && (
        <div className="space-y-4">
          <form onSubmit={handleAddBookmark} className="deck-surface rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
            <input value={bmTitle} onChange={(e) => setBmTitle(e.target.value)} placeholder="Bookmark title" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]" required />
            <input value={bmUrl} onChange={(e) => setBmUrl(e.target.value)} placeholder="https://example.com" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]" required />
            <select value={bmContainer} onChange={(e) => setBmContainer(e.target.value)} className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none">
              <option value="global">All Containers</option>
              {containers.map((c) => (
                <option key={c.id} value={c.id}>{c.id} ({c.label})</option>
              ))}
            </select>
            <button type="submit" className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-medium rounded-lg px-4 py-2 whitespace-nowrap">
              Save Bookmark
            </button>
          </form>

          <div className="deck-surface rounded-xl overflow-hidden">
            <div className="p-3 border-b border-[#1E2736] flex items-center gap-2">
              <Search className="w-4 h-4 text-[#5C6B80]" />
              <input value={bmSearch} onChange={(e) => setBmSearch(e.target.value)} placeholder="Filter bookmarks..." className="flex-1 bg-transparent text-xs text-white outline-none" />
            </div>
            <div className="divide-y divide-[#1E2736]">
              {filteredBookmarks.map((bm) => (
                <div key={bm.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#11161F]">
                  <div className="flex items-center gap-3 min-w-0">
                    <Bookmark className="w-4 h-4 text-[#22D3EE] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{bm.title}</div>
                      <div className="text-xs font-mono text-[#5C6B80] truncate">{bm.containerId} · {bm.url}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSubView('browser');
                        if (activeTab) navigateWithHistory(activeTab.id, bm.url, false);
                      }}
                      className="px-2.5 py-1 text-xs text-[#22D3EE] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE]"
                    >
                      Open
                    </button>
                    <button type="button" onClick={() => removeBookmark(bm.id)} className="p-1.5 text-[#5C6B80] hover:text-[#EF4444]" aria-label="Remove bookmark">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bad-Website Blocklist */}
      {subView === 'shield' && (
        <div className="deck-surface rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#1E2736] flex flex-col sm:flex-row gap-3">
            <input value={newBlockDomain} onChange={(e) => setNewBlockDomain(e.target.value)} placeholder="Add domain to block (e.g., tracker.example.com)" className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]" />
            <button
              type="button"
              onClick={() => {
                addBlockDomain(newBlockDomain);
                setNewBlockDomain('');
              }}
              className="px-4 py-2 text-xs font-medium bg-[#EF4444] hover:bg-[#DC2626] text-white rounded-lg whitespace-nowrap"
            >
              Block Domain
            </button>
          </div>
          <div className="divide-y divide-[#1E2736]">
            {blocklist.map((domain) => (
              <div key={domain} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs font-mono text-[#E6EDF3]">{domain}</span>
                <button type="button" onClick={() => removeBlockDomain(domain)} className="text-xs text-[#8B9BB0] hover:text-[#EF4444]">
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
