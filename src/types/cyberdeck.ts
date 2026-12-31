export type ModuleId =
  | 'bridge'
  | 'ghostshell'
  | 'research'
  | 'copilot'
  | 'leads'
  | 'forge'
  | 'blackbox'
  | 'memory'
  | 'media'
  | 'netrunner'
  | 'field'
  | 'blackout'
  | 'tradedeck';

export type UserAgentProfile = 'Android Mobile' | 'iOS Safari' | 'Linux Desktop' | 'Windows Desktop';
export type RoutingMode = 'Direct' | 'WARP WireGuard' | 'Tor SOCKS5';
export type DohProvider = 'Quad9 9.9.9.9' | 'Cloudflare 1.1.1.1' | 'AdGuard DNS';

export interface IdentityContainer {
  id: string;
  label: string;
  group: 'Gmail' | 'Social' | 'Finance' | 'Work' | 'Disposable';
  color: string;
  userAgent: UserAgentProfile;
  routing: RoutingMode;
  doh: DohProvider;
  adShield: boolean;
  darkShader: boolean;
  notes: string;
}

export interface BrowserTab {
  id: string;
  containerId: string;
  title: string;
  url: string;
  history?: string[];
  historyIndex?: number;
  burner: boolean;
  userAgent: UserAgentProfile;
  routing: RoutingMode;
  adShield: boolean;
  darkShader: boolean;
  agentState: 'idle' | 'watching' | 'summarizing';
  lastUpdated: number;
  notes: string;
  pinned?: boolean;
  muted?: boolean;
  zoom?: number;
}

export interface SmartBookmark {
  id: string;
  title: string;
  url: string;
  containerId: string | 'global';
  category: string;
  createdAt: number;
}

export interface SessionSnapshot {
  id: string;
  name: string;
  createdAt: number;
  activeProfileFilter: string;
  tabs: BrowserTab[];
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  containerId: string;
  visitedAt: number;
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  containerId: string;
  status: 'queued' | 'started' | 'completed' | 'failed';
  createdAt: number;
  notes?: string;
}

export type PermissionValue = 'allow' | 'ask' | 'block';

export interface SitePermissionRecord {
  origin: string;
  javascript: PermissionValue;
  cookies: PermissionValue;
  camera: PermissionValue;
  microphone: PermissionValue;
  geolocation: PermissionValue;
  notifications: PermissionValue;
  popups: PermissionValue;
  autoplay: PermissionValue;
  updatedAt: number;
}

export interface BrowserExtensionRule {
  id: string;
  name: string;
  description: string;
  matchPattern: string; // e.g. "*" or "*.github.com"
  kind: 'builtin' | 'css' | 'userscript';
  code: string;
  enabled: boolean;
  containerScope: string; // 'ALL' or containerId
  updatedAt: number;
}

export type SearchEngineId = 'duckduckgo' | 'google' | 'brave' | 'startpage';

export interface BrowserSettings {
  searchEngine: SearchEngineId;
  homepageUrl: string;
  javascriptEnabled: boolean;
  blockThirdPartyCookies: boolean;
  doNotTrack: boolean;
  httpsOnly: boolean;
  restoreLastSession: boolean;
  defaultZoom: number;
  fontSize: 'sm' | 'md' | 'lg';
  downloadDir: string;
  hardwareAcceleration: boolean;
  showBookmarksBar: boolean;
}

export interface VaultLogin {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  containerId: string;
  notes: string;
  updatedAt: number;
}

export interface VaultApiKey {
  id: string;
  name: string;
  provider: string;
  keyValue: string;
  expiresAt: string; // YYYY-MM-DD or ''
  quotaNote: string;
  updatedAt: number;
}

export interface VaultTotp {
  id: string;
  issuer: string;
  account: string;
  secret: string; // Base32
  containerId: string;
}

export interface VaultNote {
  id: string;
  title: string;
  body: string;
  expiresAt: number | null; // epoch ms or null
  createdAt: number;
}

export interface VaultRecoverySet {
  id: string;
  service: string;
  account: string;
  containerId: string;
  codes: Array<{ value: string; used: boolean }>;
  updatedAt: number;
}

export interface VaultPayload {
  logins: VaultLogin[];
  apiKeys: VaultApiKey[];
  totp: VaultTotp[];
  notes: VaultNote[];
  recoverySets?: VaultRecoverySet[];
}

export interface EncryptedBlob {
  v: 1;
  alg: 'AES-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64
  updatedAt: number;
}

export type ClipTag = 'API Key' | 'URL' | 'OTP' | 'Code' | 'Secret' | 'Text';

export interface MemoryClip {
  id: string;
  content: string;
  tag: ClipTag;
  createdAt: number;
  expiresAt: number | null; // 60s auto-wipe for OTP/Secret
  pinned?: boolean;
}

export type MediaFormat = 'mp3-320' | 'm4a-best' | 'mp4-1080' | 'mp4-max' | 'subs-only';

export interface MediaRipJob {
  id: string;
  url: string;
  label: string;
  format: MediaFormat;
  cookieContainer: string; // 'none' or containerId
  embedMeta: boolean;
  trimSilence: boolean;
  transcribe: boolean;
  status: 'queued' | 'ready' | 'archived';
  createdAt: number;
}

export interface AutomationMacro {
  id: string;
  name: string;
  description: string;
  steps: string[];
  targetContainerId: string;
  delaySeconds: string;
  enabled: boolean;
  lastRunAt: number | null;
}

export interface LanDevice {
  id: string;
  name: string;
  ip: string;
  mac: string;
  vendor: string;
  role: 'Router' | 'Linux PC' | 'Phone' | 'SBC / Pi' | 'IoT';
  notes: string;
  blocked?: boolean;
  lastSeen?: string;
}

export interface LeadRecord {
  id: string;
  name: string;
  company: string;
  role: string;
  email: string;
  phone: string;
  website: string;
  tag: string;
  notes: string;
  createdAt: number;
}

export interface OfflineDoc {
  id: string;
  title: string;
  category: 'Linux' | 'Termux' | 'Networking' | 'Security' | 'Crypto' | 'Reference';
  content: string;
  updatedAt: number;
}

export interface DnsResponse {
  domain: string;
  resolver: string;
  latencyMs: number;
  records: Array<{
    type: string;
    status: number;
    dnssec?: boolean;
    answers: Array<{ name: string; ttl: number; data: string }>;
  }>;
}

export interface InspectResponse {
  initialUrl: string;
  finalUrl: string;
  status: number;
  latencyMs: number;
  redirects: Array<{ url: string; status: number }>;
  warnings: string[];
  headerAudit: Array<{
    name: string;
    present: boolean;
    value: string | null;
    importance: string;
  }>;
  passedCount: number;
  totalChecks: number;
  serverBanner: string | null;
  contentType: string | null;
}

export interface ModuleDefinition {
  id: ModuleId;
  label: string;
  shortLabel: string;
  description: string;
  group: 'Core' | 'Trading' | 'Security' | 'Utilities';
  shortcut: string;
}
