// Upstream networking for Cyberdeck's proxy and research tools.
//
// 1. HTTP/2 by default. Several large sites (e.g. Wikimedia) rate-limit HTTP/1.1
//    clients from shared cloud IPs with "Too Many Reqs" while serving HTTP/2 fine.
// 2. Optional Tor / WARP routing through a SOCKS5 or HTTP proxy configured with
//    TOR_PROXY / WARP_PROXY. This makes the per-profile "Tor SOCKS5" and
//    "WARP WireGuard" routing options real when the operator runs a proxy.
// 3. Optional DNS-over-HTTPS resolution (DOH_PROVIDER) so the server's own
//    lookups can skip the system resolver.
import dns from 'dns';
import net from 'net';
import tls from 'tls';
import { Agent, ProxyAgent, buildConnector, setGlobalDispatcher, type Dispatcher } from 'undici';
import { SocksClient } from 'socks';

export type RoutingMode = 'Direct' | 'WARP WireGuard' | 'Tor SOCKS5';

const DNS_TTL_MS = 5 * 60_000;
const MAX_DNS_CACHE = 2000;

let directAgent: Agent | null = null;
let torDispatcher: Dispatcher | null = null;
let warpDispatcher: Dispatcher | null = null;
let proxySpecs = { tor: '', warp: '' };

function parseProxySpec(spec: string): { type: 'socks' | 'http'; host: string; port: number; userId?: string; password?: string } | null {
  try {
    const u = new URL(spec);
    const isSocks = u.protocol === 'socks5:' || u.protocol === 'socks:' || u.protocol === 'socks5h:';
    const isHttp = u.protocol === 'http:' || u.protocol === 'https:';
    if (!isSocks && !isHttp) return null;
    if (!u.hostname) return null;
    return {
      type: isSocks ? 'socks' : 'http',
      host: u.hostname,
      port: Number(u.port) || (isSocks ? 1080 : u.protocol === 'https:' ? 443 : 80),
      userId: decodeURIComponent(u.username) || undefined,
      password: decodeURIComponent(u.password) || undefined,
    };
  } catch {
    return null;
  }
}

function socksConnector(proxy: NonNullable<ReturnType<typeof parseProxySpec>>) {
  return (opts: buildConnector.Options, callback: buildConnector.Callback) => {
    const port = Number(opts.port) || (opts.protocol === 'https:' ? 443 : 80);
    SocksClient.createConnection({
      proxy: {
        host: proxy.host,
        port: proxy.port,
        type: 5,
        userId: proxy.userId,
        password: proxy.password,
      },
      command: 'connect',
      destination: { host: opts.hostname, port },
      timeout: 20_000,
    })
      .then(({ socket }) => {
        if (opts.protocol !== 'https:') {
          callback(null, socket);
          return;
        }
        const tlsSocket = tls.connect({
          socket,
          servername: opts.servername ?? opts.hostname,
          ALPNProtocols: ['http/1.1'],
          rejectUnauthorized: true,
        });
        tlsSocket.once('secureConnect', () => callback(null, tlsSocket));
        tlsSocket.once('error', (err) => callback(err, null));
      })
      .catch((err: Error) => callback(err, null));
  };
}

