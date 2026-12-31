import { useEffect, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Download,
  Pin,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { isMediaUrl } from '../lib/safety';

export function ClipEdgeDrawer() {
  const {
    clipDrawerOpen,
    setClipDrawerOpen,
    clips,
    addClip,
    removeClip,
    togglePinClip,
    clearClips,
    copyText,
    sendToInspector,
    sendToMediaRipper,
    sendToCopilot,
    setActiveModule,
    notify,
  } = useDeck();

  const [manualText, setManualText] = useState('');
  const [tick, setTick] = useState(Date.now());

  useEffect(() => {
    if (!clipDrawerOpen) return;
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [clipDrawerOpen]);

  if (!clipDrawerOpen) return null;

  const handleReadClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        notify('Clipboard is empty.', 'info');
        return;
      }
      addClip(text);
      notify('Captured item into Memory Bank.', 'success');
    } catch {
      notify('Clipboard read blocked by browser. Paste into the box below.', 'warn');
    }
  };

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    addClip(manualText);
    setManualText('');
    notify('Saved to Memory Bank.', 'success');
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setClipDrawerOpen(false)} />
      <aside className="relative z-10 w-full max-w-sm h-full bg-[#0D1117] border-l border-[#1E2736] flex flex-col">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#1E2736]">
          <div>
            <h2 className="text-sm font-semibold text-white">Memory Bank</h2>
            <p className="text-xs text-[#8B9BB0] tabular-nums">{clips.length} / 20 encrypted clips</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={clearClips}
              className="px-2.5 py-1.5 text-xs text-[#8B9BB0] hover:text-white rounded-md hover:bg-[#18202C] transition-colors whitespace-nowrap"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setClipDrawerOpen(false)}
              className="p-2 text-[#8B9BB0] hover:text-white rounded-md hover:bg-[#18202C]"
              aria-label="Close Memory Bank"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveManual} className="p-3 border-b border-[#1E2736] space-y-2">
          <div className="flex gap-2">
            <input
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="Paste URL, API key, OTP, or snippet..."
              className="flex-1 min-w-0 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-[#E6EDF3] placeholder:text-[#5C6B80] focus:border-[#22D3EE] outline-none"
            />
            <button
              type="submit"
              className="px-3 py-2 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg hover:bg-[#38BDF8] transition-colors whitespace-nowrap shrink-0"
            >
              Save
            </button>
          </div>
          <button
            type="button"
            onClick={handleReadClipboard}
            className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:bg-[#18202C] transition-colors"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Capture System Clipboard
          </button>
        </form>

        <div className="flex-1 overflow-y-auto divide-y divide-[#1E2736]">
          {clips.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5C6B80]">
              Memory Bank is empty. Save or copy text to keep your last 20 items ready.
            </div>
          ) : (
            clips.map((clip) => {
              const remainingSec = clip.expiresAt ? Math.max(0, Math.ceil((clip.expiresAt - tick) / 1000)) : null;
              return (
                <div key={clip.id} className="p-3 hover:bg-[#11161F] transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-mono text-[#22D3EE]">
                      {clip.tag}
                      {remainingSec !== null ? ` · wipes in ${remainingSec}s` : ''}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => togglePinClip(clip.id)}
                        className={`p-1 rounded hover:bg-[#18202C] ${
                          clip.pinned ? 'text-[#22D3EE]' : 'text-[#5C6B80] hover:text-white'
                        }`}
                        title="Pin clip"
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(clip.content, 'Clip copied', false)}
                        className="p-1 text-[#8B9BB0] hover:text-white rounded hover:bg-[#18202C]"
                        title="Copy"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeClip(clip.id)}
                        className="p-1 text-[#5C6B80] hover:text-[#EF4444] rounded hover:bg-[#18202C]"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs font-mono text-[#E6EDF3] break-all line-clamp-3">{clip.content}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {clip.tag === 'URL' && isMediaUrl(clip.content) && (
                      <button
                        type="button"
                        onClick={() => sendToMediaRipper(clip.content)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#22D3EE] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE]"
                      >
                        <Download className="w-3 h-3" /> Rip Media
                      </button>
                    )}
                    {clip.tag === 'URL' && (
                      <button
                        type="button"
                        onClick={() => sendToInspector(clip.content)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#F59E0B] bg-[#131922] border border-[#1E2736] rounded hover:border-[#F59E0B]"
                      >
                        <ShieldAlert className="w-3 h-3" /> Audit URL
                      </button>
                    )}
                    {clip.tag === 'Code' && (
                      <button
                        type="button"
                        onClick={() => sendToCopilot(`Explain and improve this snippet:\n\n${clip.content}`, 'code')}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#10B981] bg-[#131922] border border-[#1E2736] rounded hover:border-[#10B981]"
                      >
                        <Sparkles className="w-3 h-3" /> AI Fix
                      </button>
                    )}
                    {clip.tag === 'API Key' && (
                      <button
                        type="button"
                        onClick={() => {
                          setClipDrawerOpen(false);
                          setActiveModule('blackbox');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#10B981] bg-[#131922] border border-[#1E2736] rounded hover:border-[#10B981]"
                      >
                        Save to Vault
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
