import { useState } from 'react';
import {
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  Flame,
  HardDrive,
  Loader2,
  Plus,
  Search,
  Share2,
  Sparkles,
  Table2,
  Tag,
  Trash2,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { SocialStudioPanel } from '../components/SocialStudioPanel';
import { sanitizeHttpUrl } from '../lib/safety';

interface TrendingItem {
  id: string;
  title: string;
  url: string;
  score: number;
  subtitle: string;
  source: string;
  commentsUrl: string;
}

interface PageMetadataResult {
  url: string;
  canonical: string;
  siteName: string;
  title: string;
  description: string;
  image: string;
  author: string;
  keywords: string;
  hashtags: string[];
  mentions: string[];
  jsonLd: string[];
}

interface ExtractedSource {
  id: string;
  url: string;
  hostname: string;
  status: number;
  latencyMs: number;
  title: string;
  description: string;
  headings: Array<{ level: number; text: string }>;
  text: string;
  wordCount: number;
  links: string[];
  emails: string[];
  selected: boolean;
  isNote?: boolean;
}

export function ResearchLabModule() {
  const { sendToLeads, sendToCopilot, openTab, addOfflineDoc, copyText, notify } = useDeck();

  const [labView, setLabView] = useState<'scraper' | 'trending' | 'meta' | 'social'>('scraper');
  const [urlInput, setUrlInput] = useState('');
  const [batchMode, setBatchMode] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState('');

  const [sources, setSources] = useState<ExtractedSource[]>([]);
  const [sourceFilter, setSourceFilter] = useState('');
  const [activeId, setActiveId] = useState<string>('');
  const [detailTab, setDetailTab] = useState<'text' | 'outline' | 'links' | 'emails'>('text');

  // Trending state (100% live public APIs)
  const [trendSource, setTrendSource] = useState<'hn' | 'github' | 'reddit'>('hn');
  const [trendTopic, setTrendTopic] = useState('technology');
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState('');
  const [trendItems, setTrendItems] = useState<TrendingItem[]>([]);

  // Metadata / Caption Inspector state
  const [metaUrl, setMetaUrl] = useState('');
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState('');
  const [metaResult, setMetaResult] = useState<PageMetadataResult | null>(null);

  // Synthesis & AI Smart Extract state
  const [goal, setGoal] = useState('');
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthError, setSynthError] = useState('');
  const [brief, setBrief] = useState('');
  const [extractPrompt, setExtractPrompt] = useState('');
  const [extractFormat, setExtractFormat] = useState<'table' | 'json' | 'bullets'>('table');
  const [aiExtracting, setAiExtracting] = useState(false);
  const [aiExtractOut, setAiExtractOut] = useState('');
  const [aiExtractError, setAiExtractError] = useState('');

  // Quick manual source note
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [showNoteForm, setShowNoteForm] = useState(false);

  const activeSource = sources.find((s) => s.id === activeId) ?? sources[0] ?? null;

  const fetchOneUrl = async (target: string): Promise<ExtractedSource | { error: string; url: string }> => {
    try {
      const resp = await fetch('/api/research/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const data = (await resp.json()) as Omit<ExtractedSource, 'id' | 'selected'> & { error?: string };
      if (!resp.ok || data.error) {
        return { error: data.error ?? `Failed to extract ${target}`, url: target };
      }
      return {
        ...data,
        id: `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        selected: true,
      };
    } catch (err: unknown) {
      return { error: err instanceof Error ? err.message : 'Network error', url: target };
    }
  };

  const handleExtract = async (e?: React.FormEvent, overrideUrl?: string) => {
    e?.preventDefault();
    const raw = (overrideUrl ?? urlInput).trim();
    if (!raw || fetching) return;

    const extractedUrls = batchMode && !overrideUrl
      ? Array.from(
          new Set(
            raw.match(/https?:\/\/[^\s<>"')]+/gi) ??
              raw
                .split(/\n+/)
                .map((line) => line.trim())
                .filter(Boolean)
          )
        ).slice(0, 15)
      : [raw];

    setFetching(true);
    setFetchError('');
    // Controlled concurrency of 5 so 15 URLs finish fast without spiking bandwidth
    const results: Array<ExtractedSource | { error: string; url: string }> = [];
    for (let i = 0; i < extractedUrls.length; i += 5) {
      const chunk = extractedUrls.slice(i, i + 5);
      const chunkRes = await Promise.all(chunk.map((u) => fetchOneUrl(u)));
      results.push(...chunkRes);
    }
    setFetching(false);

    const okSources: ExtractedSource[] = [];
    const errors: string[] = [];
    results.forEach((r) => {
      if ('error' in r) errors.push(`${r.url}: ${r.error}`);
      else okSources.push(r);
    });

    if (okSources.length > 0) {
      setSources((prev) => [...okSources, ...prev]);
      setActiveId(okSources[0].id);
      if (!overrideUrl) setUrlInput('');
      notify(`Extracted ${okSources.length} source${okSources.length === 1 ? '' : 's'}.`, 'success');
    }
    if (errors.length > 0) {
      setFetchError(errors.join(' · '));
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    const item: ExtractedSource = {
      id: `note-${Date.now().toString(36)}`,
      url: 'local://note',
      hostname: 'Local Note',
      status: 200,
      latencyMs: 0,
      title: noteTitle.trim(),
      description: 'Manually pasted research note',
      headings: [],
      text: noteBody.trim(),
      wordCount: noteBody.trim().split(/\s+/).length,
      links: [],
      emails: Array.from(new Set(noteBody.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g) ?? [])),
      selected: true,
      isNote: true,
    };
    setSources((prev) => [item, ...prev]);
    setActiveId(item.id);
    setNoteTitle('');
    setNoteBody('');
    setShowNoteForm(false);
    notify('Added research note.', 'success');
  };

  const handleSynthesize = async () => {
    const chosen = sources.filter((s) => s.selected);
    if (chosen.length === 0 || synthesizing) {
      setSynthError('Select at least one source to synthesize.');
      return;
    }
    setSynthesizing(true);
    setSynthError('');
    setBrief('');
    try {
      const resp = await fetch('/api/research/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: goal.trim(),
          sources: chosen.slice(0, 6).map((s) => ({
            title: s.title,
            url: s.url,
            text: s.text.slice(0, 6000),
          })),
        }),
      });
      const data = (await resp.json()) as { brief?: string; error?: string };
      if (!resp.ok || !data.brief) {
        setSynthError(data.error ?? 'Synthesis failed.');
      } else {
        setBrief(data.brief);
        notify('Research brief generated.', 'success');
      }
    } catch (err: unknown) {
      setSynthError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setSynthesizing(false);
    }
  };

  const exportBriefMd = () => {
    const content = [
      `# Research Brief`,
      `Generated: ${new Date().toISOString()}`,
      goal.trim() ? `Question: ${goal.trim()}` : '',
      '',
      brief || 'No synthesis generated yet.',
      '',
      '## Sources',
      ...sources.filter((s) => s.selected).map((s, i) => `- [Source ${i + 1}] ${s.title} (${s.url})`),
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `cyberdeck-research-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(href);
    notify('Exported Markdown research brief.', 'success');
  };

  const handleAiExtract = async () => {
    const chosen = sources.filter((s) => s.selected);
    if (!extractPrompt.trim() || chosen.length === 0 || aiExtracting) {
      setAiExtractError('Select at least one source and enter what fields to extract.');
      return;
    }
    setAiExtracting(true);
    setAiExtractError('');
    setAiExtractOut('');
    try {
      const resp = await fetch('/api/research/ai-scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: extractPrompt.trim(),
          format: extractFormat,
          sources: chosen.slice(0, 8).map((s) => ({ title: s.title, url: s.url, text: s.text.slice(0, 3200) })),
        }),
      });
      const data = (await resp.json()) as { output?: string; error?: string };
      if (!resp.ok || !data.output) {
        setAiExtractError(data.error ?? 'AI extraction failed.');
      } else {
        setAiExtractOut(data.output);
        notify('AI structured extraction complete.', 'success');
      }
    } catch (err: unknown) {
      setAiExtractError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setAiExtracting(false);
    }
  };

  const exportSourcesJson = () => {
    const chosen = sources.filter((s) => s.selected);
    const payload = JSON.stringify(
      chosen.map(({ title, url, hostname, description, wordCount, emails, links, headings, text }) => ({
        title, url, hostname, description, wordCount, emails, links, headings, text,
      })),
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `cyberdeck-scrape-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(href);
  };

  const exportSourcesCsv = () => {
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [
      ['Title', 'URL', 'Hostname', 'Words', 'Emails', 'Links Count', 'Description'].join(','),
      ...sources
        .filter((s) => s.selected)
        .map((s) =>
          [esc(s.title), esc(s.url), esc(s.hostname), s.wordCount, esc(s.emails.join('; ')), s.links.length, esc(s.description)].join(',')
        ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `cyberdeck-scrape-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(href);
  };

  const loadTrending = async (src: 'hn' | 'github' | 'reddit', topic = trendTopic) => {
    setTrendSource(src);
    setTrendLoading(true);
    setTrendError('');
    try {
      const resp = await fetch(`/api/research/trending?source=${encodeURIComponent(src)}&topic=${encodeURIComponent(topic)}`);
      const data = (await resp.json()) as { items?: TrendingItem[]; error?: string };
      if (!resp.ok || data.error) {
        setTrendError(data.error ?? 'Could not load trending feed.');
        setTrendItems([]);
      } else {
        setTrendItems(data.items ?? []);
      }
    } catch (err: unknown) {
      setTrendError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setTrendLoading(false);
    }
  };

  const inspectMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metaUrl.trim() || metaLoading) return;
    setMetaLoading(true);
    setMetaError('');
    setMetaResult(null);
    try {
      const resp = await fetch('/api/research/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: metaUrl.trim() }),
      });
      const data = (await resp.json()) as PageMetadataResult & { error?: string };
      if (!resp.ok || data.error) {
        setMetaError(data.error ?? 'Metadata lookup failed.');
      } else {
        setMetaResult(data);
      }
    } catch (err: unknown) {
      setMetaError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setMetaLoading(false);
    }
  };

  const selectedCount = sources.filter((s) => s.selected).length;
  const checkedEmails = Array.from(new Set(sources.filter((s) => s.selected).flatMap((s) => s.emails)));
  const visibleSources = sourceFilter.trim()
    ? sources.filter((s) =>
        `${s.title} ${s.hostname} ${s.url}`.toLowerCase().includes(sourceFilter.trim().toLowerCase())
      )
    : sources;

  const dedupeSources = () => {
    const seen = new Set<string>();
    let removed = 0;
    const unique: ExtractedSource[] = [];
    for (const s of sources) {
      const key = s.url.trim().toLowerCase();
      if (key !== 'local://note' && seen.has(key)) {
        removed += 1;
        continue;
      }
      seen.add(key);
      unique.push(s);
    }
    if (removed > 0) {
      setSources(unique);
      notify(`Removed ${removed} duplicate source URL${removed === 1 ? '' : 's'}.`, 'success');
    } else {
      notify('All sources already have unique URLs.', 'info');
    }
  };

  return (
    <div className="space-y-5">
      {/* Lab Mode Switcher */}
      <div className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setLabView('scraper')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            labView === 'scraper' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
          }`}
        >
          Scraper &amp; Brief
        </button>
        <button
          type="button"
          onClick={() => {
            setLabView('trending');
            if (trendItems.length === 0 && !trendLoading) loadTrending(trendSource);
          }}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
            labView === 'trending' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
          }`}
        >
          <Flame className="w-3.5 h-3.5" /> Live Trending
        </button>
        <button
          type="button"
          onClick={() => setLabView('meta')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
            labView === 'meta' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
          }`}
        >
          <Tag className="w-3.5 h-3.5" /> Meta &amp; Captions
        </button>
        <button
          type="button"
          onClick={() => setLabView('social')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
            labView === 'social' ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
          }`}
        >
          <Share2 className="w-3.5 h-3.5" /> Social Studio
        </button>
      </div>

      {labView === 'social' && <SocialStudioPanel />}

      {/* LIVE TRENDING FEEDS */}
      {labView === 'trending' && (
        <div className="space-y-4">
          <div className="deck-surface rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-[#06080B] border border-[#1E2736] rounded-lg">
              {([
                { id: 'hn', label: 'Hacker News' },
                { id: 'github', label: 'GitHub Stars' },
                { id: 'reddit', label: 'Reddit' },
              ] as const).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => loadTrending(s.id)}
                  className={`px-3 py-1 text-xs font-medium rounded ${
                    trendSource === s.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {trendSource === 'reddit' && (
              <div className="flex items-center gap-2">
                <input
                  value={trendTopic}
                  onChange={(e) => setTrendTopic(e.target.value)}
                  placeholder="subreddit"
                  className="w-32 bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
                />
                <button
                  type="button"
                  onClick={() => loadTrending('reddit', trendTopic)}
                  className="px-3 py-1.5 text-xs bg-[#22D3EE] text-[#06080B] font-medium rounded-lg"
                >
                  Refresh
                </button>
              </div>
            )}
          </div>

          {trendError && (
            <div className="p-3 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">{trendError}</div>
          )}

          <div className="deck-surface rounded-xl overflow-hidden">
            {trendLoading ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#8B9BB0]">
                <Loader2 className="w-4 h-4 animate-spin text-[#22D3EE]" /> Fetching live {trendSource.toUpperCase()} feed...
              </div>
            ) : trendItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#5C6B80]">No items loaded yet. Pick a feed above.</div>
            ) : (
              <div className="divide-y divide-[#1E2736]">
                {trendItems.map((item) => (
                  <div key={item.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#11161F]">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-white">{item.title}</div>
                      <div className="text-[11px] font-mono text-[#5C6B80] mt-0.5 truncate">
                        {item.score} pts · {item.subtitle}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openTab('G1', { title: item.title.slice(0, 32), url: item.url })}
                        className="px-2.5 py-1 text-[11px] text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLabView('scraper');
                          handleExtract(undefined, item.url);
                        }}
                        className="px-2.5 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE]"
                      >
                        Scrape
                      </button>
                      <button
                        type="button"
                        onClick={() => sendToCopilot(`Turn this trending topic into a sharp social post caption with 5 hashtags:\n${item.title}\n${item.url}`, 'draft')}
                        className="px-2.5 py-1 text-[11px] text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded hover:border-[#22D3EE]"
                      >
                        Draft
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PAGE METADATA, SOCIAL CAPTION & JSON-LD INSPECTOR */}
      {labView === 'meta' && (
        <div className="space-y-4">
          <form onSubmit={inspectMetadata} className="deck-surface rounded-xl p-4 flex flex-col sm:flex-row gap-2.5">
            <input
              value={metaUrl}
              onChange={(e) => setMetaUrl(e.target.value)}
              placeholder="Paste any public video, article, or profile URL to inspect OpenGraph, hashtags & JSON-LD"
              className="flex-1 h-10 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <button
              type="submit"
              disabled={metaLoading}
              className="h-10 px-5 bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] text-xs font-medium rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {metaLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Inspect Meta
            </button>
          </form>

          {metaError && (
            <div className="p-3 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">{metaError}</div>
          )}

          {metaResult && (
            <div className="deck-surface rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-mono text-[#22D3EE]">{metaResult.siteName}{metaResult.author ? ` · ${metaResult.author}` : ''}</div>
                  <h3 className="text-base font-semibold text-white mt-0.5">{metaResult.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => sendToCopilot(`Rewrite and improve this public caption/description into 3 punchy social posts with hashtags:\n${metaResult.title}\n${metaResult.description}`, 'draft')}
                  className="px-3 py-1.5 text-xs font-medium text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg"
                >
                  Remix with AI
                </button>
              </div>
              {metaResult.description && (
                <p className="text-xs text-[#D0D9E4] leading-relaxed whitespace-pre-wrap">{metaResult.description}</p>
              )}
              {metaResult.keywords && (
                <div className="text-[11px] font-mono text-[#8B9BB0]">Keywords: {metaResult.keywords}</div>
              )}
              {(metaResult.hashtags.length > 0 || metaResult.mentions.length > 0) && (
                <div className="text-xs font-mono text-[#10B981]">
                  {[...metaResult.hashtags, ...metaResult.mentions].join('  ')}
                </div>
              )}
              {metaResult.jsonLd.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-white">Structured JSON-LD ({metaResult.jsonLd.length})</div>
                  {metaResult.jsonLd.map((block, i) => (
                    <pre key={i} className="p-2.5 bg-[#06080B] border border-[#1E2736] rounded-lg text-[11px] font-mono text-[#9BA8BA] overflow-x-auto max-h-40">
                      {block}
                    </pre>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {labView === 'scraper' && (
        <>
          {/* Extractor Input Bar */}
          <form onSubmit={(e) => handleExtract(e)} className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-[#06080B] border border-[#1E2736] rounded-lg">
            <button
              type="button"
              onClick={() => setBatchMode(false)}
              className={`px-3 py-1 text-xs font-medium rounded ${
                !batchMode ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              Single URL
            </button>
            <button
              type="button"
              onClick={() => setBatchMode(true)}
              className={`px-3 py-1 text-xs font-medium rounded ${
                batchMode ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              Batch (up to 15)
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowNoteForm((v) => !v)}
            className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium text-[#C9D4E0] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> Paste Note
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          {batchMode ? (
            <textarea
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={'Paste up to 15 URLs (or messy text containing https:// links — auto-detected!)'}
              rows={3}
              className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
              required
            />
          ) : (
            <div className="flex-1 flex items-center gap-2 bg-[#06080B] border border-[#1E2736] focus-within:border-[#22D3EE] rounded-lg px-3">
              <Search className="w-4 h-4 text-[#5C6B80] shrink-0" />
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/article (HTML, JSON, RSS, Atom, or XML sitemap)"
                className="flex-1 h-10 bg-transparent text-xs font-mono text-white outline-none"
                required
              />
            </div>
          )}

          <button
            type="submit"
            disabled={fetching}
            className="h-10 px-5 inline-flex items-center justify-center gap-2 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg whitespace-nowrap shrink-0 self-end sm:self-auto"
          >
            {fetching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookOpen className="w-3.5 h-3.5" />}
            Extract Page{batchMode ? 's' : ''}
          </button>
        </div>

        {fetchError && <p className="text-xs text-[#FCA5A5]">{fetchError}</p>}
        <p className="text-[11px] text-[#5C6B80]">
          Supports HTML (Cheerio boilerplate removal), JSON APIs, RSS/Atom feeds, and XML sitemaps. Runs 5 URLs concurrently with private-IP safety checks.
        </p>
      </form>

      {/* Optional Manual Research Note */}
      {showNoteForm && (
        <form onSubmit={handleAddNote} className="deck-surface rounded-xl p-4 space-y-2.5">
          <input
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            placeholder="Source title (e.g., Interview transcript)"
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
            required
          />
          <textarea
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            placeholder="Paste copied page text, PDF excerpt, or notes..."
            rows={4}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs text-white outline-none focus:border-[#22D3EE]"
            required
          />
          <button type="submit" className="px-4 py-2 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg">
            Add to Notebook
          </button>
        </form>
      )}

      {/* Main Split: Extracted Sources List + Inspector Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Source Notebook Sidebar */}
        <div className="lg:col-span-4 deck-surface rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1E2736] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">Sources ({sources.length})</span>
              <div className="flex items-center gap-2">
                {sources.length > 1 && (
                  <button
                    type="button"
                    onClick={dedupeSources}
                    className="text-[11px] font-mono text-[#22D3EE] hover:underline whitespace-nowrap"
                  >
                    Dedupe
                  </button>
                )}
                {checkedEmails.length > 0 && (
                  <button
                    type="button"
                    onClick={() => sendToLeads(checkedEmails.join('\n'))}
                    className="text-[11px] font-mono text-[#10B981] hover:underline whitespace-nowrap"
                  >
                    {checkedEmails.length} Emails → Leads
                  </button>
                )}
                <span className="text-[11px] font-mono text-[#5C6B80] tabular-nums">{selectedCount} selected</span>
              </div>
            </div>
            {sources.length > 2 && (
              <input
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                placeholder="Filter sources by title or domain..."
                className="w-full h-7 bg-[#06080B] border border-[#1E2736] rounded px-2.5 text-[11px] text-white outline-none focus:border-[#22D3EE]"
              />
            )}
          </div>
          {sources.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5C6B80]">
              Extract a public URL or paste a note to start your research notebook.
            </div>
          ) : visibleSources.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5C6B80]">
              No sources match "{sourceFilter}".
            </div>
          ) : (
            <div className="divide-y divide-[#1E2736] max-h-[420px] overflow-y-auto">
              {visibleSources.map((src) => (
                <div
                  key={src.id}
                  onClick={() => setActiveId(src.id)}
                  className={`p-3 cursor-pointer flex items-start gap-2.5 transition-colors ${
                    activeSource?.id === src.id ? 'bg-[#131D29]' : 'hover:bg-[#11161F]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={src.selected}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setSources((prev) =>
                        prev.map((x) => (x.id === src.id ? { ...x, selected: e.target.checked } : x))
                      )
                    }
                    className="mt-1 accent-[#22D3EE] shrink-0"
                    aria-label={`Include ${src.title}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{src.title}</div>
                    <div className="text-[11px] font-mono text-[#5C6B80] truncate">
                      {src.hostname} · {src.wordCount} words · {src.emails.length} emails
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSources((prev) => prev.filter((x) => x.id !== src.id));
                    }}
                    className="text-[#5C6B80] hover:text-[#EF4444] shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Active Source Detail View */}
        <div className="lg:col-span-8 deck-surface rounded-xl overflow-hidden">
          {activeSource ? (
            <div>
              <div className="p-4 border-b border-[#1E2736] space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-white">{activeSource.title}</h3>
                    {activeSource.description && (
                      <p className="text-xs text-[#8B9BB0] mt-0.5 line-clamp-2">{activeSource.description}</p>
                    )}
                    <div className="text-[11px] font-mono text-[#5C6B80] mt-1 flex flex-wrap items-center gap-2">
                      <span>{activeSource.hostname}</span>
                      <span>·</span>
                      <span>{activeSource.wordCount} words</span>
                      {activeSource.latencyMs > 0 && (
                        <>
                          <span>·</span>
                          <span>{activeSource.latencyMs}ms</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => sendToLeads(activeSource.text)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg hover:border-[#22D3EE]"
                    >
                      <Table2 className="w-3.5 h-3.5" /> Extract Leads
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addOfflineDoc({
                          title: activeSource.title,
                          category: 'Reference',
                          content: `Source: ${activeSource.url}\n\n${activeSource.text}`,
                        })
                      }
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE]"
                    >
                      <HardDrive className="w-3.5 h-3.5" /> Save Offline
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(activeSource.text, 'Clean page text copied')}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:text-white"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#06080B] border border-[#1E2736] rounded-lg">
                  {(
                    [
                      { id: 'text', label: `Text (${activeSource.wordCount}w)` },
                      { id: 'outline', label: `Headings (${activeSource.headings.length})` },
                      { id: 'links', label: `Links (${activeSource.links.length})` },
                      { id: 'emails', label: `Emails (${activeSource.emails.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-2.5 py-1 text-xs rounded ${
                        detailTab === t.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 bg-[#06080B] max-h-[340px] overflow-y-auto">
                {detailTab === 'text' && (
                  <pre className="text-xs font-sans text-[#D0D9E4] whitespace-pre-wrap leading-relaxed">
                    {activeSource.text || 'No readable text extracted.'}
                  </pre>
                )}

                {detailTab === 'outline' && (
                  <div className="space-y-1.5">
                    {activeSource.headings.length === 0 ? (
                      <p className="text-xs text-[#5C6B80]">No headings detected.</p>
                    ) : (
                      activeSource.headings.map((h, i) => (
                        <div
                          key={i}
                          className="text-xs text-[#E6EDF3]"
                          style={{ paddingLeft: `${(h.level - 1) * 14}px` }}
                        >
                          <span className="font-mono text-[#22D3EE] mr-2">H{h.level}</span>
                          {h.text}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {detailTab === 'links' && (
                  <div className="divide-y divide-[#1E2736]">
                    {activeSource.links.length === 0 ? (
                      <p className="text-xs text-[#5C6B80]">No outbound links found.</p>
                    ) : (
                      activeSource.links.map((link) => {
                        const safe = sanitizeHttpUrl(link);
                        return (
                          <div key={link} className="py-2 flex items-center justify-between gap-3">
                            <span className="text-xs font-mono text-[#C9D4E0] truncate">{link}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleExtract(undefined, link)}
                                className="text-[11px] text-[#22D3EE] hover:underline whitespace-nowrap"
                              >
                                Scrape
                              </button>
                              {safe && (
                                <a href={safe} target="_blank" rel="noopener noreferrer" className="text-[#8B9BB0] hover:text-white">
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {detailTab === 'emails' && (
                  <div className="space-y-2">
                    {activeSource.emails.length === 0 ? (
                      <p className="text-xs text-[#5C6B80]">No public email addresses detected in visible text.</p>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => sendToLeads(activeSource.emails.join('\n'))}
                          className="px-3 py-1.5 text-xs font-medium text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg"
                        >
                          Send All to Leads & Sheets
                        </button>
                        <div className="space-y-1">
                          {activeSource.emails.map((email) => (
                            <div key={email} className="flex items-center justify-between text-xs font-mono text-[#10B981] py-1">
                              <span>{email}</span>
                              <button type="button" onClick={() => copyText(email, 'Email copied', false)} className="text-[#8B9BB0] hover:text-white">
                                Copy
                              </button>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-10 text-center text-xs text-[#5C6B80]">
              Extracted text, headings, outbound links, and public emails will appear here.
            </div>
          )}
        </div>
      </div>

      {/* Multi-Source AI Research Synthesis */}
      <section className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Multi-Source AI Synthesis</h3>
            <p className="text-xs text-[#8B9BB0]">
              Combine up to 6 checked sources into one cited research brief via server-side Gemini.
            </p>
          </div>
          {brief && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyText(brief, 'Research brief copied')}
                className="h-8 px-2.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={exportBriefMd}
                className="h-8 px-2.5 inline-flex items-center gap-1 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" /> Export .md
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Optional research question (e.g., Compare pricing, pros/cons, and key technical claims)"
            className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
          />
          <button
            type="button"
            disabled={synthesizing || selectedCount === 0}
            onClick={handleSynthesize}
            className="h-9 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg whitespace-nowrap"
          >
            {synthesizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Synthesize ({selectedCount})
          </button>
        </div>

        {synthError && <p className="text-xs text-[#FCA5A5]">{synthError}</p>}
        {brief && (
          <pre className="p-4 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-sans text-[#E6EDF3] whitespace-pre-wrap leading-relaxed">
            {brief}
          </pre>
        )}
      </section>

      {/* AI Structured Smart Scraper + JSON/CSV Export */}
      <section className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">AI Smart Scraper (Structured Output)</h3>
            <p className="text-xs text-[#8B9BB0]">
              Pull exact fields (pricing, specs, dates, links, contacts) into a clean Table, JSON, or Bullets from checked sources.
            </p>
          </div>
          {selectedCount > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={exportSourcesCsv}
                className="h-8 px-2.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
              >
                Export CSV
              </button>
              <button
                type="button"
                onClick={exportSourcesJson}
                className="h-8 px-2.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
              >
                Export JSON
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={extractPrompt}
            onChange={(e) => setExtractPrompt(e.target.value)}
            placeholder="e.g., Extract product name, pricing tier, free limits, and official links"
            className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
          />
          <select
            value={extractFormat}
            onChange={(e) => setExtractFormat(e.target.value as 'table' | 'json' | 'bullets')}
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs font-mono text-[#22D3EE] outline-none"
          >
            <option value="table">Table</option>
            <option value="json">JSON</option>
            <option value="bullets">Bullets</option>
          </select>
          <button
            type="button"
            disabled={aiExtracting || selectedCount === 0}
            onClick={handleAiExtract}
            className="h-9 px-4 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#04140E] rounded-lg whitespace-nowrap"
          >
            {aiExtracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            AI Extract
          </button>
        </div>

        {aiExtractError && <p className="text-xs text-[#FCA5A5]">{aiExtractError}</p>}
        {aiExtractOut && (
          <div className="space-y-2">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => copyText(aiExtractOut, 'Extracted data copied')}
                className="text-xs text-[#22D3EE] hover:underline inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy Output
              </button>
            </div>
            <pre className="p-4 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-mono text-[#E6EDF3] whitespace-pre-wrap overflow-x-auto max-h-80">
              {aiExtractOut}
            </pre>
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
