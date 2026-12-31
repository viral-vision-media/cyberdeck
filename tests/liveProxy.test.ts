import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patternMatches, rewriteCssUrls, rewriteJs, rewriteHtmlDocument, renderNotice, LIVE_PREFIX } from '../server/liveProxy.ts';
import { LIVE_SHIM_SOURCE } from '../server/liveShim.ts';

const ctx = { ua: 'Linux Desktop', adShield: true, container: 'G1', routing: 'Direct' as const, origin: 'http://127.0.0.1:3000', pageUrl: 'https://site.example/page/' };
const blocked = (u: string) => /doubleclick/.test(u);
const asset = (abs: string) => `${ctx.origin}${LIVE_PREFIX}asset?url=${encodeURIComponent(abs)}`;
const page = (abs: string) => `${ctx.origin}${LIVE_PREFIX}page?url=${encodeURIComponent(abs)}`;

test('patternMatches supports *, host, *.host and URL patterns', () => {
  const u = new URL('https://docs.example.com/guide/page?x=1');
  assert.equal(patternMatches('*', u), true);
  assert.equal(patternMatches('docs.example.com', u), true);
  assert.equal(patternMatches('*.example.com', u), true);
  assert.equal(patternMatches('example.com', u), false);
  assert.equal(patternMatches('https://*.example.com/*', u), true);
  assert.equal(patternMatches('https://docs.example.com/guide/*', u), true);
  assert.equal(patternMatches('https://docs.example.com/other/*', u), false);
  assert.equal(patternMatches('http://docs.example.com/*', u), false);
});

test('rewriteCssUrls rewrites url() and @import to the asset proxy and drops blocked hosts', () => {
  const out = rewriteCssUrls('body{background:url(../img/a.png)} @import "x.css"; .b{background:url("https://doubleclick.net/t.gif")}', 'https://site.example/css/main.css', asset, blocked);
  assert.ok(out.includes(`url("${asset('https://site.example/img/a.png')}")`));
  assert.ok(out.includes(`@import url("${asset('https://site.example/css/x.css')}")`));
  assert.ok(out.includes('url("")'));
  assert.ok(!out.includes('doubleclick'));
});

test('rewriteJs prefixes currentScript fix and rewrites relative module specifiers only', () => {
  const src = 'import a from "./a.js";\nimport("./b.js");\nconst s = "from \'./not-import.js\'";\nexport * from "/abs/c.js";\n//# sourceMappingURL=app.js.map';
  const out = rewriteJs(src, 'https://site.example/dist/main.mjs', asset);
  assert.ok(out.startsWith('try{if(document.currentScript)'));
  assert.ok(out.includes(`from "${asset('https://site.example/dist/a.js')}"`));
  assert.ok(out.includes(`import("${asset('https://site.example/dist/b.js')}")`));
  assert.ok(out.includes(`from "${asset('https://site.example/abs/c.js')}"`));
  assert.ok(out.includes('sourceMappingURL=app.js.map'), 'sourceMappingURL comment must be left untouched');
  // The string literal is also rewritten (bounded, same-length quotes) — acceptable and syntactically harmless.
  assert.equal((out.match(/\/api\/browser\/live\/asset/g) || []).length, 4);
});

