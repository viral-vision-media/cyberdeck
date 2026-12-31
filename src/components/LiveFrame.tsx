import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, RotateCw, ShieldAlert } from 'lucide-react';

export interface LiveFrameProps {
  /** Mount key is controlled by the parent; `src` is captured once per mount so URL updates from the frame never re-navigate. */
  src: string;
  title: string;
  zoomClass: string;
  loading: boolean;
  onNav: (url: string, title: string) => void;
  onOpen: (url: string) => void;
  onReady: () => void;
  onLite: () => void;
  onConsole?: (entry: { level: string; text: string; url: string; line: number }) => void;
  realUrl: string;
  /** Command to send into the page (find in page, fill a saved login). Change `id` to re-send. */
  command?: LiveCommand | null;
  onCommandResult?: (result: LiveCommandResult) => void;
}

export interface LiveCommand {
  id: number;
  cmd: 'find' | 'autofill';
  text?: string;
  user?: string;
  pass?: string;
}

export interface LiveCommandResult {
  id: number;
  cmd: string;
  ok: boolean;
  found?: boolean;
  message?: string;
}

type LiveMessage = { source: 'ghostshell-live'; type: string; url?: unknown; title?: unknown; level?: unknown; text?: unknown; line?: unknown; id?: unknown; cmd?: unknown; found?: unknown; message?: unknown; ok?: unknown };

const BREAKOUT_TIMEOUT_MS = 6000;

/**
 * Sandboxed, JavaScript-capable web view. The frame has an opaque origin (no
 * allow-same-origin) so remote sites can never touch the Cyberdeck app origin;
 * the injected shim reports navigation, titles and pop-out requests via postMessage.
 */
export function LiveFrame({ src, title, zoomClass, loading, onNav, onOpen, onReady, onLite, onConsole, realUrl, command, onCommandResult }: LiveFrameProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [mountedSrc] = useState(src);
  const [sawMessage, setSawMessage] = useState(false);
  const [breakout, setBreakout] = useState(false);
  const [frameError, setFrameError] = useState('');
  const callbacks = useRef({ onNav, onOpen, onReady, onConsole, onCommandResult });
  callbacks.current = { onNav, onOpen, onReady, onConsole, onCommandResult };
  const sentCommands = useRef(new Set<number>());
  const gotMessage = useRef(false);

  useEffect(() => {
    gotMessage.current = false;
    setSawMessage(false);
    setBreakout(false);
    setFrameError('');
    const breakoutTimer = window.setTimeout(() => {
      // No shim message at all means the frame either left the proxy (e.g. a script-driven
      // location change) or the site refused to render. Offer explicit recovery.
      if (!gotMessage.current) setBreakout(true);
    }, BREAKOUT_TIMEOUT_MS);
    const onMessage = (event: MessageEvent<LiveMessage>) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || data.source !== 'ghostshell-live') return;
      gotMessage.current = true;
      if (typeof data.url === 'string' && !/^https?:\/\//i.test(data.url)) data.url = undefined;
      const url = typeof data.url === 'string' ? data.url.slice(0, 2048) : '';
      const msgTitle = typeof data.title === 'string' ? data.title.slice(0, 200) : '';
      switch (data.type) {
        case 'ready':
        case 'loaded':
        case 'title':
          setSawMessage(true);
          setBreakout(false);
          if (url || msgTitle) callbacks.current.onNav(url, msgTitle);
          callbacks.current.onReady();
          break;
        case 'nav':
          if (url) callbacks.current.onNav(url, msgTitle);
          break;
        case 'open':
          if (url) callbacks.current.onOpen(url);
          break;
        case 'notice':
          setFrameError('notice');
          break;
        case 'cmd-result':
          callbacks.current.onCommandResult?.({
            id: Number(data.id) || 0,
            cmd: String(data.cmd || ''),
            ok: data.ok === true,
            found: data.found === true,
            message: typeof data.message === 'string' ? data.message.slice(0, 300) : undefined,
          });
          break;
        case 'console':
          callbacks.current.onConsole?.({
            level: String(data.level || 'info'),
            text: typeof data.text === 'string' ? data.text.slice(0, 300) : '',
            url,
            line: Number(data.line) || 0,
          });
          break;
        default:
          break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(breakoutTimer);
    };
    // Only re-run when the frame is remounted (key) or its src changes via a full remount.
  }, [mountedSrc]);

  // Deliver each command exactly once to the current frame document.
  useEffect(() => {
    if (!command || sentCommands.current.has(command.id)) return;
    const win = frameRef.current?.contentWindow;
    if (!win) return;
    sentCommands.current.add(command.id);
    win.postMessage({ source: 'ghostshell-cmd', ...command }, '*');
  }, [command]);

  return (
    <div className="relative w-full h-full flex flex-col bg-[#080B10]">
      {loading && !sawMessage && !breakout && (
        <div className="absolute inset-x-0 top-0 z-10 h-1 bg-[#0D1117] overflow-hidden">
          <div className="h-full w-1/3 bg-[#22D3EE] animate-pulse" />
        </div>
      )}
      <iframe
        ref={frameRef}
        src={mountedSrc}
        title={`Live web view for ${title}`}
        sandbox="allow-scripts allow-forms allow-modals allow-downloads allow-pointer-lock"
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture; screen-wake-lock; clipboard-write"
        referrerPolicy="no-referrer"
        className={`w-full flex-1 border-0 bg-white ${zoomClass}`}
      />
      {breakout && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-[#080B10]/95">
          <div className="max-w-md w-full p-5 rounded-xl border border-[#1E2736] bg-[#0D1117] text-center">
            <ShieldAlert className="w-6 h-6 mx-auto text-[#FACC15] mb-3" />
            <h3 className="text-sm font-semibold text-white mb-1">This page left the proxy or did not finish loading</h3>
            <p className="text-xs text-[#8B9BB0] leading-relaxed mb-4">
              Some sites navigate themselves away from proxied addresses or block embedded rendering. Reload, switch to the script-free
              Lite view, or open the page in a regular browser tab.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('ghostshell:reload-live'))}
                className="px-3 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg inline-flex items-center gap-1.5"
              >
                <RotateCw className="w-3.5 h-3.5" /> Reload
              </button>
              <button type="button" onClick={onLite} className="px-3 py-1.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE]">
                Open in Lite mode
              </button>
              {realUrl && (
                <a
                  href={realUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open externally
                </a>
              )}
            </div>
          </div>
        </div>
      )}
      {loading && sawMessage && !breakout && (
        <div className="absolute bottom-3 right-3 z-10 px-2.5 py-1.5 rounded-md bg-[#0D1117]/85 border border-[#1E2736] text-[11px] text-[#8B9BB0] inline-flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin text-[#22D3EE]" /> loading
        </div>
      )}
      {frameError === 'notice' && !breakout && null}
    </div>
  );
}
