import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Download, Loader2, RefreshCw, Shield, XCircle } from 'lucide-react';
import { useDeck } from '../context/DeckContext';

interface ResolverProbe {
  id: string;
  name: string;
  ok: boolean;
  status: number;
  latencyMs: number;
}

interface ExitCheckResult {
  checkedAt: number;
  exitIp: string;
  exitLatencyMs: number;
  scope: string;
  resolvers: ResolverProbe[];
}

export function VpnRoutingPanel() {
  const { copyText, notify } = useDeck();

  const [checking, setChecking] = useState(false);
  const [checkErr, setCheckErr] = useState('');
  const [exitData, setExitData] = useState<ExitCheckResult | null>(null);

  // WireGuard Config Generator state
  const [wgAddr, setWgAddr] = useState('10.66.66.2/32');
  const [wgDns, setWgDns] = useState('9.9.9.9, 1.1.1.1');
  const [wgMtu, setWgMtu] = useState('1380');
  const [wgEndpoint, setWgEndpoint] = useState('vpn.your-server.com:51820');
  const [wgAllowed, setWgAllowed] = useState('0.0.0.0/0, ::/0');
  const [wgKeepAlive, setWgKeepAlive] = useState('25');

  const runExitCheck = async () => {
    setChecking(true);
    setCheckErr('');
    try {
      const resp = await fetch('/api/netrunner/exit-check');
      const data = (await resp.json()) as ExitCheckResult & { error?: string };
      if (!resp.ok || data.error) throw new Error(data.error ?? 'Exit check failed.');
      setExitData(data);
    } catch (err: unknown) {
      setCheckErr(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void runExitCheck();
  }, []);

  const wgConfig = `[Interface]
PrivateKey = <PASTE_YOUR_PRIVATE_KEY>
Address = ${wgAddr.trim() || '10.66.66.2/32'}
DNS = ${wgDns.trim() || '9.9.9.9'}
MTU = ${wgMtu.trim() || '1380'}

[Peer]
PublicKey = <PASTE_SERVER_PUBLIC_KEY>
Endpoint = ${wgEndpoint.trim() || 'vpn.your-server.com:51820'}
AllowedIPs = ${wgAllowed.trim() || '0.0.0.0/0, ::/0'}
PersistentKeepalive = ${wgKeepAlive.trim() || '25'}`;

  const torConfig = `# /etc/tor/torrc (Linux / Termux)
SocksPort 127.0.0.1:9050
DNSPort 127.0.0.1:5353
AutomapHostsOnResolve 1
ClientOnly 1
StrictNodes 0

# /etc/proxychains4.conf
strict_chain
proxy_dns
remote_dns_subnet 224
tcp_read_time_out 15000
tcp_connect_time_out 8000
[ProxyList]
socks5 127.0.0.1 9050`;

  const downloadFile = (name: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
    URL.revokeObjectURL(href);
    notify(`Downloaded ${name}`, 'success');
  };

  return (
    <div className="space-y-4">
      {/* Real Live Exit IP & DoH Speed Race */}
      <section className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-[#22D3EE]" /> Live Exit &amp; Encrypted DNS Race
            </h3>
            <p className="text-xs text-[#8B9BB0]">
              Shows the real outbound IP of the server running Cyberdeck and races Cloudflare, Google, and DNS.SB DoH resolvers.
            </p>
          </div>
          <button
            type="button"
            disabled={checking}
            onClick={() => void runExitCheck()}
            className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium bg-[#132230] border border-[#22D3EE]/40 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg disabled:opacity-50"
          >
            {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Re-check
          </button>
        </div>

        {checkErr && (
          <div className="p-3 rounded-lg bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">{checkErr}</div>
        )}

        {exitData && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
            <div className="bg-[#06080B] border border-[#1E2736] rounded-lg p-3">
              <div className="text-[11px] text-[#5C6B80]">Host Exit IP</div>
              <div className="font-mono text-sm font-semibold text-white mt-0.5 tabular-nums">{exitData.exitIp}</div>
              <div className="text-[10px] font-mono text-[#5C6B80] mt-0.5">{exitData.exitLatencyMs}ms</div>
            </div>
            {exitData.resolvers.map((r, i) => (
              <div key={r.id} className="bg-[#06080B] border border-[#1E2736] rounded-lg p-3">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] text-[#8B9BB0] truncate">{r.name.split(' ')[0]} DoH</span>
                  {r.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                  )}
                </div>
                <div className="font-mono text-sm font-semibold text-white mt-0.5 tabular-nums">
                  {r.ok ? `${r.latencyMs}ms` : 'Down'}
                  {i === 0 && r.ok && <span className="ml-1.5 text-[10px] text-[#10B981]">FASTEST</span>}
                </div>
                <div className="text-[10px] font-mono text-[#5C6B80] mt-0.5">HTTP {r.status || 'ERR'}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* WireGuard Config Builder */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="deck-surface rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-white">WireGuard Config Builder (wg0.conf)</h4>
              <p className="text-[11px] text-[#8B9BB0]">Ready for Linux, Termux, Android WireGuard app, or routers</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => copyText(wgConfig, 'WireGuard config copied')}
                className="h-7 px-2 text-[11px] text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
              <button
                type="button"
                onClick={() => downloadFile('wg0.conf', wgConfig)}
                className="h-7 px-2 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> .conf
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <input value={wgAddr} onChange={(e) => setWgAddr(e.target.value)} placeholder="Interface Address" className="bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 font-mono text-white outline-none" />
            <input value={wgDns} onChange={(e) => setWgDns(e.target.value)} placeholder="DNS (e.g. 9.9.9.9)" className="bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 font-mono text-white outline-none" />
            <input value={wgEndpoint} onChange={(e) => setWgEndpoint(e.target.value)} placeholder="Endpoint host:port" className="bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 font-mono text-white outline-none col-span-2" />
            <input value={wgAllowed} onChange={(e) => setWgAllowed(e.target.value)} placeholder="AllowedIPs" className="bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 font-mono text-white outline-none" />
            <div className="flex gap-1.5">
              <input value={wgMtu} onChange={(e) => setWgMtu(e.target.value)} placeholder="MTU" className="w-1/2 bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 font-mono text-white outline-none" />
              <input value={wgKeepAlive} onChange={(e) => setWgKeepAlive(e.target.value)} placeholder="KeepAlive" className="w-1/2 bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 font-mono text-white outline-none" />
            </div>
          </div>
          <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-[11px] font-mono text-[#10B981] overflow-x-auto">
            {wgConfig}
          </pre>
        </div>

        {/* Tor + Proxychains & Android Private DNS */}
        <div className="space-y-4">
          <div className="deck-surface rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-white">Tor + Proxychains (Linux / Termux)</h4>
              <button
                type="button"
                onClick={() => copyText(torConfig, 'Tor + proxychains config copied')}
                className="h-7 px-2 text-[11px] text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
            </div>
            <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-[11px] font-mono text-[#C9D4E0] overflow-x-auto">
              {torConfig}
            </pre>
          </div>

          <div className="deck-surface rounded-xl p-4 space-y-2">
            <h4 className="text-xs font-semibold text-white">Android Private DNS (DoT Hostnames)</h4>
            <div className="divide-y divide-[#1E2736] text-xs">
              {[
                { label: 'Quad9 (malware block)', host: 'dns.quad9.net' },
                { label: 'Cloudflare (fastest)', host: '1dot1dot1dot1.cloudflare-dns.com' },
                { label: 'AdGuard (ad/tracker filter)', host: 'dns.adguard-dns.com' },
              ].map((d) => (
                <div key={d.host} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-white text-xs">{d.label}</div>
                    <div className="font-mono text-[11px] text-[#22D3EE] truncate">{d.host}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(d.host, `Copied ${d.host}`)}
                    className="px-2 py-1 text-[11px] text-[#9BA8BA] hover:text-white bg-[#131922] border border-[#1E2736] rounded shrink-0"
                  >
                    Copy
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <p className="text-[11px] text-[#5C6B80] px-1">
        Note: Browsers cannot create kernel-level VPN or Tor tunnels inside a web tab, and no VPN configuration can guarantee bypassing third-party website bot checks, CAPTCHAs, or account restrictions. Import the generated configs into your native WireGuard, Tor, or Android Private DNS settings on Linux/Android for real encrypted routing.
      </p>
    </div>
  );
}
