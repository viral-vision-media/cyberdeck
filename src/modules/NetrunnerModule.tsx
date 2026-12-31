import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react';
import { randomUuid } from '../lib/uuid';
import { useDeck } from '../context/DeckContext';
import { VpnRoutingPanel } from '../components/VpnRoutingPanel';
import { sha256Hex } from '../lib/crypto';
import type { DnsResponse, InspectResponse, LanDevice } from '../types/cyberdeck';

interface ShellLine {
  id: string;
  kind: 'cmd' | 'out' | 'err';
  text: string;
}

interface ParsedWifiNetwork {
  inUse: boolean;
  ssid: string;
  bssid: string;
  channel: string;
  signal: number;
  security: string;
}

const TOUCH_KEYS = ['|', '/', '~', '-', '_', '&&', 'TAB', 'CLEAR'];

function parseLanOutput(raw: string): Array<Omit<LanDevice, 'id'>> {
  const results: Array<Omit<LanDevice, 'id'>> = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const ipMatch = trimmed.match(/\b((?:\d{1,3}\.){3}\d{1,3})\b/);
    const macMatch = trimmed.match(/\b([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}\b/);
    if (!ipMatch) continue;
    const ip = ipMatch[1];
    if (seen.has(ip)) continue;
    seen.add(ip);
    const mac = macMatch ? macMatch[0].toUpperCase().replace(/-/g, ':') : 'Unknown';
    const isReachable = /REACHABLE|DELAY|STALE/i.test(trimmed);
    results.push({
      name: ip.endsWith('.1') ? 'Gateway (likely)' : `Device ${ip.split('.').slice(-1)[0]}`,
      ip,
      mac,
      vendor: 'Imported',
      role: ip.endsWith('.1') ? 'Router' : 'IoT',
      notes: isReachable ? trimmed.split(/\s+/).slice(-1)[0] : 'Imported from scan',
    });
  }
  return results;
}

