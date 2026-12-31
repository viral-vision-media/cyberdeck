import type { ClipTag, MediaRipJob } from '../types/cyberdeck';

export function sanitizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function checkUrlSafety(raw: string, customBlocklist: string[]): {
  safe: boolean;
  reasons: string[];
  hostname: string;
} {
  const reasons: string[] = [];
  const trimmed = raw.trim().toLowerCase();

  if (trimmed.startsWith('javascript:') || trimmed.startsWith('data:') || trimmed.startsWith('vbscript:')) {
    return { safe: false, reasons: ['Dangerous executable URL scheme blocked.'], hostname: '' };
  }

  const safeUrl = sanitizeHttpUrl(trimmed);
  if (!safeUrl) {
    return { safe: false, reasons: ['Invalid or unsupported URL scheme.'], hostname: '' };
  }

  const parsed = new URL(safeUrl);
  const host = parsed.hostname.toLowerCase();

  if (parsed.protocol === 'http:') {
    reasons.push('Unencrypted HTTP link (prefers HTTPS).');
  }
  if (host.includes('xn--')) {
    reasons.push('Contains punycode characters (check for lookalike domain).');
  }
  if (parsed.username || parsed.password) {
    reasons.push('Contains embedded user credentials in URL.');
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    reasons.push('Uses a raw IP address instead of a domain name.');
  }

  for (const blocked of customBlocklist) {
    const needle = blocked.trim().toLowerCase();
    if (!needle) continue;
    if (host === needle || host.endsWith(`.${needle}`)) {
      reasons.push(`Matched local blocklist entry: ${needle}`);
    }
  }

  const blocked = reasons.some((r) => r.startsWith('Matched local blocklist'));
  return { safe: !blocked, reasons, hostname: host };
}

