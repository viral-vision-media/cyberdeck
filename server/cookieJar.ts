// Per-container cookie jar for GhostShell Live mode.
// Cookies are kept in memory only (never written to disk) and partitioned by
// container id so multi-account profiles never share sessions.

export interface JarCookie {
  name: string;
  value: string;
  domain: string; // lowercase, no leading dot (hostOnly=false means domain-cookie)
  hostOnly: boolean;
  path: string;
  expiresAt: number | null; // epoch ms; null = session cookie
  secure: boolean;
  httpOnly: boolean;
  sameSite: 'strict' | 'lax' | 'none' | 'unspecified';
  createdAt: number;
}

const MAX_CONTAINERS = 48;
const MAX_COOKIES_PER_CONTAINER = 400;
const SESSION_IDLE_MS = 24 * 60 * 60_000;

function domainMatches(host: string, cookieDomain: string): boolean {
  return host === cookieDomain || host.endsWith('.' + cookieDomain);
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  if (cookiePath.endsWith('/')) return true;
  return requestPath.charAt(cookiePath.length) === '/';
}

function defaultPath(pathname: string): string {
  if (!pathname || pathname[0] !== '/') return '/';
  const idx = pathname.lastIndexOf('/');
  if (idx === 0) return '/';
  return pathname.slice(0, idx);
}

export function parseSetCookie(header: string, requestUrl: URL): JarCookie | null {
  const segments = header.split(';');
  const first = segments.shift();
  if (!first) return null;
  const eq = first.indexOf('=');
  if (eq <= 0) return null;
  const name = first.slice(0, eq).trim();
  if (!name) return null;
  const host = requestUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const cookie: JarCookie = {
    name,
    value: first.slice(eq + 1).trim(),
    domain: host,
    hostOnly: true,
    path: defaultPath(requestUrl.pathname),
    expiresAt: null,
    secure: false,
    httpOnly: false,
    sameSite: 'unspecified',
    createdAt: Date.now(),
  };
  let maxAge: number | null = null;
  let expires: number | null = null;
  for (const raw of segments) {
    const seg = raw.trim();
    const i = seg.indexOf('=');
    const key = (i === -1 ? seg : seg.slice(0, i)).trim().toLowerCase();
    const val = i === -1 ? '' : seg.slice(i + 1).trim();
    switch (key) {
      case 'domain': {
        let d = val.toLowerCase().replace(/^\./, '');
        if (!d) break;
        // Reject attempts to set cookies for unrelated or single-label domains.
        if (!domainMatches(host, d) || d.split('.').length < 2) break;
        cookie.domain = d;
        cookie.hostOnly = false;
        break;
      }
      case 'path':
        cookie.path = val.startsWith('/') ? val : '/';
        break;
      case 'secure':
        cookie.secure = true;
        break;
      case 'httponly':
        cookie.httpOnly = true;
        break;
      case 'samesite': {
        const v = val.toLowerCase();
        cookie.sameSite = v === 'strict' || v === 'lax' || v === 'none' ? v : 'unspecified';
        break;
      }
      case 'max-age': {
        const n = Number(val);
        if (Number.isFinite(n)) maxAge = n;
        break;
      }
      case 'expires': {
        const t = Date.parse(val);
        if (Number.isFinite(t)) expires = t;
        break;
      }
      default:
        break;
    }
  }
  if (maxAge !== null) cookie.expiresAt = maxAge > 0 ? Date.now() + maxAge * 1000 : 0; // Max-Age=0 => delete now
  else if (expires !== null) cookie.expiresAt = expires > 0 ? expires : 0; // 0 => delete
  return cookie;
}

/** Parse a `document.cookie = "..."` assignment into a cookie for `requestUrl`. */
export function parseDocumentCookie(raw: string, requestUrl: URL): JarCookie | null {
  const first = raw.split(';')[0];
  if (!first) return null;
  const eq = first.indexOf('=');
  if (eq <= 0) return null;
  const name = first.slice(0, eq).trim();
  if (!name) return null;
  return parseSetCookie(raw, requestUrl);
}

export class CookieJar {
  private jars = new Map<string, JarCookie[]>();
  private lastTouched = new Map<string, number>();

  private list(container: string): JarCookie[] {
    let list = this.jars.get(container);
    if (!list) {
      // Evict the stalest container when the cap is reached.
      if (this.jars.size >= MAX_CONTAINERS) {
        const oldest = [...this.lastTouched.entries()].sort((a, b) => a[1] - b[1])[0];
        if (oldest) {
          this.jars.delete(oldest[0]);
          this.lastTouched.delete(oldest[0]);
        }
      }
      list = [];
      this.jars.set(container, list);
    }
    this.lastTouched.set(container, Date.now());
    return list;
  }

  private prune(list: JarCookie[]): JarCookie[] {
    const now = Date.now();
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.expiresAt !== null && c.expiresAt <= now) list.splice(i, 1);
    }
    if (list.length > MAX_COOKIES_PER_CONTAINER) list.splice(0, list.length - MAX_COOKIES_PER_CONTAINER);
    return list;
  }

  /** Build the Cookie request header for `url` (all matching cookies, including HttpOnly). */
  headerFor(container: string, url: URL): string {
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const list = this.prune(this.list(container));
    return list
      .filter((c) => (c.hostOnly ? host === c.domain : domainMatches(host, c.domain)) && pathMatches(url.pathname, c.path) && (!c.secure || url.protocol === 'https:'))
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
  }

  /** `document.cookie` style view (excludes HttpOnly). */
  jsView(container: string, url: URL): string {
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const list = this.prune(this.list(container));
    return list
      .filter((c) => !c.httpOnly && (c.hostOnly ? host === c.domain : domainMatches(host, c.domain)) && pathMatches(url.pathname, c.path) && (!c.secure || url.protocol === 'https:'))
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
  }

  absorb(container: string, url: URL, setCookieHeaders: string[]): void {
    if (!setCookieHeaders.length) return;
    const list = this.list(container);
    for (const header of setCookieHeaders) {
      const parsed = parseSetCookie(header, url);
      if (!parsed) continue;
      const idx = list.findIndex(
        (c) => c.name === parsed.name && c.domain === parsed.domain && c.path === parsed.path && c.hostOnly === parsed.hostOnly
      );
      if (parsed.expiresAt === 0) {
        if (idx >= 0) list.splice(idx, 1);
        continue;
      }
      if (idx >= 0) list[idx] = { ...parsed, createdAt: list[idx].createdAt };
      else list.push(parsed);
    }
    this.prune(list);
  }

  clear(container?: string): number {
    if (container) {
      const n = this.jars.get(container)?.length ?? 0;
      this.jars.delete(container);
      this.lastTouched.delete(container);
      return n;
    }
    let total = 0;
    for (const l of this.jars.values()) total += l.length;
    this.jars.clear();
    this.lastTouched.clear();
    return total;
  }

  count(container?: string): number {
    if (container) return this.jars.get(container)?.length ?? 0;
    let total = 0;
    for (const l of this.jars.values()) total += l.length;
    return total;
  }

  containerCount(): number {
    return this.jars.size;
  }

  /** Drop jars that have not been used for a day (called from a periodic timer). */
  sweepIdle(): void {
    const cutoff = Date.now() - SESSION_IDLE_MS;
    for (const [key, touched] of this.lastTouched) {
      if (touched < cutoff) {
        this.jars.delete(key);
        this.lastTouched.delete(key);
      }
    }
  }
}

export function sanitizeContainerId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  const cleaned = s.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'default';
}
