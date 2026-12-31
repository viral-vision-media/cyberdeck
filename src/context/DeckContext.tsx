import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_BLOCKLIST,
  DEFAULT_BOOKMARKS,
  DEFAULT_BROWSER_SETTINGS,
  DEFAULT_CLIPS,
  DEFAULT_CONTAINERS,
  DEFAULT_EXTENSIONS,
  DEFAULT_LAN_DEVICES,
  DEFAULT_MACROS,
  DEFAULT_MEDIA_QUEUE,
  DEFAULT_OFFLINE_DOCS,
  DEFAULT_SITE_PERMISSIONS,
  DEFAULT_TABS,
  STARTER_VAULT_PAYLOAD,
} from '../lib/defaults';
import { decryptVault, encryptVault } from '../lib/crypto';
import { executeMacroSteps } from '../lib/macroRunner';
import { detectClipTag } from '../lib/safety';
import type {
  AutomationMacro,
  BrowserExtensionRule,
  BrowserSettings,
  BrowserTab,
  DownloadItem,
  EncryptedBlob,
  HistoryEntry,
  IdentityContainer,
  LanDevice,
  LeadRecord,
  MediaRipJob,
  MemoryClip,
  ModuleId,
  OfflineDoc,
  SessionSnapshot,
  SitePermissionRecord,
  SmartBookmark,
  VaultPayload,
} from '../types/cyberdeck';

const STORAGE_KEY = 'cyberdeck.workspace.v1';
const VAULT_KEY = 'cyberdeck.blackbox.v1';

interface PersistedWorkspace {
  containers: IdentityContainer[];
  tabs: BrowserTab[];
  bookmarks: SmartBookmark[];
  blocklist: string[];
  clips: MemoryClip[];
  mediaQueue: MediaRipJob[];
  macros: AutomationMacro[];
  lanDevices: LanDevice[];
  leads: LeadRecord[];
  offlineDocs: OfflineDoc[];
  oledMode: boolean;
  activeProfileFilter?: string;
  sessionSnapshots?: SessionSnapshot[];
  browsingHistory?: HistoryEntry[];
  downloads?: DownloadItem[];
  sitePermissions?: SitePermissionRecord[];
  extensions?: BrowserExtensionRule[];
  browserSettings?: BrowserSettings;
}

export interface DeckToast {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warn' | 'error';
}

interface CrossModuleIntent {
  inspectUrl?: string;
  ripUrl?: string;
  copilotPrompt?: string;
  copilotMode?: 'summarize' | 'briefing' | 'draft' | 'code' | 'chat';
  extractLeadsText?: string;
}

interface DeckContextValue {
  activeModule: ModuleId;
  setActiveModule: (id: ModuleId) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  clipDrawerOpen: boolean;
  setClipDrawerOpen: (open: boolean) => void;
  panicLocked: boolean;
  triggerPanicLock: () => void;
  /** Removes every locally stored workspace/vault datum (used by Blackout Core > Wipe Local). */
  wipeLocalData: () => void;
  unlockPanic: () => void;
  oledMode: boolean;
  toggleOledMode: () => void;
  killSwitchFrozen: boolean;
  toggleKillSwitch: () => void;

  // Workspace data
  containers: IdentityContainer[];
  addContainer: (c: Omit<IdentityContainer, 'id'> & { id?: string }) => string;
  updateContainer: (id: string, patch: Partial<IdentityContainer>) => void;
  removeContainer: (id: string) => void;

  activeProfileFilter: string; // 'ALL' or containerId
  setActiveProfileFilter: (profileId: string) => void;
  sessionSnapshots: SessionSnapshot[];
  saveSessionSnapshot: (name: string) => void;
  restoreSessionSnapshot: (id: string) => void;
  deleteSessionSnapshot: (id: string) => void;
  lastSavedAt: number;

  tabs: BrowserTab[];
  activeTabId: string;
  setActiveTabId: (id: string) => void;
  openTab: (
    containerId: string,
    opts?: Partial<Pick<BrowserTab, 'title' | 'url' | 'burner'>> & { switchView?: boolean }
  ) => void;
  updateTab: (id: string, patch: Partial<BrowserTab>) => void;
  closeTab: (id: string) => void;
  closeProfileTabs: (containerId: string) => void;
  reopenClosedTab: () => void;
  recentlyClosedCount: number;
  togglePinTab: (id: string) => void;
  toggleMuteTab: (id: string) => void;

  browsingHistory: HistoryEntry[];
  recordHistory: (url: string, title: string, containerId: string) => void;
  removeHistoryItem: (id: string) => void;
  clearHistory: (containerId?: string) => void;

  downloads: DownloadItem[];
  addDownload: (url: string, filename: string, containerId: string, notes?: string) => void;
  updateDownload: (id: string, patch: Partial<DownloadItem>) => void;
  removeDownload: (id: string) => void;
  clearCompletedDownloads: () => void;

  sitePermissions: SitePermissionRecord[];
  upsertSitePermission: (rec: Omit<SitePermissionRecord, 'updatedAt'>) => void;
  removeSitePermission: (origin: string) => void;

  extensions: BrowserExtensionRule[];
  addExtension: (ext: Omit<BrowserExtensionRule, 'id' | 'updatedAt'>) => void;
  toggleExtension: (id: string) => void;
  updateExtension: (id: string, patch: Partial<BrowserExtensionRule>) => void;
  removeExtension: (id: string) => void;

  browserSettings: BrowserSettings;
  updateBrowserSettings: (patch: Partial<BrowserSettings>) => void;

  bookmarks: SmartBookmark[];
  addBookmark: (bm: Omit<SmartBookmark, 'id' | 'createdAt'>) => void;
  removeBookmark: (id: string) => void;

  blocklist: string[];
  addBlockDomain: (domain: string) => void;
  removeBlockDomain: (domain: string) => void;

  clips: MemoryClip[];
  addClip: (content: string, sensitive?: boolean) => MemoryClip;
  removeClip: (id: string) => void;
  togglePinClip: (id: string) => void;
  clearClips: () => void;

  mediaQueue: MediaRipJob[];
  addMediaJob: (job: Omit<MediaRipJob, 'id' | 'createdAt' | 'status'>) => void;
  updateMediaJob: (id: string, patch: Partial<MediaRipJob>) => void;
  removeMediaJob: (id: string) => void;

  macros: AutomationMacro[];
  addMacro: (macro: Omit<AutomationMacro, 'id' | 'lastRunAt'>) => void;
  updateMacro: (id: string, patch: Partial<AutomationMacro>) => void;
  removeMacro: (id: string) => void;
  runMacro: (id: string) => void;

  lanDevices: LanDevice[];
  addLanDevice: (d: Omit<LanDevice, 'id'>) => void;
  addLanDevicesBatch: (items: Array<Omit<LanDevice, 'id'>>) => void;
  toggleLanBlock: (id: string) => void;
  removeLanDevice: (id: string) => void;
  clearLanDevices: () => void;