function parseNmcliWifi(raw: string): ParsedWifiNetwork[] {
  const nets: ParsedWifiNetwork[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^IN-USE\s+/i.test(trimmed)) continue;
    const m = trimmed.match(/^(\*)?\s*(.*?)\s+([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})\s+(\d+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    nets.push({
      inUse: Boolean(m[1]),
      ssid: m[2].trim() || '(Hidden)',
      bssid: m[3].toUpperCase(),
      channel: m[4],
      signal: Number(m[5]),
      security: m[6].trim() || 'Open',
    });
  }
  return nets.sort((a, b) => b.signal - a.signal);
}

export function NetrunnerModule() {
  const {
    intent,
    clearIntent,
    lanDevices,
    addLanDevice,
    addLanDevicesBatch,
    toggleLanBlock,
    removeLanDevice,
    clearLanDevices,
    tabs,
    clips,
    offlineDocs,
    openTab,
    addMediaJob,
    macros,
    runMacro,
    setActiveModule,
    triggerPanicLock,
    copyText,
    notify,
  } = useDeck();

  const [subView, setSubView] = useState<'terminal' | 'dns' | 'audit' | 'lan' | 'vpn'>('dns');

  // DNS state
  const [dnsDomain, setDnsDomain] = useState('example.com');
  const [dnsType, setDnsType] = useState('ALL');
  const [dnsResolver, setDnsResolver] = useState<'cloudflare' | 'dnssb' | 'google'>('cloudflare');
  const [dnsLoading, setDnsLoading] = useState(false);
  const [dnsError, setDnsError] = useState('');
  const [dnsResult, setDnsResult] = useState<DnsResponse | null>(null);

  // Header Audit state
  const [auditUrl, setAuditUrl] = useState('https://example.com');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditResult, setAuditResult] = useState<InspectResponse | null>(null);

  // LAN device form & real scan importer
  const [devName, setDevName] = useState('');
  const [devIp, setDevIp] = useState('');
  const [devMac, setDevMac] = useState('');
  const [devVendor, setDevVendor] = useState('');
  const [devRole, setDevRole] = useState<LanDevice['role']>('Linux PC');
  const [scanPaste, setScanPaste] = useState('');
  const [wifiPaste, setWifiPaste] = useState('');
  const [wifiNetworks, setWifiNetworks] = useState<ParsedWifiNetwork[]>([]);

  const netConn = typeof navigator !== 'undefined'
    ? (navigator as Navigator & {
        connection?: { effectiveType?: string; downlink?: number; rtt?: number; type?: string };
      }).connection
    : undefined;

  // CyberShell terminal state
  const [shellInput, setShellInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [lines, setLines] = useState<ShellLine[]>([
    { id: 'init-1', kind: 'out', text: 'CyberShell ready. Type "help" for available commands.' },
  ]);
  const shellEndRef = useRef<HTMLDivElement>(null);

  const runHeaderAudit = async (target: string) => {
    setAuditLoading(true);
    setAuditError('');
    setAuditResult(null);
    try {
      const resp = await fetch('/api/netrunner/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const data = (await resp.json()) as InspectResponse & { error?: string };
      if (!resp.ok || data.error) {
        setAuditError(data.error ?? 'Inspection failed.');
      } else {
        setAuditResult(data);
      }
    } catch (err: unknown) {
      setAuditError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setAuditLoading(false);
    }
  };

  const runDnsLookup = async (targetDomain: string, targetType: string) => {
    setDnsLoading(true);
    setDnsError('');
    setDnsResult(null);
    try {
      const resp = await fetch('/api/netrunner/dns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: targetDomain, type: targetType, resolver: dnsResolver }),
      });
      const data = (await resp.json()) as DnsResponse & { error?: string };
      if (!resp.ok || data.error) {
        setDnsError(data.error ?? 'DNS lookup failed.');
      } else {
        setDnsResult(data);
      }
    } catch (err: unknown) {
      setDnsError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setDnsLoading(false);
    }
  };

  useEffect(() => {
    if (intent.inspectUrl) {
      setSubView('audit');
      setAuditUrl(intent.inspectUrl);
      runHeaderAudit(intent.inspectUrl);
      clearIntent();
    }
  }, [clearIntent, intent.inspectUrl]);

  useEffect(() => {
    shellEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  const appendLine = (kind: ShellLine['kind'], text: string) => {
    setLines((prev) => [...prev.slice(-120), { id: `ln-${Date.now()}-${Math.random()}`, kind, text }]);
  };

  const execCommand = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    appendLine('cmd', `$ ${trimmed}`);
    setHistory((prev) => [trimmed, ...prev.slice(0, 49)]);
    setHistIdx(-1);

    const [cmd, ...rest] = trimmed.split(/\s+/);
    const arg = rest.join(' ');
    const lower = cmd.toLowerCase();

    if (lower === 'clear') {
      setLines([]);
      return;
    }
    if (lower === 'help') {
      appendLine(
        'out',
        [
          'Commands:',
          '  help              Show this reference',
          '  whoami            Display operator profile',
          '  date              Current UTC / local timestamp',
          '  uname             Runtime environment summary',
          '  ls                List offline reference docs',
          '  tabs              List open GhostShell container tabs',
          '  clips             Show Memory Bank clip count',
          '  dns <domain>      Query Cloudflare DoH A/MX/TXT records',
          '  audit <url>       Inspect HTTP security headers',
          '  open <url>        Open URL inside GhostShell browser',
          '  yt <query>        Search YouTube inside GhostShell',
          '  reddit <sub>      Open Reddit subreddit in GhostShell Lite',
          '  rip <url>         Queue video URL in Media Ripper',
          '  macro <name>      Execute an Automation Macro by name',
          '  hash <text>       Compute SHA-256 digest (Web Crypto)',
          '  b64enc <text>     Base64 encode text',
          '  b64dec <text>     Base64 decode text',
          '  uuid              Generate random UUID v4',
          '  js <expression>   Evaluate local JS expression',
          '  lock              Engage Panic Lock disguise',
          '  clear             Clear terminal output',
        ].join('\n')
      );
      return;
    }
    if (lower === 'whoami') {
      appendLine('out', 'operator@cyberdeck (local-first workspace)');
      return;
    }
    if (lower === 'date') {
      appendLine('out', `${new Date().toString()}\nUTC: ${new Date().toISOString()}`);
      return;
    }
    if (lower === 'uname') {
      appendLine('out', `Cyberdeck WebOS · ${navigator.platform || 'unknown'} · cores=${navigator.hardwareConcurrency || '?'}`);
      return;
    }
    if (lower === 'ls') {
      appendLine('out', offlineDocs.map((d) => `${d.category.padEnd(11)} ${d.title}`).join('\n') || '(empty)');
      return;
    }
    if (lower === 'tabs') {
      appendLine('out', tabs.map((t) => `[${t.containerId}] ${t.title} -> ${t.url}`).join('\n') || '(no tabs)');
      return;
    }
    if (lower === 'clips') {
      appendLine('out', `Memory Bank holds ${clips.length}/20 clips.`);
      return;
    }
    if (lower === 'uuid') {
      appendLine('out', randomUuid());
      return;
    }
    if (lower === 'lock') {
      triggerPanicLock();
      return;
    }
    if (lower === 'hash') {
      if (!arg) return appendLine('err', 'Usage: hash <text>');
      try {
        appendLine('out', await sha256Hex(arg));
      } catch (err) {
        appendLine('err', err instanceof Error ? err.message : 'Hashing is unavailable on this origin.');
      }
      return;
    }
    if (lower === 'b64enc') {
      if (!arg) return appendLine('err', 'Usage: b64enc <text>');
      try {
        appendLine('out', btoa(unescape(encodeURIComponent(arg))));
      } catch {
        appendLine('err', 'Could not encode text.');
      }
      return;
    }
    if (lower === 'b64dec') {
      if (!arg) return appendLine('err', 'Usage: b64dec <text>');
      try {
        appendLine('out', decodeURIComponent(escape(atob(arg))));
      } catch {
        appendLine('err', 'Invalid Base64 input.');
      }
      return;
    }
    if (lower === 'js') {
      if (!arg) return appendLine('err', 'Usage: js <expression>');
      try {
        const res = new Function(`"use strict"; return (${arg});`)();
        appendLine('out', typeof res === 'string' ? res : JSON.stringify(res, null, 2));
      } catch (err: unknown) {
        appendLine('err', err instanceof Error ? err.message : String(err));
      }
      return;
    }
    if (lower === 'dns') {
      if (!arg) return appendLine('err', 'Usage: dns <domain>');
      try {
        const resp = await fetch('/api/netrunner/dns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain: arg, type: 'ALL' }),
        });
        const data = (await resp.json()) as DnsResponse & { error?: string };
        if (!resp.ok || data.error) return appendLine('err', data.error ?? 'DNS failed');
        const out = data.records
          .filter((r) => r.answers.length)
          .map((r) => r.answers.map((a) => `${r.type.padEnd(5)} ${String(a.ttl).padEnd(6)} ${a.data}`).join('\n'))
          .join('\n');
        appendLine('out', out || 'No DNS records returned.');
      } catch (err: unknown) {
        appendLine('err', err instanceof Error ? err.message : 'Network error.');
      }
      return;
    }
    if (lower === 'audit') {
      if (!arg) return appendLine('err', 'Usage: audit <url>');
      try {
        const resp = await fetch('/api/netrunner/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: arg }),
        });
        const data = (await resp.json()) as InspectResponse & { error?: string };
        if (!resp.ok || data.error) return appendLine('err', data.error ?? 'Audit failed');
        const summary = [
          `Final: ${data.finalUrl} (${data.status}) · ${data.latencyMs}ms`,
          `Headers: ${data.passedCount}/${data.totalChecks} passed`,
          ...data.headerAudit.map((h) => `  [${h.present ? 'PASS' : 'MISS'}] ${h.name}`),
        ].join('\n');
        appendLine('out', summary);
      } catch (err: unknown) {
        appendLine('err', err instanceof Error ? err.message : 'Network error.');
      }
      return;
    }

    if (lower === 'open') {
      if (!arg) return appendLine('err', 'Usage: open <url>');
      const target = /^https?:\/\//i.test(arg) ? arg : `https://${arg}`;
      openTab('G1', { title: arg.slice(0, 28), url: target });
      setActiveModule('ghostshell');
      appendLine('out', `Opened ${target} in GhostShell (G1).`);
      return;
    }
    if (lower === 'yt') {
      if (!arg) return appendLine('err', 'Usage: yt <search query>');
      const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(arg)}`;
      openTab('G1', { title: `YT: ${arg.slice(0, 22)}`, url: ytUrl });
      setActiveModule('ghostshell');
      appendLine('out', `Launched YouTube Lite search for "${arg}".`);
      return;
    }
    if (lower === 'reddit') {
      const sub = arg.replace(/^r\//i, '').trim() || 'popular';
      const redditUrl = `https://www.reddit.com/r/${encodeURIComponent(sub)}/`;
      openTab('G1', { title: `r/${sub}`, url: redditUrl });
      setActiveModule('ghostshell');
      appendLine('out', `Opened Reddit Lite for r/${sub}.`);
      return;
    }
    if (lower === 'rip') {
      if (!arg) return appendLine('err', 'Usage: rip <media-url>');
      const target = /^https?:\/\//i.test(arg) ? arg : `https://${arg}`;
      addMediaJob({
        url: target,
        label: `CLI: ${target.slice(0, 36)}`,
        format: 'mp4-1080',
        cookieContainer: 'none',
        embedMeta: true,
        trimSilence: false,
        transcribe: false,
      });
      appendLine('out', `Queued ${target} in Media Ripper (1080p MP4).`);
      return;
    }
    if (lower === 'macro') {
      if (!arg) {
        appendLine('out', macros.map((m) => `• ${m.name} (${m.targetContainerId})`).join('\n') || '(no macros)');
        return;
      }
      const match = macros.find((m) => m.name.toLowerCase().includes(arg.toLowerCase()));
      if (!match) return appendLine('err', `No macro matching "${arg}". Run "macro" to list macros.`);
      runMacro(match.id);
      appendLine('out', `Executed macro "${match.name}".`);
      return;
    }

    appendLine('err', `Unknown command: ${cmd}. Type "help" for options.`);
  };

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
        {(
          [
            { id: 'dns', label: 'DNS Recon' },
            { id: 'vpn', label: 'VPN & Routing' },
            { id: 'audit', label: 'Link & Header Audit' },
            { id: 'terminal', label: 'CyberShell' },
            { id: 'lan', label: `LAN Inventory (${lanDevices.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubView(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subView === item.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* DNS-over-HTTPS Lookup */}
      {subView === 'dns' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runDnsLookup(dnsDomain, dnsType);
            }}
            className="deck-surface rounded-xl p-4 flex flex-col sm:flex-row gap-2.5"
          >
            <div className="flex-1 flex items-center gap-2 bg-[#06080B] border border-[#1E2736] rounded-lg px-3">
              <Search className="w-4 h-4 text-[#5C6B80]" />
              <input
                value={dnsDomain}
                onChange={(e) => setDnsDomain(e.target.value)}
                placeholder="example.com"
                className="flex-1 h-10 bg-transparent text-sm font-mono text-white outline-none"
                required
              />
            </div>
            <select
              value={dnsType}
              onChange={(e) => setDnsType(e.target.value)}
              className="h-10 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 text-xs font-mono text-white outline-none"
            >
              <option value="ALL">ALL</option>
              <option value="A">A</option>
              <option value="AAAA">AAAA</option>
              <option value="MX">MX</option>
              <option value="NS">NS</option>
              <option value="TXT">TXT</option>
              <option value="CNAME">CNAME</option>
            </select>
            <select
              value={dnsResolver}
              onChange={(e) => setDnsResolver(e.target.value as 'cloudflare' | 'dnssb' | 'google')}
              className="h-10 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 text-xs font-mono text-[#22D3EE] outline-none"
              aria-label="DoH resolver"
            >
              <option value="cloudflare">1.1.1.1</option>
              <option value="google">8.8.8.8</option>
              <option value="dnssb">DNS.SB</option>
            </select>
            <button
              type="submit"
              disabled={dnsLoading}
              className="h-10 px-5 bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] text-xs font-medium rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {dnsLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Run Lookup
            </button>
          </form>

          {dnsError && (
            <div className="p-4 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">
              {dnsError}
            </div>
          )}

          {dnsResult && (
            <div className="deck-surface rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono text-white font-semibold">{dnsResult.domain}</span>
                <span className="font-mono text-[#8B9BB0] tabular-nums">
                  {dnsResult.resolver} · {dnsResult.latencyMs}ms
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#1E2736] text-[#5C6B80]">
                      <th className="py-2.5 px-4 font-medium">Type</th>
                      <th className="py-2.5 px-4 font-medium">TTL</th>
                      <th className="py-2.5 px-4 font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2736]">
                    {dnsResult.records.flatMap((group) =>
                      group.answers.length
                        ? group.answers.map((a, idx) => (
                            <tr key={`${group.type}-${idx}`} className="hover:bg-[#11161F]">
                              <td className="py-2.5 px-4 text-[#22D3EE]">{group.type}</td>
                              <td className="py-2.5 px-4 text-[#8B9BB0] tabular-nums">{a.ttl}s</td>
                              <td className="py-2.5 px-4 text-[#E6EDF3] break-all">{a.data}</td>
                            </tr>
                          ))
                        : []
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VPN, WireGuard, Tor & Encrypted DNS Studio */}
      {subView === 'vpn' && <VpnRoutingPanel />}

      {/* Safe Link & HTTP Header Sandbox */}
      {subView === 'audit' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runHeaderAudit(auditUrl);
            }}
            className="deck-surface rounded-xl p-4 flex flex-col sm:flex-row gap-2.5"
          >
            <input
              value={auditUrl}
              onChange={(e) => setAuditUrl(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 h-10 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 text-sm font-mono text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <button
              type="submit"
              disabled={auditLoading}
              className="h-10 px-5 bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] text-xs font-medium rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {auditLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Inspect Link
            </button>
          </form>

          {auditError && (
            <div className="p-4 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">
              {auditError}
            </div>
          )}

          {auditResult && (
            <div className="space-y-4">
              <div className="deck-surface rounded-xl p-4 grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="text-[#5C6B80]">HTTP Status</div>
                  <div className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">{auditResult.status}</div>
                </div>
                <div>
                  <div className="text-[#5C6B80]">Headers Present</div>
                  <div className="font-mono text-lg font-semibold text-[#22D3EE] tabular-nums mt-0.5">
                    {auditResult.passedCount}/{auditResult.totalChecks}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C6B80]">Redirects</div>
                  <div className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">
                    {auditResult.redirects.length}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C6B80]">Latency</div>
                  <div className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">
                    {auditResult.latencyMs}ms
                  </div>
                </div>
              </div>

              {auditResult.warnings.length > 0 && (
                <div className="p-4 rounded-xl bg-[#1C160B] border border-[#F59E0B]/40 space-y-1">
                  <div className="text-xs font-semibold text-[#FDE68A] flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" /> Security Warnings
                  </div>
                  {auditResult.warnings.map((w, i) => (
                    <div key={i} className="text-xs text-[#FCD34D]">• {w}</div>
                  ))}
                </div>
              )}

              <div className="deck-surface rounded-xl divide-y divide-[#1E2736]">
                {auditResult.headerAudit.map((h) => (
                  <div key={h.name} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {h.present ? (
                          <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-[#F59E0B] shrink-0" />
                        )}
                        <span className="text-xs font-mono font-medium text-white">{h.name}</span>
                      </div>
                      <p className="text-[11px] text-[#5C6B80] mt-0.5 ml-6">{h.importance}</p>
                    </div>
                    <div className="text-xs font-mono text-[#8B9BB0] truncate max-w-md ml-6 sm:ml-0">
                      {h.present ? h.value : 'Missing'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CyberShell Interactive Terminal */}
      {subView === 'terminal' && (
        <div className="deck-surface rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 bg-[#090C11] border-b border-[#1E2736] flex items-center justify-between">
            <span className="text-xs font-mono text-[#8B9BB0] flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-[#22D3EE]" /> operator@cyberdeck
            </span>
            <button
              type="button"
              onClick={() => copyText(lines.map((l) => l.text).join('\n'), 'Terminal output copied')}
              className="text-xs text-[#8B9BB0] hover:text-white inline-flex items-center gap-1"
            >
              <Copy className="w-3 h-3" /> Copy
            </button>
          </div>

          <div className="h-[360px] overflow-y-auto bg-[#06080B] p-4 font-mono text-xs space-y-2">
            {lines.map((ln) => (
              <pre
                key={ln.id}
                className={`whitespace-pre-wrap break-words leading-relaxed ${
                  ln.kind === 'cmd'
                    ? 'text-[#22D3EE]'
                    : ln.kind === 'err'
                    ? 'text-[#F87171]'
                    : 'text-[#D0D9E4]'
                }`}
              >
                {ln.text}
              </pre>
            ))}
            <div ref={shellEndRef} />
          </div>

          {/* Mobile-friendly sci-fi touch strip */}
          <div className="px-2 py-1.5 bg-[#090C11] border-t border-[#1E2736] flex items-center gap-1 overflow-x-auto">
            {TOUCH_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (key === 'CLEAR') setLines([]);
                  else if (key === 'TAB') setShellInput((p) => (p ? `${p} ` : 'help'));
                  else setShellInput((p) => `${p}${key}`);
                }}
                className="px-2.5 py-1 text-[11px] font-mono bg-[#131922] border border-[#1E2736] text-[#C9D4E0] rounded hover:border-[#22D3EE] shrink-0"
              >
                {key}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              execCommand(shellInput);
              setShellInput('');
            }}
            className="flex items-center gap-2 px-3 py-2.5 bg-[#0A0E14] border-t border-[#1E2736]"
          >
            <span className="font-mono text-xs text-[#22D3EE] shrink-0">$</span>
            <input
              value={shellInput}
              onChange={(e) => setShellInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const next = Math.min(history.length - 1, histIdx + 1);
                  setHistIdx(next);
                  if (history[next]) setShellInput(history[next]);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = Math.max(-1, histIdx - 1);
                  setHistIdx(next);
                  setShellInput(next === -1 ? '' : history[next] ?? '');
                }
              }}
              placeholder="Type a command (try: help, dns example.com, hash hello)"
              className="flex-1 bg-transparent font-mono text-xs text-white outline-none"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-md"
            >
              Run
            </button>
          </form>
        </div>
      )}

      {/* Real LAN / Wi-Fi Diagnostics & Importer */}
      {subView === 'lan' && (
        <div className="space-y-4">
          {/* Live browser network readout (real browser APIs only) */}
          <div className="deck-surface rounded-xl p-4 grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <div className="text-[#5C6B80]">Browser Link</div>
              <div className="font-mono text-base font-semibold text-white mt-0.5">
                {typeof navigator !== 'undefined' && navigator.onLine ? 'Online' : 'Offline'}
              </div>
            </div>
            <div>
              <div className="text-[#5C6B80]">Effective Type</div>
              <div className="font-mono text-base font-semibold text-[#22D3EE] mt-0.5 uppercase">
                {netConn?.effectiveType || 'Unavailable'}
              </div>
            </div>
            <div>
              <div className="text-[#5C6B80]">Est. Downlink</div>
              <div className="font-mono text-base font-semibold text-white tabular-nums mt-0.5">
                {netConn?.downlink !== undefined ? `${netConn.downlink} Mbps` : 'Browser hidden'}
              </div>
            </div>
            <div>
              <div className="text-[#5C6B80]">Est. RTT</div>
              <div className="font-mono text-base font-semibold text-white tabular-nums mt-0.5">
                {netConn?.rtt !== undefined ? `${netConn.rtt} ms` : 'Browser hidden'}
              </div>
            </div>
          </div>

          {/* Real Scan Importers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="deck-surface rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-white">Import Real LAN Devices (ip neigh / arp -a)</h4>
                <button
                  type="button"
                  onClick={() => copyText('ip neigh show', 'Copied ip neigh command', false)}
                  className="text-[11px] text-[#22D3EE] hover:underline"
                >
                  Copy cmd
                </button>
              </div>
              <textarea
                value={scanPaste}
                onChange={(e) => setScanPaste(e.target.value)}
                placeholder={'Paste real output from `ip neigh show` or `arp -a`:\n192.168.1.1 dev wlan0 lladdr aa:bb:cc:dd:ee:01 REACHABLE'}
                rows={3}
                className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5 text-[11px] font-mono text-white outline-none focus:border-[#22D3EE]"
              />
              <button
                type="button"
                onClick={() => {
                  const parsed = parseLanOutput(scanPaste);
                  if (!parsed.length) {
                    notify('No valid IPv4 addresses detected in pasted output.', 'warn');
                    return;
                  }
                  addLanDevicesBatch(parsed);
                  setScanPaste('');
                }}
                className="h-8 px-3.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] rounded-lg"
              >
                Parse &amp; Import Devices
              </button>
            </div>

            <div className="deck-surface rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-white">Import Nearby Wi-Fi (nmcli)</h4>
                <button
                  type="button"
                  onClick={() => copyText('nmcli -f IN-USE,SSID,BSSID,CHAN,SIGNAL,SECURITY dev wifi list', 'Copied nmcli command', false)}
                  className="text-[11px] text-[#22D3EE] hover:underline"
                >
                  Copy cmd
                </button>
              </div>
              <textarea
                value={wifiPaste}
                onChange={(e) => setWifiPaste(e.target.value)}
                placeholder={'Paste output from `nmcli -f IN-USE,SSID,BSSID,CHAN,SIGNAL,SECURITY dev wifi list`'}
                rows={3}
                className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-2.5 text-[11px] font-mono text-white outline-none focus:border-[#22D3EE]"
              />
              <button
                type="button"
                onClick={() => {
                  const parsed = parseNmcliWifi(wifiPaste);
                  if (!parsed.length) {
                    notify('No nmcli Wi-Fi rows detected. Check the command columns.', 'warn');
                    return;
                  }
                  setWifiNetworks(parsed);
                  setWifiPaste('');
                  notify(`Parsed ${parsed.length} nearby Wi-Fi networks.`, 'success');
                }}
                className="h-8 px-3.5 text-xs font-medium bg-[#132230] border border-[#22D3EE]/40 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg"
              >
                Parse Wi-Fi Table
              </button>
            </div>
          </div>

          {wifiNetworks.length > 0 && (
            <div className="deck-surface rounded-xl overflow-x-auto">
              <div className="px-4 py-2.5 border-b border-[#1E2736] flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Nearby Wi-Fi Networks ({wifiNetworks.length})</span>
                <button type="button" onClick={() => setWifiNetworks([])} className="text-[#8B9BB0] hover:text-white">
                  Clear
                </button>
              </div>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E2736] text-[#5C6B80]">
                    <th className="py-2.5 px-4 font-medium">SSID</th>
                    <th className="py-2.5 px-4 font-medium">BSSID</th>
                    <th className="py-2.5 px-4 font-medium">Ch</th>
                    <th className="py-2.5 px-4 font-medium">Signal</th>
                    <th className="py-2.5 px-4 font-medium">Security</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2736]">
                  {wifiNetworks.map((w) => (
                    <tr key={w.bssid} className="hover:bg-[#11161F]">
                      <td className="py-2.5 px-4 text-white font-medium">
                        {w.inUse ? '● ' : ''}{w.ssid}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#8B9BB0]">{w.bssid}</td>
                      <td className="py-2.5 px-4 font-mono text-[#C9D4E0] tabular-nums">{w.channel}</td>
                      <td className="py-2.5 px-4 font-mono text-[#22D3EE] tabular-nums">{w.signal}%</td>
                      <td className="py-2.5 px-4 text-[#C9D4E0]">{w.security}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Manual add device form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!devName.trim() || !devIp.trim()) return;
              addLanDevice({
                name: devName.trim(),
                ip: devIp.trim(),
                mac: devMac.trim() || 'Unknown',
                vendor: devVendor.trim() || 'Manual',
                role: devRole,
                notes: '',
              });
              setDevName('');
              setDevIp('');
              setDevMac('');
              setDevVendor('');
            }}
            className="deck-surface rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
          >
            <input value={devName} onChange={(e) => setDevName(e.target.value)} placeholder="Device name" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none" required />
            <input value={devIp} onChange={(e) => setDevIp(e.target.value)} placeholder="192.168.1.x" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none" required />
            <input value={devMac} onChange={(e) => setDevMac(e.target.value)} placeholder="MAC address" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none" />
            <input value={devVendor} onChange={(e) => setDevVendor(e.target.value)} placeholder="Vendor" className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none" />
            <select value={devRole} onChange={(e) => setDevRole(e.target.value as LanDevice['role'])} className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none">
              <option>Router</option>
              <option>Linux PC</option>
              <option>Phone</option>
              <option>SBC / Pi</option>
              <option>IoT</option>
            </select>
            <button type="submit" className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium text-xs rounded-lg px-3 py-2 inline-flex items-center justify-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>

          <div className="deck-surface rounded-xl overflow-x-auto">
            {lanDevices.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8B9BB0] space-y-1">
                <p className="text-white font-medium">No devices logged yet (zero fake sample entries).</p>
                <p>Run <span className="font-mono text-[#22D3EE]">ip neigh show</span> on Linux or Termux and paste the output above to track your real connected devices.</p>
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b border-[#1E2736] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white">Real Logged Devices ({lanDevices.length})</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([JSON.stringify(lanDevices, null, 2)], { type: 'application/json' });
                        const href = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = href;
                        a.download = `cyberdeck-lan-${new Date().toISOString().slice(0, 10)}.json`;
                        a.click();
                        URL.revokeObjectURL(href);
                        notify('Exported LAN device inventory JSON.', 'success');
                      }}
                      className="text-[#22D3EE] hover:underline"
                    >
                      Export JSON
                    </button>
                    <button type="button" onClick={clearLanDevices} className="text-[#8B9BB0] hover:text-[#EF4444]">
                      Clear All
                    </button>
                  </div>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2736] text-[#5C6B80]">
                      <th className="py-3 px-4 font-medium">Device</th>
                      <th className="py-3 px-4 font-medium">IP Address</th>
                      <th className="py-3 px-4 font-medium">MAC</th>
                      <th className="py-3 px-4 font-medium">Role</th>
                      <th className="py-3 px-4 font-medium">Router Filter</th>
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2736]">
                    {lanDevices.map((d) => (
                      <tr key={d.id} className="hover:bg-[#11161F]">
                        <td className="py-3 px-4 font-medium text-white">
                          {d.name}
                          {d.lastSeen && <span className="block text-[10px] font-mono text-[#5C6B80]">Seen {d.lastSeen}</span>}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#22D3EE] tabular-nums">{d.ip}</td>
                        <td className="py-3 px-4 font-mono text-[#8B9BB0] tabular-nums">{d.mac}</td>
                        <td className="py-3 px-4 text-[#C9D4E0]">{d.role}</td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => toggleLanBlock(d.id)}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                              d.blocked
                                ? 'bg-[#EF4444]/15 border-[#EF4444]/50 text-[#FCA5A5]'
                                : 'bg-[#10B981]/10 border-[#10B981]/30 text-[#6EE7B7]'
                            }`}
                          >
                            {d.blocked ? 'Flagged for Router Block' : 'Allowed'}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => removeLanDevice(d.id)}
                            className="p-1 text-[#5C6B80] hover:text-[#EF4444]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>

          <div className="deck-surface rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-white">Authorized Linux &amp; Router Commands</h4>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    `ip neigh show\nnmcli -f IN-USE,SSID,BSSID,CHAN,SIGNAL,SECURITY dev wifi list\n${
                      lanDevices.filter((d) => d.blocked).map((d) => `# BLOCK ${d.name}: ${d.mac}`).join('\n') || ''
                    }`.trim(),
                    'Wi-Fi diagnostic commands copied'
                  )
                }
                className="text-xs text-[#22D3EE] hover:underline inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy Commands
              </button>
            </div>
            <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-[11px] font-mono text-[#10B981] overflow-x-auto whitespace-pre-wrap">
{`# Real local devices on your LAN (Linux / Termux)
ip neigh show

# Real nearby Wi-Fi networks & signal strength (Linux NetworkManager)
nmcli -f IN-USE,SSID,BSSID,CHAN,SIGNAL,SECURITY dev wifi list${
  lanDevices.some((d) => d.blocked)
    ? `\n\n# Router MAC Filter List (paste in your router admin page):\n${lanDevices
        .filter((d) => d.blocked)
        .map((d) => `DENY  ${d.mac}  # ${d.name}`)
        .join('\n')}`
    : ''
}`}
            </pre>
            <p className="text-[11px] text-[#5C6B80]">
              Why manual import? Browsers intentionally block websites from accessing Wi-Fi radios, ARP tables, or disconnecting clients on your network. Running these commands directly on your device gives 100% genuine data with zero simulated results.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
