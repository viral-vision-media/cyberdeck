import type { BrowserSettings, BrowserTab, SearchEngineId } from '../types/cyberdeck';

export type EngineRuntime = 'web-preview' | 'android-webview' | 'linux-electron';

export interface NativeBridgeContract {
  runtime: 'android-webview' | 'linux-electron';
  version?: string;
  navigate?: (tabId: string, containerId: string, url: string) => Promise<void> | void;
  goBack?: (tabId: string) => Promise<void> | void;
  goForward?: (tabId: string) => Promise<void> | void;
  reload?: (tabId: string) => Promise<void> | void;
  setJavascriptEnabled?: (containerId: string, enabled: boolean) => Promise<void> | void;
  setUserAgent?: (tabId: string, userAgent: string) => Promise<void> | void;
  setProxy?: (containerId: string, routing: string) => Promise<void> | void;
  clearProfileData?: (containerId: string) => Promise<void> | void;
  injectUserscript?: (tabId: string, code: string, kind: 'css' | 'userscript') => Promise<void> | void;
  openDevTools?: (tabId: string) => Promise<void> | void;
  downloadUrl?: (url: string, filename: string, containerId: string) => Promise<void> | void;
  evaluateDom?: (tabId: string, expression: string) => Promise<unknown>;
}

declare global {
  interface Window {
    CyberdeckNative?: NativeBridgeContract;
  }
}

export function detectEngineRuntime(): EngineRuntime {
  if (typeof window === 'undefined') return 'web-preview';
  return window.CyberdeckNative?.runtime ?? 'web-preview';
}

export function getSearchUrl(engine: SearchEngineId, query: string): string {
  const q = encodeURIComponent(query.trim());
  switch (engine) {
    case 'google':
      return `https://www.google.com/search?q=${q}`;
    case 'brave':
      return `https://search.brave.com/search?q=${q}`;
    case 'startpage':
      return `https://www.startpage.com/do/search?q=${q}`;
    case 'duckduckgo':
    default:
      return `https://html.duckduckgo.com/html/?q=${q}`;
  }
}

export function getEngineBridge() {
  const native = typeof window !== 'undefined' ? window.CyberdeckNative : undefined;
  return {
    runtime: detectEngineRuntime(),
    connected: Boolean(native),
    version: native?.version ?? '1.0.0-web',
    navigate: (tab: BrowserTab, url: string) => native?.navigate?.(tab.id, tab.containerId, url),
    goBack: (tabId: string) => native?.goBack?.(tabId),
    goForward: (tabId: string) => native?.goForward?.(tabId),
    reload: (tabId: string) => native?.reload?.(tabId),
    setJavascriptEnabled: (containerId: string, enabled: boolean) =>
      native?.setJavascriptEnabled?.(containerId, enabled),
    setUserAgent: (tabId: string, userAgent: string) => native?.setUserAgent?.(tabId, userAgent),
    setProxy: (containerId: string, routing: string) => native?.setProxy?.(containerId, routing),
    clearProfileData: (containerId: string) => native?.clearProfileData?.(containerId),
    injectUserscript: (tabId: string, code: string, kind: 'css' | 'userscript') =>
      native?.injectUserscript?.(tabId, code, kind),
    openDevTools: (tabId: string) => native?.openDevTools?.(tabId),
    downloadUrl: (url: string, filename: string, containerId: string) =>
      native?.downloadUrl?.(url, filename, containerId),
    syncSettings: (settings: BrowserSettings, containerId: string) =>
      native?.setJavascriptEnabled?.(containerId, settings.javascriptEnabled),
  };
}

export const ANDROID_WEBVIEW_BRIDGE_SNIPPET = `// Android Kotlin (WebView + androidx.webkit.ProfileStore)
val profile = ProfileStore.getInstance().getOrCreateProfile(containerId)
val webView = WebView(context).apply {
  setProfile(profile.name) // Permanent isolated cookies & localStorage
  settings.javaScriptEnabled = jsEnabled
  settings.domStorageEnabled = true
  settings.databaseEnabled = true
  settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
  addJavascriptInterface(CyberdeckNativeBridge(this), "CyberdeckNative")
}
// Supports separate G1..G10, Facebook, Instagram sessions with zero auto-logout.`;

export const LINUX_ELECTRON_BRIDGE_SNIPPET = `// Linux Desktop (Electron persistent isolated session per containerId)
const { BrowserView, session } = require('electron');
function createContainerTab(win, containerId, url, prefs) {
  const ses = session.fromPartition(\`persist:cyberdeck_\${containerId}\`);
  ses.setUserAgent(prefs.userAgent);
  const view = new BrowserView({
    webPreferences: {
      session: ses,
      javascript: prefs.javascriptEnabled,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'cyberdeck-bridge.js'),
    },
  });
  win.addBrowserView(view);
  view.webContents.loadURL(url);
  return view;
}`;