  leads: LeadRecord[];
  addLeads: (items: Array<Omit<LeadRecord, 'id' | 'createdAt'>>) => void;
  updateLead: (id: string, patch: Partial<LeadRecord>) => void;
  removeLead: (id: string) => void;
  clearLeads: () => void;

  offlineDocs: OfflineDoc[];
  addOfflineDoc: (doc: Omit<OfflineDoc, 'id' | 'updatedAt'>) => void;
  removeOfflineDoc: (id: string) => void;

  // Encrypted Blackbox Vault (+ optional passwordless RAM-only session mode)
  vaultBlob: EncryptedBlob | null;
  vaultUnlocked: boolean;
  vaultSessionOnly: boolean;
  vaultData: VaultPayload | null;
  initVault: (passphrase: string, loadStarter: boolean) => Promise<void>;
  startSessionVault: (loadStarter: boolean) => void;
  unlockVault: (passphrase: string) => Promise<boolean>;
  lockVault: () => void;
  saveVaultData: (next: VaultPayload | ((prev: VaultPayload) => VaultPayload)) => Promise<boolean>;
  resetVault: () => void;

  // Backup export / import
  exportDeckBackup: () => string;
  importDeckBackup: (json: string) => { ok: boolean; message: string };

  // Cross-module actions
  intent: CrossModuleIntent;
  clearIntent: () => void;
  sendToInspector: (url: string) => void;
  sendToMediaRipper: (url: string) => void;
  sendToCopilot: (prompt: string, mode?: CrossModuleIntent['copilotMode']) => void;
  sendToLeads: (text: string) => void;
  copyText: (text: string, label?: string, trackClip?: boolean, sensitive?: boolean) => Promise<boolean>;

  // Toasts
  toasts: DeckToast[];
  notify: (message: string, tone?: DeckToast['tone']) => void;
  dismissToast: (id: string) => void;
}

const DeckContext = createContext<DeckContextValue | null>(null);

function legacyCopyText(text: string): boolean {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

// Best-effort clipboard auto-clear for secrets: after 60 s, wipe the clipboard only if it still holds the secret
// (so nothing the user copied meanwhile is clobbered). Where the clipboard cannot be read back, it is cleared anyway.
let clipboardWipeTimer: number | null = null;
let lastSecretCopy = '';
function scheduleClipboardWipe(text: string): void {
  lastSecretCopy = text;
  if (clipboardWipeTimer) window.clearTimeout(clipboardWipeTimer);
  clipboardWipeTimer = window.setTimeout(async () => {
    clipboardWipeTimer = null;
    try {
      if (navigator.clipboard?.readText) {
        const current = await navigator.clipboard.readText();
        if (current !== lastSecretCopy) return;
      }
      await navigator.clipboard.writeText('');
    } catch {
      /* clipboard API unavailable or permission denied: nothing more we can do */
    }
  }, 60_000);
}

function loadWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error('empty');
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    // Defaults apply only when a field is missing entirely; a persisted empty list stays empty
    // (closing every tab must not resurrect the demo tabs). Null/broken items are dropped, not fatal.
    const list = <T,>(value: unknown, fallback: T[]): T[] =>
      Array.isArray(value) ? (value as unknown[]).filter((x) => x && typeof x === 'object') as T[] : fallback;
    return {
      containers: list(parsed.containers, DEFAULT_CONTAINERS),
      tabs: list(parsed.tabs, DEFAULT_TABS),
      bookmarks: list(parsed.bookmarks, DEFAULT_BOOKMARKS),
      blocklist: list(parsed.blocklist, DEFAULT_BLOCKLIST),
      clips: list<MemoryClip>(parsed.clips, DEFAULT_CLIPS).filter((c) => !c.expiresAt || c.expiresAt > Date.now()),
      mediaQueue: list(parsed.mediaQueue, DEFAULT_MEDIA_QUEUE),
      macros: list(parsed.macros, DEFAULT_MACROS),
      lanDevices: list(parsed.lanDevices, DEFAULT_LAN_DEVICES),
      leads: list(parsed.leads, []),
      offlineDocs: list(parsed.offlineDocs, DEFAULT_OFFLINE_DOCS),
      oledMode: Boolean(parsed.oledMode),
      activeProfileFilter: typeof parsed.activeProfileFilter === 'string' ? parsed.activeProfileFilter : 'ALL',
      sessionSnapshots: list(parsed.sessionSnapshots, []),
      browsingHistory: list(parsed.browsingHistory, []),
      downloads: list(parsed.downloads, []),
      sitePermissions: list(parsed.sitePermissions, DEFAULT_SITE_PERMISSIONS),
      extensions: list(parsed.extensions, DEFAULT_EXTENSIONS),
      browserSettings: { ...DEFAULT_BROWSER_SETTINGS, ...(parsed.browserSettings && typeof parsed.browserSettings === 'object' ? parsed.browserSettings : {}) },
    };
  } catch {
    return {
      containers: DEFAULT_CONTAINERS,
      tabs: DEFAULT_TABS,
      bookmarks: DEFAULT_BOOKMARKS,
      blocklist: DEFAULT_BLOCKLIST,
      clips: DEFAULT_CLIPS,
      mediaQueue: DEFAULT_MEDIA_QUEUE,
      macros: DEFAULT_MACROS,
      lanDevices: DEFAULT_LAN_DEVICES,
      leads: [],
      offlineDocs: DEFAULT_OFFLINE_DOCS,
      oledMode: false,
      activeProfileFilter: 'ALL',
      sessionSnapshots: [],
      browsingHistory: [],
      downloads: [],
      sitePermissions: DEFAULT_SITE_PERMISSIONS,
      extensions: DEFAULT_EXTENSIONS,
      browserSettings: DEFAULT_BROWSER_SETTINGS,
    };
  }
}

