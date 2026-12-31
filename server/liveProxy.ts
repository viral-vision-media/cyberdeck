// GhostShell Live proxy: a JavaScript-capable server-side proxy.
//
//   /api/browser/live/page     HTML documents (scripts preserved, URLs rewritten, shim injected)
//   /api/browser/live/asset    JS/CSS/images/fonts/media (CSS+JS lightly rewritten, Range supported)
//   /api/browser/live/fetch    POST tunnel used by the shim for fetch / XHR / beacons
//   /api/browser/live/ws       WebSocket relay (attached to the HTTP server's upgrade event)
//   /api/browser/live/cookies  document.cookie emulation backed by per-container jars
//   /api/browser/live/rules    container-scoped userscript / CSS rules injected into pages
//   /api/browser/live/status   routing + jar status for honest UI labels
//
// Security model: everything a proxied page does happens inside an opaque-origin
// sandbox (iframe `sandbox` attribute plus the CSP `sandbox` directive sent here).
// Cookies are partitioned per container and never forwarded to the browser, so a
// proxied site can never read the Cyberdeck app origin (vault, workspace, AI endpoints).
import type { Express, NextFunction, Request, RequestHandler, Response as ExpressResponse } from 'express';
import express from 'express';
import * as cheerio from 'cheerio';
import http, { type Server as HttpServer } from 'http';
import net from 'net';
import { Readable } from 'stream';
import tls from 'tls';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { SocksClient } from 'socks';
import { CookieJar, parseDocumentCookie, sanitizeContainerId } from './cookieJar.js';
import { isProxyRouted, routingStatus, upstreamFetch, type RoutingMode } from './upstream.js';
import { LIVE_SHIM_SOURCE } from './liveShim.js';

type Res = ExpressResponse;
type FetchResponse = globalThis.Response;
const isJsType = (ct: string): boolean => JS_TYPES.test(ct);

export interface LiveProxyDeps {
  assertPublicUrl: (rawUrl: string, opts?: { skipResolve?: boolean }) => Promise<URL>;
  uaMap: Record<string, string>;
  isBlockedAdUrl: (url: string) => boolean;
  /** Optional access-token check; return false to reject. */
  authorize?: (req: Request) => boolean;
}

export interface InjectedRule {
  id: string;
  name: string;
  matchPattern: string;
  kind: 'css' | 'userscript';
  code: string;
}

interface Ctx {
  ua: string;
  adShield: boolean;
  container: string;
  routing: RoutingMode;
  pageUrl: string;
  /** Absolute origin of the Cyberdeck server, e.g. http://127.0.0.1:3000. Rewritten URLs must be absolute because
   * proxied documents carry <base href="https://site/"> and root-relative paths would resolve against the site. */
  origin: string;
}

export const LIVE_PREFIX = '/api/browser/live/';
const PAGE_LIMIT = 3 * 1024 * 1024;
const TEXT_LIMIT = 8 * 1024 * 1024;
const JS_CSS_LIMIT = 32 * 1024 * 1024; // large SPA bundles (YouTube, Facebook) exceed 4 MB
const MAX_RULES_PER_CONTAINER = 40;
const RULE_TTL_MS = 6 * 60 * 60_000;
const PAGE_CACHE_TTL_MS = 60_000;
const PAGE_CACHE_MAX = 40;

