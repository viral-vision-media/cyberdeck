import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Zap,
} from 'lucide-react';
import { useDeck } from '../context/DeckContext';
import { auditPassword, generateStrongPassword, generateTotp } from '../lib/crypto';
import { sanitizeHttpUrl } from '../lib/safety';
import type { VaultApiKey, VaultLogin, VaultNote, VaultRecoverySet, VaultTotp } from '../types/cyberdeck';

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function BlackboxVaultModule() {
  const {
    vaultBlob,
    vaultUnlocked,
    vaultSessionOnly,
    vaultData,
    initVault,
    startSessionVault,
    unlockVault,
    lockVault,
    saveVaultData,
    resetVault,
    containers,
    openTab,
    setActiveProfileFilter,
    copyText,
    notify,
  } = useDeck();

  const [tab, setTab] = useState<'logins' | 'keys' | 'totp' | 'recovery' | 'notes' | 'audit'>('logins');
  const [search, setSearch] = useState('');
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [loadStarter, setLoadStarter] = useState(true);
  const [authError, setAuthError] = useState('');
  const [busy, setBusy] = useState(false);

  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [totpCodes, setTotpCodes] = useState<Record<string, { code: string; remaining: number }>>({});
  const [now, setNow] = useState(Date.now());

  // Forms
  const [loginTitle, setLoginTitle] = useState('');
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginContainer, setLoginContainer] = useState('G1');
  const [loginUrl, setLoginUrl] = useState('');
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [bulkLoginText, setBulkLoginText] = useState('');

  const [keyName, setKeyName] = useState('');
  const [keyProvider, setKeyProvider] = useState('Gemini');
  const [keyValue, setKeyValue] = useState('');
  const [keyExpires, setKeyExpires] = useState('');
  const [keyQuota, setKeyQuota] = useState('');

  const [totpIssuer, setTotpIssuer] = useState('');
  const [totpAccount, setTotpAccount] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [totpContainer, setTotpContainer] = useState('G1');

  const [recService, setRecService] = useState('');
  const [recAccount, setRecAccount] = useState('');
  const [recContainer, setRecContainer] = useState('G1');
  const [recRawCodes, setRecRawCodes] = useState('');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteTtl, setNoteTtl] = useState<'none' | '5m' | '1h' | '24h'>('none');

  // Refresh TOTP codes every second while unlocked
  useEffect(() => {
    if (!vaultUnlocked || !vaultData) return;
    let active = true;
    const updateCodes = async () => {
      const ts = Date.now();
      setNow(ts);
      const next: Record<string, { code: string; remaining: number }> = {};
      for (const item of vaultData.totp) {
        try {
          next[item.id] = await generateTotp(item.secret, ts);
        } catch {
          next[item.id] = { code: 'ERROR!', remaining: 30 };
        }
      }
      if (active) setTotpCodes(next);
    };
    updateCodes();
    const id = setInterval(updateCodes, 1000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [vaultUnlocked, vaultData]);

  // Password Audit Memo
  const auditResults = useMemo(() => {
    if (!vaultData) return [];
    const counts = new Map<string, number>();
    vaultData.logins.forEach((l) => counts.set(l.password, (counts.get(l.password) ?? 0) + 1));
    return vaultData.logins.map((l) => {
      const base = auditPassword(l.password);
      const reused = (counts.get(l.password) ?? 0) > 1;
      const issues = reused ? [...base.issues, 'Password reused across multiple entries'] : base.issues;
      return { login: l, score: reused ? Math.min(base.score, 40) : base.score, label: reused ? 'Weak' : base.label, issues };
    });
  }, [vaultData]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (passphrase.length < 8) {
      setAuthError('Passphrase must be at least 8 characters (12+ recommended).');
      return;
    }
    if (passphrase !== confirmPass) {
      setAuthError('Passphrases do not match.');
      return;
    }
    if (!window.isSecureContext) {
      setAuthError('The vault needs a secure origin. Open Cyberdeck via http://localhost or HTTPS.');
      return;
    }
    setBusy(true);
    try {
      await initVault(passphrase, loadStarter);
      setPassphrase('');
      setConfirmPass('');
    } catch {
      setAuthError('Could not initialize encrypted vault.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!window.isSecureContext) {
      setAuthError('The vault needs a secure origin. Open Cyberdeck via http://localhost or HTTPS (e.g. http://127.0.0.1:' + window.location.port + ').');
      return;
    }
    setBusy(true);
    const ok = await unlockVault(passphrase);
    setBusy(false);
    if (!ok) {
      setAuthError('Incorrect master passphrase.');
    } else {
      setPassphrase('');
    }
  };

  // Locking must also hide anything that was revealed, clear search and drop typed secrets.
  useEffect(() => {
    if (!vaultUnlocked) {
      setRevealedIds({});
      setTotpCodes({});
      setSearch('');
      setPassphrase('');
      setConfirmPass('');
      setLoginPass('');
      setKeyValue('');
      setTotpSecret('');
      setNoteBody('');
    }
  }, [vaultUnlocked]);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const persist = async (next: Parameters<typeof saveVaultData>[0], msg: string): Promise<boolean> => {
    try {
      const ok = await saveVaultData(next);
      if (ok === false) {
        notify('Vault was locked while saving — nothing was written.', 'warn');
        return false;
      }
      notify(msg, 'success');
      return true;
    } catch {
      notify('Failed to encrypt and save vault.', 'error');
      return false;
    }
  };

  // Locked / Setup Screen
  if (!vaultUnlocked || !vaultData) {
    return (
      <div className="max-w-md mx-auto mt-8 deck-surface rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#132230] border border-[#22D3EE]/30 flex items-center justify-center text-[#22D3EE]">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              {vaultBlob ? 'Unlock Blackbox Vault' : 'Initialize Blackbox Vault'}
            </h2>
            <p className="text-xs text-[#8B9BB0]">AES-256-GCM encrypted locally via Web Crypto</p>
          </div>
        </div>

        <form onSubmit={vaultBlob ? handleUnlock : handleSetup} className="space-y-3">
          <div>
            <label className="block text-xs text-[#C9D4E0] mb-1">Master Passphrase</label>
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter passphrase"
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#22D3EE]"
              required
            />
          </div>

          {!vaultBlob && (
            <>
              <div>
                <label className="block text-xs text-[#C9D4E0] mb-1">Confirm Passphrase</label>
                <input
                  type="password"
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  placeholder="Re-enter passphrase"
                  className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2.5 text-sm text-white outline-none focus:border-[#22D3EE]"
                  required
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-[#8B9BB0] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={loadStarter}
                  onChange={(e) => setLoadStarter(e.target.checked)}
                  className="accent-[#22D3EE]"
                />
                Include sample entries (demo login, token, and TOTP)
              </label>
            </>
          )}

          {authError && <p className="text-xs text-[#F87171]">{authError}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-10 bg-[#22D3EE] hover:bg-[#38BDF8] disabled:opacity-50 text-[#06080B] font-medium text-sm rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            <Unlock className="w-4 h-4" />
            {busy ? 'Deriving Key...' : vaultBlob ? 'Unlock Encrypted Vault' : 'Create Encrypted Vault'}
          </button>
        </form>

        {/* 1-Click Passwordless Quick Access (RAM-only, never leaks raw secrets to localStorage) */}
        <div className="pt-3 border-t border-[#1E2736] space-y-2.5">
          <button
            type="button"
            onClick={() => startSessionVault(true)}
            className="w-full h-10 bg-[#132230] border border-[#22D3EE]/35 hover:border-[#22D3EE] text-[#22D3EE] font-medium text-xs rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            <Zap className="w-4 h-4" /> Quick Open (No Passphrase — Session RAM)
          </button>
          <p className="text-[11px] text-[#5C6B80] text-center leading-relaxed">
            Instantly add accounts, API references, 2FA, and recovery codes without a password. Held strictly in memory until you choose to encrypt &amp; save.
          </p>
        </div>

        <div className="pt-3 border-t border-[#1E2736] flex items-center justify-between text-xs text-[#5C6B80]">
          <span>Ciphertext only on disk</span>
          {vaultBlob && (
            <button
              type="button"
              onClick={resetVault}
              className="text-[#F87171] hover:underline"
            >
              Reset Vault
            </button>
          )}
        </div>
      </div>
    );
  }

  const recoverySets = vaultData.recoverySets ?? [];
  const activeNotes = vaultData.notes.filter((n) => !n.expiresAt || n.expiresAt > now);
  useEffect(() => {
    if (vaultData && vaultData.notes.some((n) => n.expiresAt && n.expiresAt <= Date.now())) {
      void persist((prev) => ({ ...prev, notes: prev.notes.filter((n) => !n.expiresAt || n.expiresAt > Date.now()) }), 'Expired notes deleted.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);
  const q = search.trim().toLowerCase();
  const visibleLogins = vaultData.logins.filter(
    (l) => !q || l.title.toLowerCase().includes(q) || l.username.toLowerCase().includes(q) || l.containerId.toLowerCase().includes(q)
  );
  const visibleKeys = vaultData.apiKeys.filter(
    (k) => !q || k.name.toLowerCase().includes(q) || k.provider.toLowerCase().includes(q) || k.quotaNote.toLowerCase().includes(q)
  );
  const visibleTotp = vaultData.totp.filter(
    (t) => !q || t.issuer.toLowerCase().includes(q) || t.account.toLowerCase().includes(q) || t.containerId.toLowerCase().includes(q)
  );
  const visibleRecovery = recoverySets.filter(
    (r) => !q || r.service.toLowerCase().includes(q) || r.account.toLowerCase().includes(q) || r.containerId.toLowerCase().includes(q)
  );
  const visibleNotes = activeNotes.filter(
    (n) => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)
  );

  const handleAddRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = recRawCodes
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!recService.trim() || lines.length === 0) return;
    const item: VaultRecoverySet = {
      id: uid('rec'),
      service: recService.trim(),
      account: recAccount.trim() || 'default',
      containerId: recContainer,
      codes: lines.map((value) => ({ value, used: false })),
      updatedAt: Date.now(),
    };
    const saved = await persist((prev) => ({ ...prev, recoverySets: [item, ...(prev.recoverySets ?? [])] }), `Saved ${lines.length} recovery codes.`);
    if (!saved) return;;
    setRecService('');
    setRecAccount('');
    setRecRawCodes('');
  };

  const handlePromoteSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (passphrase.length < 8) {
      setAuthError('Passphrase must be at least 8 characters (12+ recommended).');
      return;
    }
    if (passphrase !== confirmPass) {
      setAuthError('Passphrases do not match.');
      return;
    }
    if (vaultBlob && !window.confirm('An encrypted vault already exists on this device. The previous vault is backed up, but this session will replace it. Continue?')) {
      return;
    }
    setBusy(true);
    try {
      await initVault(passphrase, false);
      setPassphrase('');
      setConfirmPass('');
      setPromoteOpen(false);
    } catch {
      setAuthError('Could not encrypt session vault.');
    } finally {
      setBusy(false);
    }
  };

  const envExampleTemplate = vaultData.apiKeys
    .map((k) => {
      const envName = k.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'SERVICE_API_KEY';
      return `# ${k.provider}${k.quotaNote ? ` — ${k.quotaNote}` : ''}\n${envName}="YOUR_${envName}"`;
    })
    .join('\n\n');

  const handleAddLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginTitle.trim() || !loginPass) return;
    const item: VaultLogin = {
      id: uid('vl'),
      title: loginTitle.trim(),
      username: loginUser.trim(),
      password: loginPass,
      url: loginUrl.trim(),
      containerId: loginContainer,
      notes: '',
      updatedAt: Date.now(),
    };
    const saved = await persist((prev) => ({ ...prev, logins: [item, ...prev.logins] }), 'Login saved and encrypted.');
    if (!saved) return;;
    setLoginTitle('');
    setLoginUser('');
    setLoginPass('');
    setLoginUrl('');
  };

  const handleBulkImportLogins = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = bulkLoginText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return;

    const imported: VaultLogin[] = [];
    const rows = lines.map(parseCsvLine).filter((r) => r.some((c) => c.trim()));
    const header = rows[0].map((c) => c.trim().toLowerCase());
    const hasHeader = header.some((c) => ['name', 'title', 'url', 'login_uri', 'username', 'login_username', 'password', 'login_password'].includes(c));
    const col = (...names: string[]) => header.findIndex((c) => names.includes(c));
    const idxTitle = col('name', 'title');
    const idxUrl = col('url', 'login_uri', 'website', 'origin');
    const idxUser = col('username', 'login_username', 'user name', 'email');
    const idxPass = col('password', 'login_password');
    const dataRows = (hasHeader ? rows.slice(1) : rows).slice(0, 100);
    for (const cols of dataRows) {
      if (hasHeader && idxPass >= 0) {
        if (!cols[idxPass]) continue;
        imported.push({
          id: uid('vl'),
          title: (idxTitle >= 0 ? cols[idxTitle] : '') || cols[idxUser] || 'Imported Login',
          url: idxUrl >= 0 ? cols[idxUrl] : '',
          username: idxUser >= 0 ? cols[idxUser] : '',
          password: cols[idxPass],
          containerId: loginContainer,
          notes: 'CSV import',
          updatedAt: Date.now(),
        });
      } else if (cols.length >= 4) {
        imported.push({
          id: uid('vl'),
          title: cols[0] || 'Imported Login',
          url: cols[1] || '',
          username: cols[2] || '',
          password: cols[3] || '',
          containerId: loginContainer,
          notes: 'CSV import',
          updatedAt: Date.now(),
        });
      } else if (cols.length === 3) {
        imported.push({
          id: uid('vl'),
          title: cols[0] || 'Imported Login',
          username: cols[1] || '',
          password: cols[2] || '',
          url: '',
          containerId: loginContainer,
          notes: 'Bulk import',
          updatedAt: Date.now(),
        });
      } else if (cols.length === 2) {
        imported.push({
          id: uid('vl'),
          title: cols[0].split('@')[0] || cols[0] || 'Imported Login',
          username: cols[0] || '',
          password: cols[1] || '',
          url: '',
          containerId: loginContainer,
          notes: 'Bulk import',
          updatedAt: Date.now(),
        });
      }
    }

    if (imported.length === 0) {
      notify('Use format: email,password OR title,url,username,password', 'warn');
      return;
    }

    const saved = await persist((prev) => ({ ...prev, logins: [...imported, ...prev.logins] }), `Imported ${imported.length} logins into ${loginContainer}.`);
    if (!saved) return;;
    setBulkLoginText('');
    setBulkImportOpen(false);
  };

  const handleAddApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim() || !keyValue.trim()) return;
    const item: VaultApiKey = {
      id: uid('ak'),
      name: keyName.trim(),
      provider: keyProvider,
      keyValue: keyValue.trim(),
      expiresAt: keyExpires,
      quotaNote: keyQuota.trim(),
      updatedAt: Date.now(),
    };
    const saved = await persist((prev) => ({ ...prev, apiKeys: [item, ...prev.apiKeys] }), 'API key encrypted in vault.');
    if (!saved) return;;
    setKeyName('');
    setKeyValue('');
    setKeyExpires('');
    setKeyQuota('');
  };

  const handleAddTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpIssuer.trim() || !totpSecret.trim()) return;
    const item: VaultTotp = {
      id: uid('totp'),
      issuer: totpIssuer.trim(),
      account: totpAccount.trim() || 'default',
      secret: totpSecret.replace(/\s+/g, '').toUpperCase(),
      containerId: totpContainer,
    };
    const saved = await persist((prev) => ({ ...prev, totp: [item, ...prev.totp] }), '2FA authenticator added.');
    if (!saved) return;;
    setTotpIssuer('');
    setTotpAccount('');
    setTotpSecret('');
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    const ttlMap = { none: null, '5m': 5 * 60_000, '1h': 3600_000, '24h': 86_400_000 };
    const delta = ttlMap[noteTtl];
    const item: VaultNote = {
      id: uid('vn'),
      title: noteTitle.trim(),
      body: noteBody.trim(),
      expiresAt: delta ? Date.now() + delta : null,
      createdAt: Date.now(),
    };
    const saved = await persist((prev) => ({ ...prev, notes: [item, ...prev.notes] }), 'Encrypted note stored.');
    if (!saved) return;;
    setNoteTitle('');
    setNoteBody('');
  };

  return (
    <div className="space-y-4">
      {vaultSessionOnly && (
        <div className="deck-surface rounded-xl p-3 border-[#F59E0B]/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#FDE68A]">
            <strong>Quick Session Mode (No Passphrase):</strong> Data is in RAM only and clears on page refresh.
          </span>
          <button
            type="button"
            onClick={() => setPromoteOpen((p) => !p)}
            className="px-3 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg whitespace-nowrap"
          >
            {promoteOpen ? 'Hide' : 'Encrypt & Save to Disk'}
          </button>
        </div>
      )}

      {vaultSessionOnly && promoteOpen && (
        <form onSubmit={handlePromoteSession} className="deck-surface rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="New passphrase (min 6 chars)"
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
            required
          />
          <input
            type="password"
            value={confirmPass}
            onChange={(e) => setConfirmPass(e.target.value)}
            placeholder="Confirm passphrase"
            className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
            required
          />
          <button
            type="submit"
            disabled={busy}
            className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] text-xs font-medium rounded-lg px-4 py-2"
          >
            {busy ? 'Encrypting...' : 'Save AES-256 Vault'}
          </button>
          {authError && <p className="sm:col-span-3 text-xs text-[#F87171]">{authError}</p>}
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
          {(
            [
              { id: 'logins', label: `Logins (${vaultData.logins.length})` },
              { id: 'keys', label: `API Keys (${vaultData.apiKeys.length})` },
              { id: 'totp', label: `2FA (${vaultData.totp.length})` },
              { id: 'recovery', label: `Recovery (${recoverySets.length})` },
              { id: 'notes', label: `Notes (${activeNotes.length})` },
              { id: 'audit', label: 'Auditor' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === item.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 h-9 px-2.5 bg-[#06080B] border border-[#1E2736] rounded-lg">
            <Search className="w-3.5 h-3.5 text-[#5C6B80]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vault..."
              className="w-32 sm:w-44 bg-transparent text-xs text-white outline-none"
            />
          </div>
          <button
            type="button"
            onClick={lockVault}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#F59E0B] text-[#FDE68A] rounded-lg whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" /> {vaultSessionOnly ? 'Wipe RAM' : 'Lock Vault'}
          </button>
        </div>
      </div>

      {/* LOGINS */}
      {tab === 'logins' && (
        <div className="space-y-4">
          <form onSubmit={handleAddLogin} className="deck-surface rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <input
              value={loginTitle}
              onChange={(e) => setLoginTitle(e.target.value)}
              placeholder="Title (e.g. Gmail 4 / FB)"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <input
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              placeholder="Email or username"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
            />
            <div className="flex gap-1.5">
              <input
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                placeholder="Password"
                className="flex-1 min-w-0 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
                required
              />
              <button
                type="button"
                onClick={() => setLoginPass(generateStrongPassword(20))}
                className="px-2 bg-[#131922] border border-[#1E2736] rounded-lg text-[#22D3EE] hover:border-[#22D3EE]"
                title="Generate strong password"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              value={loginUrl}
              onChange={(e) => setLoginUrl(e.target.value)}
              placeholder="Site URL (optional)"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
            />
            <select
              value={loginContainer}
              onChange={(e) => setLoginContainer(e.target.value)}
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
            >
              {containers.map((c) => (
                <option key={c.id} value={c.id}>
                  Link: {c.id}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium text-xs rounded-lg px-3 py-2 inline-flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Save Login
            </button>
          </form>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#5C6B80]">Bulk import Chrome/Bitwarden CSV or email,password pairs into {loginContainer}</span>
            <button
              type="button"
              onClick={() => setBulkImportOpen((v) => !v)}
              className="text-[#22D3EE] hover:underline whitespace-nowrap"
            >
              {bulkImportOpen ? 'Close Bulk Import' : '+ Bulk Import Logins'}
            </button>
          </div>

          {bulkImportOpen && (
            <form onSubmit={handleBulkImportLogins} className="deck-surface rounded-xl p-4 space-y-2.5">
              <textarea
                value={bulkLoginText}
                onChange={(e) => setBulkLoginText(e.target.value)}
                placeholder={'Paste lines in any format:\nemail,password\ntitle,username,password\nname,url,username,password'}
                rows={4}
                className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
                required
              />
              <button
                type="submit"
                className="bg-[#132230] border border-[#22D3EE]/40 hover:border-[#22D3EE] text-[#22D3EE] font-medium text-xs rounded-lg px-4 py-2"
              >
                Import into {loginContainer}
              </button>
            </form>
          )}

          <div className="deck-surface rounded-xl divide-y divide-[#1E2736]">
            {visibleLogins.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#5C6B80]">No logins match your filter.</div>
            ) : (
              visibleLogins.map((l) => {
                const shown = Boolean(revealedIds[l.id]);
                const safeSite = l.url ? sanitizeHttpUrl(l.url) : null;
                return (
                  <div key={l.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">{l.title}</span>
                        <span className="text-xs font-mono text-[#22D3EE]">{l.containerId}</span>
                      </div>
                      <div className="text-xs font-mono text-[#8B9BB0] mt-0.5 truncate">{l.username}</div>
                      <div className="text-xs font-mono text-[#C9D4E0] mt-1">
                        {shown ? l.password : '••••••••••••••••'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {safeSite && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveProfileFilter(l.containerId);
                            openTab(l.containerId, { title: l.title, url: safeSite });
                          }}
                          className="px-2.5 py-2 text-xs text-[#E6EDF3] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE] inline-flex items-center gap-1"
                          title="Open inside linked profile"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Open
                        </button>
                      )}
                      {l.username && (
                        <button
                          type="button"
                          onClick={() => copyText(l.username, 'Email/username copied', false)}
                          className="px-2.5 py-2 text-xs text-[#E6EDF3] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE]"
                        >
                          Email
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleReveal(l.id)}
                        className="p-2 text-[#8B9BB0] hover:text-white bg-[#131922] border border-[#1E2736] rounded-lg"
                        title={shown ? 'Hide' : 'Reveal'}
                      >
                        {shown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(l.password, 'Password copied (auto-wipes in 60s)', true, true)}
                        className="px-2.5 py-2 text-xs text-[#22D3EE] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#22D3EE] inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" /> Pass
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          persist(
                            { ...vaultData, logins: vaultData.logins.filter((x) => x.id !== l.id) },
                            'Login deleted.'
                          )
                        }
                        className="p-2 text-[#5C6B80] hover:text-[#EF4444]"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* API KEYS */}
      {tab === 'keys' && (
        <div className="space-y-4">
          <form onSubmit={handleAddApiKey} className="deck-surface rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <input
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Key name"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <select
              value={keyProvider}
              onChange={(e) => setKeyProvider(e.target.value)}
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
            >
              <option>Gemini</option>
              <option>OpenAI</option>
              <option>Anthropic</option>
              <option>Groq</option>
              <option>OpenRouter</option>
              <option>GitHub</option>
              <option>Telegram Bot</option>
              <option>Cloudflare</option>
              <option>Stripe</option>
              <option>Custom</option>
            </select>
            <input
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              placeholder="Paste token / key"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <input
              value={keyQuota}
              onChange={(e) => setKeyQuota(e.target.value)}
              placeholder="Quota / note"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
            />
            <input
              type="date"
              value={keyExpires}
              onChange={(e) => setKeyExpires(e.target.value)}
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs font-mono text-white outline-none"
            />
            <button
              type="submit"
              className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium text-xs rounded-lg px-3 py-2"
            >
              Store Key
            </button>
          </form>

          {vaultData.apiKeys.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => copyText(envExampleTemplate, 'Copied safe .env.example template (placeholders only)')}
                className="px-3 py-1.5 text-xs text-[#22D3EE] bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] rounded-lg"
              >
                Copy .env.example Template
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleKeys.map((k) => {
              const shown = Boolean(revealedIds[k.id]);
              const daysLeft = k.expiresAt
                ? Math.ceil((new Date(k.expiresAt).getTime() - now) / 86_400_000)
                : null;
              return (
                <div key={k.id} className="deck-surface rounded-xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#22D3EE]" />
                        <span className="text-sm font-semibold text-white">{k.name}</span>
                      </div>
                      <p className="text-xs text-[#8B9BB0] mt-0.5">
                        {k.provider}
                        {k.quotaNote ? ` · ${k.quotaNote}` : ''}
                        {daysLeft !== null ? ` · ${daysLeft >= 0 ? `${daysLeft}d left` : 'Expired'}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        persist(
                          { ...vaultData, apiKeys: vaultData.apiKeys.filter((x) => x.id !== k.id) },
                          'API key removed.'
                        )
                      }
                      className="p-1 text-[#5C6B80] hover:text-[#EF4444]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-[#E6EDF3] break-all">
                    {shown ? k.keyValue : `${k.keyValue.slice(0, 6)}••••••••••••${k.keyValue.slice(-4)}`}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleReveal(k.id)}
                      className="px-2.5 py-1.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:border-[#2B384D]"
                    >
                      {shown ? 'Hide' : 'Reveal'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(k.keyValue, 'API key copied (auto-wipes in 60s)', true, true)}
                      className="px-2.5 py-1.5 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg hover:border-[#22D3EE]"
                    >
                      Copy Key
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2FA TOTP AUTHENTICATOR */}
      {tab === 'totp' && (
        <div className="space-y-4">
          <form onSubmit={handleAddTotp} className="deck-surface rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <input
              value={totpIssuer}
              onChange={(e) => setTotpIssuer(e.target.value)}
              placeholder="Issuer (e.g. GitHub)"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <input
              value={totpAccount}
              onChange={(e) => setTotpAccount(e.target.value)}
              placeholder="Account email"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
            />
            <input
              value={totpSecret}
              onChange={(e) => setTotpSecret(e.target.value)}
              placeholder="Base32 secret key"
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <select
              value={totpContainer}
              onChange={(e) => setTotpContainer(e.target.value)}
              className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
            >
              {containers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium text-xs rounded-lg px-3 py-2"
            >
              Add 2FA Code
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleTotp.map((item) => {
              const live = totpCodes[item.id] ?? { code: '------', remaining: 30 };
              const pct = (live.remaining / 30) * 100;
              return (
                <div key={item.id} className="deck-surface rounded-xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-white">{item.issuer}</div>
                      <div className="text-xs font-mono text-[#8B9BB0]">
                        {item.account} · {item.containerId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        persist(
                          { ...vaultData, totp: vaultData.totp.filter((x) => x.id !== item.id) },
                          '2FA token removed.'
                        )
                      }
                      className="text-[#5C6B80] hover:text-[#EF4444]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => copyText(live.code, '6-digit code copied (auto-wipes in 60s)', true, true)}
                      className="font-mono text-2xl font-bold tracking-[0.18em] text-[#22D3EE] hover:text-white tabular-nums transition-colors"
                      title="Click to copy OTP"
                    >
                      {live.code.slice(0, 3)} {live.code.slice(3)}
                    </button>
                    <span className="font-mono text-xs text-[#8B9BB0] tabular-nums">{live.remaining}s</span>
                  </div>

                  <div className="h-1 w-full bg-[#131922] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-1000 linear ${
                        live.remaining <= 6 ? 'bg-[#EF4444]' : 'bg-[#22D3EE]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* RECOVERY BACKUP CODES */}
      {tab === 'recovery' && (
        <div className="space-y-4">
          <form onSubmit={handleAddRecovery} className="deck-surface rounded-xl p-4 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                value={recService}
                onChange={(e) => setRecService(e.target.value)}
                placeholder="Service (e.g. Gmail 1 / Facebook / GitHub)"
                className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
                required
              />
              <input
                value={recAccount}
                onChange={(e) => setRecAccount(e.target.value)}
                placeholder="Account email"
                className="bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
              />
              <select
                value={recContainer}
                onChange={(e) => setRecContainer(e.target.value)}
                className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
              >
                {containers.map((c) => (
                  <option key={c.id} value={c.id}>
                    Link: {c.id}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              value={recRawCodes}
              onChange={(e) => setRecRawCodes(e.target.value)}
              placeholder="Paste recovery codes (one per line or comma separated)..."
              rows={3}
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <button
              type="submit"
              className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium text-xs rounded-lg px-4 py-2"
            >
              Save Recovery Codes
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleRecovery.map((set) => {
              const unusedCount = set.codes.filter((c) => !c.used).length;
              return (
                <div key={set.id} className="deck-surface rounded-xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {set.service}{' '}
                        <span className="text-[11px] font-mono text-[#22D3EE] ml-1">{set.containerId}</span>
                      </div>
                      <div className="text-xs font-mono text-[#8B9BB0] tabular-nums">
                        {set.account} · {unusedCount}/{set.codes.length} unused
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        persist(
                          { ...vaultData, recoverySets: recoverySets.filter((x) => x.id !== set.id) },
                          'Recovery set deleted.'
                        )
                      }
                      className="text-[#5C6B80] hover:text-[#EF4444]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {set.codes.map((c, idx) => (
                      <div
                        key={`${set.id}-${idx}`}
                        className={`px-2 py-1.5 rounded border text-xs font-mono flex items-center justify-between gap-1 ${
                          c.used
                            ? 'bg-[#080B10] border-[#1E2736] text-[#5C6B80] line-through'
                            : 'bg-[#06080B] border-[#1E2736] text-[#E6EDF3]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => copyText(c.value, 'Recovery code copied (auto-wipes in 60s)', true, true)}
                          className="truncate text-left hover:text-[#22D3EE]"
                        >
                          {c.value}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = recoverySets.map((rs) =>
                              rs.id === set.id
                                ? { ...rs, codes: rs.codes.map((item, i) => (i === idx ? { ...item, used: !item.used } : item)) }
                                : rs
                            );
                            persist((prev) => ({ ...prev, recoverySets: updated }), c.used ? 'Marked unused.' : 'Marked used.');
                          }}
                          className={`shrink-0 ${c.used ? 'text-[#5C6B80]' : 'text-[#10B981]'}`}
                          title={c.used ? 'Mark unused' : 'Mark used'}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DEAD-DROP NOTES */}
      {tab === 'notes' && (
        <div className="space-y-4">
          <form onSubmit={handleAddNote} className="deck-surface rounded-xl p-4 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title"
                className="sm:col-span-2 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#22D3EE]"
                required
              />
              <select
                value={noteTtl}
                onChange={(e) => setNoteTtl(e.target.value as typeof noteTtl)}
                className="bg-[#06080B] border border-[#1E2736] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
              >
                <option value="none">No self-destruct</option>
                <option value="5m">Auto-delete in 5 min</option>
                <option value="1h">Auto-delete in 1 hour</option>
                <option value="24h">Auto-delete in 24 hours</option>
              </select>
            </div>
            <textarea
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Encrypted recovery codes, private notes, or bank memos..."
              rows={3}
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs text-white outline-none focus:border-[#22D3EE]"
              required
            />
            <button
              type="submit"
              className="bg-[#22D3EE] hover:bg-[#38BDF8] text-[#06080B] font-medium text-xs rounded-lg px-4 py-2"
            >
              Encrypt Note
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleNotes.map((n) => (
              <div key={n.id} className="deck-surface rounded-xl p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{n.title}</div>
                    {n.expiresAt && (
                      <div className="text-[11px] font-mono text-[#F59E0B]">
                        Expires {new Date(n.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      persist(
                        { ...vaultData, notes: vaultData.notes.filter((x) => x.id !== n.id) },
                        'Encrypted note deleted.'
                      )
                    }
                    className="text-[#5C6B80] hover:text-[#EF4444]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-[#C9D4E0] whitespace-pre-wrap leading-relaxed">{n.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PASSWORD AUDITOR */}
      {tab === 'audit' && (
        <div className="deck-surface rounded-xl divide-y divide-[#1E2736]">
          <div className="p-4">
            <h3 className="text-sm font-semibold text-white">Local Password Health Audit</h3>
            <p className="text-xs text-[#8B9BB0] mt-0.5">Checks length, complexity, repetition, and reuse strictly in browser memory.</p>
          </div>
          {auditResults.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5C6B80]">Add logins to run a password health audit.</div>
          ) : (
            auditResults.map(({ login, score, label, issues }) => (
              <div key={login.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {label === 'Weak' ? (
                      <ShieldAlert className="w-4 h-4 text-[#EF4444]" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                    )}
                    <span className="text-sm font-medium text-white">{login.title}</span>
                    <span className="text-xs font-mono text-[#5C6B80]">{login.containerId}</span>
                  </div>
                  {issues.length > 0 && (
                    <p className="text-xs text-[#FDE68A] mt-1">{issues.join(' · ')}</p>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      label === 'Weak'
                        ? 'text-[#EF4444]'
                        : label === 'Fair'
                        ? 'text-[#F59E0B]'
                        : 'text-[#10B981]'
                    }`}
                  >
                    {label} · {score}/100
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** RFC 4180-style CSV line parser: handles quoted fields, escaped quotes ("") and commas inside quotes. */
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out;
}