function loadVaultBlob(): EncryptedBlob | null {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EncryptedBlob;
    return parsed?.alg === 'AES-GCM' && parsed?.ciphertext ? parsed : null;
  } catch {
    return null;
  }
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function DeckProvider({ children }: { children: React.ReactNode }) {
  const initial = useMemo(() => loadWorkspace(), []);

  const [activeModule, setActiveModule] = useState<ModuleId>('bridge');
  const [commandOpen, setCommandOpen] = useState(false);
  const [clipDrawerOpen, setClipDrawerOpen] = useState(false);
  const [panicLocked, setPanicLocked] = useState(false);
  const [killSwitchFrozen, setKillSwitchFrozen] = useState(false);
  const [oledMode, setOledMode] = useState(initial.oledMode);

  const [containers, setContainers] = useState<IdentityContainer[]>(initial.containers);
  const [activeProfileFilter, setActiveProfileFilter] = useState<string>(initial.activeProfileFilter ?? 'ALL');
  const [sessionSnapshots, setSessionSnapshots] = useState<SessionSnapshot[]>(initial.sessionSnapshots ?? []);
  const [lastSavedAt, setLastSavedAt] = useState<number>(() => Date.now());
  const [tabs, setTabs] = useState<BrowserTab[]>(initial.tabs);
  const [recentlyClosedTabs, setRecentlyClosedTabs] = useState<BrowserTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>(initial.tabs[0]?.id ?? '');
  const [browsingHistory, setBrowsingHistory] = useState<HistoryEntry[]>(initial.browsingHistory ?? []);
  const [downloads, setDownloads] = useState<DownloadItem[]>(initial.downloads ?? []);
  const [sitePermissions, setSitePermissions] = useState<SitePermissionRecord[]>(
    initial.sitePermissions ?? DEFAULT_SITE_PERMISSIONS
  );
  const [extensions, setExtensions] = useState<BrowserExtensionRule[]>(initial.extensions ?? DEFAULT_EXTENSIONS);
  const [browserSettings, setBrowserSettings] = useState<BrowserSettings>(
    initial.browserSettings ?? DEFAULT_BROWSER_SETTINGS
  );
  const [bookmarks, setBookmarks] = useState<SmartBookmark[]>(initial.bookmarks);
  const [blocklist, setBlocklist] = useState<string[]>(initial.blocklist);
  const [clips, setClips] = useState<MemoryClip[]>(initial.clips);
  const [mediaQueue, setMediaQueue] = useState<MediaRipJob[]>(initial.mediaQueue);
  const [macros, setMacros] = useState<AutomationMacro[]>(initial.macros);
  const [lanDevices, setLanDevices] = useState<LanDevice[]>(initial.lanDevices);
  const [leads, setLeads] = useState<LeadRecord[]>(initial.leads);
  const [offlineDocs, setOfflineDocs] = useState<OfflineDoc[]>(initial.offlineDocs);

  // Vault state: decrypted payload + passphrase live strictly in memory
  const [vaultBlob, setVaultBlob] = useState<EncryptedBlob | null>(() => loadVaultBlob());
  const [vaultData, setVaultData] = useState<VaultPayload | null>(null);
  const [vaultSessionOnly, setVaultSessionOnly] = useState(false);
  const passphraseRef = useRef<string | null>(null);
  const vaultDataRef = useRef<VaultPayload | null>(null);
  vaultDataRef.current = vaultData;

  const [intent, setIntent] = useState<CrossModuleIntent>({});
  const [toasts, setToasts] = useState<DeckToast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: DeckToast['tone'] = 'info') => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  // Sync OLED Night Vision & GPU Acceleration classes on root <html>
  useEffect(() => {
    const root = document.documentElement;
    if (oledMode) root.classList.add('oled-mode');
    else root.classList.remove('oled-mode');
  }, [oledMode]);

  useEffect(() => {
    const root = document.documentElement;
    if (browserSettings.hardwareAcceleration) root.classList.add('gpu-accel');
    else root.classList.remove('gpu-accel');
  }, [browserSettings.hardwareAcceleration]);

  // Persist non-secret workspace state with 450ms debounce + flush on hide/unload
  // so typing and quick state updates never stall the main thread or churn memory
  const pendingPayloadRef = useRef<PersistedWorkspace | null>(null);
  const buildPayload = (): PersistedWorkspace => {
    return {
        containers,
        tabs: tabs.filter((t) => !t.burner),
        bookmarks,
        blocklist,
        clips: clips.filter((c) => !c.expiresAt),
        mediaQueue,
        macros,
        lanDevices,
        leads,
        offlineDocs,
        oledMode,
        activeProfileFilter,
        sessionSnapshots,
        browsingHistory: browsingHistory.slice(0, 300),
        downloads: downloads.slice(0, 100),
        sitePermissions,
        extensions,
      browserSettings,
    };
  };
  const writeWorkspace = (payload: PersistedWorkspace): boolean => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      // Storage full: trim the bulkiest history and retry once before giving up loudly.
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...payload, browsingHistory: (payload.browsingHistory ?? []).slice(0, 60), downloads: (payload.downloads ?? []).slice(0, 20) })
        );
        notify('Browser storage was full — older history was trimmed to save the rest of your workspace.', 'warn');
        return true;
      } catch {
        notify('Could not save the workspace (browser storage is full). Export a backup from Blackout Core.', 'error');
        return false;
      }
    }
  };
  const [storageWarned, setStorageWarned] = useState(false);
  void storageWarned;
  void setStorageWarned;
  useEffect(() => {
    pendingPayloadRef.current = buildPayload();
    const timer = window.setTimeout(() => {
      if (pendingPayloadRef.current) {
        if (writeWorkspace(pendingPayloadRef.current)) {
          pendingPayloadRef.current = null;
          setLastSavedAt(Date.now());
        }
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [
    containers,
    tabs,
    bookmarks,
    blocklist,
    clips,
    mediaQueue,
    macros,
    lanDevices,
    leads,
    offlineDocs,
    oledMode,
    activeProfileFilter,
    sessionSnapshots,
    browsingHistory,
    downloads,
    sitePermissions,
    extensions,
    browserSettings,
  ]);

  const latestRef = useRef<() => PersistedWorkspace>(() => buildPayload());
  latestRef.current = () => buildPayload();
  useEffect(() => {
    const flushPending = () => {
      if (!pendingPayloadRef.current) return;
      if (writeWorkspace(latestRef.current())) pendingPayloadRef.current = null;
    };
    window.addEventListener('pagehide', flushPending);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      flushPending();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-wipe sensitive Memory Bank clips only when timed clips exist (zero idle timer overhead)
  const hasTimedClips = useMemo(() => clips.some((c) => Boolean(c.expiresAt)), [clips]);
  useEffect(() => {
    if (!hasTimedClips) return;
    const interval = setInterval(() => {
      const now = Date.now();
      setClips((prev) => {
        const next = prev.filter((c) => !c.expiresAt || c.expiresAt > now);
        return next.length === prev.length ? prev : next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [hasTimedClips]);

  const lockVault = useCallback(() => {
    passphraseRef.current = null;
    setVaultSessionOnly(false);
    setVaultData(null);
  }, []);

  const triggerPanicLock = useCallback(() => {
    lockVault();
    setKillSwitchFrozen(true);
    setCommandOpen(false);
    setClipDrawerOpen(false);
    setPanicLocked(true);
    // Immediately purge sensitive clips from RAM
    setClips((prev) => prev.filter((c) => !c.expiresAt));
    // Immediately destroy burner tabs
    setTabs((prev) => prev.filter((t) => !t.burner));
  }, [lockVault]);

  // Global keyboard shortcuts for Linux PC ergonomics
  useEffect(() => {
    const shortcutMap: Record<string, ModuleId> = {
      '1': 'bridge',
      '2': 'ghostshell',
      r: 'research',
      '3': 'copilot',
      '4': 'leads',
      '5': 'forge',
      '6': 'blackbox',
      '7': 'netrunner',
      '8': 'memory',
      '9': 'media',
      '0': 'field',
      '-': 'blackout',
      t: 'tradedeck',
    };
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!panicLocked) setCommandOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        triggerPanicLock();
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && shortcutMap[e.key]) {
        e.preventDefault();
        if (!panicLocked) setActiveModule(shortcutMap[e.key]);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setClipDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [panicLocked, triggerPanicLock]);

  // Idle auto-lock: the vault locks itself after 10 minutes without interaction.
  useEffect(() => {
    if (!vaultData) return;
    let timer: number | null = null;
    const arm = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        passphraseRef.current = null;
        setVaultData(null);
        notify('Blackbox Vault locked after 10 minutes of inactivity.', 'info');
      }, 10 * 60_000);
    };
    arm();
    const events = ['mousemove', 'keydown', 'pointerdown', 'touchstart', 'scroll'];
    let last = 0;
    const throttled = () => {
      const now = Date.now();
      if (now - last < 5000) return;
      last = now;
      arm();
    };
    events.forEach((ev) => window.addEventListener(ev, throttled, { passive: true }));
    return () => {
      if (timer) window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, throttled));
    };
  }, [vaultData, notify]);

  const unlockPanic = useCallback(() => {
    setPanicLocked(false);
    setKillSwitchFrozen(false);
    notify('Workspace restored. Blackbox Vault remains locked.', 'info');
  }, [notify]);

  const toggleOledMode = useCallback(() => {
    setOledMode((m) => !m);
  }, []);

  const toggleKillSwitch = useCallback(() => {
    setKillSwitchFrozen((prev) => {
      const next = !prev;
      if (next) {
        lockVault();
        setTabs((tList) => tList.map((t) => ({ ...t, agentState: 'idle' })));
        notify('Kill-switch engaged: agents paused and vault locked.', 'warn');
      } else {
        notify('System controls resumed.', 'success');
      }
      return next;
    });
  }, [lockVault, notify]);

  // Containers
  const addContainer = useCallback(
    (c: Omit<IdentityContainer, 'id'> & { id?: string }): string => {
      const base = (c.id?.trim() || c.label.replace(/[^a-zA-Z0-9_]/g, '') || uid('C')).slice(0, 14);
      let finalId = base;
      setContainers((prev) => {
        if (prev.some((x) => x.id === finalId)) {
          finalId = `${base.slice(0, 10)}_${Math.random().toString(36).slice(2, 5)}`;
        }
        return [...prev, { ...c, id: finalId }];
      });
      notify(`Profile "${c.label}" (${finalId}) created.`, 'success');
      return finalId;
    },
    [notify]
  );

  const updateContainer = useCallback((id: string, patch: Partial<IdentityContainer>) => {
    setContainers((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }, []);

  const removeContainer = useCallback((id: string) => {
    setContainers((prev) => prev.filter((c) => c.id !== id));
    setActiveProfileFilter((cur) => (cur === id ? 'ALL' : cur));
  }, []);

  // Session Snapshots (save & restore full multi-account tab layouts)
  const saveSessionSnapshot = useCallback(
    (name: string) => {
      const cleanName = name.trim() || `Workspace ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      const nonBurnerTabs = tabs.filter((t) => !t.burner);
      const snap: SessionSnapshot = {
        id: uid('snap'),
        name: cleanName.slice(0, 60),
        createdAt: Date.now(),
        activeProfileFilter,
        tabs: nonBurnerTabs,
      };
      setSessionSnapshots((prev) => [snap, ...prev].slice(0, 15));
      notify(`Saved session snapshot "${cleanName}".`, 'success');
    },
    [activeProfileFilter, notify, tabs]
  );

  const restoreSessionSnapshot = useCallback(
    (id: string) => {
      const snap = sessionSnapshots.find((s) => s.id === id);
      if (!snap) return;
      const cloned = snap.tabs.map((t) => ({ ...t, lastUpdated: Date.now() }));
      setTabs(cloned);
      setActiveProfileFilter(snap.activeProfileFilter || 'ALL');
      setActiveTabId(cloned[0]?.id ?? '');
      notify(`Restored "${snap.name}" (${cloned.length} tabs).`, 'success');
    },
    [notify, sessionSnapshots]
  );

  const deleteSessionSnapshot = useCallback(
    (id: string) => {
      setSessionSnapshots((prev) => prev.filter((s) => s.id !== id));
      notify('Deleted snapshot.', 'info');
    },
    [notify]
  );

  // Tabs
  const openTab = useCallback(
    (
      containerId: string,
      opts?: Partial<Pick<BrowserTab, 'title' | 'url' | 'burner'>> & { switchView?: boolean }
    ) => {
      const container = containers.find((c) => c.id === containerId) ?? containers[0];
      const tab: BrowserTab = {
        id: uid('tab'),
        containerId: container?.id ?? containerId,
        title: opts?.title ?? (opts?.burner ? 'Burner Tab' : `${container?.label ?? containerId} Tab`),
        url: opts?.url ?? 'https://example.com',
        burner: Boolean(opts?.burner || container?.group === 'Disposable'),
        userAgent: container?.userAgent ?? 'Linux Desktop',
        routing: container?.routing ?? 'Direct',
        adShield: container?.adShield ?? true,
        darkShader: container?.darkShader ?? true,
        agentState: 'idle',
        lastUpdated: Date.now(),
        notes: '',
      };
      setTabs((prev) => [...prev, tab]);
      setActiveTabId(tab.id);
      if (opts?.switchView !== false) {
        setActiveProfileFilter((cur) => (cur === 'ALL' || cur === tab.containerId ? cur : tab.containerId));
        setActiveModule('ghostshell');
      }
      notify(tab.burner ? 'Burner tab opened (wipes on close).' : `Opened tab in ${tab.containerId}.`, 'info');
    },
    [containers, notify]
  );

  const updateTab = useCallback((id: string, patch: Partial<BrowserTab>) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch, lastUpdated: Date.now() } : t)));
  }, []);

  const closeTab = useCallback(
    (id: string) => {
      setTabs((prev) => {
        const closing = prev.find((t) => t.id === id);
        const remaining = prev.filter((t) => t.id !== id);
        if (closing && !closing.burner) {
          setRecentlyClosedTabs((rc) => [closing, ...rc].slice(0, 15));
        }
        if (activeTabId === id) {
          setActiveTabId(remaining[0]?.id ?? '');
        }
        if (closing?.burner) {
          notify('Burner tab wiped from memory.', 'warn');
        }
        return remaining;
      });
    },
    [activeTabId, notify]
  );

  const reopenClosedTab = useCallback(() => {
    setRecentlyClosedTabs((rc) => {
      const [latest, ...rest] = rc;
      if (!latest) {
        notify('No recently closed tabs to reopen.', 'info');
        return rc;
      }
      const restored = { ...latest, id: uid('tab'), lastUpdated: Date.now() };
      setTabs((prev) => [...prev, restored]);
      setActiveTabId(restored.id);
      setActiveModule('ghostshell');
      notify(`Reopened "${restored.title}".`, 'success');
      return rest;
    });
  }, [notify]);

  const togglePinTab = useCallback((id: string) => {
    setTabs((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));
      return [...next.filter((t) => t.pinned), ...next.filter((t) => !t.pinned)];
    });
  }, []);

  const toggleMuteTab = useCallback((id: string) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, muted: !t.muted } : t)));
  }, []);

  const closeProfileTabs = useCallback(
    (containerId: string) => {
      setTabs((prev) => {
        const remaining = prev.filter((t) => t.containerId !== containerId);
        if (!remaining.some((t) => t.id === activeTabId)) {
          setActiveTabId(remaining[0]?.id ?? '');
        }
        return remaining;
      });
      notify(`Closed tabs in ${containerId}.`, 'info');
    },
    [activeTabId, notify]
  );

  // History
  const recordHistory = useCallback((url: string, title: string, containerId: string) => {
    setBrowsingHistory((prev) => {
      const top = prev[0];
      if (top && top.url === url && top.containerId === containerId && Date.now() - top.visitedAt < 10_000) {
        return prev;
      }
      return [{ id: uid('hist'), url, title: title.slice(0, 90), containerId, visitedAt: Date.now() }, ...prev].slice(0, 300);
    });
  }, []);

  const removeHistoryItem = useCallback((id: string) => {
    setBrowsingHistory((prev) => prev.filter((h) => h.id !== id));
  }, []);

  const clearHistory = useCallback(
    (containerId?: string) => {
      setBrowsingHistory((prev) => (containerId ? prev.filter((h) => h.containerId !== containerId) : []));
      notify(containerId ? `Cleared history for ${containerId}.` : 'Cleared all browsing history.', 'info');
    },
    [notify]
  );

  // Downloads
  const addDownload = useCallback(
    (url: string, filename: string, containerId: string, notes?: string) => {
      const item: DownloadItem = {
        id: uid('dl'),
        url,
        filename: filename.trim() || 'download',
        containerId,
        status: 'started',
        createdAt: Date.now(),
        notes,
      };
      setDownloads((prev) => [item, ...prev].slice(0, 100));
      notify(`Queued download "${item.filename}".`, 'success');
    },
    [notify]
  );

  const updateDownload = useCallback((id: string, patch: Partial<DownloadItem>) => {
    setDownloads((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }, []);

  const removeDownload = useCallback((id: string) => {
    setDownloads((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const clearCompletedDownloads = useCallback(() => {
    setDownloads((prev) => prev.filter((d) => d.status !== 'completed'));
    notify('Cleared completed downloads.', 'info');
  }, [notify]);

  // Site Permissions
  const upsertSitePermission = useCallback(
    (rec: Omit<SitePermissionRecord, 'updatedAt'>) => {
      const normalized = rec.origin.trim().toLowerCase().replace(/\/+$/, '');
      if (!normalized) return;
      setSitePermissions((prev) => {
        const idx = prev.findIndex((p) => p.origin === normalized);
        const nextRec: SitePermissionRecord = { ...rec, origin: normalized, updatedAt: Date.now() };
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = nextRec;
          return copy;
        }
        return [nextRec, ...prev];
      });
      notify(`Updated permissions for ${normalized}.`, 'success');
    },
    [notify]
  );

  const removeSitePermission = useCallback((origin: string) => {
    setSitePermissions((prev) => prev.filter((p) => p.origin !== origin));
  }, []);

  // Extensions & Userscripts
  const addExtension = useCallback(
    (ext: Omit<BrowserExtensionRule, 'id' | 'updatedAt'>) => {
      setExtensions((prev) => [{ ...ext, id: uid('ext'), updatedAt: Date.now() }, ...prev]);
      notify(`Added extension rule "${ext.name}".`, 'success');
    },
    [notify]
  );

  const toggleExtension = useCallback((id: string) => {
    setExtensions((prev) => prev.map((e) => (e.id === id ? { ...e, enabled: !e.enabled, updatedAt: Date.now() } : e)));
  }, []);

  const updateExtension = useCallback((id: string, patch: Partial<BrowserExtensionRule>) => {
    setExtensions((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: Date.now() } : e)));
  }, []);

  const removeExtension = useCallback((id: string) => {
    setExtensions((prev) => prev.filter((e) => e.id !== id));
    notify('Removed extension rule.', 'info');
  }, [notify]);

  // Global Browser Settings
  const updateBrowserSettings = useCallback((patch: Partial<BrowserSettings>) => {
    setBrowserSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Bookmarks & Blocklist
  const addBookmark = useCallback(
    (bm: Omit<SmartBookmark, 'id' | 'createdAt'>) => {
      setBookmarks((prev) => [{ ...bm, id: uid('bm'), createdAt: Date.now() }, ...prev]);
      notify(`Saved bookmark "${bm.title}".`, 'success');
    },
    [notify]
  );

  const removeBookmark = useCallback((id: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const addBlockDomain = useCallback(
    (domain: string) => {
      const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
      if (!clean) return;
      setBlocklist((prev) => (prev.includes(clean) ? prev : [clean, ...prev]));
      notify(`Blocked domain ${clean}.`, 'warn');
    },
    [notify]
  );

  const removeBlockDomain = useCallback((domain: string) => {
    setBlocklist((prev) => prev.filter((d) => d !== domain));
  }, []);

  // Memory Bank 20-Clip Vault
  const addClip = useCallback((content: string, sensitiveOverride?: boolean): MemoryClip => {
    const { tag } = detectClipTag(content);
    // Callers that know they are copying a secret (vault buttons) pass `true` explicitly;
    // the regex heuristic alone misses ordinary passwords and most tokens.
    const sensitive = sensitiveOverride ?? detectClipTag(content).sensitive;
    const clip: MemoryClip = {
      id: uid('clip'),
      content: content.trim(),
      tag: sensitiveOverride ? (tag === 'Text' ? 'Secret' : tag) : tag,
      createdAt: Date.now(),
      expiresAt: sensitive ? Date.now() + 60_000 : null,
    };
    setClips((prev) => {
      const deduped = prev.filter((c) => c.content !== clip.content);
      const pinned = deduped.filter((c) => c.pinned);
      const rest = deduped.filter((c) => !c.pinned);
      return [clip, ...pinned, ...rest].slice(0, 20);
    });
    return clip;
  }, []);

  const removeClip = useCallback((id: string) => {
    setClips((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const togglePinClip = useCallback((id: string) => {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)));
  }, []);

  const clearClips = useCallback(() => {
    setClips((prev) => prev.filter((c) => c.pinned));
    notify('Cleared unpinned clips.', 'info');
  }, [notify]);

  const copyText = useCallback(
    async (text: string, label = 'Copied to clipboard', trackClip = true, sensitive = false): Promise<boolean> => {
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch {
        copied = false;
      }
      if (!copied) copied = legacyCopyText(text);
      if (trackClip && text.trim()) addClip(text, sensitive);
      if (copied && sensitive) scheduleClipboardWipe(text);
      notify(copied ? label : 'Clipboard unavailable — copy the text manually', copied ? 'success' : 'error');
      return copied;
    },
    [addClip, notify]
  );

  // Media Ripper
  const addMediaJob = useCallback(
    (job: Omit<MediaRipJob, 'id' | 'createdAt' | 'status'>) => {
      setMediaQueue((prev) => [{ ...job, id: uid('rip'), status: 'ready', createdAt: Date.now() }, ...prev]);
      notify('Added media job to yt-dlp pipeline.', 'success');
    },
    [notify]
  );

  const updateMediaJob = useCallback((id: string, patch: Partial<MediaRipJob>) => {
    setMediaQueue((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }, []);

  const removeMediaJob = useCallback((id: string) => {
    setMediaQueue((prev) => prev.filter((j) => j.id !== id));
  }, []);

  // Offline Docs
  const addOfflineDoc = useCallback(
    (doc: Omit<OfflineDoc, 'id' | 'updatedAt'>) => {
      setOfflineDocs((prev) => [{ ...doc, id: uid('doc'), updatedAt: Date.now() }, ...prev]);
      notify(`Saved offline doc "${doc.title}".`, 'success');
    },
    [notify]
  );

  const removeOfflineDoc = useCallback((id: string) => {
    setOfflineDocs((prev) => prev.filter((d) => d.id !== id));
  }, []);

  // Macros
  const addMacro = useCallback(
    (macro: Omit<AutomationMacro, 'id' | 'lastRunAt'>) => {
      setMacros((prev) => [{ ...macro, id: uid('macro'), lastRunAt: null }, ...prev]);
      notify(`Created macro "${macro.name}".`, 'success');
    },
    [notify]
  );

  const updateMacro = useCallback((id: string, patch: Partial<AutomationMacro>) => {
    setMacros((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }, []);

  const removeMacro = useCallback((id: string) => {
    setMacros((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const runMacro = useCallback(
    (id: string) => {
      if (killSwitchFrozen) {
        notify('Kill-switch is engaged. Resume controls before running macros.', 'warn');
        return;
      }
      const macro = macros.find((m) => m.id === id);
      if (!macro) return;
      setMacros((prev) => prev.map((m) => (m.id === id ? { ...m, lastRunAt: Date.now() } : m)));

      const summary = executeMacroSteps(macro, {
        openTab,
        setActiveProfileFilter,
        addBookmark,
        addBlockDomain,
        addMediaJob,
        addOfflineDoc,
        saveSessionSnapshot,
        sendToInspector: (url) => {
          setClipDrawerOpen(false);
          setIntent({ inspectUrl: url });
          setActiveModule('netrunner');
        },
        sendToCopilot: (prompt, mode = 'chat') => {
          setClipDrawerOpen(false);
          setIntent({ copilotPrompt: prompt, copilotMode: mode });
          setActiveModule('copilot');
        },
      });

      if (summary.executedCount > 0) {
        if (!summary.navigatedModule && summary.openedTabs > 0) {
          setActiveModule('ghostshell');
        }
        notify(`Macro "${macro.name}": ${summary.actions.slice(0, 3).join(' · ')}`, 'success');
        return;
      }

      if (macro.id === 'macro-brief' || macro.name.toLowerCase().includes('brief')) {
        const digest = tabs
          .map((t) => `[${t.containerId}] ${t.title} (${t.url})${t.notes ? ` — ${t.notes}` : ''}`)
          .join('\n');
        setIntent({
          copilotMode: 'briefing',
          copilotPrompt: `Generate my morning intelligence briefing from these active container tabs:\n\n${digest}`,
        });
        setActiveModule('copilot');
      } else if (macro.name.toLowerCase().includes('reel') || macro.name.toLowerCase().includes('media')) {
        setIntent({
          copilotMode: 'draft',
          copilotPrompt: `Draft 2 engaging Instagram Reel captions with 5 concise hashtags for my ${macro.targetContainerId} profile about building a portable Linux/Android Cyberdeck.`,
        });
        setActiveModule('copilot');
      } else if (macro.name.toLowerCase().includes('link') || macro.name.toLowerCase().includes('triage')) {
        setActiveModule('netrunner');
      } else {
        notify(`Macro "${macro.name}" executed.`, 'success');
      }
    },
    [addBlockDomain, addBookmark, addMediaJob, addOfflineDoc, killSwitchFrozen, macros, notify, openTab, saveSessionSnapshot, tabs]
  );

  // LAN Devices
  const addLanDevice = useCallback(
    (d: Omit<LanDevice, 'id'>) => {
      setLanDevices((prev) => [...prev, { ...d, id: uid('lan'), lastSeen: d.lastSeen || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }]);
      notify(`Logged device ${d.name}.`, 'success');
    },
    [notify]
  );

  const addLanDevicesBatch = useCallback(
    (items: Array<Omit<LanDevice, 'id'>>) => {
      if (!items.length) return;
      const seen = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setLanDevices((prev) => {
        const existingIps = new Set(prev.map((p) => p.ip));
        const next = items
          .filter((item) => !existingIps.has(item.ip))
          .map((item) => ({ ...item, id: uid('lan'), lastSeen: item.lastSeen || seen }));
        return [...prev, ...next];
      });
      notify(`Imported ${items.length} real device${items.length === 1 ? '' : 's'} from scan output.`, 'success');
    },
    [notify]
  );

  const toggleLanBlock = useCallback(
    (id: string) => {
      setLanDevices((prev) =>
        prev.map((d) => (d.id === id ? { ...d, blocked: !d.blocked } : d))
      );
      notify('Updated router MAC blocklist flag.', 'info');
    },
    [notify]
  );

  const removeLanDevice = useCallback((id: string) => {
    setLanDevices((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const clearLanDevices = useCallback(() => {
    setLanDevices([]);
    notify('Cleared LAN inventory.', 'info');
  }, [notify]);

  // Leads & Sheets
  const addLeads = useCallback(
    (items: Array<Omit<LeadRecord, 'id' | 'createdAt'>>) => {
      const now = Date.now();
      const created: LeadRecord[] = items.map((item) => ({
        ...item,
        id: uid('lead'),
        createdAt: now,
      }));
      setLeads((prev) => [...created, ...prev]);
      notify(`Added ${created.length} lead${created.length === 1 ? '' : 's'} to sheet.`, 'success');
    },
    [notify]
  );

  const updateLead = useCallback((id: string, patch: Partial<LeadRecord>) => {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }, []);

  const removeLead = useCallback((id: string) => {
    setLeads((prev) => prev.filter((l) => l.id !== id));
  }, []);

  const clearLeads = useCallback(() => {
    setLeads([]);
    notify('Cleared lead sheet.', 'info');
  }, [notify]);

  // Blackbox Encrypted Vault operations
  const initVault = useCallback(
    async (passphrase: string, loadStarter: boolean) => {
      const payload: VaultPayload = vaultSessionOnly && vaultData
        ? vaultData
        : loadStarter
        ? { ...STARTER_VAULT_PAYLOAD, recoverySets: [] }
        : { logins: [], apiKeys: [], totp: [], notes: [], recoverySets: [] };
      const blob = await encryptVault(payload, passphrase);
      // Promoting a session vault over an existing one keeps a one-generation backup.
      const existing = localStorage.getItem(VAULT_KEY);
      if (existing && vaultSessionOnly) localStorage.setItem(`${VAULT_KEY}.bak`, existing);
      localStorage.setItem(VAULT_KEY, JSON.stringify(blob));
      passphraseRef.current = passphrase;
      setVaultSessionOnly(false);
      setVaultBlob(blob);
      setVaultData(payload);
      notify('Blackbox Vault initialized with AES-256-GCM encryption.', 'success');
    },
    [notify, vaultData, vaultSessionOnly]
  );

  const startSessionVault = useCallback(
    (loadStarter: boolean) => {
      const payload: VaultPayload = loadStarter
        ? { ...STARTER_VAULT_PAYLOAD, recoverySets: [] }
        : { logins: [], apiKeys: [], totp: [], notes: [], recoverySets: [] };
      passphraseRef.current = null;
      setVaultSessionOnly(true);
      setVaultData(payload);
      notify('Opened passwordless RAM-only session vault. Nothing is saved to disk until you encrypt it.', 'info');
    },
    [notify]
  );

  const unlockVault = useCallback(
    async (passphrase: string): Promise<boolean> => {
      if (!vaultBlob) return false;
      if (!crypto?.subtle) {
        notify('WebCrypto is unavailable on this origin. Open Cyberdeck via http://localhost or HTTPS to use the vault.', 'error');
        return false;
      }
      try {
        const decrypted = await decryptVault(vaultBlob, passphrase);
        passphraseRef.current = passphrase;
        setVaultSessionOnly(false);
        // Heal payloads from older or hand-edited backups so a missing array never crashes the UI.
        setVaultData({
          logins: Array.isArray(decrypted.logins) ? decrypted.logins : [],
          apiKeys: Array.isArray(decrypted.apiKeys) ? decrypted.apiKeys : [],
          totp: Array.isArray(decrypted.totp) ? decrypted.totp : [],
          notes: Array.isArray(decrypted.notes) ? decrypted.notes : [],
          recoverySets: Array.isArray(decrypted.recoverySets) ? decrypted.recoverySets : [],
        });
        notify('Blackbox Vault unlocked.', 'success');
        return true;
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'OperationError')) {
          notify(`Vault could not be decrypted: ${err instanceof Error ? err.message : 'unknown error'}`, 'error');
        }
        return false;
      }
    },
    [notify, vaultBlob]
  );

  const saveVaultData = useCallback(async (next: VaultPayload | ((prev: VaultPayload) => VaultPayload)): Promise<boolean> => {
    // Updater form always works against the latest state, so overlapping saves never drop each other's data.
    const resolve = (value: typeof next): VaultPayload => (typeof value === 'function' ? value(vaultDataRef.current ?? { logins: [], apiKeys: [], totp: [], notes: [], recoverySets: [] }) : value);
    if (vaultSessionOnly && !passphraseRef.current) {
      setVaultData(resolve(next));
      return true;
    }
    const pass = passphraseRef.current;
    if (!pass) throw new Error('Vault is locked');
    const target = resolve(next);
    const blob = await encryptVault(target, pass);
    if (passphraseRef.current !== pass) return false; // locked while encrypting: write nothing
    localStorage.setItem(VAULT_KEY, JSON.stringify(blob));
    setVaultBlob(blob);
    setVaultData(target);
    return true;
  }, [vaultSessionOnly]);

  const resetVault = useCallback(() => {
    localStorage.removeItem(VAULT_KEY);
    passphraseRef.current = null;
    setVaultSessionOnly(false);
    setVaultBlob(null);
    setVaultData(null);
    notify('Vault wiped from local storage.', 'warn');
  }, [notify]);

  // Encrypted .deck Backup Export / Import (vault stays ciphertext!)
  const exportDeckBackup = useCallback((): string => {
    const bundle = {
      format: 'cyberdeck-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      workspace: {
        containers,
        tabs: tabs.filter((t) => !t.burner),
        bookmarks,
        blocklist,
        mediaQueue,
        macros,
        lanDevices,
        leads,
        offlineDocs,
        oledMode,
        activeProfileFilter,
        sessionSnapshots,
        browsingHistory,
        downloads,
        sitePermissions,
        extensions,
        browserSettings,
      },
      encryptedVault: vaultBlob,
    };
    return JSON.stringify(bundle, null, 2);
  }, [
    activeProfileFilter,
    blocklist,
    bookmarks,
    browserSettings,
    browsingHistory,
    containers,
    downloads,
    extensions,
    lanDevices,
    leads,
    macros,
    mediaQueue,
    offlineDocs,
    oledMode,
    sessionSnapshots,
    sitePermissions,
    tabs,
    vaultBlob,
  ]);

  const importDeckBackup = useCallback(
    (json: string): { ok: boolean; message: string } => {
      try {
        const parsed = JSON.parse(json) as {
          format?: string;
          workspace?: Partial<PersistedWorkspace>;
          encryptedVault?: EncryptedBlob | null;
        };
        if (parsed.format !== 'cyberdeck-backup' || !parsed.workspace) {
          return { ok: false, message: 'Invalid .deck backup format.' };
        }
        const ws = parsed.workspace;
        if (Array.isArray(ws.containers)) setContainers(ws.containers);
        if (Array.isArray(ws.tabs)) setTabs(ws.tabs);
        if (Array.isArray(ws.bookmarks)) setBookmarks(ws.bookmarks);
        if (Array.isArray(ws.blocklist)) setBlocklist(ws.blocklist);
        if (Array.isArray(ws.mediaQueue)) setMediaQueue(ws.mediaQueue);
        if (Array.isArray(ws.macros)) setMacros(ws.macros);
        if (Array.isArray(ws.lanDevices)) setLanDevices(ws.lanDevices);
        if (Array.isArray(ws.leads)) setLeads(ws.leads);
        if (Array.isArray(ws.offlineDocs)) setOfflineDocs(ws.offlineDocs);
        if (typeof ws.oledMode === 'boolean') setOledMode(ws.oledMode);
        if (typeof ws.activeProfileFilter === 'string') setActiveProfileFilter(ws.activeProfileFilter);
        if (Array.isArray(ws.sessionSnapshots)) setSessionSnapshots(ws.sessionSnapshots);
        if (Array.isArray(ws.browsingHistory)) setBrowsingHistory(ws.browsingHistory);
        if (Array.isArray(ws.downloads)) setDownloads(ws.downloads);
        if (Array.isArray(ws.sitePermissions)) setSitePermissions(ws.sitePermissions);
        if (Array.isArray(ws.extensions)) setExtensions(ws.extensions);
        if (ws.browserSettings) setBrowserSettings((prev) => ({ ...prev, ...ws.browserSettings }));
        const vb = parsed.encryptedVault;
        if (vb && vb.alg === 'AES-GCM' && typeof vb.ciphertext === 'string' && typeof vb.salt === 'string' && typeof vb.iv === 'string') {
          localStorage.setItem(VAULT_KEY, JSON.stringify(vb));
          setVaultBlob(vb);
          setVaultData(null);
          passphraseRef.current = null;
        }
        notify('Backup restored successfully.', 'success');
        return { ok: true, message: 'Workspace and encrypted vault restored.' };
      } catch {
        return { ok: false, message: 'Could not parse backup JSON file.' };
      }
    },
    [notify]
  );

  // Cross-module routing helpers
  const clearIntent = useCallback(() => setIntent({}), []);

  const wipeLocalData = useCallback(() => {
    // Cancel any pending debounced write first, or it would resurrect the workspace after the wipe.
    pendingPayloadRef.current = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(VAULT_KEY);
      localStorage.removeItem(`${VAULT_KEY}.bak`);
      localStorage.removeItem('cyberdeck.scratchpad.v1');
    } catch {
      /* ignore */
    }
    passphraseRef.current = null;
    setVaultData(null);
    setVaultBlob(null);
  }, []);

  const sendToInspector = useCallback((url: string) => {
    setClipDrawerOpen(false);
    setIntent({ inspectUrl: url });
    setActiveModule('netrunner');
  }, []);

  const sendToMediaRipper = useCallback((url: string) => {
    setClipDrawerOpen(false);
    setIntent({ ripUrl: url });
    setActiveModule('media');
  }, []);

  const sendToCopilot = useCallback((prompt: string, mode: CrossModuleIntent['copilotMode'] = 'code') => {
    setClipDrawerOpen(false);
    setIntent({ copilotPrompt: prompt, copilotMode: mode });
    setActiveModule('copilot');
  }, []);

  const sendToLeads = useCallback((text: string) => {
    setClipDrawerOpen(false);
    setIntent({ extractLeadsText: text });
    setActiveModule('leads');
  }, []);

  const value = useMemo<DeckContextValue>(
    () => ({
      activeModule,
      setActiveModule,
      commandOpen,
      setCommandOpen,
      clipDrawerOpen,
      setClipDrawerOpen,
      panicLocked,
      triggerPanicLock,
      unlockPanic,
      wipeLocalData,
      oledMode,
      toggleOledMode,
      killSwitchFrozen,
      toggleKillSwitch,
      containers,
      addContainer,
      updateContainer,
      removeContainer,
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
      recentlyClosedCount: recentlyClosedTabs.length,
      togglePinTab,
      toggleMuteTab,
      browsingHistory,
      recordHistory,
      removeHistoryItem,
      clearHistory,
      downloads,
      addDownload,
      updateDownload,
      removeDownload,
      clearCompletedDownloads,
      sitePermissions,
      upsertSitePermission,
      removeSitePermission,
      extensions,
      addExtension,
      toggleExtension,
      updateExtension,
      removeExtension,
      browserSettings,
      updateBrowserSettings,
      bookmarks,
      addBookmark,
      removeBookmark,
      blocklist,
      addBlockDomain,
      removeBlockDomain,
      clips,
      addClip,
      removeClip,
      togglePinClip,
      clearClips,
      mediaQueue,
      addMediaJob,
      updateMediaJob,
      removeMediaJob,
      macros,
      addMacro,
      updateMacro,
      removeMacro,
      runMacro,
      lanDevices,
      addLanDevice,
      addLanDevicesBatch,
      toggleLanBlock,
      removeLanDevice,
      clearLanDevices,
      leads,
      addLeads,
      updateLead,
      removeLead,
      clearLeads,
      offlineDocs,
      addOfflineDoc,
      removeOfflineDoc,
      vaultBlob,
      vaultUnlocked: Boolean(vaultData),
      vaultSessionOnly,
      vaultData,
      initVault,
      startSessionVault,
      unlockVault,
      lockVault,
      saveVaultData,
      resetVault,
      exportDeckBackup,
      importDeckBackup,
      intent,
      clearIntent,
      sendToInspector,
      sendToMediaRipper,
      sendToCopilot,
      sendToLeads,
      copyText,
      toasts,
      notify,
      dismissToast,
    }),
    [
      activeModule,
      commandOpen,
      clipDrawerOpen,
      panicLocked,
      triggerPanicLock,
      unlockPanic,
      wipeLocalData,
      oledMode,
      toggleOledMode,
      killSwitchFrozen,
      toggleKillSwitch,
      containers,
      addContainer,
      updateContainer,
      removeContainer,
      activeProfileFilter,
      sessionSnapshots,
      saveSessionSnapshot,
      restoreSessionSnapshot,
      deleteSessionSnapshot,
      lastSavedAt,
      tabs,
      activeTabId,
      openTab,
      updateTab,
      closeTab,
      closeProfileTabs,
      reopenClosedTab,
      recentlyClosedTabs.length,
      togglePinTab,
      toggleMuteTab,
      browsingHistory,
      recordHistory,
      removeHistoryItem,
      clearHistory,
      downloads,
      addDownload,
      updateDownload,
      removeDownload,
      clearCompletedDownloads,
      sitePermissions,
      upsertSitePermission,
      removeSitePermission,
      extensions,
      addExtension,
      toggleExtension,
      updateExtension,
      removeExtension,
      browserSettings,
      updateBrowserSettings,
      bookmarks,
      addBookmark,
      removeBookmark,
      blocklist,
      addBlockDomain,
      removeBlockDomain,
      clips,
      addClip,
      removeClip,
      togglePinClip,
      clearClips,
      mediaQueue,
      addMediaJob,
      updateMediaJob,
      removeMediaJob,
      macros,
      addMacro,
      updateMacro,
      removeMacro,
      runMacro,
      lanDevices,
      addLanDevice,
      addLanDevicesBatch,
      toggleLanBlock,
      removeLanDevice,
      clearLanDevices,
      leads,
      addLeads,
      updateLead,
      removeLead,
      clearLeads,
      offlineDocs,
      addOfflineDoc,
      removeOfflineDoc,
      vaultBlob,
      vaultData,
      vaultSessionOnly,
      initVault,
      startSessionVault,
      unlockVault,
      lockVault,
      saveVaultData,
      resetVault,
      exportDeckBackup,
      importDeckBackup,
      intent,
      clearIntent,
      sendToInspector,
      sendToMediaRipper,
      sendToCopilot,
      sendToLeads,
      copyText,
      toasts,
      notify,
      dismissToast,
    ]
  );

  return <DeckContext.Provider value={value}>{children}</DeckContext.Provider>;
}

export function useDeck(): DeckContextValue {
  const ctx = useContext(DeckContext);
  if (!ctx) throw new Error('useDeck must be used inside DeckProvider');
  return ctx;
}