const ROUTING_VALUES = new Set<string>(['Direct', 'Tor SOCKS5', 'WARP WireGuard']);
const DROP_REQUEST_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade',
  'host', 'content-length', 'cookie', 'origin', 'referer', 'accept-encoding', 'sec-websocket-key', 'sec-websocket-version',
  'sec-websocket-extensions', 'sec-fetch-mode', 'sec-fetch-site', 'sec-fetch-dest', 'sec-fetch-user', 'priority',
]);
const DROP_RESPONSE_HEADERS = new Set(['set-cookie', 'content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'content-security-policy', 'content-security-policy-report-only', 'x-frame-options', 'strict-transport-security', 'report-to', 'nel', 'permissions-policy', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy', 'service-worker-allow']);
const TEXTUAL = /^text\/|json|javascript|ecmascript|xml|urlencoded|x-www-form-urlencoded|csv|yaml/i;
const JS_TYPES = /^(application|text)\/(java|ecma)script$|^application\/x-javascript$/i;
const MEDIA_TYPES = /^(image|audio|video)\//;
const ASSET_TYPES = new Set(['text/css', 'application/wasm', 'application/xml', 'text/xml', 'application/rss+xml', 'application/atom+xml', 'application/vnd.ms-fontobject', 'font/woff', 'font/woff2', 'font/ttf', 'font/otf', 'application/x-font-ttf', 'application/x-font-woff', 'application/font-woff', 'application/font-woff2', 'application/vnd.apple.installer+xml', 'application/xhtml+xml', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml']);
const BOT_CHALLENGE = /cf-chl|challenge-platform|_cf_chl_opt|Just a moment|Checking your browser|Attention Required!|captcha-delivery|px-captcha|Incapsula|Access Denied|automated access/i;

const escapeHtml = (v: string): string =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const enc = encodeURIComponent;
const stripHash = (u: string): string => u.split('#')[0];
const cleanCt = (ct: string | null | undefined): string => (ct || '').split(';')[0].trim().toLowerCase();

function pageUrl(u: string, ctx: Pick<Ctx, 'ua' | 'adShield' | 'container' | 'routing' | 'origin'>, hash = ''): string {
  const base = `${ctx.origin}${LIVE_PREFIX}page?url=${enc(stripHash(u))}&ua=${enc(ctx.ua)}&adShield=${ctx.adShield ? '1' : '0'}&c=${enc(ctx.container)}&r=${enc(ctx.routing)}`;
  return hash ? `${base}#${hash}` : base;
}
function assetUrl(u: string, ctx: Ctx): string {
  return `${ctx.origin}${LIVE_PREFIX}asset?url=${enc(u)}&ua=${enc(ctx.ua)}&adShield=${ctx.adShield ? '1' : '0'}&c=${enc(ctx.container)}&r=${enc(ctx.routing)}&ref=${enc(ctx.pageUrl)}`;
}

function safeResolve(raw: string, base: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^(javascript:|vbscript:|mailto:|tel:|sms:|data:|blob:|about:|chrome:|file:|market:|intent:)/i.test(trimmed)) return null;
  try {
    const abs = new URL(trimmed, base);
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return null;
    return abs.href;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Rewriters (pure)
// ---------------------------------------------------------------------------
export function rewriteCssUrls(css: string, cssUrl: string, asset: (abs: string) => string, isBlocked: (u: string) => boolean): string {
  const replaced = css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, _q, raw: string) => {
    const target = raw.trim();
    if (!target || target.startsWith('data:') || target.startsWith('#')) return match;
    const abs = safeResolve(target, cssUrl);
    if (!abs || isBlocked(abs)) return 'url("")';
    return `url("${asset(abs)}")`;
  });
  return replaced.replace(/@import\s+(?:url\(\s*)?(['"]?)([^'");\s]+)\1\s*\)?/gi, (_match, _q, raw: string) => {
    const abs = safeResolve(raw.trim(), cssUrl);
    if (!abs || isBlocked(abs)) return '';
    return `@import url("${asset(abs)}")`;
  });
}

function rewriteSrcset(srcset: string, base: string, asset: (abs: string) => string, isBlocked: (u: string) => boolean): string {
  return srcset
    .split(',')
    .map((entry) => {
      const parts = entry.trim().split(/\s+/);
      const raw = parts[0];
      if (!raw) return '';
      const abs = safeResolve(raw, base);
      if (!abs || isBlocked(abs)) return '';
      return [asset(abs), ...parts.slice(1)].join(' ');
    })
    .filter(Boolean)
    .join(', ');
}

/** Conservative JS rewrite: fix relative ES-module specifiers and document.currentScript.src. */
export function rewriteJs(code: string, jsUrl: string, asset: (abs: string) => string): string {
  // NOTE: never strip sourceMappingURL comments with a regex — in minified code the text can appear inside a
  // string literal and a line-oriented pattern then deletes tens of kilobytes of real code.
  let out = code;
  out = out.replace(/(from\s*|import\s*\(\s*|import\s*)(["'])(\.{1,2}\/[^"']+|\/[^"']+\.(?:m?js))(["'])/g, (match, lead: string, q1: string, spec: string, q2: string) => {
    const abs = safeResolve(spec, jsUrl);
    if (!abs) return match;
    return `${lead}${q1}${asset(abs)}${q2}`;
  });
  const prefix = `try{if(document.currentScript)Object.defineProperty(document.currentScript,"src",{value:${JSON.stringify(jsUrl)},configurable:true});}catch(e){}\n`;
  return prefix + out;
}

export function patternMatches(pattern: string, url: URL): boolean {
  const p = (pattern || '').trim();
  if (!p || p === '*') return true;
  const host = url.hostname.toLowerCase();
  const target = url.pathname + url.search;
  const hostMatches = (hp: string): boolean => {
    if (hp === '*' || hp === '') return true;
    if (hp.startsWith('*.')) return host === hp.slice(2) || host.endsWith(hp.slice(1));
    return host === hp;
  };
  const pathMatches = (pp: string): boolean => {
    if (!pp || pp === '/' || pp === '/*') return true;
    const re = new RegExp('^' + pp.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
    return re.test(target);
  };
  if (!p.includes('://')) {
    const [hp, pp] = p.split('/', 2);
    return hostMatches(hp.toLowerCase()) && pathMatches(p.includes('/') ? '/' + (p.split('/').slice(1).join('/')) : '/');
  }
  try {
    const u = new URL(p);
    const scheme = p.slice(0, p.indexOf('://'));
    if (scheme !== '*' && `${scheme}:` !== url.protocol) return false;
    return hostMatches(u.hostname.toLowerCase()) && pathMatches(u.pathname === '/' && !p.includes(u.pathname + '*') ? '/*' : u.pathname + u.search);
  } catch {
    return false;
  }
}

export interface RewriteHtmlInput {
  html: string;
  finalUrl: URL;
  cookieMirror: string;
  rules: InjectedRule[];
  buildAsset: (abs: string, ref: string) => string;
  buildPage: (abs: string, hash: string) => string;
  formTarget: string;
  isBlocked: (u: string) => boolean;
  ctxMeta: { ua: string; adShield: boolean; container: string; routing: string };
}

export function rewriteHtmlDocument(input: RewriteHtmlInput): string {
  const { html, finalUrl, cookieMirror, rules } = input;
  const $ = cheerio.load(html);
  const base = finalUrl.href;
  const asset = (abs: string) => input.buildAsset(abs, base);
  const blocked = (abs: string) => input.isBlocked(abs);
  const cssOf = (css: string, cssUrl: string) => rewriteCssUrls(css, cssUrl, (abs) => input.buildAsset(abs, cssUrl), blocked);

  $('base').remove();
  $('meta[http-equiv]').each((_i, el) => {
    const equiv = ($(el).attr('http-equiv') || '').toLowerCase();
    if (['content-security-policy', 'content-security-policy-report-only', 'x-content-type-options', 'referrer', 'origin-trial'].includes(equiv)) $(el).remove();
  });
  $('link[rel="manifest"], link[rel="prerender"], link[rel="prefetch"], link[rel="preload"][as="document"], link[rel="preload"][as="fetch"], link[rel="modulepreload"][crossorigin]').remove();

  const assetAttrs: Array<[string, string]> = [
    ['img', 'src'], ['img', 'data-src'], ['img', 'data-lazy-src'], ['img', 'data-original'], ['img', 'data-url'],
    ['source', 'src'], ['video', 'src'], ['video', 'poster'], ['audio', 'src'], ['track', 'src'],
    ['input', 'src'], ['embed', 'src'], ['image', 'href'], ['image', 'xlink:href'], ['use', 'href'], ['use', 'xlink:href'],
    ['object', 'data'], ['body', 'background'], ['td', 'background'], ['table', 'background'],
  ];
  for (const [sel, attr] of assetAttrs) {
    // Select by tag and read the attribute map directly: names like `xlink:href` are not valid in CSS attribute selectors.
    $(sel).each((_i, el) => {
      const node = $(el);
      const raw = (el as { attribs?: Record<string, string> }).attribs?.[attr];
      if (raw === undefined) return;
      if (!raw || /^data:/i.test(raw)) return;
      const abs = safeResolve(raw, base);
      if (!abs || blocked(abs)) {
        node.removeAttr(attr);
        return;
      }
      node.attr(attr, asset(abs));
    });
  }
  $('img[srcset], img[data-srcset], source[srcset]').each((_i, el) => {
    const node = $(el);
    for (const attr of ['srcset', 'data-srcset']) {
      const raw = node.attr(attr);
      if (!raw) continue;
      const rewritten = rewriteSrcset(raw, base, asset, blocked);
      if (rewritten) node.attr(attr, rewritten);
      else node.removeAttr(attr);
    }
  });
  $('link[href]').each((_i, el) => {
    const node = $(el);
    const rel = (node.attr('rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
    const raw = node.attr('href') || '';
    const abs = safeResolve(raw, base);
    if (rel.some((r) => ['preconnect', 'dns-prefetch', 'canonical', 'alternate', 'next', 'prev', 'shortlink', 'edituri', 'author', 'license', 'help', 'search', 'me', 'webmention', 'serviceworker'].includes(r))) {
      if (rel.includes('serviceworker')) node.remove();
      else if (abs) node.attr('href', abs);
      return;
    }
    const as = (node.attr('as') || '').toLowerCase();
    const isResource = rel.some((r) => ['stylesheet', 'icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon', 'modulepreload'].includes(r)) || (rel.includes('preload') && ['script', 'style', 'font', 'image', 'track', 'document'].includes(as));
    if (isResource) {
      if (!abs || blocked(abs)) {
        node.remove();
        return;
      }
      node.removeAttr('integrity').removeAttr('crossorigin').removeAttr('fetchpriority');
      node.attr('href', asset(abs));
      return;
    }
    if (abs) node.attr('href', abs);
  });
  $('script[src]').each((_i, el) => {
    const node = $(el);
    const abs = safeResolve(node.attr('src') || '', base);
    if (!abs || blocked(abs)) {
      node.remove();
      return;
    }
    node.removeAttr('integrity').removeAttr('fetchpriority').removeAttr('nonce');
    // CORS-mode loading (the asset endpoint always answers with Access-Control-Allow-Origin) so the
    // browser reports real error messages instead of "Script error." in the page console.
    node.attr('crossorigin', 'anonymous');
    node.attr('src', asset(abs));
  });
  $('iframe[src]').each((_i, el) => {
    const node = $(el);
    const raw = node.attr('src') || '';
    if (/^(javascript:|about:|data:|blob:)/i.test(raw)) return;
    const abs = safeResolve(raw, base);
    if (!abs) {
      node.removeAttr('src');
      return;
    }
    node.attr('src', input.buildPage(abs, new URL(abs).hash));
    node.removeAttr('srcdoc');
  });
  $('a[href], area[href]').each((_i, el) => {
    const node = $(el);
    const raw = node.attr('href') || '';
    if (!raw || raw.startsWith('#') || /^(javascript:|mailto:|tel:|sms:|data:|blob:|about:|intent:|market:)/i.test(raw)) return;
    const abs = safeResolve(raw, base);
    if (!abs) {
      node.removeAttr('href');
      return;
    }
    node.attr('href', input.buildPage(abs, new URL(abs).hash));
    const target = (node.attr('target') || '').toLowerCase();
    // Popups would escape the GhostShell UI; the shim turns these into new GhostShell tabs instead.
    if (target && target !== '_self') node.attr('data-gs-target', node.attr('target') || '');
    node.removeAttr('target');
    const rel = (node.attr('rel') || '').split(/\s+/).filter(Boolean);
    if (!rel.includes('noopener')) rel.push('noopener');
    node.attr('rel', rel.join(' '));
  });
  $('form').each((_i, el) => {
    const node = $(el);
    const rawAction = node.attr('action') || base;
    const abs = safeResolve(rawAction, base);
    if (!abs) {
      node.removeAttr('action');
      return;
    }
    const method = (node.attr('method') || 'get').toLowerCase();
    node.attr('action', input.formTarget);
    node.attr('method', method === 'get' ? 'get' : 'post');
    node.attr('target', '_self');
    node.prepend(`<input type="hidden" name="__formAction" value="${escapeHtml(abs)}" />`);
    node.prepend(`<input type="hidden" name="ua" value="${escapeHtml(input.ctxMeta.ua)}" />`);
    node.prepend(`<input type="hidden" name="adShield" value="${input.ctxMeta.adShield ? '1' : '0'}" />`);
    node.prepend(`<input type="hidden" name="c" value="${escapeHtml(input.ctxMeta.container)}" />`);
    node.prepend(`<input type="hidden" name="r" value="${escapeHtml(input.ctxMeta.routing)}" />`);
  });
  $('[formaction]').removeAttr('formaction');
  $('meta[http-equiv="refresh"]').each((_i, el) => {
    const node = $(el);
    const m = /^\s*(\d+(?:\.\d+)?)\s*;\s*url\s*=\s*(.+?)\s*$/i.exec(node.attr('content') || '');
    if (!m) return;
    const abs = safeResolve(m[2].replace(/^["']|["']$/g, ''), base);
    if (abs) node.attr('content', `${m[1]}; url=${input.buildPage(abs, new URL(abs).hash)}`);
  });
  $('[integrity]').removeAttr('integrity');
  $('[crossorigin]').each((_i, el) => {
    if ((el as { tagName?: string }).tagName?.toLowerCase() !== 'script') $(el).removeAttr('crossorigin');
  });
  $('[nonce]').removeAttr('nonce');
  $('[srcdoc]').removeAttr('srcdoc');
  $('[style]').each((_i, el) => {
    const node = $(el);
    const style = node.attr('style') || '';
    if (/url\s*\(/i.test(style)) node.attr('style', cssOf(style, base));
  });
  $('style').each((_i, el) => {
    const css = $(el).html();
    if (css) $(el).html(cssOf(css, base));
  });

  // Inject: no-referrer, shim config + shim, <base>, then container-scoped CSS rules.
  const cfg = {
    container: input.ctxMeta.container,
    ua: input.ctxMeta.ua,
    adShield: input.ctxMeta.adShield,
    url: finalUrl.href,
    cookies: cookieMirror,
  };
  const cssRules = rules.filter((r) => r.kind === 'css' && patternMatches(r.matchPattern, finalUrl));
  const jsRules = rules.filter((r) => r.kind === 'userscript' && patternMatches(r.matchPattern, finalUrl));
  const cssBlock = cssRules.map((r) => `/* ${r.name.replace(/\*\//g, '* /')} */\n${r.code}`).join('\n');
  const jsBlock = jsRules
    .map((r) => `<script data-gs-rule="${escapeHtml(r.id)}">/* ${escapeHtml(r.name)} */\n${r.code.replace(/<\/script/gi, '<\\/script')}</script>`)
    .join('');
  const inject = `<meta name="referrer" content="no-referrer"><script>window.__gs=${JSON.stringify(cfg)};</script><script>${LIVE_SHIM_SOURCE}</script><base href="${escapeHtml(base)}">${
    cssBlock ? `<style data-gs-rules="1">${cssBlock.replace(/<\/style/gi, '<\\/style')}</style>` : ''
  }`;

  if ($('head').length === 0) $('html').prepend('<head></head>');
  const head = $('head');
  const charsetMeta = head.find('meta[charset], meta[http-equiv="content-type"]').first();
  if (charsetMeta.length) charsetMeta.after(inject);
  else head.prepend(inject);
  if (jsBlock) head.append(jsBlock);
  return $.html();
}

// ---------------------------------------------------------------------------
// Notice page (rendered inside the sandbox; talks to the parent via postMessage)
// ---------------------------------------------------------------------------
export function renderNotice(opts: { title: string; message: string; realUrl: string; liteUrl?: string; downloadUrl?: string; fileName?: string; sizeBytes?: number }): string {
  const buttons: string[] = [];
  if (opts.liteUrl) buttons.push(`<a class="btn primary" href="${escapeHtml(opts.liteUrl)}">Open in Lite mode (no scripts)</a>`);
  buttons.push(`<a class="btn" href="${escapeHtml(opts.realUrl)}" data-gs-open="1">Open externally ↗</a>`);
  if (opts.downloadUrl) buttons.push(`<a class="btn" href="${escapeHtml(opts.downloadUrl)}" download="${escapeHtml(opts.fileName || 'download')}">Download${opts.sizeBytes ? ` (${(opts.sizeBytes / 1024 / 1024).toFixed(1)} MB)` : ''}</a>`);
  buttons.push(`<a class="btn ghost" href="javascript:location.reload()">Retry</a>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(opts.title)}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#080b10;color:#e6edf3;font:14px/1.55 system-ui,-apple-system,sans-serif;padding:20px;box-sizing:border-box}.card{max-width:520px;width:100%;background:#0d1117;border:1px solid #1e2736;border-radius:14px;padding:22px}.dot{display:inline-block;width:10px;height:10px;border-radius:3px;background:#22d3ee;margin-right:8px}.eyebrow{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#22d3ee;font-weight:700}.card h1{font-size:18px;margin:8px 0 10px}.card p{margin:0 0 14px;color:#9ba8ba}.url{font:12px ui-monospace,monospace;color:#5c6b80;word-break:break-all;margin-bottom:16px}.row{display:flex;flex-wrap:wrap;gap:8px}.btn{display:inline-block;padding:9px 14px;border-radius:9px;border:1px solid #1e2736;background:#131922;color:#e6edf3;text-decoration:none;font-weight:600;font-size:12px}.btn.primary{background:#22d3ee;color:#06080b;border-color:#22d3ee}.btn.ghost{background:transparent}</style></head>
<body><div class="card"><span class="eyebrow"><span class="dot"></span>GhostShell Live</span><h1>${escapeHtml(opts.title)}</h1><p>${escapeHtml(opts.message)}</p><div class="url">${escapeHtml(opts.realUrl)}</div><div class="row">${buttons.join('')}</div></div>
<script>document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('[data-gs-open]'):null;if(!a)return;e.preventDefault();try{if(window.parent!==window)window.parent.postMessage({source:'ghostshell-live',type:'open',url:a.getAttribute('href')},'*');}catch(err){}});try{if(window.parent!==window)window.parent.postMessage({source:'ghostshell-live',type:'notice',title:document.title,url:${JSON.stringify(opts.realUrl)}},'*');}catch(err){}</script></body></html>`;
}

// ---------------------------------------------------------------------------
// Mount
// ---------------------------------------------------------------------------
const asyncRoute = (fn: (req: Request, res: Res, next: NextFunction) => Promise<unknown>): RequestHandler => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

function readBodyLimited(resp: FetchResponse, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const reader = resp.body?.getReader();
    if (!reader) {
      resolve(Buffer.alloc(0));
      return;
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    (async () => {
      try {
        while (total < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          const remaining = maxBytes - total;
          const slice = value.byteLength > remaining ? value.slice(0, remaining) : value;
          chunks.push(slice);
          total += slice.byteLength;
        }
        await reader.cancel().catch(() => undefined);
        resolve(Buffer.concat(chunks.map((c) => Buffer.from(c))));
      } catch (err) {
        reject(err);
      }
    })();
  });
}

export function mountLiveProxy(app: Express, httpServer: HttpServer, input: LiveProxyDeps): { clearContainer: (id: string) => number; close: () => Promise<void> } {
  const jar = new CookieJar();
  const uaMap = input.uaMap;
  const isBlocked = (u: string) => input.isBlockedAdUrl(u);
  const rules = new Map<string, { rules: InjectedRule[]; expiresAt: number }>();
  const pageCache = new Map<string, { html: string; expiresAt: number }>();
  const textCache = new Map<string, { body: string; contentType: string; expiresAt: number }>();
  const smallBinaryCache = new Map<string, { body: Buffer; contentType: string; expiresAt: number }>();

  const cacheSet = <T extends { expiresAt: number }>(map: Map<string, T>, key: string, value: T, max: number) => {
    const now = Date.now();
    for (const [k, v] of map) if (v.expiresAt <= now) map.delete(k);
    map.delete(key);
    map.set(key, value);
    while (map.size > max) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  };
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of pageCache) if (v.expiresAt <= now) pageCache.delete(k);
    for (const [k, v] of textCache) if (v.expiresAt <= now) textCache.delete(k);
    for (const [k, v] of smallBinaryCache) if (v.expiresAt <= now) smallBinaryCache.delete(k);
    for (const [k, v] of rules) if (v.expiresAt <= now) rules.delete(k);
    jar.sweepIdle();
  }, 120_000);
  sweep.unref();

  const PAGE_CSP = "sandbox allow-scripts allow-forms allow-modals allow-downloads allow-pointer-lock; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; object-src 'none'; base-uri *";

  const requestOrigin = (req: Request): string => {
    const forwarded = typeof req.headers['x-forwarded-proto'] === 'string' ? req.headers['x-forwarded-proto'].split(',')[0].trim() : '';
    const proto = forwarded === 'https' || forwarded === 'http' ? forwarded : (req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http';
    const host = String(req.headers.host || `127.0.0.1:${process.env.PORT || 3000}`).replace(/[^a-zA-Z0-9.:\-\[\]]/g, '');
    return `${proto}://${host}`;
  };
  const readCtx = (req: Request, pageUrl?: string): Ctx => {
    const ua = typeof req.query.ua === 'string' && uaMap[req.query.ua] ? req.query.ua : 'Linux Desktop';
    const routing = typeof req.query.r === 'string' && ROUTING_VALUES.has(req.query.r) ? (req.query.r as RoutingMode) : 'Direct';
    return {
      ua,
      adShield: req.query.adShield !== '0',
      container: sanitizeContainerId(req.query.c),
      routing,
      origin: requestOrigin(req),
      pageUrl: pageUrl ?? (typeof req.query.ref === 'string' && /^https?:\/\//i.test(req.query.ref) ? req.query.ref.slice(0, 2048) : ''),
    };
  };
  const rulesFor = (container: string): InjectedRule[] => rules.get(container)?.rules ?? [];

  const buildAsset = (ctx: Ctx) => (abs: string, ref: string) => assetUrl(abs, { ...ctx, pageUrl: ref });
  const buildPage = (ctx: Ctx) => (abs: string, hash: string) => pageUrl(abs, ctx, hash);

  const guard = (rawUrl: string, routing: RoutingMode): Promise<URL> =>
    input.assertPublicUrl(rawUrl, { skipResolve: isProxyRouted(routing) });

  const openUpstream = async (
    target: URL,
    ctx: Ctx,
    init: { method?: string; headers?: Record<string, string>; body?: Buffer | null; followRedirects?: boolean } = {}
  ): Promise<{ resp: FetchResponse; finalUrl: URL; redirects: number }> => {
    let current = await guard(target.href, ctx.routing);
    let resp: FetchResponse | null = null;
    let redirects = 0;
    const follow = init.followRedirects !== false;
    for (let hop = 0; hop <= 8; hop++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      try {
        const headers: Record<string, string> = { ...(init.headers ?? {}) };
        headers['User-Agent'] = uaMap[ctx.ua] || uaMap['Linux Desktop'];
        if (!headers['Accept-Language']) headers['Accept-Language'] = 'en-US,en;q=0.9';
        const cookieHeader = jar.headerFor(ctx.container, current);
        if (cookieHeader) headers.Cookie = cookieHeader;
        else delete headers.Cookie;
        const attempt = await upstreamFetch(current.href, {
          method: init.method || 'GET',
          redirect: 'manual',
          headers,
          body: init.body ? new Uint8Array(init.body) : undefined,
          signal: controller.signal,
          routing: ctx.routing,
        });
        jar.absorb(ctx.container, current, attempt.headers.getSetCookie?.() ?? []);
        if (follow && attempt.status >= 300 && attempt.status < 400) {
          const loc = attempt.headers.get('location');
          if (attempt.body) await attempt.body.cancel().catch(() => undefined);
          if (!loc) throw new Error('Redirect without a Location header.');
          if (hop === 8) throw new Error('Too many redirects.');
          redirects += 1;
          current = await guard(new URL(loc, current.href).href, ctx.routing);
          continue;
        }
        resp = attempt;
        break;
      } finally {
        clearTimeout(timer);
      }
    }
    if (!resp) throw new Error('Could not reach the upstream server.');
    return { resp, finalUrl: current, redirects };
  };

  const setCommonHeaders = (res: Res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-GS-Tunnel, Range');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Type, Content-Length, Content-Range, Accept-Ranges, X-GS-Cookies, X-GS-Status, X-GS-Final-Url');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Timing-Allow-Origin', '*');
  };

  const router = express.Router();
  router.use((req, res, next) => {
    setCommonHeaders(res);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (input.authorize && !input.authorize(req)) {
      res.status(401).type('text/plain').send('Unauthorized');
      return;
    }
    next();
  });

  const sendNotice = (res: Res, status: number, notice: Parameters<typeof renderNotice>[0], csp = PAGE_CSP) => {
    const html = renderNotice(notice);
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('Cache-Control', 'no-store');
    res.status(status).type('html').send(html);
  };

  // ---- status ---------------------------------------------------------------
  router.get('/status', (_req, res) => {
    res.json({ ok: true, routing: routingStatus(), containers: jar.containerCount(), cookies: jar.count() });
  });

  // ---- cookies --------------------------------------------------------------
  router.get('/cookies', (req, res) => {
    const ctx = readCtx(req);
    let url: URL;
    try {
      url = new URL(typeof req.query.url === 'string' ? req.query.url : 'http://localhost/');
    } catch {
      res.status(400).json({ error: 'Invalid url' });
      return;
    }
    res.json({ cookies: jar.jsView(ctx.container, url) });
  });
  router.post('/cookies', express.json({ limit: '64kb' }), (req, res) => {
    const container = sanitizeContainerId(req.body?.container ?? req.query.c);
    let url: URL;
    try {
      url = new URL(String(req.body?.url || 'http://localhost/'));
    } catch {
      res.status(400).json({ error: 'Invalid url' });
      return;
    }
    const parsed = parseDocumentCookie(String(req.body?.cookie || ''), url);
    if (parsed) jar.absorb(container, url, [`${parsed.name}=${parsed.value}; Path=${parsed.path}${parsed.domain !== url.hostname ? `; Domain=${parsed.domain}` : ''}${parsed.expiresAt !== null ? `; Max-Age=${Math.max(0, Math.floor((parsed.expiresAt - Date.now()) / 1000))}` : ''}`]);
    res.json({ ok: true, cookies: jar.jsView(container, url) });
  });
  router.delete('/cookies', (req, res) => {
    const container = sanitizeContainerId(req.query.c);
    res.json({ ok: true, cleared: jar.clear(container) });
  });

  // ---- container rules (userscripts / CSS) ---------------------------------
  router.post('/rules', express.json({ limit: '512kb' }), (req, res) => {
    const container = sanitizeContainerId(req.body?.container);
    const list = Array.isArray(req.body?.rules) ? req.body.rules : [];
    const clean: InjectedRule[] = [];
    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      const kind = r.kind === 'userscript' ? 'userscript' : r.kind === 'css' ? 'css' : null;
      if (!kind) continue;
      const code = typeof r.code === 'string' ? r.code.slice(0, 60_000) : '';
      if (!code.trim()) continue;
      clean.push({
        id: String(r.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `rule-${clean.length}`,
        name: String(r.name || 'Rule').slice(0, 80),
        matchPattern: String(r.matchPattern || '*').slice(0, 200),
        kind,
        code,
      });
      if (clean.length >= MAX_RULES_PER_CONTAINER) break;
    }
    if (clean.length) rules.set(container, { rules: clean, expiresAt: Date.now() + RULE_TTL_MS });
    else rules.delete(container);
    res.json({ ok: true, rules: clean.length });
  });
  router.delete('/rules', (req, res) => {
    rules.delete(sanitizeContainerId(req.query.c));
    res.json({ ok: true });
  });

  // ---- fetch tunnel ---------------------------------------------------------
  const TUNNEL_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
  router.post('/fetch', express.json({ limit: '12mb' }), asyncRoute(async (req, res) => {
    const body = req.body as { method?: string; url?: string; headers?: Record<string, string>; bodyB64?: string | null; bodyText?: string | null; container?: string; ref?: string; adShield?: boolean };
    const method = String(body?.method || 'GET').toUpperCase();
    const rawUrl = String(body?.url || '');
    if (!TUNNEL_METHODS.has(method) || !/^https?:\/\//i.test(rawUrl)) {
      res.status(400).json({ error: 'Unsupported method or URL.' });
      return;
    }
    const ctx: Ctx = {
      ua: 'Linux Desktop',
      adShield: body?.adShield !== false,
      container: sanitizeContainerId(body?.container ?? req.query.c),
      routing: 'Direct',
      origin: requestOrigin(req),
      pageUrl: typeof body?.ref === 'string' && /^https?:\/\//i.test(body.ref) ? body.ref.slice(0, 2048) : rawUrl,
    };
    if (typeof req.query.ua === 'string' && uaMap[req.query.ua]) ctx.ua = req.query.ua;
    if (typeof req.query.r === 'string' && ROUTING_VALUES.has(req.query.r)) ctx.routing = req.query.r as RoutingMode;
    if (ctx.adShield && isBlocked(rawUrl)) {
      res.json({ status: 204, statusText: 'No Content', headers: {}, bodyText: '', cookies: jar.jsView(ctx.container, new URL(rawUrl)), redirected: false, finalUrl: rawUrl, blocked: true });
      return;
    }
    const upstreamHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(body?.headers ?? {})) {
      if (typeof v !== 'string') continue;
      const lower = k.toLowerCase();
      if (DROP_REQUEST_HEADERS.has(lower)) continue;
      upstreamHeaders[lower] = v;
    }
    const pageOrigin = (() => {
      try {
        return new URL(ctx.pageUrl || rawUrl).origin;
      } catch {
        return '';
      }
    })();
    upstreamHeaders['accept-language'] = upstreamHeaders['accept-language'] || 'en-US,en;q=0.9';
    if (pageOrigin) {
      upstreamHeaders.origin = pageOrigin;
      upstreamHeaders.referer = ctx.pageUrl || rawUrl;
    }
    let payload: Buffer | null = null;
    if (typeof body?.bodyB64 === 'string' && body.bodyB64) {
      payload = Buffer.from(body.bodyB64, 'base64');
    } else if (typeof body?.bodyText === 'string') {
      payload = Buffer.from(body.bodyText, 'utf8');
    }
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    let target: URL;
    try {
      target = await guard(rawUrl, ctx.routing);
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Blocked URL.' });
      return;
    }
    try {
      const { resp, finalUrl, redirects } = await openUpstream(target, ctx, { method, headers: upstreamHeaders, body: payload });
      const ct = cleanCt(resp.headers.get('content-type'));
      const headers: Record<string, string> = {};
      resp.headers.forEach((value, key) => {
        if (DROP_RESPONSE_HEADERS.has(key.toLowerCase())) return;
        headers[key.toLowerCase()] = value;
      });
      const outCookies = jar.jsView(ctx.container, finalUrl);
      let bodyText: string | null = null;
      let bodyB64: string | null = null;
      const maxBytes = TEXT_LIMIT;
      if (method !== 'HEAD' && resp.status !== 204 && resp.status !== 304) {
        const buf = await readBodyLimited(resp, maxBytes);
        if (TEXTUAL.test(ct) || ct === '') bodyText = buf.toString('utf8');
        else bodyB64 = buf.toString('base64');
      } else if (resp.body) {
        await resp.body.cancel().catch(() => undefined);
      }
      res.setHeader('X-GS-Cookies', encodeURIComponent(outCookies));
      res.json({ status: resp.status, statusText: resp.statusText || '', headers, bodyText, bodyB64, cookies: outCookies, redirected: redirects > 0, finalUrl: finalUrl.href, truncated: Number(resp.headers.get('content-length') || 0) > maxBytes });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Upstream request failed.' });
    }
  }));

  // ---- HTML documents -------------------------------------------------------
  const parseTarget = (req: Request): { url: string; viaForm: boolean } => {
    const q = req.query;
    if (typeof q.__formAction === 'string' && q.__formAction) {
      try {
        const action = new URL(q.__formAction);
        for (const [k, v] of Object.entries(q)) {
          if (['__formAction', 'url', 'ua', 'adShield', 'c', 'r', '__method', '__ctype', '__body'].includes(k)) continue;
          if (typeof v === 'string') action.searchParams.append(k, v);
          else if (Array.isArray(v)) for (const item of v) action.searchParams.append(k, String(item));
        }
        return { url: action.href, viaForm: true };
      } catch {
        return { url: '', viaForm: false };
      }
    }
    const raw = typeof q.url === 'string' ? q.url.trim() : '';
    return { url: raw ? (raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`) : '', viaForm: false };
  };

  router.get('/page', asyncRoute(async (req, res) => {
    const ctx = readCtx(req);
    const target = parseTarget(req);
    if (!target.url) {
      sendNotice(res, 400, { title: 'No URL provided', message: 'Enter a public web address to open it in Live mode.', realUrl: '' });
      return;
    }
    let url: URL;
    try {
      url = await guard(target.url, ctx.routing);
    } catch (err) {
      sendNotice(res, 403, { title: 'This address cannot be opened', message: err instanceof Error ? err.message : 'Blocked for security.', realUrl: target.url });
      return;
    }
    const cacheKey = `${ctx.origin}|${ctx.ua}|${ctx.adShield ? 1 : 0}|${ctx.container}|${ctx.routing}|${url.href}`;
    const cached = target.viaForm ? null : pageCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Content-Security-Policy', PAGE_CSP);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-GS-Cache', 'HIT');
      res.status(200).type('html').send(cached.html);
      return;
    }
    try {
      const { resp, finalUrl } = await openUpstream(url, ctx, {
        headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Upgrade-Insecure-Requests': '1', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none' },
      });
      const ct = cleanCt(resp.headers.get('content-type'));
      if (MEDIA_TYPES.test(ct)) {
        if (resp.body) await resp.body.cancel().catch(() => undefined);
        res.redirect(302, assetUrl(finalUrl.href, ctx));
        return;
      }
      const html = await readBodyLimited(resp, PAGE_LIMIT);
      const head = html.subarray(0, 200_000).toString('utf8');
      if (BOT_CHALLENGE.test(head) && [401, 403, 405, 429, 503].includes(resp.status)) {
        sendNotice(res, 200, {
          title: 'This site blocks automated access',
          message: 'The site answered with a bot-protection challenge, which cannot be solved through a proxy. Try Lite mode (server-side rendering) or open it in your regular browser.',
          realUrl: finalUrl.href,
          liteUrl: `${ctx.origin}/api/browser/proxy?url=${enc(finalUrl.href)}&ua=${enc(ctx.ua)}&adShield=${ctx.adShield ? '1' : '0'}`,
        });
        return;
      }
      if (!ct.includes('html') && ct !== '' && !/xhtml/.test(ct)) {
        if (resp.body) await resp.body.cancel().catch(() => undefined);
        const fileName = decodeURIComponent(finalUrl.pathname.split('/').pop() || 'download').replace(/[^\w.\- ]+/g, '_') || 'download';
        sendNotice(res, 200, {
          title: 'This link points to a file',
          message: `GhostShell cannot display ${ct || 'this file type'} inline, but you can download it.`,
          realUrl: finalUrl.href,
          downloadUrl: `${ctx.origin}${LIVE_PREFIX}asset?url=${enc(finalUrl.href)}&download=1&c=${enc(ctx.container)}&r=${enc(ctx.routing)}`,
          fileName,
          sizeBytes: Number(resp.headers.get('content-length') || 0) || undefined,
        });
        return;
      }
      if (resp.status >= 400) {
        sendNotice(res, 200, {
          title: `The site answered with HTTP ${resp.status}`,
          message: 'The page exists but refused to load. Lite mode or an external browser may still work.',
          realUrl: finalUrl.href,
          liteUrl: `${ctx.origin}/api/browser/proxy?url=${enc(finalUrl.href)}&ua=${enc(ctx.ua)}&adShield=${ctx.adShield ? '1' : '0'}`,
        });
        return;
      }
      const cookieMirror = jar.jsView(ctx.container, finalUrl);
      const finalHtml = rewriteHtmlDocument({
        html: html.toString('utf8'),
        finalUrl,
        cookieMirror,
        rules: rulesFor(ctx.container),
        buildAsset: buildAsset(ctx),
        buildPage: buildPage(ctx),
        formTarget: `${ctx.origin}${LIVE_PREFIX}page`,
        isBlocked: (u) => ctx.adShield && isBlocked(u),
        ctxMeta: { ua: ctx.ua, adShield: ctx.adShield, container: ctx.container, routing: ctx.routing },
      });
      if (!target.viaForm && finalHtml.length < 600_000) cacheSet(pageCache, cacheKey, { html: finalHtml, expiresAt: Date.now() + PAGE_CACHE_TTL_MS }, PAGE_CACHE_MAX);
      res.setHeader('Content-Security-Policy', PAGE_CSP);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-GS-Final-Url', encodeURIComponent(finalUrl.href));
      res.status(200).type('html').send(finalHtml);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load the page.';
      sendNotice(res, 200, {
        title: 'Unable to load this page',
        message: message,
        realUrl: url.href,
        liteUrl: `${ctx.origin}/api/browser/proxy?url=${enc(url.href)}&ua=${enc(ctx.ua)}&adShield=${ctx.adShield ? '1' : '0'}`,
      });
    }
  }));

  // Native form submissions (GET and POST) land here too: forward the raw body upstream.
  router.post('/page', express.raw({ type: () => true, limit: '12mb' }), asyncRoute(async (req, res) => {
    const ctx = readCtx(req);
    const target = parseTarget(req);
    if (!target.url) {
      sendNotice(res, 400, { title: 'Invalid form destination', message: 'The form did not include a usable destination URL.', realUrl: '' });
      return;
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
    const contentType = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : typeof req.query.__ctype === 'string' ? req.query.__ctype : 'application/x-www-form-urlencoded';
    let body = rawBody;
    if (!body && typeof req.query.__body === 'string' && req.query.__body) {
      body = Buffer.from(req.query.__body, 'base64');
    }
    let url: URL;
    try {
      url = await guard(target.url, ctx.routing);
    } catch (err) {
      sendNotice(res, 403, { title: 'This address cannot be opened', message: err instanceof Error ? err.message : 'Blocked for security.', realUrl: target.url });
      return;
    }
    try {
      const { resp, finalUrl } = await openUpstream(url, ctx, {
        method: 'POST',
        headers: { 'Content-Type': contentType, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', Origin: finalOrigin(ctx.pageUrl) || url.origin },
        body,
      });
      const ct = cleanCt(resp.headers.get('content-type'));
      const html = await readBodyLimited(resp, PAGE_LIMIT);
      if (!ct.includes('html') && ct !== '' && !/xhtml/.test(ct)) {
        if (ct.startsWith('application/json') || ct.startsWith('text/')) {
          res.setHeader('Content-Security-Policy', PAGE_CSP);
          res.status(resp.status).type('html').send(`<!doctype html><meta charset="utf-8"><pre style="white-space:pre-wrap;word-break:break-word;color:#e6edf3;background:#080b10;font:13px ui-monospace,monospace;padding:16px">${escapeHtml(html.toString('utf8').slice(0, 200_000))}</pre>`);
          return;
        }
        res.redirect(302, assetUrl(finalUrl.href, ctx));
        return;
      }
      const finalHtml = rewriteHtmlDocument({
        html: html.toString('utf8'),
        finalUrl,
        cookieMirror: jar.jsView(ctx.container, finalUrl),
        rules: rulesFor(ctx.container),
        buildAsset: buildAsset(ctx),
        buildPage: buildPage(ctx),
        formTarget: `${ctx.origin}${LIVE_PREFIX}page`,
        isBlocked: (u) => ctx.adShield && isBlocked(u),
        ctxMeta: { ua: ctx.ua, adShield: ctx.adShield, container: ctx.container, routing: ctx.routing },
      });
      res.setHeader('Content-Security-Policy', PAGE_CSP);
      res.setHeader('Cache-Control', 'no-store');
      res.status(resp.status >= 400 ? 200 : resp.status).type('html').send(finalHtml);
    } catch (err) {
      sendNotice(res, 200, { title: 'Form submission failed', message: err instanceof Error ? err.message : 'Upstream request failed.', realUrl: url.href });
    }
  }));

  // ---- assets ---------------------------------------------------------------
  const assetSandboxCsp = "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; object-src 'none'";

  router.get('/asset', asyncRoute(async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      res.status(400).end();
      return;
    }
    const ctx = readCtx(req);
    const download = req.query.download === '1';
    if (!download && ctx.adShield && isBlocked(rawUrl)) {
      res.status(204).end();
      return;
    }
    let url: URL;
    try {
      url = await guard(rawUrl, ctx.routing);
    } catch {
      res.status(403).end();
      return;
    }
    const range = typeof req.headers.range === 'string' ? req.headers.range : '';
    const key = `${ctx.ua}|${ctx.container}|${ctx.routing}|${url.href}`;
    if (!range && !download) {
      const text = textCache.get(key);
      if (text && text.expiresAt > Date.now()) {
        res.setHeader('Content-Type', text.contentType);
        res.setHeader('Cache-Control', 'private, max-age=600');
        res.setHeader('X-GS-Cache', 'HIT');
        res.status(200).send(text.body);
        return;
      }
      const bin = smallBinaryCache.get(key);
      if (bin && bin.expiresAt > Date.now()) {
        res.setHeader('Content-Type', bin.contentType);
        res.setHeader('Cache-Control', 'private, max-age=600');
        res.setHeader('X-GS-Cache', 'HIT');
        res.status(200).send(bin.body);
        return;
      }
    }
    const tryStream = async (): Promise<void> => {
      const headers: Record<string, string> = { Accept: '*/*' };
      if (range && /^bytes=/.test(range)) headers.Range = range;
      if (download) headers.Accept = '*/*';
      const { resp, finalUrl } = await openUpstream(url, ctx, { headers });
      const ct = cleanCt(resp.headers.get('content-type'));
      const path = finalUrl.pathname.toLowerCase();
      const looksLikeJs = isJsType(ct) || (ct === 'text/plain' || ct === 'application/octet-stream') && /\.(js|mjs|cjs)$/.test(path);
      const looksLikeCss = ct === 'text/css' || ((ct === 'text/plain' || ct === 'application/octet-stream') && /\.css$/.test(path));
      if (!looksLikeJs && !looksLikeCss && !MEDIA_TYPES.test(ct) && !ASSET_TYPES.has(ct) && ct !== 'application/octet-stream' && !/^font\//.test(ct) && ct !== '') {
        if (resp.body) await resp.body.cancel().catch(() => undefined);
        res.status(415).end();
        return;
      }
      if (looksLikeJs || looksLikeCss) {
        const buf = await readBodyLimited(resp, JS_CSS_LIMIT);
        const type = looksLikeJs ? 'text/javascript' : 'text/css';
        const assetRef = (abs: string) => buildAsset({ ...ctx, pageUrl: finalUrl.href })(abs, finalUrl.href);
        const body = looksLikeJs
          ? rewriteJs(buf.toString('utf8'), finalUrl.href, assetRef)
          : rewriteCssUrls(buf.toString('utf8'), finalUrl.href, assetRef, (u) => ctx.adShield && isBlocked(u));
        if (buf.length < 2 * 1024 * 1024) cacheSet(textCache, key, { body, contentType: type, expiresAt: Date.now() + 600_000 }, 120);
        res.setHeader('Content-Type', type);
        res.setHeader('Cache-Control', 'private, max-age=600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.status(resp.status).send(body);
        return;
      }
      // Binary: pass Range through and stream.
      res.status(resp.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag', 'expires', 'age']) {
        const v = resp.headers.get(h);
        if (v) res.setHeader(h, v);
      }
      res.setHeader('Cache-Control', 'private, max-age=600');
      if (download) {
        const safeName = decodeURIComponent(finalUrl.pathname.split('/').pop() || 'download').replace(/[^\w.\- ]+/g, '_') || 'download';
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.setHeader('Content-Type', 'application/octet-stream');
      }
      if (resp.body) {
        const node = Readable.fromWeb(resp.body as unknown as import('stream/web').ReadableStream);
        node.on('error', () => res.destroy());
        res.on('close', () => node.destroy());
        node.pipe(res);
      } else res.end();
    };
    try {
      await tryStream();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    }
  }));

  app.use(LIVE_PREFIX, router);

  // ---- WebSocket relay ------------------------------------------------------
  const wss = new WebSocketServer({ noServer: true });
  const authorizeUpgrade = (req: http.IncomingMessage): boolean => {
    if (!input.authorize) return true;
    const parsed = new URL(req.url || '/', 'http://cyberdeck.local');
    const fake = {
      headers: req.headers,
      query: Object.fromEntries(parsed.searchParams),
      method: 'GET',
      protocol: 'http',
      get: (h: string) => req.headers[h.toLowerCase()] as string | undefined,
    } as unknown as Request;
    return input.authorize(fake);
  };
  const routingAgent = (routing: RoutingMode): http.Agent | undefined => {
    if (!isProxyRouted(routing)) return undefined;
    const proxied = routing === 'Tor SOCKS5' ? parseProxySpecLocal(process.env.TOR_PROXY || '') : parseProxySpecLocal(process.env.WARP_PROXY || '');
    if (!proxied) return undefined;
    const agent = new http.Agent({ keepAlive: false });
    agent.createConnection = ((options: http.RequestOptions, callback?: (err: Error | null, socket?: net.Socket) => void) => {
      const opts = options as http.RequestOptions & { secureEndpoint?: boolean; servername?: string };
      const host = String(opts.host || opts.hostname || '');
      const port = Number(opts.port) || (opts.secureEndpoint ? 443 : 80);
      if (!callback) return undefined as unknown as net.Socket;
      SocksClient.createConnection({
        proxy: { host: proxied.host, port: proxied.port, type: 5, userId: proxied.userId, password: proxied.password },
        command: 'connect',
        destination: { host, port },
        timeout: 30_000,
      })
        .then(({ socket }) => {
          if (!opts.secureEndpoint) {
            callback(null, socket);
            return;
          }
          const tlsSocket = tls.connect({ socket, servername: opts.servername || host, rejectUnauthorized: true });
          callback(null, tlsSocket);
        })
        .catch((err: Error) => callback(err));
      return undefined as unknown as net.Socket;
    }) as unknown as http.Agent['createConnection'];
    return agent;
  };

  httpServer.on('upgrade', (req, socket, head) => {
    let parsed: URL;
    try {
      parsed = new URL(req.url || '/', 'http://cyberdeck.local');
    } catch {
      socket.destroy();
      return;
    }
    if (!parsed.pathname.startsWith(LIVE_PREFIX + 'ws')) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    if (!authorizeUpgrade(req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const rawTarget = parsed.searchParams.get('url') || '';
    const container = sanitizeContainerId(parsed.searchParams.get('c'));
    const uaKey = parsed.searchParams.get('ua') || '';
    const ua = uaMap[uaKey] || uaMap['Linux Desktop'] || 'Mozilla/5.0';
    const routingParam = parsed.searchParams.get('r') || '';
    const routingValue: RoutingMode = ROUTING_VALUES.has(routingParam) ? (routingParam as RoutingMode) : 'Direct';
    const ref = parsed.searchParams.get('ref') || '';
    void (async () => {
      let targetUrl: URL;
      try {
        if (!/^wss?:\/\//i.test(rawTarget)) throw new Error('Invalid WebSocket URL');
        const httpForm = rawTarget.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
        targetUrl = await input.assertPublicUrl(httpForm, { skipResolve: isProxyRouted(routingValue) });
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const wsTarget = targetUrl.href.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
      wss.handleUpgrade(req, socket, head, (client) => {
        const headers: Record<string, string> = { 'User-Agent': ua, Origin: finalOrigin(ref) || targetUrl.origin };
        const cookieHeader = jar.headerFor(container, targetUrl);
        if (cookieHeader) headers.Cookie = cookieHeader;
        const upstream = new WebSocket(wsTarget, { headers, agent: routingAgent(routingValue), handshakeTimeout: 20_000 });
        upstream.on('message', (data: RawData, isBinary: boolean) => {
          if (client.readyState === client.OPEN) client.send(data, { binary: isBinary });
        });
        upstream.on('close', (code: number, reason: Buffer) => {
          try {
            client.close(code, reason.toString());
          } catch {
            /* ignore */
          }
        });
        upstream.on('error', () => {
          try {
            client.close(1006);
          } catch {
            /* ignore */
          }
        });
        client.on('message', (data: RawData, isBinary: boolean) => {
          if (upstream.readyState === upstream.OPEN) upstream.send(data, { binary: isBinary });
        });
        client.on('close', () => {
          if (upstream.readyState !== upstream.CLOSED) upstream.close(1000);
        });
        client.on('error', () => upstream.terminate());
      });
    })();
  });

  return {
    clearContainer: (id: string) => jar.clear(sanitizeContainerId(id)),
    close: async () => {
      clearInterval(sweep);
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}

function finalOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function parseProxySpecLocal(spec: string): { host: string; port: number; userId?: string; password?: string } | null {
  try {
    const u = new URL(spec);
    if (!u.hostname) return null;
    return { host: u.hostname, port: Number(u.port) || 1080, userId: decodeURIComponent(u.username) || undefined, password: decodeURIComponent(u.password) || undefined };
  } catch {
    return null;
  }
}
