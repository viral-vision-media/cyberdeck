import { sanitizeHttpUrl } from './safety';
import type {
  AutomationMacro,
  BrowserExtensionRule,
  BrowserSettings,
  BrowserTab,
  IdentityContainer,
  MediaFormat,
  MediaRipJob,
  OfflineDoc,
  SearchEngineId,
  SmartBookmark,
} from '../types/cyberdeck';

export interface UnifiedAgentAction {
  type:
    | 'create_profile'
    | 'focus_profile'
    | 'open_tab'
    | 'search_web'
    | 'search_youtube'
    | 'search_social'
    | 'add_bookmark'
    | 'block_domain'
    | 'add_extension'
    | 'update_browser_settings'
    | 'close_profile_tabs'
    | 'queue_download'
    | 'queue_media'
    | 'create_macro'
    | 'save_note'
    | 'save_clip'
    | 'save_snapshot'
    | 'inspect_url';
  label?: string;
  containerId: string;
  title: string;
  url: string;
  query: string;
  content: string;
  format: string;
}

export interface AgentExecutorHandlers {
  defaultContainerId: string;
  addContainer: (c: Omit<IdentityContainer, 'id'> & { id?: string }) => string;
  setActiveProfileFilter: (profileId: string) => void;
  openTab: (
    containerId: string,
    opts?: Partial<Pick<BrowserTab, 'title' | 'url' | 'burner'>> & { switchView?: boolean }
  ) => void;
  closeProfileTabs: (containerId: string) => void;
  addBookmark: (bm: Omit<SmartBookmark, 'id' | 'createdAt'>) => void;
  addBlockDomain: (domain: string) => void;
  addExtension: (ext: Omit<BrowserExtensionRule, 'id' | 'updatedAt'>) => void;
  updateBrowserSettings: (patch: Partial<BrowserSettings>) => void;
  addDownload: (url: string, filename: string, containerId: string, notes?: string) => void;
  addMediaJob: (job: Omit<MediaRipJob, 'id' | 'createdAt' | 'status'>) => void;
  addMacro: (macro: Omit<AutomationMacro, 'id' | 'lastRunAt'>) => void;
  addOfflineDoc: (doc: Omit<OfflineDoc, 'id' | 'updatedAt'>) => void;
  addClip: (content: string) => void;
  saveSessionSnapshot: (name: string) => void;
}

export function buildSocialSearchUrl(platform: string, query: string): { label: string; url: string } {
  const q = query.trim();
  const enc = encodeURIComponent(q);
  switch (platform.toLowerCase()) {
    case 'youtube':
    case 'yt':
      return { label: 'YT', url: `https://www.youtube.com/results?search_query=${enc}` };
    case 'reddit':
      return { label: 'Reddit', url: `https://www.reddit.com/search/?q=${enc}` };
    case 'github':
      return { label: 'GitHub', url: `https://github.com/search?q=${enc}&type=repositories` };
    case 'hn':
    case 'hackernews':
      return { label: 'HN', url: `https://hn.algolia.com/?q=${enc}` };
    case 'x':
    case 'twitter':
      return { label: 'X', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:x.com ${q}`)}` };
    case 'tiktok':
      return { label: 'TikTok', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:tiktok.com ${q}`)}` };
    case 'instagram':
    case 'ig':
      return { label: 'IG', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:instagram.com ${q}`)}` };
    case 'linkedin':
      return { label: 'LinkedIn', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:linkedin.com ${q}`)}` };
    case 'pinterest':
      return { label: 'Pinterest', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:pinterest.com ${q}`)}` };
    case 'bluesky':
    case 'bsky':
      return { label: 'Bluesky', url: `https://bsky.app/search?q=${enc}` };
    case 'facebook':
    case 'fb':
      return { label: 'Facebook', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:facebook.com ${q}`)}` };
    case 'threads':
      return { label: 'Threads', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:threads.net ${q}`)}` };
    default:
      return { label: 'Web', url: `https://html.duckduckgo.com/html/?q=${enc}` };
  }
}

