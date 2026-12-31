// Token-aware API helpers.
//
// When the server is started with CYBERDECK_TOKEN (recommended whenever it is
// reachable beyond localhost), every /api request must carry the token. The
// token is taken from the page URL (?token= or #token=), kept in sessionStorage
// for the tab's lifetime, and attached automatically to every same-origin
// /api fetch and to iframe URLs built with withToken().

const TOKEN_KEY = 'cyberdeck.token';

function readTokenFromLocation(): string | null {
  try {
    const fromQuery = new URLSearchParams(window.location.search).get('token');
    const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token');
    const token = fromQuery || fromHash;
    if (!token) return null;
    // Remove the token from the visible URL so it is not shared accidentally.
    const url = new URL(window.location.href);
    url.searchParams.delete('token');
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    hashParams.delete('token');
    url.hash = hashParams.toString() ? `#${hashParams.toString()}` : '';
    window.history.replaceState(null, '', url.href);
    return token;
  } catch {
    return null;
  }
}

export function getAuthToken(): string {
  try {
    const existing = window.sessionStorage.getItem(TOKEN_KEY);
    if (existing) return existing;
    const fromUrl = readTokenFromLocation();
    if (fromUrl) {
      window.sessionStorage.setItem(TOKEN_KEY, fromUrl);
      return fromUrl;
    }
  } catch {
    /* storage unavailable */
  }
  return '';
}

export function withToken(url: string): string {
  const token = getAuthToken();
  if (!token) return url;
  try {
    const u = new URL(url, window.location.origin);
    u.searchParams.set('token', token);
    return u.pathname + u.search + u.hash;
  } catch {
    return url;
  }
}

export function authHeaders(headers?: HeadersInit): Headers {
  const h = new Headers(headers);
  const token = getAuthToken();
  if (token && !h.has('Authorization')) h.set('Authorization', `Bearer ${token}`);
  return h;
}

export async function apiFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const headers = authHeaders(init.headers);
  return fetch(input, { ...init, headers });
}

/** Patch window.fetch so plain fetch('/api/...') calls across the app carry the token. */
export function installApiFetchInterceptor(): void {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const isApi = url.startsWith('/api/') || url.startsWith(`${window.location.origin}/api/`);
      if (isApi) {
        const headers = authHeaders(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        return nativeFetch(input, { ...(init ?? {}), headers });
      }
    } catch {
      /* fall through to native fetch */
    }
    return nativeFetch(input, init);
  }) as typeof window.fetch;
}

/** Parse a JSON error body into a readable message. */
export async function readError(resp: Response, fallback = 'Request failed.'): Promise<string> {
  try {
    const data = (await resp.json()) as { error?: string };
    return data.error || fallback;
  } catch {
    return fallback;
  }
}
