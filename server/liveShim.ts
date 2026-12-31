// GhostShell Live shim: injected as the first <script> into every proxied page so the
// site's JavaScript keeps working while it runs inside an opaque-origin sandbox frame.
// Goals: route fetch/XHR/WebSocket/workers through the proxy tunnel, keep link clicks,
// forms and history inside the proxy, emulate document.cookie/localStorage for the
// sandboxed origin, and report navigation/title to the GhostShell parent window.
// Plain ES2017 on purpose (no template literals, no optional chaining) so it parses
// everywhere including old Android WebViews. Keep "<\/script>" out of literal text.

export const LIVE_SHIM_SOURCE = String.raw`
(function () {
  'use strict';
  var cfg = window.__gs || {};
  // The frame is an opaque-origin sandbox, so location.origin is "null"; derive the app origin from the URL.
  var ORIGIN = String(cfg.origin || '');
  if (!ORIGIN) {
    try { ORIGIN = new URL(location.href).origin; } catch (e) { ORIGIN = ''; }
  }
  var PREFIX = ORIGIN + '/api/browser/live/';
  var CONTAINER = String(cfg.container || 'default');
  var UA = String(cfg.ua || 'Linux Desktop');
  var AD_SHIELD = cfg.adShield ? '1' : '0';
  var START_URL = String(cfg.url || location.href);
  var currentUrl = START_URL;
  var parentWin = null;
  try { parentWin = window.parent !== window ? window.parent : null; } catch (e) { parentWin = null; }

  function notify(msg) {
    if (!parentWin) return;
    try { parentWin.postMessage(Object.assign({ source: 'ghostshell-live' }, msg), ORIGIN); } catch (e) { /* ignore */ }
  }

  function abs(input) {
    try { return new URL(String(input), currentUrl).href; } catch (e) { return String(input); }
  }
  function isProxied(u) {
    return u.indexOf(ORIGIN + '/api/browser/live/') === 0;
  }
  function isTunnelable(u) {
    return /^https?:\/\//i.test(u) && !isProxied(u);
  }
  function pageUrl(u, hash) {
    var parsed;
    try { parsed = new URL(u); } catch (e) { return u; }
    var h = hash != null ? hash : parsed.hash;
    parsed.hash = '';
    return PREFIX + 'page?url=' + encodeURIComponent(parsed.href) + '&ua=' + encodeURIComponent(UA) +
      '&adShield=' + AD_SHIELD + '&c=' + encodeURIComponent(CONTAINER) + (h && h !== '#' ? '#' + h : '');
  }
  function assetUrl(u) {
    return PREFIX + 'asset?url=' + encodeURIComponent(u) + '&ua=' + encodeURIComponent(UA) +
      '&adShield=' + AD_SHIELD + '&c=' + encodeURIComponent(CONTAINER) + '&ref=' + encodeURIComponent(currentUrl);
  }
  function tunnelUrl(kind) {
    return PREFIX + kind + '?c=' + encodeURIComponent(CONTAINER) + '&adShield=' + AD_SHIELD +
      '&ua=' + encodeURIComponent(UA) + '&ref=' + encodeURIComponent(currentUrl);
  }
  function realUrlFromProxied(u) {
    try {
      var parsed = new URL(u, ORIGIN);
      if (parsed.searchParams.get('__formAction')) return parsed.searchParams.get('__formAction');
      if (parsed.searchParams.get('url')) return parsed.searchParams.get('url');
    } catch (e) { /* ignore */ }
    return u;
  }

  // ---- cookies (mirrored from the server-side per-container jar) ----
  var cookieMirror = String(cfg.cookies || '');
  function mergeCookieHeader(header) {
    if (!header) { cookieMirror = ''; return; }
    var map = {};
    cookieMirror.split('; ').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('=');
      if (i > 0) map[part.slice(0, i)] = part;
    });
    String(header).split('; ').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('=');
      if (i > 0) map[part.slice(0, i)] = part;
    });
    var out = [];
    Object.keys(map).forEach(function (k) { if (map[k]) out.push(map[k]); });
    cookieMirror = out.join('; ');
  }
  function postCookie(raw) {
    try {
      nativeFetch(tunnelUrl('cookies'), {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ container: CONTAINER, url: currentUrl, cookie: String(raw) })
      }).catch(function () { /* ignore */ });
    } catch (e) { /* ignore */ }
  }
  try {
    Object.defineProperty(Document.prototype, 'cookie', {
      configurable: true,
      get: function () { return cookieMirror; },
      set: function (value) {
        var raw = String(value);
        var first = raw.split(';')[0];
        var i = first.indexOf('=');
        if (i > 0) {
          var name = first.slice(0, i).trim();
          var keep = [];
          cookieMirror.split('; ').forEach(function (part) {
            if (!part) return;
            var j = part.indexOf('=');
            if (j > 0 && part.slice(0, j).trim() !== name) keep.push(part);
          });
          if (!/^\s*$/.test(first.slice(i + 1))) keep.push(name + '=' + first.slice(i + 1).trim());
          cookieMirror = keep.join('; ');
        }
        postCookie(raw);
      }
    });
  } catch (e) { /* ignore */ }

  // ---- storage polyfills for the opaque origin ----
  function MemoryStorage() {
    var m = new Map();
    return {
      get length() { return m.size; },
      key: function (i) { return Array.from(m.keys())[i] == null ? null : Array.from(m.keys())[i]; },
      getItem: function (k) { return m.has(String(k)) ? m.get(String(k)) : null; },
      setItem: function (k, v) { m.set(String(k), String(v)); },
      removeItem: function (k) { m.delete(String(k)); },
      clear: function () { m.clear(); }
    };
  }
  try {
    var ls = new MemoryStorage();
    var ss = new MemoryStorage();
    Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return ls; } });
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get: function () { return ss; } });
  } catch (e) { /* ignore */ }
  try {
    var idbStub = {
      open: function () {
        var req = { onsuccess: null, onerror: null, onupgradeneeded: null, result: null, error: null, readyState: 'pending' };
        setTimeout(function () {
          req.error = new Error('IndexedDB is not available inside GhostShell Live mode.');
          if (typeof req.onerror === 'function') req.onerror({ type: 'error', target: req });
        }, 0);
        return req;
      },
      deleteDatabase: function () {
        var req = { onsuccess: null, onerror: null, result: undefined };
        setTimeout(function () { if (typeof req.onsuccess === 'function') req.onsuccess({ type: 'success', target: req }); }, 0);
        return req;
      },
      cmp: function () { return 0; },
      databases: function () { return Promise.resolve([]); }
    };
    Object.defineProperty(window, 'indexedDB', { configurable: true, get: function () { return idbStub; } });
  } catch (e) { /* ignore */ }
  // Cache Storage throws in an opaque-origin sandbox; many SPAs (YouTube and friends) probe it at boot.
  try {
    var fakeCache = function () {
      var entries = new Map();
      return {
        match: function () { return Promise.resolve(undefined); },
        matchAll: function () { return Promise.resolve([]); },
        add: function (req) { entries.set(String(req), null); return Promise.resolve(); },
        addAll: function (reqs) { (reqs || []).forEach(function (r) { entries.set(String(r), null); }); return Promise.resolve(); },
        put: function (req) { entries.set(String(req), null); return Promise.resolve(); },
        delete: function () { return Promise.resolve(false); },
        keys: function () { return Promise.resolve([]); }
      };
    };
    var cachesStub = {
      open: function () { return Promise.resolve(fakeCache()); },
      keys: function () { return Promise.resolve([]); },
      has: function () { return Promise.resolve(false); },
      delete: function () { return Promise.resolve(false); },
      match: function () { return Promise.resolve(undefined); }
    };
    Object.defineProperty(window, 'caches', { configurable: true, get: function () { return cachesStub; } });
  } catch (e) { /* ignore */ }
  try {
    if (!window.crypto) window.crypto = {};
    if (!window.crypto.randomUUID) {
      Object.defineProperty(window.crypto, 'randomUUID', {
        configurable: true,
        value: function () {
          var bytes = new Uint8Array(16);
          window.crypto.getRandomValues(bytes);
          bytes[6] = (bytes[6] & 0x0f) | 0x40;
          bytes[8] = (bytes[8] & 0x3f) | 0x80;
          var hex = Array.prototype.map.call(bytes, function (b) { return (b + 0x100).toString(16).slice(1); }).join('');
          return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
        }
      });
    }
  } catch (e) { /* ignore */ }
  try {
    if (!window.Notification || window.Notification.permission === 'default') {
      var Notif = function () { throw new TypeError('Notifications are not available inside GhostShell Live mode.'); };
      Notif.permission = 'denied';
      Notif.requestPermission = function (cb) { if (typeof cb === 'function') setTimeout(function () { cb('denied'); }, 0); return Promise.resolve('denied'); };
      window.Notification = Notif;
    }
  } catch (e) { /* ignore */ }

  // ---- request body serialisation helper ----
  function serializeBody(body) {
    if (body == null) return Promise.resolve(null);
    if (typeof body === 'string') return Promise.resolve({ b64: null, text: body });
    try {
      var tmp = new Request('http://ghostshell.invalid/body', { method: 'POST', body: body });
      var ctype = tmp.headers.get('content-type');
      return tmp.arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf);
        var binary = '';
        var chunk = 0x8000;
        for (var i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return { b64: btoa(binary), text: null, contentType: ctype };
      });
    } catch (e) {
      return Promise.reject(e);
    }
  }

  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  function tunnelFetch(url, options, requestSource) {
    var opts = options || {};
    var headers = {};
    try {
      var sourceHeaders = opts.headers || (requestSource && requestSource.headers);
      if (sourceHeaders) new Headers(sourceHeaders).forEach(function (v, k) { headers[k] = v; });
    } catch (e) { /* ignore */ }
    var method = String(opts.method || (requestSource && requestSource.method) || 'GET').toUpperCase();
    var bodyPromise = serializeBody(opts.body != null ? opts.body : (requestSource && method !== 'GET' && method !== 'HEAD' ? requestSource.body : null));
    return bodyPromise.then(function (serialized) {
      if (serialized && serialized.contentType && !headers['content-type']) headers['content-type'] = serialized.contentType;
      var payload = {
        method: method,
        url: url,
        headers: headers,
        bodyB64: serialized ? serialized.b64 : null,
        bodyText: serialized ? serialized.text : null,
        container: CONTAINER,
        ref: currentUrl,
        adShield: AD_SHIELD === '1'
      };
      return nativeFetch(tunnelUrl('fetch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GS-Tunnel': '1' },
        body: JSON.stringify(payload),
        signal: opts.signal || undefined,
        credentials: 'omit'
      });
    }).then(function (resp) {
      return resp.json();
    }).then(function (result) {
      mergeCookieHeader(result.cookies);
      var status = Number(result.status) || 200;
      var init = { status: status === 0 ? 200 : status, statusText: result.statusText || '', headers: new Headers(result.headers || {}) };
      var body = null;
      if (result.bodyB64) {
        var binary = atob(result.bodyB64);
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        body = bytes;
      } else if (result.bodyText != null) {
        body = result.bodyText;
      }
      if (status === 204 || status === 205 || status === 304) body = null;
      var response = new Response(body, init);
      try {
        Object.defineProperty(response, 'url', { value: url, configurable: true });
        Object.defineProperty(response, 'redirected', { value: Boolean(result.redirected), configurable: true });
        Object.defineProperty(response, 'type', { value: 'basic', configurable: true });
      } catch (e) { /* ignore */ }
      return response;
    });
  }

  if (nativeFetch) {
    window.fetch = function (input, init) {
      var url;
      var opts = init || {};
      var isRequest = typeof Request !== 'undefined' && input instanceof Request;
      url = isRequest ? input.url : String(input);
      var resolved = abs(url);
      if (!isTunnelable(resolved)) return nativeFetch(input, init);
      return tunnelFetch(resolved, opts, isRequest ? input : null);
    };
  }

  // ---- XMLHttpRequest emulation over the tunnel ----
  var NativeXHR = window.XMLHttpRequest;
  if (NativeXHR) {
    var GhostXHR = function () {
      this._native = null;
      this._tunnel = false;
      this._aborted = false;
      this._method = 'GET';
      this._url = '';
      this._headers = {};
      this._responseHeaders = {};
      this._listeners = {};
      this.readyState = 0;
      this.status = 0;
      this.statusText = '';
      this.responseText = '';
      this.response = '';
      this.responseType = '';
      this.responseURL = '';
      this.timeout = 0;
      this.withCredentials = false;
      this.upload = { addEventListener: function () {}, removeEventListener: function () {} };
      this.onreadystatechange = null;
      this.onload = null;
      this.onerror = null;
      this.onabort = null;
      this.ontimeout = null;
      this.onloadstart = null;
      this.onloadend = null;
      this.onprogress = null;
    };
    GhostXHR.prototype.addEventListener = function (type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    };
    GhostXHR.prototype.removeEventListener = function (type, fn) {
      var list = this._listeners[type] || [];
      var i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
    GhostXHR.prototype._emit = function (type, event) {
      var evt = event || { type: type, target: this, currentTarget: this };
      var name = 'on' + type;
      if (typeof this[name] === 'function') { try { this[name].call(this, evt); } catch (e) { setTimeout(function () { throw e; }); } }
      (this._listeners[type] || []).slice().forEach(function (fn) { try { fn.call(this, evt); } catch (e) { setTimeout(function () { throw e; }); } }, this);
      if (type !== 'readystatechange' && typeof this.onreadystatechange === 'function') { try { this.onreadystatechange.call(this, evt); } catch (e) { setTimeout(function () { throw e; }); } }
    };
    GhostXHR.prototype._setReadyState = function (state) {
      this.readyState = state;
      this._emit('readystatechange');
    };
    GhostXHR.prototype.open = function (method, url, async) {
      this._method = String(method || 'GET').toUpperCase();
      this._url = String(url);
      var resolved = abs(this._url);
      this._tunnel = isTunnelable(resolved);
      this._aborted = false;
      if (!this._tunnel) {
        this._native = new NativeXHR();
        return this._native.open.apply(this._native, arguments);
      }
      this.readyState = 1;
      this._emit('readystatechange');
      return undefined;
    };
    GhostXHR.prototype.setRequestHeader = function (name, value) {
      if (this._native) return this._native.setRequestHeader.apply(this._native, arguments);
      this._headers[String(name).toLowerCase()] = String(value);
    };
    GhostXHR.prototype.getResponseHeader = function (name) {
      if (this._native) return this._native.getResponseHeader.apply(this._native, arguments);
      var key = String(name).toLowerCase();
      return Object.prototype.hasOwnProperty.call(this._responseHeaders, key) ? this._responseHeaders[key] : null;
    };
    GhostXHR.prototype.getAllResponseHeaders = function () {
      if (this._native) return this._native.getAllResponseHeaders.apply(this._native, arguments);
      var self = this;
      return Object.keys(this._responseHeaders).map(function (k) { return k + ': ' + self._responseHeaders[k]; }).join('\r\n') + '\r\n';
    };
    GhostXHR.prototype.abort = function () {
      if (this._native) return this._native.abort.apply(this._native, arguments);
      this._aborted = true;
      this._emit('abort');
      this._emit('loadend');
    };
    GhostXHR.prototype.overrideMimeType = function () { /* no-op */ };
    GhostXHR.prototype.send = function (body) {
      var self = this;
      if (this._native) {
        ['readystatechange', 'load', 'error', 'abort', 'timeout', 'loadstart', 'loadend', 'progress'].forEach(function (type) {
          self._native['on' + type] = function (evt) {
            self.readyState = self._native.readyState;
            self.status = self._native.status;
            self.statusText = self._native.statusText;
            self.responseURL = self._native.responseURL;
            self._responseHeaders = {};
            var all = self._native.getAllResponseHeaders() || '';
            all.split('\r\n').forEach(function (line) {
              var i = line.indexOf(':');
              if (i > 0) self._responseHeaders[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
            });
            try { self.responseText = self._native.responseText; } catch (e) { self.responseText = ''; }
            self.response = self._native.response;
            self._emit(type, evt);
          };
        });
        return this._native.send.apply(this._native, arguments);
      }
      if (!this._tunnel) return undefined;
      this._emit('loadstart');
      var url = abs(this._url);
      var method = this._method;
      var promise = tunnelFetch(url, { method: method, headers: this._headers, body: body }, null);
      if (this.timeout > 0) {
        promise = Promise.race([promise, new Promise(function (_, reject) {
          setTimeout(function () { reject(new Error('ghostshell-xhr-timeout')); }, self.timeout);
        })]);
      }
      promise.then(function (response) {
        if (self._aborted) return;
        self.status = response.status;
        self.statusText = response.statusText || '';
        self.responseURL = url;
        self._responseHeaders = {};
        response.headers.forEach(function (v, k) { self._responseHeaders[k] = v; });
        self._setReadyState(2);
        var type = self.responseType || '';
        var readPromise;
        if (type === 'arraybuffer') readPromise = response.arrayBuffer();
        else if (type === 'blob') readPromise = response.blob();
        else if (type === 'json') readPromise = response.text().then(function (t) { return t ? JSON.parse(t) : null; });
        else readPromise = response.text();
        return readPromise.then(function (parsed) {
          self._setReadyState(3);
          if (type === 'arraybuffer' || type === 'blob' || type === 'json') {
            self.response = parsed;
            self.responseText = type === 'json' ? JSON.stringify(parsed) : '';
          } else {
            self.responseText = parsed;
            self.response = parsed;
          }
          self._setReadyState(4);
          self._emit('load');
          self._emit('loadend');
        });
      }).catch(function (err) {
        if (self._aborted) return;
        if (err && err.message === 'ghostshell-xhr-timeout') { self._emit('timeout'); }
        else { self._emit('error'); }
        self._emit('loadend');
      });
      return undefined;
    };
    GhostXHR.prototype.DONE = 4;
    GhostXHR.UNSENT = 0;
    GhostXHR.OPENED = 1;
    GhostXHR.HEADERS_RECEIVED = 2;
    GhostXHR.LOADING = 3;
    window.XMLHttpRequest = GhostXHR;
  }

  // ---- WebSocket via the same-origin relay ----
  var NativeWebSocket = window.WebSocket;
  if (NativeWebSocket) {
    var GhostWebSocket = function (url, protocols) {
      var resolved = abs(url);
      var target = resolved;
      if (!/^wss?:\/\//i.test(resolved)) {
        if (/^https?:\/\//i.test(resolved)) target = resolved.replace(/^http/i, 'ws');
        else target = null;
      }
      var wsUrl = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host +
        '/api/browser/live/ws?url=' + encodeURIComponent(target || resolved) + '&c=' + encodeURIComponent(CONTAINER) +
        '&ua=' + encodeURIComponent(UA);
      var socket = protocols !== undefined ? new NativeWebSocket(wsUrl, protocols) : new NativeWebSocket(wsUrl);
      var self = this;
      this._socket = socket;
      this.url = resolved;
      this.protocol = '';
      this.extensions = '';
      this.binaryType = socket.binaryType || 'blob';
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      this._listeners = {};
      socket.onopen = function (e) { self.protocol = socket.protocol || ''; if (typeof self.onopen === 'function') self.onopen.call(self, e); emitAll('open', e); };
      socket.onmessage = function (e) { if (typeof self.onmessage === 'function') self.onmessage.call(self, e); emitAll('message', e); };
      socket.onerror = function (e) { if (typeof self.onerror === 'function') self.onerror.call(self, e); emitAll('error', e); };
      socket.onclose = function (e) {
        self.readyState = 3;
        var evt = { type: 'close', target: self, code: e.code, reason: e.reason, wasClean: e.wasClean };
        if (typeof self.onclose === 'function') self.onclose.call(self, evt);
        emitAll('close', evt);
      };
      function emitAll(type, e) {
        (self._listeners[type] || []).slice().forEach(function (fn) { try { fn.call(self, e); } catch (err) { setTimeout(function () { throw err; }); } });
      }
      this.addEventListener = function (type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); };
      this.removeEventListener = function (type, fn) { var l = this._listeners[type] || []; var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
      this.send = function (data) { return socket.send(data); };
      this.close = function (code, reason) { return socket.close(code, reason); };
    };
    GhostWebSocket.CONNECTING = 0;
    GhostWebSocket.OPEN = 1;
    GhostWebSocket.CLOSING = 2;
    GhostWebSocket.CLOSED = 3;
    Object.defineProperty(GhostWebSocket.prototype, 'readyState', {
      get: function () { return this._socket ? this._socket.readyState : 0; },
      configurable: true
    });
    window.WebSocket = GhostWebSocket;
  }

  // ---- misc network APIs ----
  if (navigator.sendBeacon) {
    var nativeBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      var resolved = abs(url);
      if (!isTunnelable(resolved)) return nativeBeacon(url, data);
      tunnelFetch(resolved, { method: 'POST', body: data }).catch(function () { /* ignore */ });
      return true;
    };
  }
  var NativeWorker = window.Worker;
  if (NativeWorker) {
    window.Worker = function (url, options) {
      if (typeof url !== 'string' || /^(blob:|data:)/i.test(url) || isProxied(abs(url))) return new NativeWorker(url, options);
      var loader = 'importScripts(' + JSON.stringify(assetUrl(abs(url))) + ');';
      var blob = new Blob([loader], { type: 'text/javascript' });
      return new NativeWorker(URL.createObjectURL(blob), options);
    };
    window.Worker.prototype = NativeWorker.prototype;
  }
  window.open = function (url) {
    if (url) notify({ type: 'open', url: realUrlFromProxied(abs(url)) });
    return null;
  };

  // ---- history: keep SPA routing inside the proxy ----
  var nativePush = history.pushState.bind(history);
  var nativeReplace = history.replaceState.bind(history);
  history.pushState = function (state, title, url) {
    var target = url == null ? currentUrl : abs(url);
    var nav = isTunnelable(target) ? pageUrl(target, '') : (url == null ? undefined : url);
    var result = nav === undefined ? nativePush(state, title) : nativePush(state, title, nav);
    currentUrl = target;
    notify({ type: 'nav', url: target, title: document.title });
    return result;
  };
  history.replaceState = function (state, title, url) {
    var target = url == null ? currentUrl : abs(url);
    var nav = isTunnelable(target) ? pageUrl(target, '') : (url == null ? undefined : url);
    var result = nav === undefined ? nativeReplace(state, title) : nativeReplace(state, title, nav);
    currentUrl = target;
    notify({ type: 'nav', url: target, title: document.title });
    return result;
  };

  // ---- dynamically inserted scripts / stylesheets / iframes go through the proxy ----
  // Many bundlers create <script src="https://site/chunk.js"> at runtime; loaded directly those are
  // cross-origin (module scripts are blocked outright) and their relative imports would miss the proxy.
  function patchSrcSetter(Ctor, prop, wrap) {
    if (!Ctor || !Ctor.prototype) return;
    var desc = Object.getOwnPropertyDescriptor(Ctor.prototype, prop);
    if (!desc || !desc.set || !desc.get) return;
    Object.defineProperty(Ctor.prototype, prop, {
      configurable: true,
      enumerable: desc.enumerable,
      get: desc.get,
      set: function (value) {
        try {
          var wrapped = wrap(String(value), this);
          if (wrapped !== null) value = wrapped;
        } catch (e) { /* keep original */ }
        desc.set.call(this, value);
      }
    });
  }
  function wrapDynamicUrl(raw, el, kind) {
    if (!raw || /^(data:|blob:|about:|javascript:)/i.test(raw) || isProxied(abs(raw))) return null;
    var resolved = abs(raw);
    if (!isTunnelable(resolved)) return null;
    var attr = el.getAttribute && el.getAttribute(kind === 'script' ? 'src' : 'href');
    if (attr && isProxied(abs(attr))) return null;
    if (kind === 'script') return assetUrl(resolved);
    if (kind === 'link') return assetUrl(resolved);
    return pageUrl(resolved, new URL(resolved).hash);
  }
  patchSrcSetter(window.HTMLScriptElement, 'src', function (v, el) { return wrapDynamicUrl(v, el, 'script'); });
  patchSrcSetter(window.HTMLLinkElement, 'href', function (v, el) { return wrapDynamicUrl(v, el, 'link'); });
  patchSrcSetter(window.HTMLIFrameElement, 'src', function (v, el) { return wrapDynamicUrl(v, el, 'iframe'); });
  var nativeSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    var lower = String(name).toLowerCase();
    if (lower === 'src' && this.tagName === 'SCRIPT') {
      var w1 = wrapDynamicUrl(String(value), this, 'script');
      if (w1 !== null) value = w1;
    } else if (lower === 'href' && this.tagName === 'LINK') {
      var rel = (this.getAttribute('rel') || '').toLowerCase();
      if (rel.indexOf('stylesheet') >= 0) {
        var w2 = wrapDynamicUrl(String(value), this, 'link');
        if (w2 !== null) value = w2;
      }
    } else if (lower === 'src' && this.tagName === 'IFRAME') {
      var w3 = wrapDynamicUrl(String(value), this, 'iframe');
      if (w3 !== null) value = w3;
    }
    return nativeSetAttribute.call(this, name, value);
  };

  // ---- link clicks ----
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var el = e.target;
    var a = el && el.closest ? el.closest('a[href]') : null;
    if (!a) return;
    var raw = a.getAttribute('href') || '';
    if (!raw || raw.charAt(0) === '#' || /^(javascript:|mailto:|tel:|sms:|data:|blob:)/i.test(raw)) return;
    var target = (a.getAttribute('target') || '').toLowerCase();
    var resolved = abs(raw);
    if (a.hasAttribute('download')) return;
    if (target && target !== '_self') {
      e.preventDefault();
      notify({ type: 'open', url: realUrlFromProxied(resolved) });
      return;
    }
    if (isTunnelable(resolved)) {
      e.preventDefault();
      var parsed = new URL(resolved);
      var h = parsed.hash;
      location.href = pageUrl(resolved, h);
    }
  }, true);

  // ---- forms (bubble phase so site handlers that call preventDefault keep working) ----
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!(form instanceof HTMLFormElement) || e.defaultPrevented) return;
    var rawAction = form.getAttribute('action') || currentUrl;
    var action = abs(rawAction);
    if (!isTunnelable(action)) return;
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    e.preventDefault();
    var fd = new FormData(form);
    if (method === 'get') {
      var u = new URL(action);
      fd.forEach(function (v, k) { u.searchParams.append(k, v); });
      location.href = pageUrl(u.href, u.hash);
      return;
    }
    serializeBody(fd).then(function (serialized) {
      var ctype = serialized.contentType || 'application/x-www-form-urlencoded';
      var b64 = serialized.b64 || btoa(serialized.text || '');
      location.href = PREFIX + 'page?url=' + encodeURIComponent(action) + '&__method=POST&__ctype=' +
        encodeURIComponent(ctype) + '&__body=' + encodeURIComponent(b64) + '&ua=' + encodeURIComponent(UA) +
        '&adShield=' + AD_SHIELD + '&c=' + encodeURIComponent(CONTAINER);
    });
  }, false);

  // ---- diagnostics: record page errors and forward them to the GhostShell parent (DevTools > Page console) ----
  var consoleSent = 0;
  function reportDiag(level, text, url, line) {
    try {
      if (!window.__gsErrors) window.__gsErrors = [];
      var entry = { level: level, text: String(text).slice(0, 300), url: url ? String(url).slice(0, 200) : '', line: line || 0, at: Date.now() };
      window.__gsErrors.push(entry);
      if (window.__gsErrors.length > 100) window.__gsErrors.shift();
      if (consoleSent < 60) {
        consoleSent += 1;
        notify({ type: 'console', level: level, text: entry.text, url: entry.url, line: entry.line });
      }
    } catch (e) { /* ignore */ }
  }
  window.addEventListener('error', function (e) {
    reportDiag('error', (e && e.message) || 'Script error', e && e.filename, e && e.lineno);
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    reportDiag('error', 'Unhandled promise rejection: ' + (r && r.message ? r.message : String(r)), '', 0);
  });
  var nativeConsoleError = console.error;
  console.error = function () {
    try { reportDiag('warn', Array.prototype.map.call(arguments, function (a) { return a && a.message ? a.message : String(a); }).join(' ').slice(0, 300), '', 0); } catch (e) { /* ignore */ }
    return nativeConsoleError.apply(console, arguments);
  };

  // ---- title / readiness reporting ----
  try {
    var reportTitle = function () { notify({ type: 'title', title: document.title || '', url: currentUrl }); };
    var scheduleReport = null;
    var observer = new MutationObserver(function () {
      if (scheduleReport) clearTimeout(scheduleReport);
      scheduleReport = setTimeout(reportTitle, 150);
    });
    observer.observe(document.documentElement || document, { childList: true, subtree: true, characterData: true });
    window.addEventListener('load', function () { reportTitle(); notify({ type: 'loaded', url: currentUrl }); });
  } catch (e) { /* ignore */ }

  // ---- commands from the GhostShell parent (find in page, fill a saved login) ----
  // Only the embedding parent may talk to us; the page itself can only see what the user explicitly sends.
  function setValue(el, value) {
    var proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value); else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function visible(el) {
    if (!el || el.disabled) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function autofill(user, pass) {
    var inputs = Array.prototype.slice.call(document.querySelectorAll('input, textarea'));
    var pw = null;
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      var ac = (el.getAttribute('autocomplete') || '').toLowerCase();
      if (el.type === 'password' || ac === 'current-password') { if (visible(el)) { pw = el; break; } }
    }
    if (!pw) return { ok: false, message: 'No password field found on this page' };
    var filledUser = false;
    if (user) {
      var idx = inputs.indexOf(pw);
      for (var j = idx - 1; j >= 0 && j >= idx - 6; j--) {
        var cand = inputs[j];
        if (cand.type === 'password' || cand.type === 'hidden' || !visible(cand)) continue;
        var cac = (cand.getAttribute('autocomplete') || '').toLowerCase();
        var name = ((cand.getAttribute('name') || '') + ' ' + (cand.getAttribute('id') || '') + ' ' + cac).toLowerCase();
        if (cand.type === 'text' || cand.type === 'email' || cand.type === 'tel' || cac === 'username' || /user|login|email|account/.test(name)) {
          setValue(cand, user);
          filledUser = true;
          break;
        }
      }
      if (!filledUser) {
        for (var k = idx - 1; k >= 0 && k >= idx - 6; k--) {
          var any = inputs[k];
          if (any.type !== 'password' && any.type !== 'hidden' && visible(any)) { setValue(any, user); filledUser = true; break; }
        }
      }
    }
    setValue(pw, pass || '');
    try { pw.focus(); } catch (e) { /* ignore */ }
    return { ok: true, message: filledUser ? 'Username and password filled' : 'Password filled' };
  }
  window.addEventListener('message', function (e) {
    try {
      if (e.source !== window.parent) return;
      var d = e.data;
      if (!d || typeof d !== 'object' || d.source !== 'ghostshell-cmd') return;
      var reply = function (r) { try { parent.postMessage(Object.assign({ source: 'ghostshell-live', type: 'cmd-result', id: d.id, cmd: d.cmd }, r), '*'); } catch (err) { /* ignore */ } };
      if (d.cmd === 'find') {
        var found = false;
        try { found = d.text ? window.find(String(d.text).slice(0, 500), false, false, true, false, true, false) : false; } catch (err) { found = false; }
        reply({ ok: true, found: found });
      } else if (d.cmd === 'autofill') {
        reply(autofill(String(d.user || '').slice(0, 500), String(d.pass || '').slice(0, 500)));
      }
    } catch (err) { /* ignore */ }
  });

  notify({ type: 'ready', url: currentUrl, title: document.title || '' });
})();
`;
