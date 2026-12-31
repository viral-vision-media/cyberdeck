import { useMemo, useRef, useState } from 'react';
import { Copy, Download, Plus, Search, Trash2, Upload } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import type { OfflineDoc } from '../types/cyberdeck';

export function BlackoutCoreModule() {
  const {
    offlineDocs,
    addOfflineDoc,
    removeOfflineDoc,
    wipeLocalData,
    vaultSessionOnly,
    exportDeckBackup,
    importDeckBackup,
    copyText,
    notify,
  } = useDeck();

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(offlineDocs[0]?.id ?? '');
  const [showNew, setShowNew] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docCat, setDocCat] = useState<OfflineDoc['category']>('Linux');
  const [docContent, setDocContent] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return offlineDocs.filter((d) => {
      if (!q) return true;
      return d.title.toLowerCase().includes(q) || d.category.toLowerCase().includes(q) || d.content.toLowerCase().includes(q);
    });
  }, [offlineDocs, search]);

  const activeDoc = offlineDocs.find((d) => d.id === selectedId) ?? filtered[0] ?? null;

  const handleExportDeck = () => {
    const json = exportDeckBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `cyberdeck-backup-${new Date().toISOString().slice(0, 10)}.deck`;
    a.click();
    URL.revokeObjectURL(href);
    notify('Exported encrypted .deck backup file.', 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importDeckBackup(text);
      notify(res.message, res.ok ? 'success' : 'error');
    } catch {
      notify('Could not read backup file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-5">
      {/* .deck Encrypted Backup Bar */}
      <div className="deck-surface rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">.deck Workspace Backup</h2>
          <p className="text-xs text-[#8B9BB0] mt-0.5">
            Exports containers, bookmarks, macros, history and offline docs in plain text, plus the AES-256 ciphertext of your
            vault{vaultSessionOnly ? ' — a RAM-only session vault is NOT included; encrypt it first' : ''}. Store the file as carefully as your vault.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportDeck}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export .deck
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded-lg whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" /> Restore
          </button>
          {!confirmWipe ? (
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="h-9 px-3 text-xs font-medium text-[#FCA5A5] bg-[#1D1215] border border-[#3B1D22] hover:border-[#EF4444] rounded-lg whitespace-nowrap"
            >
              Wipe Local
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm('Erase every workspace, vault and clip stored in this browser? This cannot be undone.')) return;
                  wipeLocalData();
                  localStorage.removeItem('cyberdeck.scratchpad.v1');
                  window.location.reload();
                }}
                className="h-9 px-3 text-xs font-medium bg-[#EF4444] text-white rounded-lg whitespace-nowrap"
              >
                Confirm Wipe
              </button>
              <button
                type="button"
                onClick={() => setConfirmWipe(false)}
                className="h-9 px-2.5 text-xs text-[#8B9BB0] hover:text-white"
              >
                Cancel
              </button>
            </div>
          )}
          <input ref={fileRef} type="file" accept=".deck,.json" onChange={handleImportFile} className="hidden" />
        </div>
      </div>

      {/* Offline Archive Browser */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5 deck-surface rounded-xl overflow-hidden">
          <div className="p-3 border-b border-[#1E2736] flex items-center gap-2">
            <Search className="w-4 h-4 text-[#5C6B80]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search offline docs..."
              className="flex-1 bg-transparent text-xs text-white outline-none"
            />
            <button
              type="button"
              onClick={() => setShowNew((s) => !s)}
              className="p-1.5 text-[#22D3EE] hover:bg-[#132230] rounded"
              title="Add offline doc"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {showNew && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!docTitle.trim() || !docContent.trim()) return;
                addOfflineDoc({ title: docTitle.trim(), category: docCat, content: docContent.trim() });
                setDocTitle('');
                setDocContent('');
                setShowNew(false);
              }}
              className="p-3 border-b border-[#1E2736] bg-[#0A0E14] space-y-2"
            >
              <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Guide title" className="w-full bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 text-xs text-white outline-none" required />
              <select value={docCat} onChange={(e) => setDocCat(e.target.value as OfflineDoc['category'])} className="w-full bg-[#06080B] border border-[#1E2736] rounded px-2.5 py-1.5 text-xs text-white outline-none">
                <option>Linux</option>
                <option>Termux</option>
                <option>Networking</option>
                <option>Security</option>
                <option>Crypto</option>
                <option>Reference</option>
              </select>
              <textarea value={docContent} onChange={(e) => setDocContent(e.target.value)} placeholder="Reference text or commands..." rows={3} className="w-full bg-[#06080B] border border-[#1E2736] rounded p-2.5 text-xs font-mono text-white outline-none" required />
              <button type="submit" className="w-full py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded">Save Locally</button>
            </form>
          )}

          <div className="divide-y divide-[#1E2736] max-h-[420px] overflow-y-auto">
            {filtered.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setSelectedId(doc.id)}
                className={`w-full px-4 py-3 text-left transition-colors ${
                  activeDoc?.id === doc.id ? 'bg-[#131D29] text-white' : 'hover:bg-[#11161F] text-[#C9D4E0]'
                }`}
              >
                <div className="text-xs font-mono text-[#22D3EE]">{doc.category}</div>
                <div className="text-sm font-medium truncate mt-0.5">{doc.title}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 deck-surface rounded-xl overflow-hidden">
          {activeDoc ? (
            <>
              <div className="px-4 py-3 border-b border-[#1E2736] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-[#22D3EE]">{activeDoc.category}</div>
                  <h3 className="text-sm font-semibold text-white truncate">{activeDoc.title}</h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyText(activeDoc.content, 'Document copied')}
                    className="px-2.5 py-1.5 text-xs text-[#22D3EE] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE] inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Delete offline document "${activeDoc.title}"?`)) removeOfflineDoc(activeDoc.id);
                    }}
                    className="p-1.5 text-[#5C6B80] hover:text-[#EF4444]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <pre className="p-4 bg-[#06080B] text-xs font-mono text-[#D0D9E4] overflow-x-auto leading-relaxed whitespace-pre-wrap min-h-[280px]">
                {activeDoc.content}
              </pre>
            </>
          ) : (
            <div className="p-10 text-center text-xs text-[#5C6B80]">Select a document from the offline archive.</div>
          )}
        </div>
      </div>
    </div>
  );
}