function buildProxyDispatcher(spec: string): Dispatcher | null {
  const parsed = parseProxySpec(spec);
  if (!parsed) return null;
  try {
    if (parsed.type === 'socks') {
      return new Agent({
        connect: socksConnector(parsed),
        connectTimeout: 20_000,
        headersTimeout: 60_000,
        bodyTimeout: 120_000,
      });
    }
    return new ProxyAgent({
      uri: spec,
      connectTimeout: 20_000,
      headersTimeout: 60_000,
      bodyTimeout: 120_000,
    });
  } catch (err) {
    console.error(`[upstream] failed to build proxy dispatcher for ${spec}:`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Call once at server start, before any upstream request. */
export function initUpstream(env: NodeJS.ProcessEnv = process.env): void {
  directAgent = new Agent({
    allowH2: true,
    connect: { timeout: 10_000, lookup: buildDohLookup(env.DOH_PROVIDER) },
    headersTimeout: 45_000,
    bodyTimeout: 120_000,
  });
  setGlobalDispatcher(directAgent);
  proxySpecs = { tor: (env.TOR_PROXY || '').trim(), warp: (env.WARP_PROXY || '').trim() };
  torDispatcher = proxySpecs.tor ? buildProxyDispatcher(proxySpecs.tor) : null;
  warpDispatcher = proxySpecs.warp ? buildProxyDispatcher(proxySpecs.warp) : null;
}

export function routingStatus(): { tor: boolean; warp: boolean; doh: boolean; http2: boolean } {
  return {
    tor: Boolean(torDispatcher),
    warp: Boolean(warpDispatcher),
    doh: Boolean(dohEndpoint),
    http2: true,
  };
}

export function dispatcherFor(routing?: string): Dispatcher {
  if (!directAgent) initUpstream();
  if (routing === 'Tor SOCKS5' && torDispatcher) return torDispatcher;
  if (routing === 'WARP WireGuard' && warpDispatcher) return warpDispatcher;
  return directAgent as Agent;
}

export function isProxyRouted(routing?: string): boolean {
  return (routing === 'Tor SOCKS5' && torDispatcher !== null) || (routing === 'WARP WireGuard' && warpDispatcher !== null);
}

export async function upstreamFetch(url: string | URL, init: RequestInit & { routing?: string } = {}): Promise<Response> {
  const { routing, ...rest } = init;
  return fetch(url, { ...rest, dispatcher: dispatcherFor(routing) } as RequestInit);
}

// ---------------------------------------------------------------------------
// DNS-over-HTTPS lookup (undici `connect.lookup` compatible, with system fallback)
// ---------------------------------------------------------------------------
let dohEndpoint: string | null = null;
const dohCache = new Map<string, { expiresAt: number; entries: dns.LookupAddress[] }>();
const dohInflight = new Map<string, Promise<dns.LookupAddress[]>>();

export function buildDohLookup(endpoint?: string) {
  dohEndpoint = endpoint ? endpoint.trim() : null;
  if (!dohEndpoint) return undefined;
  // Signature matches undici's LookupFunction: always called with { all: true } and an array callback.
  return (hostname: string, options: dns.LookupOptions, callback: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void) => {
    const family = Number(options.family) || 0;
    resolveViaDoh(hostname)
      .then((entries) => {
        const list = family === 4 || family === 6 ? entries.filter((e) => e.family === family) : entries;
        if (list.length === 0) {
          const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
          err.code = 'ENOTFOUND';
          callback(err, []);
          return;
        }
        callback(null, list);
      })
      .catch(() => {
        // Never let a DoH outage break browsing: fall back to the system resolver.
        dns.lookup(hostname, { ...options, all: true }, (err, addresses) => callback(err, err ? [] : addresses));
      });
  };
}

async function resolveViaDoh(hostname: string): Promise<dns.LookupAddress[]> {
  if (net.isIP(hostname)) {
    return [{ address: hostname, family: net.isIP(hostname) as 4 | 6 }];
  }
  const key = hostname.toLowerCase();
  const cached = dohCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.entries;
  const inflight = dohInflight.get(key);
  if (inflight) return inflight;
  const task = (async () => {
    const query = async (type: 'A' | 'AAAA') => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const url = `${dohEndpoint}?name=${encodeURIComponent(key)}&type=${type}`;
        const resp = await fetch(url, { headers: { Accept: 'application/dns-json' }, signal: controller.signal });
        if (!resp.ok) return [];
        const data = (await resp.json()) as { Answer?: Array<{ type: number; data: string }> };
        const wanted = type === 'A' ? 1 : 28;
        return (data.Answer ?? []).filter((a) => a.type === wanted && net.isIP(a.data)).map((a) => ({
          address: a.data,
          family: net.isIP(a.data) as 4 | 6,
        }));
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    };
    const [v4, v6] = await Promise.all([query('A'), query('AAAA')]);
    // Prefer IPv4 first (undici happy-eyeballs will race anyway); keep lists small.
    const entries = [...v4.slice(0, 3), ...v6.slice(0, 3)];
    if (entries.length === 0) throw new Error(`ENOTFOUND ${key}`);
    if (dohCache.size > MAX_DNS_CACHE) {
      const oldest = dohCache.keys().next().value;
      if (oldest) dohCache.delete(oldest);
    }
    dohCache.set(key, { expiresAt: Date.now() + DNS_TTL_MS, entries });
    return entries;
  })();
  dohInflight.set(key, task);
  try {
    return await task;
  } finally {
    dohInflight.delete(key);
  }
}

export async function closeUpstream(): Promise<void> {
  const closers = [directAgent, torDispatcher, warpDispatcher].filter(Boolean) as Dispatcher[];
  await Promise.allSettled(closers.map((d) => d.close()));
}

export const DOH_ENDPOINTS: Record<string, string> = {
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  google: 'https://dns.google/resolve',
  quad9: 'https://dns.quad9.net:5053/dns-query',
  adguard: 'https://dns.adguard-dns.com/resolve',
};

/** Validate a DOH_PROVIDER value: either a key above or a full https URL. */
export function normalizeDohProvider(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (DOH_ENDPOINTS[trimmed.toLowerCase()]) return DOH_ENDPOINTS[trimmed.toLowerCase()];
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:') return u.href;
  } catch {
    /* fallthrough */
  }
  console.error(`[upstream] ignoring invalid DOH_PROVIDER "${trimmed}" (use ${Object.keys(DOH_ENDPOINTS).join(' | ')} or an https URL)`);
  return null;
}
