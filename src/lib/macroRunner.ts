import { buildSocialSearchUrl } from './agentExecutor';
import { sanitizeHttpUrl } from './safety';
import type { AutomationMacro, BrowserTab, MediaFormat, MediaRipJob, OfflineDoc, SmartBookmark } from '../types/cyberdeck';

export interface MacroRunnerContext {
  openTab: (
    containerId: string,
    opts?: Partial<Pick<BrowserTab, 'title' | 'url' | 'burner'>> & { switchView?: boolean }
  ) => void;
  setActiveProfileFilter: (profileId: string) => void;
  addBookmark: (bm: Omit<SmartBookmark, 'id' | 'createdAt'>) => void;
  addBlockDomain: (domain: string) => void;
  addMediaJob: (job: Omit<MediaRipJob, 'id' | 'createdAt' | 'status'>) => void;
  addOfflineDoc: (doc: Omit<OfflineDoc, 'id' | 'updatedAt'>) => void;
  saveSessionSnapshot: (name: string) => void;
  sendToInspector: (url: string) => void;
  sendToCopilot: (prompt: string, mode?: 'summarize' | 'briefing' | 'draft' | 'code' | 'chat') => void;
}

export interface MacroExecutionSummary {
  executedCount: number;
  openedTabs: number;
  actions: string[];
  navigatedModule: boolean;
}

export function executeMacroSteps(
  macro: AutomationMacro,
  ctx: MacroRunnerContext
): MacroExecutionSummary {
  const actions: string[] = [];
  let openedTabs = 0;
  let navigatedModule = false;
  const cid = macro.targetContainerId || 'G1';

  for (const rawStep of macro.steps) {
    const line = rawStep.trim();
    if (!line) continue;

    const [cmdRaw, ...restParts] = line.split(/\s+/);
    const cmd = cmdRaw.toLowerCase();
    const rest = restParts.join(' ').trim();

    if (cmd === 'open' || cmd === 'tab' || cmd === 'visit') {
      const urlMatch = rest.match(/https?:\/\/\S+/i);
      const clean = sanitizeHttpUrl(urlMatch ? urlMatch[0] : rest);
      if (clean) {
        let host = 'Tab';
        try {
          host = new URL(clean).hostname.replace(/^www\./, '');
        } catch {
          // keep default
        }
        ctx.setActiveProfileFilter(cid);
        ctx.openTab(cid, { title: host, url: clean, switchView: false });
        openedTabs++;
        actions.push(`Opened ${host} in ${cid}`);
        continue;
      }
    }

    if (cmd === 'search' || cmd === 'web') {
      if (rest) {
        const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(rest)}`;
        ctx.setActiveProfileFilter(cid);
        ctx.openTab(cid, { title: `Search: ${rest.slice(0, 18)}`, url, switchView: false });
        openedTabs++;
        actions.push(`Searched "${rest}"`);
        continue;
      }
    }

    if (cmd === 'yt' || cmd === 'youtube') {
      if (rest) {
        const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(rest)}`;
        ctx.setActiveProfileFilter(cid);
        ctx.openTab(cid, { title: `YT: ${rest.slice(0, 18)}`, url, switchView: false });
        openedTabs++;
        actions.push(`YouTube search "${rest}"`);
        continue;
      }
    }

    if (cmd === 'social') {
      const [platform, ...qParts] = rest.split(/\s+/);
      const query = qParts.join(' ').trim();
      if (platform && query) {
        const target = buildSocialSearchUrl(platform, query);
        ctx.setActiveProfileFilter(cid);
        ctx.openTab(cid, { title: `${target.label}: ${query.slice(0, 16)}`, url: target.url, switchView: false });
        openedTabs++;
        actions.push(`${target.label} search "${query}"`);
        continue;
      }
    }

    if (cmd === 'bookmark') {
      const [titleRaw, urlRaw] = rest.split('|').map((s) => s.trim());
      const clean = sanitizeHttpUrl(urlRaw || titleRaw);
      if (clean) {
        ctx.addBookmark({ title: urlRaw ? titleRaw : clean, url: clean, containerId: cid, category: cid });
        actions.push(`Bookmarked ${clean}`);
        continue;
      }
    }

    if (cmd === 'block') {
      if (rest) {
        ctx.addBlockDomain(rest);
        actions.push(`Blocked ${rest}`);
        continue;
      }
    }

    if (cmd === 'rip' || cmd === 'media') {
      const [urlPart, fmtPart] = rest.split(/\s+/);
      const clean = sanitizeHttpUrl(urlPart);
      if (clean) {
        const fmt = (['mp3-320', 'm4a-best', 'mp4-1080', 'mp4-max', 'subs-only'].includes(fmtPart || '')
          ? fmtPart
          : 'mp4-1080') as MediaFormat;
        ctx.addMediaJob({
          url: clean,
          label: `${macro.name} (${fmt})`,
          format: fmt,
          cookieContainer: cid,
          embedMeta: true,
          trimSilence: false,
          transcribe: false,
        });
        actions.push(`Queued media (${fmt})`);
        continue;
      }
    }

    if (cmd === 'inspect' || cmd === 'audit') {
      const clean = sanitizeHttpUrl(rest);
      if (clean) {
        ctx.sendToInspector(clean);
        navigatedModule = true;
        actions.push(`Audited ${clean}`);
        continue;
      }
    }

    if (cmd === 'snapshot') {
      ctx.saveSessionSnapshot(rest || macro.name);
      actions.push(`Saved snapshot "${rest || macro.name}"`);
      continue;
    }

    if (cmd === 'note') {
      const [titlePart, bodyPart] = rest.split('|').map((s) => s.trim());
      if (bodyPart || titlePart) {
        ctx.addOfflineDoc({
          title: bodyPart ? titlePart : macro.name,
          category: 'Reference',
          content: bodyPart || titlePart,
        });
        actions.push(`Saved note "${bodyPart ? titlePart : macro.name}"`);
        continue;
      }
    }

    if (cmd === 'copilot' || cmd === 'ask') {
      if (rest) {
        ctx.sendToCopilot(rest, 'chat');
        navigatedModule = true;
        actions.push('Sent task to Co-Pilot');
        continue;
      }
    }

    // Fallback: if a natural-language step contains a URL, open it cleanly
    const inlineUrl = line.match(/https?:\/\/\S+/i)?.[0];
    if (inlineUrl) {
      const clean = sanitizeHttpUrl(inlineUrl);
      if (clean) {
        ctx.openTab(cid, { title: macro.name.slice(0, 22), url: clean, switchView: false });
        openedTabs++;
        actions.push(`Opened ${clean}`);
      }
    }
  }

  return {
    executedCount: actions.length,
    openedTabs,
    actions,
    navigatedModule,
  };
}
