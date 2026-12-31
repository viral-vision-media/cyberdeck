import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Copy,
  Download,
  ExternalLink,
  HardDrive,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Rss,
  Scissors,
  Search,
  Sparkles,
  Table2,
  Video,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { buildSocialSearchUrl } from '../lib/agentExecutor';
import { sanitizeHttpUrl } from '../lib/safety';
import {
  SOCIAL_PLATFORM_LIMITS,
  buildCampaignUrl,
  splitIntoThread,
  stripTrackingParams,
} from '../lib/socialTools';
import type { BrowserTab } from '../types/cyberdeck';

export interface SocialExtractIntel {
  url: string;
  cleanUrl: string;
  strippedCount: number;
  latencyMs: number;
  siteName: string;
  title: string;
  description: string;
  author: string;
  publishedAt: string;
  image: string;
  videoUrl: string;
  feedUrls: Array<{ title: string; url: string }>;
  socialLinks: Array<{ platform: string; url: string }>;
  hashtags: string[];
  mentions: string[];
  emails: string[];
  mediaUrls: string[];
  excerpt: string;
}

const QUICK_PLATFORMS = [
  { id: 'youtube', label: 'YouTube' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'bluesky', label: 'Bluesky' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'x', label: 'X / Twitter' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'threads', label: 'Threads' },
  { id: 'github', label: 'GitHub' },
];