export function executeUnifiedAgentActions(
  planned: UnifiedAgentAction[],
  handlers: AgentExecutorHandlers
): Array<UnifiedAgentAction & { status: 'done' | 'skipped'; detail: string }> {
  const idMap = new Map<string, string>();
  return planned.map((act) => {
    const cid = idMap.get(act.containerId) || act.containerId || handlers.defaultContainerId || 'G1';

    if (act.type === 'create_profile') {
      const group = (['Gmail', 'Social', 'Finance', 'Work', 'Disposable'].includes(act.format)
        ? act.format
        : 'Work') as IdentityContainer['group'];
      const palette = ['#22d3ee', '#34d399', '#f472b6', '#facc15', '#fb923c', '#c084fc'];
      const createdId = handlers.addContainer({
        id: act.containerId || undefined,
        label: act.title || act.containerId || 'New Profile',
        group,
        color: palette[Math.floor(Math.random() * palette.length)],
        userAgent: group === 'Social' ? 'Android Mobile' : 'Linux Desktop',
        routing: 'Direct',
        doh: 'Quad9 9.9.9.9',
        adShield: true,
        darkShader: true,
        notes: 'Created by Co-Pilot Agent.',
      });
      if (act.containerId) idMap.set(act.containerId, createdId);
      return { ...act, containerId: createdId, status: 'done', detail: `Created profile ${createdId} (${group})` };
    }

    if (act.type === 'focus_profile') {
      handlers.setActiveProfileFilter(cid);
      return { ...act, status: 'done', detail: `Focused GhostShell workspace on ${cid}` };
    }

    if (act.type === 'open_tab') {
      const clean = sanitizeHttpUrl(act.url);
      if (!clean) return { ...act, status: 'skipped', detail: 'Invalid URL' };
      handlers.openTab(cid, { title: act.title || 'Agent Tab', url: clean, switchView: false });
      return { ...act, status: 'done', detail: `Opened tab in ${cid}` };
    }

    if (act.type === 'search_web') {
      const q = act.query.trim();
      if (!q) return { ...act, status: 'skipped', detail: 'Empty query' };
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
      handlers.openTab(cid, { title: `Search: ${q.slice(0, 20)}`, url, switchView: false });
      return { ...act, url, status: 'done', detail: `Opened web search in ${cid}` };
    }

    if (act.type === 'search_youtube') {
      const q = act.query.trim();
      if (!q) return { ...act, status: 'skipped', detail: 'Empty query' };
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      handlers.openTab(cid, { title: `YT: ${q.slice(0, 20)}`, url, switchView: false });
      return { ...act, url, status: 'done', detail: `Opened YouTube search in ${cid}` };
    }

    if (act.type === 'search_social') {
      const q = act.query.trim();
      if (!q) return { ...act, status: 'skipped', detail: 'Empty social query' };
      const target = buildSocialSearchUrl(act.format || 'reddit', q);
      handlers.openTab(cid, { title: `${target.label}: ${q.slice(0, 18)}`, url: target.url, switchView: false });
      return { ...act, url: target.url, status: 'done', detail: `Opened ${target.label} search in ${cid}` };
    }

    if (act.type === 'add_bookmark') {
      const clean = sanitizeHttpUrl(act.url);
      if (!clean) return { ...act, status: 'skipped', detail: 'Invalid URL' };
      handlers.addBookmark({ title: act.title || clean, url: clean, containerId: cid, category: cid });
      return { ...act, status: 'done', detail: `Saved bookmark under ${cid}` };
    }

    if (act.type === 'block_domain') {
      const dom = (act.url || act.query || act.title).replace(/^https?:\/\//i, '').split('/')[0].trim();
      if (!dom) return { ...act, status: 'skipped', detail: 'Empty domain' };
      handlers.addBlockDomain(dom);
      return { ...act, status: 'done', detail: `Added ${dom} to Shield Blocklist` };
    }

    if (act.type === 'add_extension') {
      const kind = act.format === 'userscript' ? 'userscript' : 'css';
      if (!act.content.trim()) return { ...act, status: 'skipped', detail: 'Empty extension code' };
      const pattern = String(act.url || '*').trim();
      const patternOk = pattern === '*' || /^\*\.[a-z0-9.-]+$/i.test(pattern) || /^https?:\/\/[^\s]+$/.test(pattern) || /^[a-z0-9.-]+\/\*?$/i.test(pattern);
      if (!patternOk) return { ...act, status: 'skipped', detail: `Rejected unsafe match pattern "${pattern.slice(0, 60)}"` };
      handlers.addExtension({
        name: act.title || 'Agent Rule',
        description: act.query || 'Added by Co-Pilot Agent',
        matchPattern: pattern,
        kind,
        code: act.content,
        enabled: true,
        containerScope: cid || 'ALL',
      });
      return { ...act, status: 'done', detail: `Added ${kind} extension rule "${act.title || 'Agent Rule'}"` };
    }

    if (act.type === 'update_browser_settings') {
      const patch: Partial<BrowserSettings> = {};
      const key = act.format.toLowerCase();
      if (['duckduckgo', 'google', 'brave', 'startpage'].includes(key)) {
        patch.searchEngine = key as SearchEngineId;
      } else if (key === 'zoom') {
        const z = Number(act.content || act.query);
        if (z >= 50 && z <= 200) patch.defaultZoom = z;
      } else if (key === 'https_only') {
        patch.httpsOnly = act.content !== 'false';
      } else if (key === 'dnt') {
        patch.doNotTrack = act.content !== 'false';
      } else if (key === 'gpu') {
        patch.hardwareAcceleration = act.content !== 'false';
      } else if (key === 'homepage') {
        const clean = sanitizeHttpUrl(act.url);
        if (clean) patch.homepageUrl = clean;
      }
      if (Object.keys(patch).length === 0) return { ...act, status: 'skipped', detail: 'No valid setting change' };
      handlers.updateBrowserSettings(patch);
      return { ...act, status: 'done', detail: `Updated browser setting (${Object.keys(patch).join(', ')})` };
    }

    if (act.type === 'close_profile_tabs') {
      handlers.closeProfileTabs(cid);
      return { ...act, status: 'done', detail: `Closed tabs in ${cid}` };
    }

    if (act.type === 'queue_download') {
      const clean = sanitizeHttpUrl(act.url);
      if (!clean) return { ...act, status: 'skipped', detail: 'Invalid download URL' };
      const filename = (act.title || clean.split('/').pop() || 'download.bin').slice(0, 80);
      handlers.addDownload(clean, filename, cid, act.content || 'Queued by Agent');
      return { ...act, status: 'done', detail: `Queued download "${filename}"` };
    }

    if (act.type === 'queue_media') {
      const clean = sanitizeHttpUrl(act.url);
      if (!clean) return { ...act, status: 'skipped', detail: 'Invalid media URL' };
      const fmt = (['mp3-320', 'm4a-best', 'mp4-1080', 'mp4-max', 'subs-only'].includes(act.format)
        ? act.format
        : 'mp4-1080') as MediaFormat;
      handlers.addMediaJob({
        url: clean,
        label: act.title || 'Agent Media Job',
        format: fmt,
        cookieContainer: 'none',
        embedMeta: true,
        trimSilence: false,
        transcribe: false,
      });
      return { ...act, status: 'done', detail: `Queued yt-dlp (${fmt})` };
    }

    if (act.type === 'create_macro') {
      const steps = act.content
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      handlers.addMacro({
        name: act.title || 'Agent Workflow',
        description: act.query || 'Saved by Co-Pilot Agent',
        steps: steps.length ? steps : ['Open target tabs', 'Run review checklist'],
        targetContainerId: cid,
        delaySeconds: '2-5s',
        enabled: true,
      });
      return { ...act, status: 'done', detail: `Saved macro "${act.title || 'Agent Workflow'}"` };
    }

    if (act.type === 'save_note') {
      if (!act.content.trim()) return { ...act, status: 'skipped', detail: 'Empty note' };
      handlers.addOfflineDoc({ title: act.title || 'Agent Note', category: 'Reference', content: act.content });
      return { ...act, status: 'done', detail: 'Saved to Blackout Core Offline Docs' };
    }

    if (act.type === 'save_clip') {
      if (!act.content.trim()) return { ...act, status: 'skipped', detail: 'Empty clip' };
      handlers.addClip(act.content);
      return { ...act, status: 'done', detail: 'Saved to Memory Bank' };
    }

    if (act.type === 'save_snapshot') {
      handlers.saveSessionSnapshot(act.title || 'Agent Workspace');
      return { ...act, status: 'done', detail: `Saved workspace snapshot "${act.title || 'Agent Workspace'}"` };
    }

    if (act.type === 'inspect_url') {
      const clean = sanitizeHttpUrl(act.url);
      if (!clean) return { ...act, status: 'skipped', detail: 'Invalid URL' };
      return { ...act, status: 'done', detail: 'Ready for Netrunner audit' };
    }

    return { ...act, status: 'skipped', detail: 'Unsupported action' };
  });
}
