export const SOCIAL_PLATFORM_LIMITS: Record<
  string,
  { limit: number; label: string; tip: string }
> = {
  'X / Twitter': { limit: 280, label: 'X Post', tip: '280 chars per post · use Thread Split for longer essays' },
  Bluesky: { limit: 300, label: 'Bluesky', tip: '300 graphemes per post · alt-text & clean links recommended' },
  Threads: { limit: 500, label: 'Threads', tip: '500 chars per post · conversational hooks perform best' },
  Instagram: { limit: 2200, label: 'Instagram', tip: '2,200 chars max · front-load hook before the 125-char fold' },
  TikTok: { limit: 2200, label: 'TikTok', tip: '2,200 chars max · pair keyword-rich caption with 3–5 niche tags' },
  LinkedIn: { limit: 3000, label: 'LinkedIn', tip: '3,000 chars max · short paragraphs & clear takeaway' },
  YouTube: { limit: 5000, label: 'YouTube Desc', tip: '5,000 chars max · first 2 lines appear above Show More' },
  Facebook: { limit: 63206, label: 'Facebook', tip: 'Keep feed posts crisp (80–250 chars) for higher engagement' },
};

const TRACKING_QUERY_KEYS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'igshid',
  'igsh',
  'si',
  'ref_src',
  'ref_url',
  's',
  't',
  'mc_cid',
  'mc_eid',
  'tt_from',
  'is_from_webapp',
  'sender_device',
  'feature',
  'share_id',
  'spm',
]);

export function stripTrackingParams(rawUrl: string): {
  cleanUrl: string;
  removedParams: string[];
} {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { cleanUrl: rawUrl, removedParams: [] };
    }
    const removedParams: string[] = [];
    for (const key of Array.from(u.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_KEYS.has(lower)) {
        u.searchParams.delete(key);
        removedParams.push(key);
      }
    }
    return { cleanUrl: u.href, removedParams };
  } catch {
    return { cleanUrl: rawUrl, removedParams: [] };
  }
}

export function buildCampaignUrl(
  baseUrl: string,
  params: { source: string; medium: string; campaign: string; content?: string }
): string | null {
  try {
    const candidate = /^https?:\/\//i.test(baseUrl.trim()) ? baseUrl.trim() : `https://${baseUrl.trim()}`;
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (params.source.trim()) u.searchParams.set('utm_source', params.source.trim().toLowerCase().replace(/\s+/g, '_'));
    if (params.medium.trim()) u.searchParams.set('utm_medium', params.medium.trim().toLowerCase().replace(/\s+/g, '_'));
    if (params.campaign.trim()) u.searchParams.set('utm_campaign', params.campaign.trim().toLowerCase().replace(/\s+/g, '_'));
    if (params.content?.trim()) u.searchParams.set('utm_content', params.content.trim().toLowerCase().replace(/\s+/g, '_'));
    return u.href;
  } catch {
    return null;
  }
}

export function splitIntoThread(rawText: string, maxChars = 280): string[] {
  const text = rawText.trim().replace(/\r\n/g, '\n');
  if (!text) return [];
  const limit = Math.max(80, Math.min(2000, maxChars - 8)); // reserve space for " (1/N)"
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const rawChunks: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= limit) {
      rawChunks.push(para);
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= limit) {
        current += ` ${word}`;
      } else {
        rawChunks.push(current);
        current = word;
      }
    }
    if (current) rawChunks.push(current);
  }

  if (rawChunks.length <= 1) return rawChunks;
  return rawChunks.map((chunk, i) => `${chunk} (${i + 1}/${rawChunks.length})`);
}