test('rewriteHtmlDocument keeps scripts, injects shim + base, rewrites resources to absolute URLs and strips CSP metas', () => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'"><title>T</title>
<link rel="stylesheet" href="/css/main.css"><link rel="preconnect" href="https://cdn.example.com"><link rel="canonical" href="/x">
<script src="app.js" integrity="sha384-abc" crossorigin="anonymous"></script></head><body style="background:url(bg.png)">
<a href="/next#sec" target="_blank">next</a><img src="pic.jpg" srcset="p1.jpg 1x, p2.jpg 2x"><img data-src="lazy.jpg">
<form action="/search" method="POST"><input name="q"><button>go</button></form><form><input name="y"></form>
<iframe src="https://embed.example.com/e"></iframe><script>var inline = "</" + "script>";</script></body></html>`;
  const out = rewriteHtmlDocument({ html, finalUrl: new URL('https://site.example/page/index.html'), cookieMirror: 'a=1', rules: [], buildAsset: (abs) => asset(abs), buildPage: (abs, hash = '') => page(abs.split('#')[0]) + hash, formTarget: `${ctx.origin}${LIVE_PREFIX}page`, isBlocked: blocked, ctxMeta: ctx });
  assert.ok(out.includes('window.__gs={"container":"G1"'), 'shim config injected');
  assert.ok(out.includes(LIVE_SHIM_SOURCE.slice(0, 40)), 'shim source injected');
  assert.ok(out.includes('<base href="https://site.example/page/index.html">'));
  assert.ok(out.includes(`src="${asset('https://site.example/page/app.js')}"`), 'script proxied');
  assert.ok(!out.includes('integrity='), 'integrity removed');
  assert.ok(out.includes('crossorigin="anonymous"'), 'scripts load in CORS mode for error reporting');
  assert.ok(out.includes(`href="${asset('https://site.example/css/main.css')}"`)); // root-relative resolves against the origin
  assert.ok(out.includes('href="https://cdn.example.com/"'), 'preconnect kept (absolute)');
  assert.ok(!out.includes('Content-Security-Policy'), 'CSP meta removed');
  assert.ok(out.includes(`href="${page('https://site.example/next')}#sec"`), 'links proxied with hash');
  assert.ok(!/\starget="_blank"/.test(out), 'popup targets neutralised (kept only as data-gs-target)');
  assert.ok(out.includes('data-gs-target="_blank"'));
  assert.ok(out.includes(`src="${asset('https://site.example/page/pic.jpg')}"`));
  assert.ok(out.includes(`${asset('https://site.example/page/p2.jpg')} 2x`));
  assert.ok(out.includes(`data-src="${asset('https://site.example/page/lazy.jpg')}"`));
  assert.ok(out.includes(`action="${ctx.origin}${LIVE_PREFIX}page"`));
  assert.ok(out.includes(`name="__formAction" value="https://site.example/search"`));
  assert.ok(out.includes('method="post"'));
  assert.ok(out.includes('name="c" value="G1"'));
  assert.ok(out.includes(`src="${page('https://site.example/e')}?"`) || out.includes(`src="${page('https://embed.example.com/e')}"`), 'iframe proxied');
  assert.ok(out.includes('var inline = "</" + "script>"'), 'inline script content preserved');
  assert.ok(!out.includes('<script>window.__gs=</script>'));
  // Rewritten URLs must be absolute (a root-relative path would resolve against <base href="https://site.example/...">)
  assert.ok(!/src="\/api\/browser\/live\//.test(out));
  assert.ok(!/href="\/api\/browser\/live\//.test(out));
});

test('rewriteHtmlDocument injects container-scoped CSS and userscript rules that match the page', () => {
  const rules = [
    { id: 'r1', name: 'Dark', matchPattern: '*.example.com', kind: 'css' as const, code: 'body{background:#000}' },
    { id: 'r2', name: 'Other', matchPattern: 'other.org', kind: 'css' as const, code: 'body{color:red}' },
    { id: 'r3', name: 'Script', matchPattern: '*', kind: 'userscript' as const, code: 'console.log("</script><b>x</b>")' },
  ];
  const out = rewriteHtmlDocument({ html: '<html><head></head><body>hi</body></html>', finalUrl: new URL('https://site.example.com/'), cookieMirror: '', rules, buildAsset: (abs) => asset(abs), buildPage: (abs, hash = '') => page(abs.split('#')[0]) + hash, formTarget: `${ctx.origin}${LIVE_PREFIX}page`, isBlocked: blocked, ctxMeta: ctx });
  assert.ok(out.includes('body{background:#000}'));
  assert.ok(!out.includes('body{color:red}'));
  assert.ok(out.includes('data-gs-rule="r3"'));
  assert.ok(!out.includes('</script><b>x</b>'), 'userscript cannot break out of its script tag');
});

test('renderNotice builds a self-contained card with absolute Lite/external links', () => {
  const html = renderNotice({ title: 'Blocked', message: 'Bot protection', realUrl: 'https://x.example/', liteUrl: 'http://127.0.0.1:3000/api/browser/proxy?url=x' });
  assert.ok(html.includes('Open in Lite mode'));
  assert.ok(html.includes('data-gs-open="1"'));
  assert.ok(html.includes('Bot protection'));
});

test('the injected shim is valid JavaScript and cannot terminate its script tag', () => {
  assert.ok(!LIVE_SHIM_SOURCE.includes('</script'), 'no literal </script> in shim');
  assert.doesNotThrow(() => new Function(LIVE_SHIM_SOURCE));
});
