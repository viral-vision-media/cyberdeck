import { useEffect, useMemo, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  HardDrive,
  Pin,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { isMediaUrl, sanitizeHttpUrl } from '../lib/safety';
import type { ClipTag } from '../types/cyberdeck';

const TAG_FILTERS: Array<'All' | ClipTag> = ['All', 'URL', 'API Key', 'OTP', 'Code', 'Secret', 'Text'];

export function MemoryBankModule() {
  const {
    clips,
    addClip,
    removeClip,
    togglePinClip,
    clearClips,
    copyText,
    openTab,
    addOfflineDoc,
    sendToInspector,
    sendToMediaRipper,
    sendToCopilot,
    setActiveModule,
    notify,
  } = useDeck();

  const [filter, setFilter] = useState<'All' | ClipTag>('All');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [tick, setTick] = useState(Date.now());

  const hasTimedClips = useMemo(() => clips.some((c) => Boolean(c.expiresAt)), [clips]);

  useEffect(() => {
    if (!hasTimedClips) return;
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasTimedClips]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clips.filter((c) => {
      if (filter !== 'All' && c.tag !== filter) return false;
      if (q && !c.content.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [clips, filter, search]);

  const handleCapture = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        notify('Clipboard is empty.', 'info');
        return;
      }
      addClip(text);
      notify('Captured from clipboard.', 'success');
    } catch {
      notify('Clipboard permission blocked. Paste manually below.', 'warn');
    }
  };

  return (
    <div className="space-y-4">
      <div className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Paste URL, OTP code, API key, command, or text..."
            className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2.5 text-sm font-mono text-white outline-none focus:border-[#22D3EE]"
          />
          <button
            type="button"
            onClick={() => {
              if (!draft.trim()) return;
              addClip(draft);
              setDraft('');
              notify('Clip saved and auto-tagged.', 'success');
            }}
            className="px-4 py-2.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] rounded-lg whitespace-nowrap"
          >
            Save Clip
          </button>
          <button
            type="button"
            onClick={handleCapture}
            className="px-4 py-2.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <ClipboardPaste className="w-3.5 h-3.5" /> Capture
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#06080B] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
            {TAG_FILTERS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setFilter(tag)}
                className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                  filter === tag ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-[#5C6B80] tabular-nums">{clips.length}/20 slots</span>
            {filtered.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const txt = filtered
                    .map((c) => `[${c.tag}] (${new Date(c.createdAt).toLocaleString()})\n${c.content}`)
                    .join('\n\n---\n\n');
                  const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
                  const href = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = href;
                  a.download = `cyberdeck-clips-${new Date().toISOString().slice(0, 10)}.txt`;
                  a.click();
                  URL.revokeObjectURL(href);
                  notify(`Exported ${filtered.length} clip${filtered.length === 1 ? '' : 's'}.`, 'success');
                }}
                className="text-xs text-[#22D3EE] hover:underline whitespace-nowrap"
              >
                Export .txt
              </button>
            )}
            <button
              type="button"
              onClick={clearClips}
              className="text-xs text-[#8B9BB0] hover:text-[#EF4444] whitespace-nowrap"
            >
              Clear unpinned
            </button>
          </div>
        </div>
      </div>

      <div className="deck-surface rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#1E2736] flex items-center gap-2">
          <Search className="w-4 h-4 text-[#5C6B80]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clips..."
            className="flex-1 bg-transparent text-xs text-white outline-none"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5C6B80]">No clips match your filter.</div>
        ) : (
          <div className="divide-y divide-[#1E2736]">
            {filtered.map((clip) => {
              const sec = clip.expiresAt ? Math.max(0, Math.ceil((clip.expiresAt - tick) / 1000)) : null;
              return (
                <div key={clip.id} className="p-4 hover:bg-[#11161F] transition-colors">
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <div className="text-xs font-mono text-[#22D3EE]">
                      {clip.tag}
                      {sec !== null ? ` · auto-wipes in ${sec}s` : ''}
                      {clip.pinned ? ' · pinned' : ''}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => togglePinClip(clip.id)}
                        className={`p-1.5 rounded hover:bg-[#18202C] ${
                          clip.pinned ? 'text-[#22D3EE]' : 'text-[#5C6B80] hover:text-white'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(clip.content, 'Copied', false)}
                        className="p-1.5 text-[#8B9BB0] hover:text-white rounded hover:bg-[#18202C]"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeClip(clip.id)}
                        className="p-1.5 text-[#5C6B80] hover:text-[#EF4444] rounded hover:bg-[#18202C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <pre className="text-xs font-mono text-[#E6EDF3] whitespace-pre-wrap break-all">{clip.content}</pre>
                  <div className="flex flex-wrap gap-2 mt-2.5">
                    {clip.tag === 'URL' && sanitizeHttpUrl(clip.content) && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = sanitizeHttpUrl(clip.content);
                          if (!target) return;
                          openTab('G1', { title: new URL(target).hostname.replace(/^www\./, ''), url: target });
                          setActiveModule('ghostshell');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded hover:border-[#22D3EE]"
                      >
                        <ExternalLink className="w-3 h-3" /> Open in GhostShell
                      </button>
                    )}
                    {clip.tag === 'URL' && isMediaUrl(clip.content) && (
                      <button
                        type="button"
                        onClick={() => sendToMediaRipper(clip.content)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#22D3EE] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE]"
                      >
                        <Download className="w-3 h-3" /> Send to Media Ripper
                      </button>
                    )}
                    {clip.tag === 'URL' && (
                      <button
                        type="button"
                        onClick={() => sendToInspector(clip.content)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#F59E0B] bg-[#131922] border border-[#1E2736] rounded hover:border-[#F59E0B]"
                      >
                        <ShieldAlert className="w-3 h-3" /> Audit Headers
                      </button>
                    )}
                    {(clip.tag === 'Code' || clip.tag === 'Text') && (
                      <button
                        type="button"
                        onClick={() =>
                          addOfflineDoc({
                            title: clip.content.split(/\r?\n/)[0].slice(0, 42) || 'Clipped Reference',
                            category: clip.tag === 'Code' ? 'Linux' : 'Reference',
                            content: clip.content,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE]"
                      >
                        <HardDrive className="w-3 h-3" /> Save Doc
                      </button>
                    )}
                    {clip.tag === 'Code' && (
                      <button
                        type="button"
                        onClick={() => sendToCopilot(`Fix or explain this code:\n\n${clip.content}`, 'code')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#10B981] bg-[#131922] border border-[#1E2736] rounded hover:border-[#10B981]"
                      >
                        <Sparkles className="w-3 h-3" /> Ask Co-Pilot
                      </button>
                    )}
                    {clip.tag === 'API Key' && (
                      <button
                        type="button"
                        onClick={() => setActiveModule('blackbox')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#10B981] bg-[#131922] border border-[#1E2736] rounded hover:border-[#10B981]"
                      >
                        Store in Blackbox
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
