import { useState } from 'react';
import { Calendar, Copy, ExternalLink, HardDrive, Loader2, MessageSquare, Search, Sparkles } from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { buildSocialSearchUrl } from '../lib/agentExecutor';

const SOCIAL_PLATFORMS = [
  { id: 'youtube', label: 'YouTube' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'github', label: 'GitHub' },
  { id: 'hn', label: 'Hacker News' },
  { id: 'x', label: 'X / Twitter' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'pinterest', label: 'Pinterest' },
];

const QUICK_LAUNCH_APPS = [
  { label: 'Facebook', url: 'https://www.facebook.com' },
  { label: 'Instagram', url: 'https://www.instagram.com' },
  { label: 'YouTube', url: 'https://www.youtube.com' },
  { label: 'Reddit', url: 'https://www.reddit.com' },
  { label: 'X / Twitter', url: 'https://x.com' },
  { label: 'LinkedIn', url: 'https://www.linkedin.com' },
];

export function SocialStudioPanel() {
  const { containers, openTab, setActiveProfileFilter, addOfflineDoc, addClip, copyText, notify } = useDeck();

  const [profileId, setProfileId] = useState(containers[0]?.id || 'G1');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlatform, setSelectedPlatform] = useState('youtube');

  // AI Social Writer state
  const [tool, setTool] = useState<'post' | 'calendar' | 'hooks' | 'reply'>('post');
  const [aiPlatform, setAiPlatform] = useState('Instagram');
  const [tone, setTone] = useState('Natural Human');
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [output, setOutput] = useState('');

  const openSocialSearch = (platformId: string) => {
    const q = searchQuery.trim();
    if (!q) {
      notify('Enter a search topic first.', 'warn');
      return;
    }
    const target = buildSocialSearchUrl(platformId, q);
    setActiveProfileFilter(profileId);
    openTab(profileId, { title: `${target.label}: ${q.slice(0, 18)}`, url: target.url });
  };

  const openAllTopSearch = () => {
    const q = searchQuery.trim();
    if (!q) {
      notify('Enter a search topic first.', 'warn');
      return;
    }
    setActiveProfileFilter(profileId);
    for (const p of ['youtube', 'reddit', 'x', 'hn']) {
      const target = buildSocialSearchUrl(p, q);
      openTab(profileId, { title: `${target.label}: ${q.slice(0, 18)}`, url: target.url, switchView: false });
    }
    notify(`Opened 4 parallel social searches inside profile ${profileId}.`, 'success');
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || busy) return;
    setBusy(true);
    setErr('');
    setOutput('');
    try {
      const resp = await fetch('/api/ai/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, platform: aiPlatform, tone, topic: topic.trim() }),
      });
      const data = (await resp.json()) as { output?: string; error?: string };
      if (!resp.ok || !data.output) {
        setErr(data.error ?? 'Generation failed.');
      } else {
        setOutput(data.output);
      }
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Network error.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Multi-Platform Public Social Search + Profile Workspace Launcher */}
      <section className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Multi-Platform Social Search &amp; Workspace</h3>
            <p className="text-xs text-[#8B9BB0]">
              Search public social platforms or launch your isolated account workspace inside GhostShell.
            </p>
          </div>
          <select
            value={profileId}
            onChange={(e) => setProfileId(e.target.value)}
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#22D3EE] outline-none"
            aria-label="Target workspace profile"
          >
            {containers.map((c) => (
              <option key={c.id} value={c.id}>
                Profile: {c.id} ({c.label})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1 flex items-center gap-2 bg-[#06080B] border border-[#1E2736] focus-within:border-[#22D3EE] rounded-lg px-3">
            <Search className="w-4 h-4 text-[#5C6B80] shrink-0" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search topic, creator, niche, or keyword across social platforms..."
              className="flex-1 h-10 bg-transparent text-xs text-white outline-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  openSocialSearch(selectedPlatform);
                }
              }}
            />
          </div>
          <select
            value={selectedPlatform}
            onChange={(e) => setSelectedPlatform(e.target.value)}
            className="h-10 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 text-xs text-[#E6EDF3] outline-none"
          >
            {SOCIAL_PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => openSocialSearch(selectedPlatform)}
            className="h-10 px-4 bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-medium rounded-lg whitespace-nowrap"
          >
            Search
          </button>
          <button
            type="button"
            onClick={openAllTopSearch}
            className="h-10 px-3.5 bg-[#132230] border border-[#22D3EE]/40 hover:border-[#22D3EE] text-[#22D3EE] text-xs font-medium rounded-lg whitespace-nowrap"
            title="Open YouTube, Reddit, X, and HN tabs together in this profile"
          >
            Search 4x Tabs
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] text-[#5C6B80] mr-1">Open in {profileId}:</span>
          {QUICK_LAUNCH_APPS.map((app) => (
            <button
              key={app.label}
              type="button"
              onClick={() => {
                setActiveProfileFilter(profileId);
                openTab(profileId, { title: app.label, url: app.url });
              }}
              className="px-2.5 py-1 text-[11px] text-[#C9D4E0] hover:text-white bg-[#0A0E14] border border-[#1E2736] hover:border-[#22D3EE] rounded-md inline-flex items-center gap-1"
            >
              {app.label} <ExternalLink className="w-2.5 h-2.5 text-[#5C6B80]" />
            </button>
          ))}
        </div>
      </section>

      {/* AI Social Content Suite */}
      <form onSubmit={handleGenerate} className="deck-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">AI Social Content &amp; Reply Assistant</h3>
            <p className="text-xs text-[#8B9BB0]">
              Draft natural posts, 7-day calendars, scroll-stopping hooks, and replies for your review before posting manually.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-[#06080B] border border-[#1E2736] rounded-lg">
            {(
              [
                { id: 'post', label: 'Post / Thread', icon: Sparkles },
                { id: 'calendar', label: '7-Day Calendar', icon: Calendar },
                { id: 'hooks', label: 'Hooks & Tags', icon: Search },
                { id: 'reply', label: 'Reply Draft', icon: MessageSquare },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTool(t.id)}
                  className={`px-2.5 py-1 text-xs rounded inline-flex items-center gap-1 whitespace-nowrap ${
                    tool === t.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3" /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <select
            value={aiPlatform}
            onChange={(e) => setAiPlatform(e.target.value)}
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none"
          >
            {['Instagram', 'Facebook', 'YouTube', 'X / Twitter', 'LinkedIn', 'TikTok'].map((p) => (
              <option key={p} value={p}>
                Platform: {p}
              </option>
            ))}
          </select>
          <select
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none"
          >
            {['Natural Human', 'Concise Expert', 'Friendly Casual', 'Storytelling', 'High-Energy Hook'].map((t) => (
              <option key={t} value={t}>
                Tone: {t}
              </option>
            ))}
          </select>
        </div>

        <textarea
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={
            tool === 'reply'
              ? 'Paste the comment, post, or DM you want to reply to...'
              : 'Describe your topic, product, or paste scraped article text...'
          }
          rows={3}
          className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-sm text-white placeholder:text-[#5C6B80] outline-none focus:border-[#22D3EE]"
          required
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#5C6B80]">
            Human-in-the-loop: review &amp; personalize drafts before publishing inside your own browser profile.
          </span>
          <button
            type="submit"
            disabled={busy || !topic.trim()}
            className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-medium bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] rounded-lg whitespace-nowrap"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Generate
          </button>
        </div>
      </form>

      {err && <div className="p-3 rounded-xl bg-[#1D1215] border border-[#3B1D22] text-xs text-[#FECACA]">{err}</div>}

      {output && (
        <div className="deck-surface rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              {aiPlatform} Drafts
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  addClip(output.slice(0, 1500));
                  notify('Saved draft to Memory Bank.', 'success');
                }}
                className="px-2.5 py-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-md"
              >
                Save Clip
              </button>
              <button
                type="button"
                onClick={() => {
                  addOfflineDoc({ title: `${aiPlatform} ${tool} Draft`, category: 'Reference', content: output });
                  notify('Saved draft to Offline Docs.', 'success');
                }}
                className="px-2.5 py-1 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-md inline-flex items-center gap-1"
              >
                <HardDrive className="w-3 h-3" /> Save Doc
              </button>
              <button
                type="button"
                onClick={() => copyText(output, 'Social draft copied')}
                className="px-2.5 py-1 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-md inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
            </div>
          </div>
          <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-sans text-[#E6EDF3] whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto">
            {output}
          </pre>
        </div>
      )}
    </div>
  );
}