export function BrowserSocialView({
  activeTab,
  pageText,
  onNavigate,
}: {
  activeTab: BrowserTab;
  pageText?: string;
  onNavigate: (url: string) => void;
}) {
  const {
    openTab,
    addClip,
    addDownload,
    addOfflineDoc,
    sendToLeads,
    sendToMediaRipper,
    copyText,
    notify,
  } = useDeck();

  const [subTab, setSubTab] = useState<'intel' | 'search' | 'compose' | 'links'>('intel');

  // 1. Live Social Page Intelligence state
  const [targetUrl, setTargetUrl] = useState(activeTab.url);
  const [intelBusy, setIntelBusy] = useState(false);
  const [intelError, setIntelError] = useState('');
  const [intel, setIntel] = useState<SocialExtractIntel | null>(null);

  useEffect(() => {
    setTargetUrl(activeTab.url);
  }, [activeTab.url]);

  // 2. Social Search & Sweep state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchPlatform, setSearchPlatform] = useState('youtube');

  // 3. Built-in Social Composer & Thread Splitter state
  const [composeTool, setComposeTool] = useState<'post' | 'reply' | 'hooks' | 'calendar'>('post');
  const [composePlatform, setComposePlatform] = useState('X / Twitter');
  const [composeTone, setComposeTone] = useState('Natural Human');
  const [composeBrief, setComposeBrief] = useState('');
  const [composeDraft, setComposeDraft] = useState('');
  const [composeBusy, setComposeBusy] = useState(false);
  const [composeErr, setComposeErr] = useState('');

  // 4. Tracking Link Cleaner & UTM Builder
  const [utmBase, setUtmBase] = useState(activeTab.url);
  const [utmSource, setUtmSource] = useState('instagram');
  const [utmMedium, setUtmMedium] = useState('social');
  const [utmCampaign, setUtmCampaign] = useState('launch');
  const [utmContent, setUtmContent] = useState('bio_link');

  const analyzeUrl = async (override?: string) => {
    const candidate = (override ?? targetUrl).trim();
    if (!candidate || intelBusy) return;
    setIntelBusy(true);
    setIntelError('');
    try {
      const resp = await fetch('/api/browser/social-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: candidate }),
      });
      const data = (await resp.json()) as SocialExtractIntel & { error?: string };
      if (!resp.ok || data.error) {
        setIntelError(data.error ?? 'Could not inspect this page.');
      } else {
        setIntel(data);
      }
    } catch (err: unknown) {
      setIntelError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setIntelBusy(false);
    }
  };

  const runSocialAi = async (e: React.FormEvent) => {
    e.preventDefault();
    const promptInput = composeBrief.trim();
    if (!promptInput || composeBusy) return;
    setComposeBusy(true);
    setComposeErr('');
    try {
      const contextLine = intel
        ? `\n\nActive page context: ${intel.title} (${intel.cleanUrl})\n${intel.description || intel.excerpt}`
        : pageText
        ? `\n\nActive page context: ${activeTab.title} (${activeTab.url})\n${pageText.slice(0, 1400)}`
        : `\n\nActive tab: ${activeTab.title} (${activeTab.url})`;
      const resp = await fetch('/api/ai/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: composeTool,
          platform: composePlatform,
          tone: composeTone,
          topic: `${promptInput}${contextLine}`.slice(0, 2900),
        }),
      });
      const data = (await resp.json()) as { output?: string; error?: string };
      if (!resp.ok || !data.output) {
        setComposeErr(data.error ?? 'AI generation failed.');
      } else {
        setComposeDraft(data.output);
      }
    } catch (err: unknown) {
      setComposeErr(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setComposeBusy(false);
    }
  };

  const platformMeta = SOCIAL_PLATFORM_LIMITS[composePlatform] ?? SOCIAL_PLATFORM_LIMITS.Instagram;
  const threadChunks = useMemo(
    () => splitIntoThread(composeDraft, Math.min(platformMeta.limit, 500)),
    [composeDraft, platformMeta.limit]
  );

  const localCleaned = useMemo(() => stripTrackingParams(targetUrl || activeTab.url), [activeTab.url, targetUrl]);
  const builtUtmUrl = useMemo(
    () =>
      buildCampaignUrl(utmBase, {
        source: utmSource,
        medium: utmMedium,
        campaign: utmCampaign,
        content: utmContent,
      }),
    [utmBase, utmCampaign, utmContent, utmMedium, utmSource]
  );

  const handleSearchSingle = (platformId: string) => {
    const q = searchQuery.trim();
    if (!q) {
      notify('Enter a keyword, creator, or hashtag to search.', 'warn');
      return;
    }
    const res = buildSocialSearchUrl(platformId, q);
    openTab(activeTab.containerId, {
      title: `${res.label}: ${q.slice(0, 18)}`,
      url: res.url,
    });
  };

  const handleSweep = (platforms: string[]) => {
    const q = searchQuery.trim();
    if (!q) {
      notify('Enter a topic or handle first.', 'warn');
      return;
    }
    platforms.forEach((p, idx) => {
      const target = buildSocialSearchUrl(p, q);
      openTab(activeTab.containerId, {
        title: `${target.label}: ${q.slice(0, 18)}`,
        url: target.url,
        switchView: idx === 0,
      });
    });
    notify(`Launched ${platforms.length} parallel social searches inside ${activeTab.containerId}.`, 'success');
  };

  return (
    <div className="space-y-4">
      {/* Sub-mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1E2736]">
        <div className="inline-flex items-center gap-1 p-1 bg-[#06080B] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
          {(
            [
              { id: 'intel', label: 'Page Social Intel' },
              { id: 'search', label: 'Cross-Platform Search' },
              { id: 'compose', label: 'Composer & Thread Split' },
              { id: 'links', label: 'Link Cleaner & UTM' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === item.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] font-mono text-[#8B9BB0] truncate">
          Profile: <span className="text-[#22D3EE]">{activeTab.containerId}</span>
        </span>
      </div>

      {/* 1. PAGE SOCIAL INTELLIGENCE */}
      {subTab === 'intel' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              analyzeUrl();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="Paste any social post, channel, or article URL..."
              className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
            />
            <button
              type="submit"
              disabled={intelBusy}
              className="h-9 px-4 bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              {intelBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Inspect Social Page
            </button>
          </form>

          {intelError && (
            <div className="p-3 rounded-lg bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">{intelError}</div>
          )}

          {!intel && !intelBusy ? (
            <div className="p-6 bg-[#06080B] border border-[#1E2736] rounded-xl text-center space-y-2.5">
              <p className="text-xs text-[#C9D4E0]">
                Extract clean social preview cards, tracking-free URLs, hashtags, @mentions, linked profiles, RSS feeds, and downloadable media from any URL.
              </p>
              <button
                type="button"
                onClick={() => analyzeUrl(activeTab.url)}
                className="px-4 py-2 text-xs font-medium bg-[#132230] border border-[#22D3EE]/40 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg"
              >
                Analyze Active Tab ({activeTab.title})
              </button>
            </div>
          ) : (
            intel && (
              <div className="space-y-4">
                <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-4">
                  {intel.image && (
                    <div className="md:col-span-4">
                      <img
                        src={`/api/browser/asset?url=${encodeURIComponent(intel.image)}`}
                        alt={intel.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-36 object-cover rounded-lg border border-[#1E2736] bg-[#11161F]"
                      />
                    </div>
                  )}
                  <div className={`${intel.image ? 'md:col-span-8' : 'md:col-span-12'} space-y-2 min-w-0`}>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#8B9BB0]">
                      <span className="text-[#22D3EE]">{intel.siteName}</span>
                      {intel.author && <span>· Author: {intel.author}</span>}
                      {intel.publishedAt && <span>· {intel.publishedAt.slice(0, 10)}</span>}
                      <span className="tabular-nums">· {intel.latencyMs}ms</span>
                    </div>
                    <h4 className="text-sm font-semibold text-white">{intel.title}</h4>
                    {intel.description && (
                      <p className="text-xs text-[#C9D4E0] leading-relaxed">{intel.description}</p>
                    )}
                    <div className="text-[11px] font-mono text-[#10B981] truncate">
                      Clean URL: {intel.cleanUrl}{' '}
                      {intel.strippedCount > 0 && `(${intel.strippedCount} trackers removed)`}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => copyText(intel.cleanUrl, 'Clean tracking-free URL copied')}
                        className="px-2.5 py-1 text-[11px] bg-[#132230] border border-[#22D3EE]/30 text-[#22D3EE] rounded"
                      >
                        Copy Clean URL
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setComposeBrief(`Write an engaging summary post and 3 hooks based on: ${intel.title}\n${intel.description}`);
                          setSubTab('compose');
                        }}
                        className="px-2.5 py-1 text-[11px] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded inline-flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3 text-[#22D3EE]" /> Draft Post From This
                      </button>
                      <button
                        type="button"
                        onClick={() => sendToMediaRipper(intel.videoUrl || intel.cleanUrl)}
                        className="px-2.5 py-1 text-[11px] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#E6EDF3] rounded inline-flex items-center gap-1"
                      >
                        <Video className="w-3 h-3" /> Rip Media
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sendToLeads(
                            [
                              intel.title,
                              intel.author,
                              intel.cleanUrl,
                              ...intel.emails,
                              ...intel.socialLinks.map((s) => `${s.platform}: ${s.url}`),
                            ]
                              .filter(Boolean)
                              .join('\n')
                          )
                        }
                        className="px-2.5 py-1 text-[11px] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#E6EDF3] rounded inline-flex items-center gap-1"
                      >
                        <Table2 className="w-3 h-3" /> Send to Leads
                      </button>
                    </div>
                  </div>
                </div>

                {/* Hashtags, Mentions & Emails */}
                {(intel.hashtags.length > 0 || intel.mentions.length > 0 || intel.emails.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {intel.hashtags.length > 0 && (
                      <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-white">Hashtags ({intel.hashtags.length})</span>
                          <button
                            type="button"
                            onClick={() => copyText(intel.hashtags.join(' '), 'Hashtags copied')}
                            className="text-[11px] text-[#22D3EE] hover:underline"
                          >
                            Copy All
                          </button>
                        </div>
                        <div className="text-xs font-mono text-[#9BA8BA] leading-relaxed break-words">
                          {intel.hashtags.join(' · ')}
                        </div>
                      </div>
                    )}
                    {(intel.mentions.length > 0 || intel.emails.length > 0) && (
                      <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-3 space-y-2">
                        <span className="text-xs font-semibold text-white">
                          Handles &amp; Contacts ({intel.mentions.length + intel.emails.length})
                        </span>
                        <div className="text-xs font-mono text-[#10B981] leading-relaxed break-words">
                          {[...intel.mentions, ...intel.emails].join(' · ')}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Linked Social Profiles & RSS Feeds */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-3 space-y-2">
                    <span className="text-xs font-semibold text-white">
                      Linked Social Accounts ({intel.socialLinks.length})
                    </span>
                    {intel.socialLinks.length === 0 ? (
                      <p className="text-xs text-[#5C6B80]">No outbound social links found on this page.</p>
                    ) : (
                      <div className="divide-y divide-[#1E2736] max-h-48 overflow-y-auto">
                        {intel.socialLinks.map((s) => (
                          <div key={s.url} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#22D3EE] font-mono shrink-0">{s.platform}</span>
                            <button
                              type="button"
                              onClick={() => onNavigate(s.url)}
                              className="text-[#C9D4E0] hover:text-white truncate text-left flex-1"
                            >
                              {s.url}
                            </button>
                            <button
                              type="button"
                              onClick={() => openTab(activeTab.containerId, { title: s.platform, url: s.url, switchView: false })}
                              className="text-[11px] text-[#8B9BB0] hover:text-[#22D3EE] shrink-0"
                            >
                              +Tab
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-3 space-y-2">
                    <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Rss className="w-3.5 h-3.5 text-[#F97316]" /> RSS Feeds &amp; Media ({intel.feedUrls.length + intel.mediaUrls.length})
                    </span>
                    <div className="divide-y divide-[#1E2736] max-h-48 overflow-y-auto text-xs">
                      {intel.feedUrls.map((f) => (
                        <div key={f.url} className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-[#FDE68A] truncate">{f.title}</span>
                          <button
                            type="button"
                            onClick={() => onNavigate(f.url)}
                            className="text-[#22D3EE] hover:underline shrink-0"
                          >
                            Open Feed
                          </button>
                        </div>
                      ))}
                      {intel.mediaUrls.slice(0, 6).map((m) => (
                        <div key={m} className="py-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-[#8B9BB0] truncate">{m}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const fname = m.split('/').pop()?.split('?')[0] || 'media.jpg';
                              addDownload(m, fname.slice(0, 48), activeTab.containerId, `From ${intel.siteName}`);
                            }}
                            className="text-[#22D3EE] hover:underline shrink-0 inline-flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" /> Save
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          )}
        </div>
      )}

      {/* 2. CROSS-PLATFORM SOCIAL SEARCH & SWEEP */}
      {subTab === 'search' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearchSingle(searchPlatform);
                }
              }}
              placeholder="Search niche, creator handle, topic, or #hashtag across social networks..."
              className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
            />
            <select
              value={searchPlatform}
              onChange={(e) => setSearchPlatform(e.target.value)}
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none"
            >
              {QUICK_PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleSearchSingle(searchPlatform)}
              className="h-9 px-4 bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              Search Tab
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSweep(['youtube', 'reddit', 'bluesky', 'hn'])}
              className="px-3 py-1.5 text-xs font-medium bg-[#132230] border border-[#22D3EE]/30 hover:border-[#22D3EE] text-[#22D3EE] rounded-lg"
            >
              Sweep: YT + Reddit + Bluesky + HN
            </button>
            <button
              type="button"
              onClick={() => handleSweep(['instagram', 'tiktok', 'x', 'facebook'])}
              className="px-3 py-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded-lg"
            >
              Sweep: IG + TikTok + X + FB
            </button>
            <button
              type="button"
              onClick={() => handleSweep(['linkedin', 'x', 'reddit'])}
              className="px-3 py-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-white rounded-lg"
            >
              Sweep: B2B / Leads (LinkedIn + X + Reddit)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {QUICK_PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  if (searchQuery.trim()) {
                    handleSearchSingle(p.id);
                  } else {
                    const homeUrls: Record<string, string> = {
                      youtube: 'https://www.youtube.com',
                      reddit: 'https://www.reddit.com',
                      bluesky: 'https://bsky.app',
                      instagram: 'https://www.instagram.com',
                      tiktok: 'https://www.tiktok.com',
                      x: 'https://x.com',
                      facebook: 'https://www.facebook.com',
                      linkedin: 'https://www.linkedin.com',
                      threads: 'https://www.threads.net',
                      github: 'https://github.com/trending',
                    };
                    onNavigate(homeUrls[p.id] || 'https://duckduckgo.com');
                  }
                }}
                className="px-3 py-2.5 bg-[#06080B] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg text-left flex items-center justify-between text-xs text-white"
              >
                <span>{p.label}</span>
                <ExternalLink className="w-3 h-3 text-[#5C6B80]" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3. BUILT-IN SOCIAL COMPOSER, CHARACTER GAUGE & THREAD SPLITTER */}
      {subTab === 'compose' && (
        <div className="space-y-4">
          <form onSubmit={runSocialAi} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-[#06080B] border border-[#1E2736] rounded-lg">
                {(
                  [
                    { id: 'post', label: 'Post', Icon: Sparkles },
                    { id: 'reply', label: 'Reply', Icon: MessageSquare },
                    { id: 'hooks', label: 'Hooks & Tags', Icon: Search },
                    { id: 'calendar', label: '7-Day Plan', Icon: Calendar },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setComposeTool(id)}
                    className={`px-2.5 py-1 text-xs rounded inline-flex items-center gap-1 ${
                      composeTool === id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" /> {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={composePlatform}
                  onChange={(e) => setComposePlatform(e.target.value)}
                  className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                >
                  {Object.keys(SOCIAL_PLATFORM_LIMITS).map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  value={composeTone}
                  onChange={(e) => setComposeTone(e.target.value)}
                  className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                >
                  {['Natural Human', 'Concise Punchy', 'Storytelling', 'Helpful Expert', 'Creator Hook'].map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                value={composeBrief}
                onChange={(e) => setComposeBrief(e.target.value)}
                placeholder="Topic, product, or comment to respond to (uses active browser page automatically)..."
                className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
              />
              <button
                type="submit"
                disabled={composeBusy || !composeBrief.trim()}
                className="h-9 px-4 bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {composeBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Generate
              </button>
            </div>
          </form>

          {composeErr && <div className="p-2.5 bg-[#1D1215] border border-[#3B1D22] rounded-lg text-xs text-[#FECACA]">{composeErr}</div>}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#8B9BB0]">{platformMeta.tip}</span>
              <span
                className={`font-mono tabular-nums ${
                  composeDraft.length > platformMeta.limit ? 'text-[#FCA5A5]' : 'text-[#10B981]'
                }`}
              >
                {composeDraft.length} / {platformMeta.limit} chars
              </span>
            </div>
            <textarea
              value={composeDraft}
              onChange={(e) => setComposeDraft(e.target.value)}
              rows={6}
              placeholder="Write or generate your social post, thread, caption, or reply here..."
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-sm text-white outline-none focus:border-[#22D3EE]"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={!composeDraft.trim()}
                onClick={() => {
                  addClip(composeDraft.slice(0, 1500));
                  notify('Saved draft to Memory Bank.', 'success');
                }}
                className="px-3 py-1.5 text-xs bg-[#131922] border border-[#1E2736] text-[#C9D4E0] rounded-lg disabled:opacity-40"
              >
                Save Clip
              </button>
              <button
                type="button"
                disabled={!composeDraft.trim()}
                onClick={() => {
                  addOfflineDoc({
                    title: `${composePlatform} Draft`,
                    category: 'Reference',
                    content: composeDraft,
                  });
                  notify('Saved draft to Offline Docs.', 'success');
                }}
                className="px-3 py-1.5 text-xs bg-[#131922] border border-[#1E2736] text-[#C9D4E0] rounded-lg inline-flex items-center gap-1 disabled:opacity-40"
              >
                <HardDrive className="w-3 h-3" /> Save Doc
              </button>
              <button
                type="button"
                disabled={!composeDraft.trim()}
                onClick={() => copyText(composeDraft, 'Draft copied to clipboard')}
                className="px-3 py-1.5 text-xs font-medium bg-[#132230] border border-[#22D3EE]/30 text-[#22D3EE] rounded-lg inline-flex items-center gap-1 disabled:opacity-40"
              >
                <Copy className="w-3 h-3" /> Copy Full Draft
              </button>
            </div>
          </div>

          {threadChunks.length > 1 && (
            <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-3 space-y-2">
              <div className="text-xs font-semibold text-white">
                Auto-Split Thread Preview ({threadChunks.length} posts)
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {threadChunks.map((chunk, idx) => (
                  <div key={idx} className="p-2.5 bg-[#0D1117] border border-[#1E2736] rounded-lg flex items-start justify-between gap-3">
                    <p className="text-xs text-[#E6EDF3] whitespace-pre-wrap flex-1">{chunk}</p>
                    <button
                      type="button"
                      onClick={() => copyText(chunk, `Copied part ${idx + 1}/${threadChunks.length}`)}
                      className="px-2 py-1 text-[11px] text-[#22D3EE] bg-[#132230] rounded shrink-0"
                    >
                      Copy {idx + 1}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. TRACKING LINK CLEANER & UTM BIO LINK BUILDER */}
      {subTab === 'links' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Scissors className="w-3.5 h-3.5 text-[#22D3EE]" /> Strip Social Tracking Params
            </div>
            <p className="text-[11px] text-[#8B9BB0]">
              Removes <span className="font-mono text-white">fbclid, igshid, si, tt_from, gclid, utm_*</span> from active or pasted links before sharing.
            </p>
            <input
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              className="w-full bg-[#0D1117] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
            />
            <div className="p-2.5 bg-[#0D1117] border border-[#1E2736] rounded-lg space-y-1">
              <div className="text-[11px] font-mono text-[#10B981] break-all">{localCleaned.cleanUrl}</div>
              <div className="text-[11px] text-[#5C6B80]">
                {localCleaned.removedParams.length > 0
                  ? `Stripped: ${localCleaned.removedParams.join(', ')}`
                  : 'No tracking query parameters found.'}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => copyText(localCleaned.cleanUrl, 'Clean link copied')}
                className="px-3 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg"
              >
                Copy Clean URL
              </button>
              <button
                type="button"
                onClick={() => {
                  const safe = sanitizeHttpUrl(localCleaned.cleanUrl);
                  if (safe) onNavigate(safe);
                }}
                className="px-3 py-1.5 text-xs bg-[#131922] border border-[#1E2736] text-white rounded-lg"
              >
                Load Clean URL
              </button>
            </div>
          </div>

          <div className="bg-[#06080B] border border-[#1E2736] rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#22D3EE]" /> Social Bio &amp; Campaign UTM Builder
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={utmBase}
                onChange={(e) => setUtmBase(e.target.value)}
                placeholder="Landing URL"
                className="sm:col-span-2 bg-[#0D1117] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
              />
              <input
                value={utmSource}
                onChange={(e) => setUtmSource(e.target.value)}
                placeholder="utm_source (instagram)"
                className="bg-[#0D1117] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
              <input
                value={utmMedium}
                onChange={(e) => setUtmMedium(e.target.value)}
                placeholder="utm_medium (social)"
                className="bg-[#0D1117] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
              <input
                value={utmCampaign}
                onChange={(e) => setUtmCampaign(e.target.value)}
                placeholder="utm_campaign (launch)"
                className="bg-[#0D1117] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
              <input
                value={utmContent}
                onChange={(e) => setUtmContent(e.target.value)}
                placeholder="utm_content (bio_link)"
                className="bg-[#0D1117] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            {builtUtmUrl && (
              <div className="p-2.5 bg-[#0D1117] border border-[#1E2736] rounded-lg space-y-2">
                <div className="text-[11px] font-mono text-[#22D3EE] break-all">{builtUtmUrl}</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(builtUtmUrl, 'Campaign link copied')}
                    className="px-2.5 py-1 text-[11px] font-medium bg-[#132230] border border-[#22D3EE]/30 text-[#22D3EE] rounded"
                  >
                    Copy Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addClip(builtUtmUrl);
                      notify('Saved campaign link to Memory Bank.', 'success');
                    }}
                    className="px-2.5 py-1 text-[11px] bg-[#131922] border border-[#1E2736] text-white rounded inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Save Clip
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
