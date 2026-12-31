import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  History,
  Network,
  Plus,
  Puzzle,
  Search,
  Settings,
  Shield,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import {
  ANDROID_WEBVIEW_BRIDGE_SNIPPET,
  LINUX_ELECTRON_BRIDGE_SNIPPET,
  detectEngineRuntime,
} from '../lib/engineBridge';
import { checkUrlSafety, sanitizeHttpUrl, shellQuote } from '../lib/safety';
import type { BrowserTab, PermissionValue, SearchEngineId } from '../types/cyberdeck';

export interface DevToolsLoadedPage {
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

export function BrowserHistoryView({
  onOpenUrl,
}: {
  onOpenUrl: (url: string, containerId: string) => void;
}) {
  const { browsingHistory, removeHistoryItem, clearHistory, containers } = useDeck();
  const [query, setQuery] = useState('');
  const [profileFilter, setProfileFilter] = useState('ALL');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return browsingHistory.filter((item) => {
      if (profileFilter !== 'ALL' && item.containerId !== profileFilter) return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q);
    });
  }, [browsingHistory, profileFilter, query]);

  return (
    <div className="space-y-4">
      <div className="deck-surface rounded-xl p-3 flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[200px] flex items-center gap-2 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 h-9">
          <Search className="w-3.5 h-3.5 text-[#5C6B80]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search browsing history..."
            className="flex-1 bg-transparent text-xs text-white outline-none"
          />
        </div>
        <select
          value={profileFilter}
          onChange={(e) => setProfileFilter(e.target.value)}
          className="h-9 bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 text-xs text-white outline-none"
        >
          <option value="ALL">All Accounts</option>
          {containers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id} ({c.label})
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => clearHistory(profileFilter === 'ALL' ? undefined : profileFilter)}
          className="h-9 px-3 text-xs font-medium text-[#FCA5A5] bg-[#1D1215] border border-[#3B1D22] hover:border-[#EF4444] rounded-lg whitespace-nowrap"
        >
          Clear {profileFilter === 'ALL' ? 'All' : profileFilter}
        </button>
      </div>

      <div className="deck-surface rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <History className="w-6 h-6 text-[#5C6B80] mx-auto" />
            <p className="text-sm text-white font-medium">No history entries yet</p>
            <p className="text-xs text-[#8B9BB0]">Every page you visit inside GhostShell is logged here automatically.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#1E2736]">
            {filtered.map((item) => (
              <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#11161F]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#131922] border border-[#1E2736] text-[#22D3EE] shrink-0">
                      {item.containerId}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenUrl(item.url, item.containerId)}
                      className="text-xs font-medium text-white hover:text-[#22D3EE] truncate text-left"
                    >
                      {item.title}
                    </button>
                  </div>
                  <div className="text-[11px] font-mono text-[#5C6B80] truncate mt-0.5">{item.url}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-[11px] font-mono text-[#5C6B80] tabular-nums hidden sm:inline">
                    {new Date(item.visitedAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeHistoryItem(item.id)}
                    className="p-1.5 text-[#5C6B80] hover:text-[#EF4444]"
                    aria-label="Remove history entry"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function BrowserDownloadsView({ activeProfileId }: { activeProfileId: string }) {
  const {
    downloads,
    addDownload,
    updateDownload,
    removeDownload,
    clearCompletedDownloads,
    browserSettings,
    blocklist,
    copyText,
    notify,
  } = useDeck();
  const [url, setUrl] = useState('');
  const [filename, setFilename] = useState('');

  const handleQueueDownload = (e: React.FormEvent) => {
    e.preventDefault();
    const check = checkUrlSafety(url, blocklist);
    if (!check.safe) {
      notify(check.reasons[0] || 'Unsafe URL blocked.', 'error');
      return;
    }
    const clean = sanitizeHttpUrl(url);
    if (!clean) {
      notify('Enter a valid http:// or https:// file URL.', 'error');
      return;
    }
    let inferred = filename.trim();
    if (!inferred) {
      try {
        inferred = new URL(clean).pathname.split('/').pop() || 'download.bin';
      } catch {
        inferred = 'download.bin';
      }
    }
    addDownload(clean, inferred, activeProfileId);
    setUrl('');
    setFilename('');
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleQueueDownload} className="deck-surface rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/file.zip"
          className="md:col-span-2 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
          required
        />
        <input
          value={filename}
          onChange={(e) => setFilename(e.target.value)}
          placeholder="Filename (optional)"
          className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
        />
        <button
          type="submit"
          className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-medium rounded-lg px-4 py-2 inline-flex items-center justify-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" /> Queue Download
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B9BB0] px-1">
        <span className="font-mono">Target folder: {browserSettings.downloadDir}</span>
        {downloads.some((d) => d.status === 'completed') && (
          <button
            type="button"
            onClick={clearCompletedDownloads}
            className="text-[#22D3EE] hover:underline"
          >
            Clear completed
          </button>
        )}
      </div>

      <div className="deck-surface rounded-xl overflow-hidden">
        {downloads.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <Download className="w-6 h-6 text-[#5C6B80] mx-auto" />
            <p className="text-sm text-white font-medium">Download queue is empty</p>
            <p className="text-xs text-[#8B9BB0]">
              Save file URLs here to trigger direct downloads or copy curl / wget commands for Linux &amp; Termux.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#1E2736]">
            {downloads.map((dl) => {
              const safe = sanitizeHttpUrl(dl.url);
              const curlCmd = safe ? `curl -fL -o ${shellQuote(dl.filename.replace(/[\r\n]/g, ''))} ${shellQuote(safe)}` : '';
              return (
                <div key={dl.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#11161F]">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-white truncate">{dl.filename}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#131922] border border-[#1E2736] text-[#22D3EE]">
                        {dl.containerId}
                      </span>
                      <span className="text-[10px] font-mono text-[#8B9BB0] capitalize">{dl.status}</span>
                    </div>
                    <div className="text-[11px] font-mono text-[#5C6B80] truncate mt-0.5">{dl.url}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {safe && (
                      <a
                        href={safe}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => updateDownload(dl.id, { status: 'completed' })}
                        className="px-2.5 py-1 text-[11px] font-medium bg-[#132230] border border-[#22D3EE]/30 text-[#22D3EE] rounded hover:border-[#22D3EE] inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> Open
                      </a>
                    )}
                    {curlCmd && (
                      <button
                        type="button"
                        onClick={() => copyText(curlCmd, 'Copied curl download command')}
                        className="px-2.5 py-1 text-[11px] bg-[#131922] border border-[#1E2736] text-[#E6EDF3] rounded hover:border-[#22D3EE]"
                      >
                        curl
                      </button>
                    )}
                    {dl.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => updateDownload(dl.id, { status: 'completed' })}
                        className="p-1.5 text-[#10B981] hover:bg-[#10B981]/10 rounded"
                        title="Mark completed"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeDownload(dl.id)}
                      className="p-1.5 text-[#5C6B80] hover:text-[#EF4444]"
                      aria-label="Remove download"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function BrowserExtensionsView() {
  const { extensions, addExtension, toggleExtension, removeExtension, containers } = useDeck();
  const [name, setName] = useState('');
  const [matchPattern, setMatchPattern] = useState('*');
  const [kind, setKind] = useState<'css' | 'userscript'>('userscript');
  const [containerScope, setContainerScope] = useState('ALL');
  const [code, setCode] = useState('// Runs inside native Android WebView / Linux Electron when connected\nconsole.log("Cyberdeck userscript loaded");');

  const EXTENSION_PRESETS: Array<{
    name: string;
    matchPattern: string;
    kind: 'css' | 'userscript';
    code: string;
    desc: string;
  }> = [
    {
      name: 'Reader Typography CSS',
      matchPattern: '*',
      kind: 'css',
      desc: 'Cleaner measure, larger readable body text, and crisp dark scrollbars.',
      code: 'article, main { max-width: 74ch !important; line-height: 1.7 !important; }\n::-webkit-scrollbar { width: 8px; background: #080b10; }',
    },
    {
      name: 'Distraction Shield CSS',
      matchPattern: '*',
      kind: 'css',
      desc: 'Hides common cookie banners and sticky promo overlays.',
      code: '[id*="cookie" i], [class*="cookie-banner" i], [class*="newsletter-modal" i] { display: none !important; }',
    },
    {
      name: 'Dark Contrast Dimmer',
      matchPattern: '*',
      kind: 'css',
      desc: 'Softens bright white pages in native engine viewports.',
      code: 'html { filter: invert(0.92) hue-rotate(180deg); }\nimg, video, picture { filter: invert(1) hue-rotate(180deg); }',
    },
    {
      name: 'Quick Page Outline JS',
      matchPattern: '*',
      kind: 'userscript',
      desc: 'Logs page heading hierarchy & outbound links in native console.',
      code: 'console.table([...document.querySelectorAll("h1,h2,h3")].map(h => ({ tag: h.tagName, text: h.textContent.trim().slice(0,80) })));',
    },
  ];

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    addExtension({
      name: name.trim(),
      description: `Custom ${kind === 'css' ? 'stylesheet' : 'userscript'} rule for ${matchPattern || '*'}`,
      matchPattern: matchPattern.trim() || '*',
      kind,
      code,
      enabled: true,
      containerScope,
    });
    setName('');
  };

  return (
    <div className="space-y-4">
      {/* 1-Click Extension Presets */}
      <div className="deck-surface rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#8B9BB0]">Quick Install Presets:</span>
        <div className="flex flex-wrap gap-1.5">
          {EXTENSION_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() =>
                addExtension({
                  name: preset.name,
                  description: preset.desc,
                  matchPattern: preset.matchPattern,
                  kind: preset.kind,
                  code: preset.code,
                  enabled: true,
                  containerScope: 'ALL',
                })
              }
              className="px-2.5 py-1 text-[11px] bg-[#0D1117] border border-[#1E2736] hover:border-[#22D3EE] text-[#C9D4E0] rounded-lg"
            >
              + {preset.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {extensions.map((ext) => (
          <div key={ext.id} className="deck-surface rounded-xl p-4 space-y-2.5 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Puzzle className="w-4 h-4 text-[#22D3EE] shrink-0" />
                  <span className="text-sm font-semibold text-white truncate">{ext.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleExtension(ext.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md border shrink-0 ${
                    ext.enabled
                      ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#6EE7B7]'
                      : 'bg-[#06080B] border-[#1E2736] text-[#8B9BB0]'
                  }`}
                >
                  {ext.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
              <p className="text-xs text-[#8B9BB0] leading-relaxed">{ext.description}</p>
              <div className="flex flex-wrap gap-2 text-[10px] font-mono text-[#5C6B80]">
                <span>type: {ext.kind}</span>
                <span>match: {ext.matchPattern}</span>
                <span>scope: {ext.containerScope}</span>
              </div>
            </div>
            {ext.kind !== 'builtin' && (
              <div className="space-y-2 pt-2 border-t border-[#1E2736]">
                <pre className="p-2 bg-[#06080B] border border-[#1E2736] rounded text-[11px] font-mono text-[#9BA8BA] overflow-x-auto max-h-24 whitespace-pre-wrap">
                  {ext.code}
                </pre>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeExtension(ext.id)}
                    className="text-[11px] text-[#8B9BB0] hover:text-[#EF4444]"
                  >
                    Remove rule
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={handleAdd} className="deck-surface rounded-xl p-4 space-y-3">
        <div className="text-xs font-semibold text-white">Add Custom Userscript or CSS Rule (Native Engine Ready)</div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Extension / rule name"
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
            required
          />
          <input
            value={matchPattern}
            onChange={(e) => setMatchPattern(e.target.value)}
            placeholder="Match pattern (e.g. *.github.com)"
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as 'css' | 'userscript')}
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
          >
            <option value="userscript">JavaScript Userscript</option>
            <option value="css">Custom CSS Style</option>
          </select>
          <select
            value={containerScope}
            onChange={(e) => setContainerScope(e.target.value)}
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
          >
            <option value="ALL">All Accounts</option>
            {containers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id} only
              </option>
            ))}
          </select>
        </div>
        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          rows={4}
          className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-[#E6EDF3] outline-none focus:border-[#22D3EE]"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            className="h-9 px-4 bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-medium rounded-lg inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Save Userscript Rule
          </button>
        </div>
      </form>
    </div>
  );
}

export function BrowserSettingsView() {
  const {
    browserSettings,
    updateBrowserSettings,
    sitePermissions,
    upsertSitePermission,
    removeSitePermission,
    copyText,
  } = useDeck();
  const [newOrigin, setNewOrigin] = useState('');
  const runtime = detectEngineRuntime();

  const toggleBool = (key: keyof typeof browserSettings) => {
    const val = browserSettings[key];
    if (typeof val === 'boolean') {
      updateBrowserSettings({ [key]: !val });
    }
  };

  const cyclePermission = (val: PermissionValue): PermissionValue => {
    if (val === 'allow') return 'ask';
    if (val === 'ask') return 'block';
    return 'allow';
  };

  const permColor = (val: PermissionValue) => {
    if (val === 'allow') return 'bg-[#10B981]/15 border-[#10B981]/40 text-[#6EE7B7]';
    if (val === 'block') return 'bg-[#1D1215] border-[#3B1D22] text-[#FCA5A5]';
    return 'bg-[#1C1910] border-[#4A3B14] text-[#FDE68A]';
  };

  return (
    <div className="space-y-4">
      {/* Global Browser Settings */}
      <div className="deck-surface rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Settings className="w-4 h-4 text-[#22D3EE]" /> Browser Engine &amp; Privacy Settings
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                updateBrowserSettings({
                  javascriptEnabled: true,
                  blockThirdPartyCookies: true,
                  doNotTrack: true,
                  httpsOnly: true,
                  hardwareAcceleration: true,
                })
              }
              className="px-2.5 py-1 text-[11px] bg-[#0D1117] border border-[#1E2736] hover:border-[#22D3EE] text-[#C9D4E0] rounded-md"
            >
              Balanced Daily
            </button>
            <button
              type="button"
              onClick={() =>
                updateBrowserSettings({
                  javascriptEnabled: false,
                  blockThirdPartyCookies: true,
                  doNotTrack: true,
                  httpsOnly: true,
                  hardwareAcceleration: true,
                })
              }
              className="px-2.5 py-1 text-[11px] bg-[#0D1117] border border-[#1E2736] hover:border-[#10B981] text-[#6EE7B7] rounded-md"
            >
              Strict Hardened
            </button>
            <button
              type="button"
              onClick={() =>
                updateBrowserSettings({
                  javascriptEnabled: true,
                  blockThirdPartyCookies: false,
                  doNotTrack: false,
                  httpsOnly: false,
                  hardwareAcceleration: true,
                })
              }
              className="px-2.5 py-1 text-[11px] bg-[#0D1117] border border-[#1E2736] hover:border-[#F59E0B] text-[#FDE68A] rounded-md"
            >
              Max Compatibility
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 text-xs">
            <span className="text-[#8B9BB0]">Default Search Engine</span>
            <select
              value={browserSettings.searchEngine}
              onChange={(e) => updateBrowserSettings({ searchEngine: e.target.value as SearchEngineId })}
              className="w-full h-9 bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 text-white outline-none"
            >
              <option value="duckduckgo">DuckDuckGo</option>
              <option value="google">Google Search</option>
              <option value="brave">Brave Search</option>
              <option value="startpage">Startpage</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[#8B9BB0]">Homepage URL</span>
            <input
              value={browserSettings.homepageUrl}
              onChange={(e) => updateBrowserSettings({ homepageUrl: e.target.value })}
              className="w-full h-9 bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 font-mono text-white outline-none focus:border-[#22D3EE]"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[#8B9BB0]">Download Directory</span>
            <input
              value={browserSettings.downloadDir}
              onChange={(e) => updateBrowserSettings({ downloadDir: e.target.value })}
              className="w-full h-9 bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 font-mono text-white outline-none focus:border-[#22D3EE]"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {(
            [
              { key: 'javascriptEnabled', label: 'JavaScript (Default)' },
              { key: 'blockThirdPartyCookies', label: 'Block 3rd-Party Cookies' },
              { key: 'doNotTrack', label: 'Send Do Not Track' },
              { key: 'httpsOnly', label: 'HTTPS-Only Upgrade' },
              { key: 'restoreLastSession', label: 'Restore Session on Startup' },
              { key: 'hardwareAcceleration', label: 'GPU / Hardware Acceleration' },
              { key: 'showBookmarksBar', label: 'Show Bookmarks Bar' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleBool(item.key)}
              className="px-3 py-2.5 bg-[#06080B] border border-[#1E2736] rounded-lg flex items-center justify-between gap-2 text-xs hover:border-[#2B384D]"
            >
              <span className="text-[#E6EDF3]">{item.label}</span>
              <span
                className={`font-mono text-[11px] ${
                  browserSettings[item.key] ? 'text-[#10B981]' : 'text-[#5C6B80]'
                }`}
              >
                {browserSettings[item.key] ? 'ON' : 'OFF'}
              </span>
            </button>
          ))}
          <div className="px-3 py-2 bg-[#06080B] border border-[#1E2736] rounded-lg flex items-center justify-between gap-2 text-xs">
            <span className="text-[#E6EDF3]">Default Zoom</span>
            <select
              value={browserSettings.defaultZoom}
              onChange={(e) => updateBrowserSettings({ defaultZoom: Number(e.target.value) })}
              className="bg-[#0D1117] border border-[#1E2736] rounded px-2 py-0.5 font-mono text-[#22D3EE] outline-none"
            >
              {[75, 90, 100, 110, 125, 150].map((z) => (
                <option key={z} value={z}>
                  {z}%
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Per-Site Permissions Matrix */}
      <div className="deck-surface rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Shield className="w-4 h-4 text-[#22D3EE]" /> Site Permissions Matrix
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newOrigin.trim()) return;
              upsertSitePermission({
                origin: newOrigin.trim(),
                javascript: 'allow',
                cookies: 'allow',
                camera: 'ask',
                microphone: 'ask',
                geolocation: 'block',
                notifications: 'ask',
                popups: 'block',
                autoplay: 'block',
              });
              setNewOrigin('');
            }}
            className="flex gap-2"
          >
            <input
              value={newOrigin}
              onChange={(e) => setNewOrigin(e.target.value)}
              placeholder="https://example.com"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg whitespace-nowrap"
            >
              Add Site
            </button>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#080B10] border-b border-[#1E2736] text-[#8B9BB0] font-mono text-[11px]">
                <th className="text-left px-4 py-2.5">Origin</th>
                <th className="px-2 py-2.5">JS</th>
                <th className="px-2 py-2.5">Cookies</th>
                <th className="px-2 py-2.5">Camera</th>
                <th className="px-2 py-2.5">Mic</th>
                <th className="px-2 py-2.5">Geo</th>
                <th className="px-2 py-2.5">Notify</th>
                <th className="px-2 py-2.5">Popups</th>
                <th className="px-3 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2736]">
              {sitePermissions.map((rec) => (
                <tr key={rec.origin} className="hover:bg-[#11161F]">
                  <td className="px-4 py-2.5 font-mono text-white whitespace-nowrap">{rec.origin}</td>
                  {(['javascript', 'cookies', 'camera', 'microphone', 'geolocation', 'notifications', 'popups'] as const).map(
                    (field) => (
                      <td key={field} className="px-1.5 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => upsertSitePermission({ ...rec, [field]: cyclePermission(rec[field]) })}
                          className={`px-2 py-0.5 text-[10px] font-mono rounded border capitalize ${permColor(rec[field])}`}
                        >
                          {rec[field]}
                        </button>
                      </td>
                    )
                  )}
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => removeSitePermission(rec.origin)}
                      className="text-[#5C6B80] hover:text-[#EF4444]"
                      aria-label={`Remove ${rec.origin}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Native Android / Linux Engine Bridge Blueprint */}
      <div className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Cpu className="w-4 h-4 text-[#22D3EE]" /> Native Engine Bridge (Android &amp; Linux Ready)
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#131922] border border-[#1E2736] text-[#22D3EE]">
            Runtime: {runtime}
          </span>
        </div>
        <p className="text-xs text-[#8B9BB0] leading-relaxed">
          All GhostShell tabs, accounts, permissions, extensions, JS toggles, and downloads already talk through{' '}
          <span className="font-mono text-white">src/lib/engineBridge.ts</span>. Drop this React app inside an Android{' '}
          <span className="text-white">WebView + ProfileStore</span> shell or a Linux <span className="text-white">Electron</span>{' '}
          wrapper later to get full native JS execution, permanent isolated cookies, and DevTools with zero UI rewrites.
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="bg-[#06080B] border border-[#1E2736] rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-[#22D3EE]">Android Kotlin (ProfileStore)</span>
              <button
                type="button"
                onClick={() => copyText(ANDROID_WEBVIEW_BRIDGE_SNIPPET, 'Copied Android Kotlin bridge snippet')}
                className="text-[11px] text-[#9BA8BA] hover:text-white inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
            </div>
            <pre className="text-[11px] font-mono text-[#C9D4E0] overflow-x-auto whitespace-pre-wrap leading-relaxed">
              {ANDROID_WEBVIEW_BRIDGE_SNIPPET}
            </pre>
          </div>
          <div className="bg-[#06080B] border border-[#1E2736] rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-[#22D3EE]">Linux Electron (Persistent Session)</span>
              <button
                type="button"
                onClick={() => copyText(LINUX_ELECTRON_BRIDGE_SNIPPET, 'Copied Linux Electron bridge snippet')}
                className="text-[11px] text-[#9BA8BA] hover:text-white inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
            </div>
            <pre className="text-[11px] font-mono text-[#C9D4E0] overflow-x-auto whitespace-pre-wrap leading-relaxed">
              {LINUX_ELECTRON_BRIDGE_SNIPPET}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BrowserDevToolsDrawer({
  activeTab,
  loadedPage,
  onClose,
  onFetchPage,
}: {
  activeTab: BrowserTab;
  loadedPage: DevToolsLoadedPage | null;
  onClose: () => void;
  onFetchPage: () => void;
}) {
  const { browserSettings, extensions, copyText, openTab } = useDeck();
  const [devTab, setDevTab] = useState<'console' | 'elements' | 'network' | 'storage' | 'engine'>('console');
  const [consoleInput, setConsoleInput] = useState('return { ua: navigator.userAgent, url: location.href };');
  const [logs, setLogs] = useState<Array<{ id: string; expr: string; output: string; isError: boolean }>>([]);
  const [domFilter, setDomFilter] = useState('');
  const [netAudit, setNetAudit] = useState<{
    status: number;
    latencyMs: number;
    contentType: string | null;
    serverBanner: string | null;
    finalUrl: string;
    redirects: Array<{ url: string; status: number }>;
    warnings: string[];
    passedCount: number;
    totalChecks: number;
    headerAudit: Array<{ name: string; present: boolean; value: string | null }>;
  } | null>(null);
  const [netError, setNetError] = useState('');
  const [netBusy, setNetBusy] = useState(false);
  const [storageKeys, setStorageKeys] = useState<Array<{ key: string; bytes: number }>>([]);

  useEffect(() => {
    if (devTab !== 'storage') return;
    const rows: Array<{ key: string; bytes: number }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) rows.push({ key: k, bytes: (localStorage.getItem(k) ?? '').length });
    }
    setStorageKeys(rows.sort((a, b) => b.bytes - a.bytes));
  }, [devTab]);

  const matchingExtensions = useMemo(() => {
    let host = '';
    try {
      host = new URL(activeTab.url).hostname.toLowerCase();
    } catch {
      host = '';
    }
    return extensions.filter((ext) => {
      if (!ext.enabled) return false;
      if (ext.containerScope !== 'ALL' && ext.containerScope !== activeTab.containerId) return false;
      if (ext.matchPattern === '*' || !host) return true;
      const cleanPat = ext.matchPattern.replace(/^\*\./, '').toLowerCase();
      return host === cleanPat || host.endsWith(`.${cleanPat}`);
    });
  }, [activeTab.containerId, activeTab.url, extensions]);

  const filteredLinks = useMemo(() => {
    if (!loadedPage) return [];
    const q = domFilter.trim().toLowerCase();
    return loadedPage.links.filter((l) => !q || l.toLowerCase().includes(q)).slice(0, 25);
  }, [domFilter, loadedPage]);

  const runConsole = (e: React.FormEvent) => {
    e.preventDefault();
    const expr = consoleInput.trim();
    if (!expr) return;
    try {
      const fn = new Function(`"use strict"; ${expr}`);
      const res = fn();
      const output = typeof res === 'string' ? res : JSON.stringify(res, null, 2);
      setLogs((prev) => [{ id: String(Date.now()), expr, output, isError: false }, ...prev].slice(0, 20));
    } catch (err: unknown) {
      setLogs((prev) =>
        [{ id: String(Date.now()), expr, output: err instanceof Error ? err.message : String(err), isError: true }, ...prev].slice(0, 20)
      );
    }
  };

  const inspectNetwork = async () => {
    setNetBusy(true);
    setNetError('');
    try {
      const resp = await fetch('/api/netrunner/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: activeTab.url }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setNetAudit(data);
      } else {
        setNetError(data.error || 'Header probe failed.');
      }
    } catch (err: unknown) {
      setNetError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setNetBusy(false);
    }
  };

  return (
    <div className="border-t border-[#1E2736] bg-[#06080B] text-xs">
      <div className="px-3 py-1.5 bg-[#0A0E14] border-b border-[#1E2736] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="inline-flex items-center gap-1">
          {(
            [
              { id: 'console', label: 'Console', Icon: Terminal },
              { id: 'elements', label: 'DOM', Icon: Code2 },
              { id: 'network', label: 'Network', Icon: Network },
              { id: 'storage', label: 'Storage', Icon: HardDrive },
              { id: 'engine', label: 'Engine', Icon: Cpu },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setDevTab(id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                devTab === id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3" /> {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="text-[#8B9BB0] hover:text-white p-1" aria-label="Close DevTools">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 h-56 overflow-y-auto">
        {devTab === 'console' && (
          <div className="space-y-2">
            <form onSubmit={runConsole} className="flex gap-2">
              <input
                value={consoleInput}
                onChange={(e) => setConsoleInput(e.target.value)}
                placeholder='Enter local JS (e.g. return document.title)'
                className="flex-1 bg-[#0D1117] border border-[#1E2736] rounded px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-[#22D3EE]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-[11px] font-medium bg-[#22D3EE] text-[#06080B] rounded"
              >
                Run
              </button>
              {logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLogs([])}
                  className="px-2 py-1.5 text-[11px] text-[#8B9BB0] bg-[#131922] border border-[#1E2736] rounded"
                >
                  Clear
                </button>
              )}
            </form>
            <div className="space-y-1.5">
              {logs.length === 0 ? (
                <p className="text-[11px] font-mono text-[#5C6B80]">
                  Local JS Console ready. (When running inside the Android/Linux native bridge, expressions can target the live tab DOM.)
                </p>
              ) : (
                logs.map((l) => (
                  <div key={l.id} className="p-2 bg-[#0D1117] border border-[#1E2736] rounded font-mono text-[11px] space-y-1">
                    <div className="text-[#8B9BB0]">&gt; {l.expr}</div>
                    <pre className={`whitespace-pre-wrap break-all ${l.isError ? 'text-[#FCA5A5]' : 'text-[#10B981]'}`}>
                      {l.output}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {devTab === 'elements' && (
          <div className="space-y-2">
            {!loadedPage ? (
              <div className="flex items-center justify-between gap-2 text-[#8B9BB0]">
                <span>Load this page&apos;s DOM snapshot to inspect headings, links, and extracted emails.</span>
                <button
                  type="button"
                  onClick={onFetchPage}
                  className="px-3 py-1.5 text-[11px] bg-[#22D3EE] text-[#06080B] font-medium rounded whitespace-nowrap"
                >
                  Inspect DOM
                </button>
              </div>
            ) : (
              <div className="space-y-2 font-mono text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-white truncate">
                    &lt;title&gt; <span className="text-[#22D3EE]">{loadedPage.title}</span> &lt;/title&gt;
                  </div>
                  <input
                    value={domFilter}
                    onChange={(e) => setDomFilter(e.target.value)}
                    placeholder="Filter links..."
                    className="bg-[#0D1117] border border-[#1E2736] rounded px-2 py-1 text-[11px] text-white outline-none focus:border-[#22D3EE]"
                  />
                </div>
                <div className="text-[#8B9BB0]">
                  {loadedPage.wordCount} words · {loadedPage.headings.length} headings · {loadedPage.links.length} links ·{' '}
                  {loadedPage.emails.length} emails
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 border-t border-[#1E2736] pt-2">
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {loadedPage.headings.slice(0, 15).map((h, i) => (
                      <div key={i} className="text-[#C9D4E0]" style={{ paddingLeft: `${(h.level - 1) * 10}px` }}>
                        <span className="text-[#22D3EE]">&lt;h{h.level}&gt;</span> {h.text}
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {filteredLinks.map((lnk) => (
                      <div key={lnk} className="flex items-center justify-between gap-2 bg-[#0D1117] border border-[#1E2736] rounded px-2 py-1">
                        <span className="text-[#9BA8BA] truncate">{lnk}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openTab(activeTab.containerId, { title: 'Link Tab', url: lnk, switchView: false })}
                            className="text-[#22D3EE] hover:underline"
                          >
                            Tab
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(lnk, 'Link copied', false)}
                            className="text-[#8B9BB0] hover:text-white"
                          >
                            Copy
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {devTab === 'network' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[#8B9BB0] truncate">{activeTab.url}</span>
              <button
                type="button"
                onClick={inspectNetwork}
                disabled={netBusy}
                className="px-3 py-1 text-[11px] bg-[#22D3EE] text-[#06080B] font-medium rounded disabled:opacity-50 whitespace-nowrap"
              >
                {netBusy ? 'Probing...' : 'Fetch Headers'}
              </button>
            </div>
            {netError && <p className="text-[11px] font-mono text-[#FCA5A5]">{netError}</p>}
            {netAudit && (
              <div className="space-y-1.5 font-mono text-[11px]">
                <div className="text-[#10B981]">
                  HTTP {netAudit.status} · {netAudit.latencyMs}ms · {netAudit.contentType || 'unknown'} ·{' '}
                  {netAudit.passedCount}/{netAudit.totalChecks} security headers
                  {netAudit.serverBanner ? ` · Server: ${netAudit.serverBanner}` : ''}
                </div>
                {netAudit.redirects?.length > 0 && (
                  <div className="text-[#FDE68A]">
                    Redirects ({netAudit.redirects.length}): {netAudit.redirects.map((r) => `${r.status}`).join(' → ')} → Final: {netAudit.finalUrl}
                  </div>
                )}
                {netAudit.warnings?.length > 0 && (
                  <div className="text-[#FCA5A5]">{netAudit.warnings.join(' · ')}</div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {netAudit.headerAudit.map((h) => (
                    <div key={h.name} className="p-1.5 bg-[#0D1117] border border-[#1E2736] rounded truncate">
                      <span className={h.present ? 'text-[#10B981]' : 'text-[#5C6B80]'}>
                        {h.present ? '✓' : '×'} {h.name}
                      </span>
                      {h.value && <span className="text-[#9BA8BA] ml-1">{h.value}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {devTab === 'storage' && (
          <div className="space-y-1.5 font-mono text-[11px]">
            <div className="text-[#8B9BB0]">
              Profile container: <span className="text-[#22D3EE]">{activeTab.containerId}</span> · Persisted keys ({storageKeys.length}) · Active extensions ({matchingExtensions.length})
            </div>
            {storageKeys.map((row) => (
              <div key={row.key} className="flex items-center justify-between px-2 py-1.5 bg-[#0D1117] border border-[#1E2736] rounded">
                <span className="text-white truncate">{row.key}</span>
                <span className="text-[#8B9BB0] tabular-nums">{(row.bytes / 1024).toFixed(1)} KB</span>
              </div>
            ))}
          </div>
        )}

        {devTab === 'engine' && (
          <div className="space-y-2 font-mono text-[11px] text-[#C9D4E0]">
            <div className="flex flex-wrap gap-4">
              <span>Runtime: <span className="text-[#22D3EE]">{detectEngineRuntime()}</span></span>
              <span>JS Default: <span className={browserSettings.javascriptEnabled ? 'text-[#10B981]' : 'text-[#FCA5A5]'}>{browserSettings.javascriptEnabled ? 'ON' : 'OFF'}</span></span>
              <span>Matching Rules: <span className="text-[#22D3EE]">{matchingExtensions.length}/{extensions.length}</span></span>
              <span>Zoom: <span className="text-white">{activeTab.zoom ?? browserSettings.defaultZoom}%</span></span>
            </div>
            <div>UA: <span className="text-[#8B9BB0]">{activeTab.userAgent}</span> · Routing: <span className="text-[#8B9BB0]">{activeTab.routing}</span></div>
            {matchingExtensions.length > 0 && (
              <div className="text-[#10B981] truncate">
                Matched Rules: {matchingExtensions.map((e) => e.name).join(', ')}
              </div>
            )}
            <button
              type="button"
              onClick={() => copyText(ANDROID_WEBVIEW_BRIDGE_SNIPPET + '\n\n' + LINUX_ELECTRON_BRIDGE_SNIPPET, 'Copied native bridge specs')}
              className="px-2.5 py-1 text-[11px] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#22D3EE] rounded"
            >
              Copy Android &amp; Linux Bridge Contracts
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