export function detectClipTag(content: string): { tag: ClipTag; sensitive: boolean } {
  const text = content.trim();

  // API keys / tokens
  if (
    /\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|xox[baprs]-[0-9A-Za-z-]{10,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/.test(
      text
    )
  ) {
    return { tag: 'API Key', sensitive: true };
  }

  // 4-8 digit OTP codes
  if (/^\d{6}$/.test(text) || /^\d{4,8}$/.test(text) || /\b(otp|2fa|code)[:\s]+\d{4,8}\b/i.test(text)) {
    return { tag: 'OTP', sensitive: true };
  }

  // Password / bank / card hints
  if (/(password\s*[:=]|passphrase\s*[:=]|seed phrase|\b(?:\d[ -]*?){13,19}\b)/i.test(text)) {
    return { tag: 'Secret', sensitive: true };
  }

  // HTTP(S) URLs
  if (/^https?:\/\/\S+$/i.test(text)) {
    return { tag: 'URL', sensitive: false };
  }

  // Code / CLI snippets
  if (
    /\n/.test(text) &&
    /(function |const |import |export |def |class |sudo |yt-dlp |curl |git |SELECT |\{[\s\S]*\})/.test(text)
  ) {
    return { tag: 'Code', sensitive: false };
  }
  if (/^(sudo |yt-dlp |ssh |curl |docker |git |ffmpeg |npm |pip )/.test(text)) {
    return { tag: 'Code', sensitive: false };
  }

  return { tag: 'Text', sensitive: false };
}

/** POSIX shell single-quote escaping: safe for Termux/bash copy-paste commands. */
export function shellQuote(value: string): string {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function isMediaUrl(url: string): boolean {
  return /(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|reddit\.com|vimeo\.com)/i.test(
    url
  );
}

export interface YtDlpExtraOptions {
  sponsorBlock?: boolean;
  rateLimit?: string;
  browserCookies?: 'none' | 'firefox' | 'chrome' | 'brave' | 'chromium';
  playlistItems?: string;
  noPlaylist?: boolean;
}

export function buildYtDlpCommand(
  job: MediaRipJob,
  platform: 'linux' | 'termux',
  extra?: YtDlpExtraOptions
): string {
  const parts: string[] = ['yt-dlp'];

  if (job.format === 'mp3-320') {
    parts.push('-x', '--audio-format mp3', '--audio-quality 320K');
  } else if (job.format === 'm4a-best') {
    parts.push('-x', '--audio-format m4a', '--audio-quality 0');
  } else if (job.format === 'mp4-1080') {
    parts.push('-f "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]"', '--merge-output-format mp4');
  } else if (job.format === 'mp4-max') {
    parts.push('-f "bv*+ba/b"', '--merge-output-format mp4');
  } else if (job.format === 'subs-only') {
    parts.push('--write-auto-sub', '--write-sub', '--sub-lang en', '--skip-download', '--convert-subs srt');
  }

  if (job.embedMeta && job.format !== 'subs-only') {
    parts.push('--embed-metadata', '--embed-thumbnail');
  }

  if (extra?.sponsorBlock && job.format !== 'subs-only') {
    parts.push('--sponsorblock-remove sponsor,selfpromo');
  }

  if (extra?.noPlaylist) {
    parts.push('--no-playlist');
  } else if (extra?.playlistItems?.trim() && /^[0-9,\-: ]+$/.test(extra.playlistItems.trim())) {
    parts.push(`--playlist-items "${extra.playlistItems.trim()}"`);
  }

  if (extra?.rateLimit?.trim() && /^[0-9]+[kKmMgG]?$/.test(extra.rateLimit.trim())) {
    parts.push(`--limit-rate ${extra.rateLimit.trim()}`);
  }

  if (job.trimSilence && (job.format === 'mp3-320' || job.format === 'm4a-best')) {
    parts.push('--postprocessor-args "ffmpeg:-af silenceremove=start_periods=1:start_silence=0.5:start_threshold=-50dB"');
  }

  if (extra?.browserCookies && extra.browserCookies !== 'none') {
    parts.push(`--cookies-from-browser ${extra.browserCookies}`);
  } else if (job.cookieContainer !== 'none') {
    parts.push(`--cookies "~/cyberdeck/cookies/${job.cookieContainer.toLowerCase().replace(/[^a-z0-9_-]/g, '')}.txt"`);
  }

  const outputPath =
    platform === 'termux'
      ? '"~/storage/shared/Cyberdeck/Media/%(title)s [%(id)s].%(ext)s"'
      : '"~/Cyberdeck/Media/%(title)s [%(id)s].%(ext)s"';

  parts.push('-o', outputPath);
  // Shell-safe single-quoted URL escaping
  const escapedUrl = `'${job.url.replace(/'/g, "'\\''")}'`;
  parts.push(escapedUrl);

  let cmd = parts.join(' ');
  if (job.transcribe) {
    // yt-dlp hands the real output path to --exec, so the transcript step never depends on a placeholder.
    const transcriptDir = platform === 'termux' ? '~/storage/shared/Cyberdeck/Transcripts' : '~/Cyberdeck/Transcripts';
    cmd += `\nmkdir -p "${transcriptDir}" && yt-dlp ${shellQuote(job.url)} --skip-download --exec "whisper --model base --output_format txt --output_dir ${transcriptDir.replace('~', '$HOME')} %(filepath)q"`;
  }
  return cmd;
}

export function buildMediaSetupScript(platform: 'linux' | 'termux'): string {
  if (platform === 'termux') {
    return [
      'pkg update && pkg upgrade -y',
      'pkg install python ffmpeg -y',
      'pip install -U yt-dlp',
      'termux-setup-storage',
      'mkdir -p ~/storage/shared/Cyberdeck/Media ~/storage/shared/Cyberdeck/Transcripts',
    ].join('\n');
  }
  return [
    '# Debian/Ubuntu/Arch (adjust package manager as needed)',
    'sudo apt update && sudo apt install -y python3-pip ffmpeg',
    'pip3 install -U yt-dlp',
    'mkdir -p ~/Cyberdeck/Media ~/Cyberdeck/Transcripts ~/cyberdeck/cookies',
  ].join('\n');
}
