import { useMemo, useState } from 'react';
import { Copy, Cpu, RefreshCw } from 'lucide-react';
import { randomUuid } from '../lib/uuid';
import { useDeck } from '../context/DeckContext';
import { generateStrongPassword } from '../lib/crypto';
import { parallelSha256Batch, type ParallelHashBatchResult } from '../lib/hardwareAccel';

type ForgeTool = 'jwt' | 'hash' | 'encode' | 'json' | 'regex' | 'gen' | 'chmod';

async function digestHex(algo: 'SHA-256' | 'SHA-384' | 'SHA-512', text: string): Promise<string> {
  const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256Hex(keyText: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyText),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function decodeBase64Url(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=');
  return decodeURIComponent(
    atob(padded)
      .split('')
      .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
      .join('')
  );
}

function hexFromBytes(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function DevForgeModule() {
  const { copyText } = useDeck();
  const [tool, setTool] = useState<ForgeTool>('jwt');

  // JWT
  const [jwtInput, setJwtInput] = useState('');

  // Hash / HMAC
  const [hashInput, setHashInput] = useState('');
  const [hmacSecret, setHmacSecret] = useState('');
  const [hashes, setHashes] = useState<{ sha256: string; sha384: string; sha512: string; hmac: string } | null>(null);
  const [batchHashInput, setBatchHashInput] = useState('');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchResult, setBatchResult] = useState<ParallelHashBatchResult | null>(null);

  // Encoders
  const [encInput, setEncInput] = useState('');
  const [encOutput, setEncOutput] = useState('');
  const [encError, setEncError] = useState('');

  // JSON
  const [jsonInput, setJsonInput] = useState('{"deck":"cyberdeck","offline":true,"modules":11}');
  const [jsonOutput, setJsonOutput] = useState('');
  const [jsonError, setJsonError] = useState('');

  // Regex
  const [regexPattern, setRegexPattern] = useState('\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Z|a-z]{2,}\\b');
  const [regexFlags, setRegexFlags] = useState('gi');
  const [regexText, setRegexText] = useState('Contact ops@cyberdeck.local or admin@example.org for access.');

  // Generators
  const [genUuid, setGenUuid] = useState(() => randomUuid());
  const [genHex, setGenHex] = useState(() => hexFromBytes(crypto.getRandomValues(new Uint8Array(32))));
  const [genPass, setGenPass] = useState(() => generateStrongPassword(24));

  // Chmod
  const [perm, setPerm] = useState({
    owner: { r: true, w: true, x: true },
    group: { r: true, w: false, x: true },
    other: { r: true, w: false, x: true },
  });

  const jwtDecoded = useMemo(() => {
    const clean = jwtInput.trim();
    if (!clean) return null;
    const parts = clean.split('.');
    if (parts.length < 2) return { error: 'JWT must have at least header and payload separated by dots.' };
    try {
      const header = JSON.parse(decodeBase64Url(parts[0])) as Record<string, unknown>;
      const payload = JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
      const exp = typeof payload.exp === 'number' ? new Date(payload.exp * 1000) : null;
      const expired = exp ? exp.getTime() < Date.now() : false;
      return { header, payload, exp, expired };
    } catch {
      return { error: 'Could not decode Base64URL JSON segments.' };
    }
  }, [jwtInput]);

  const regexResult = useMemo(() => {
    if (!regexPattern) return { matches: [] as string[], error: '' };
    try {
      const safeFlags = regexFlags.includes('g') ? regexFlags : `${regexFlags}g`;
      const re = new RegExp(regexPattern, safeFlags);
      const found = Array.from(regexText.matchAll(re)).map((m) => m[0]);
      return { matches: found.slice(0, 100), error: '' };
    } catch (err: unknown) {
      return { matches: [], error: err instanceof Error ? err.message : 'Invalid pattern' };
    }
  }, [regexFlags, regexPattern, regexText]);

  const computeHashes = async () => {
    if (!hashInput) return;
    const [sha256, sha384, sha512, hmac] = await Promise.all([
      digestHex('SHA-256', hashInput),
      digestHex('SHA-384', hashInput),
      digestHex('SHA-512', hashInput),
      hmacSecret ? hmacSha256Hex(hmacSecret, hashInput) : Promise.resolve(''),
    ]);
    setHashes({ sha256, sha384, sha512, hmac });
  };

  const runParallelBatchHashes = async () => {
    const lines = batchHashInput.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0 || batchRunning) return;
    setBatchRunning(true);
    try {
      const result = await parallelSha256Batch(lines);
      setBatchResult(result);
    } finally {
      setBatchRunning(false);
    }
  };

  const runEncoder = (op: 'b64e' | 'b64d' | 'urle' | 'urld' | 'hexe' | 'hexd') => {
    setEncError('');
    try {
      if (op === 'b64e') setEncOutput(btoa(unescape(encodeURIComponent(encInput))));
      else if (op === 'b64d') setEncOutput(decodeURIComponent(escape(atob(encInput.trim()))));
      else if (op === 'urle') setEncOutput(encodeURIComponent(encInput));
      else if (op === 'urld') setEncOutput(decodeURIComponent(encInput));
      else if (op === 'hexe') setEncOutput(hexFromBytes(new TextEncoder().encode(encInput)));
      else if (op === 'hexd') {
        const clean = encInput.replace(/\s+/g, '');
        if (!clean || clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) {
          throw new Error('Hex input must have an even number of 0-9 / a-f characters.');
        }
        const bytes = new Uint8Array(clean.length / 2);
        for (let i = 0; i < clean.length; i += 2) {
          bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
        }
        setEncOutput(new TextDecoder().decode(bytes));
      }
    } catch (err: unknown) {
      setEncError(err instanceof Error ? err.message : 'Conversion failed.');
      setEncOutput('');
    }
  };

  const formatJson = (pretty: boolean) => {
    setJsonError('');
    try {
      const parsed = JSON.parse(jsonInput);
      setJsonOutput(JSON.stringify(parsed, null, pretty ? 2 : 0));
    } catch (err: unknown) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON.');
      setJsonOutput('');
    }
  };

  const calcOctal = (p: { r: boolean; w: boolean; x: boolean }) => (p.r ? 4 : 0) + (p.w ? 2 : 0) + (p.x ? 1 : 0);
  const calcSym = (p: { r: boolean; w: boolean; x: boolean }) => `${p.r ? 'r' : '-'}${p.w ? 'w' : '-'}${p.x ? 'x' : '-'}`;
  const octal = `${calcOctal(perm.owner)}${calcOctal(perm.group)}${calcOctal(perm.other)}`;
  const symbolic = `${calcSym(perm.owner)}${calcSym(perm.group)}${calcSym(perm.other)}`;

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-1 p-1 bg-[#0D1117] border border-[#1E2736] rounded-lg overflow-x-auto max-w-full">
        {(
          [
            { id: 'jwt', label: 'JWT Inspector' },
            { id: 'hash', label: 'Hashes & HMAC' },
            { id: 'encode', label: 'Encoders' },
            { id: 'json', label: 'JSON' },
            { id: 'regex', label: 'Regex' },
            { id: 'gen', label: 'Key Gen' },
            { id: 'chmod', label: 'Chmod' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTool(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tool === t.id ? 'bg-[#182230] text-[#22D3EE]' : 'text-[#8B9BB0] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* JWT Inspector */}
      {tool === 'jwt' && (
        <div className="deck-surface rounded-xl p-4 space-y-4">
          <textarea
            value={jwtInput}
            onChange={(e) => setJwtInput(e.target.value)}
            placeholder="Paste a JWT token to inspect header and payload offline (signature is not verified)..."
            rows={3}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
          />
          {jwtDecoded && 'error' in jwtDecoded && (
            <p className="text-xs text-[#FCA5A5]">{jwtDecoded.error}</p>
          )}
          {jwtDecoded && !('error' in jwtDecoded) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <div className="text-xs font-medium text-[#8B9BB0] mb-1.5">Header</div>
                <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-mono text-[#22D3EE] overflow-x-auto">
                  {JSON.stringify(jwtDecoded.header, null, 2)}
                </pre>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#8B9BB0]">Payload</span>
                  {jwtDecoded.exp && (
                    <span className={`text-xs font-mono ${jwtDecoded.expired ? 'text-[#EF4444]' : 'text-[#10B981]'}`}>
                      {jwtDecoded.expired ? 'Expired' : 'Valid'} · {jwtDecoded.exp.toISOString()}
                    </span>
                  )}
                </div>
                <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-mono text-[#10B981] overflow-x-auto">
                  {JSON.stringify(jwtDecoded.payload, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Hashes & HMAC */}
      {tool === 'hash' && (
        <div className="deck-surface rounded-xl p-4 space-y-3">
          <textarea
            value={hashInput}
            onChange={(e) => setHashInput(e.target.value)}
            placeholder="Text to hash..."
            rows={3}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={hmacSecret}
              onChange={(e) => setHmacSecret(e.target.value)}
              placeholder="Optional HMAC-SHA256 secret key"
              className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
            />
            <button
              type="button"
              onClick={computeHashes}
              className="px-4 py-2 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg hover:bg-[#38BDF8] whitespace-nowrap"
            >
              Compute Digests
            </button>
          </div>
          {hashes && (
            <div className="space-y-2 pt-2">
              {(
                [
                  ['SHA-256', hashes.sha256],
                  ['SHA-384', hashes.sha384],
                  ['SHA-512', hashes.sha512],
                  ...(hashes.hmac ? [['HMAC-SHA256', hashes.hmac]] : []),
                ] as const
              ).map(([label, val]) => (
                <div key={label} className="bg-[#06080B] border border-[#1E2736] rounded-lg p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[#22D3EE]">{label}</div>
                    <div className="text-xs font-mono text-[#E6EDF3] break-all mt-0.5">{val}</div>
                  </div>
                  <button type="button" onClick={() => copyText(val, `${label} copied`, false)} className="text-[#8B9BB0] hover:text-white shrink-0">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="pt-4 mt-4 border-t border-[#1E2736] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Cpu className="w-3.5 h-3.5 text-[#22D3EE]" />
                Parallel Multi-Core Batch SHA-256
              </div>
              {batchResult && (
                <span className="text-[11px] font-mono text-[#10B981] tabular-nums">
                  {batchResult.items.length} hashed · {batchResult.workersUsed} worker{batchResult.workersUsed === 1 ? '' : 's'} · {batchResult.elapsedMs}ms
                </span>
              )}
            </div>
            <textarea
              value={batchHashInput}
              onChange={(e) => setBatchHashInput(e.target.value)}
              placeholder="Paste multiple tokens, keys, or lines (one per line) to hash across CPU worker threads..."
              rows={4}
              className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={batchRunning || !batchHashInput.trim()}
                onClick={runParallelBatchHashes}
                className="px-4 py-2 text-xs font-medium bg-[#132230] border border-[#22D3EE]/40 text-[#22D3EE] rounded-lg hover:border-[#22D3EE] disabled:opacity-50 whitespace-nowrap"
              >
                {batchRunning ? 'Hashing across cores...' : 'Run Parallel SHA-256 Batch'}
              </button>
              {batchResult && batchResult.items.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      batchResult.items.map((item) => `${item.sha256}  ${item.input}`).join('\n'),
                      'Batch SHA-256 checksums copied',
                      false
                    )
                  }
                  className="px-3 py-1.5 text-xs text-[#C9D4E0] bg-[#131922] border border-[#1E2736] rounded-lg hover:text-white inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Checksums
                </button>
              )}
            </div>
            {batchResult && batchResult.items.length > 0 && (
              <div className="bg-[#06080B] border border-[#1E2736] rounded-lg divide-y divide-[#1E2736] max-h-56 overflow-y-auto">
                {batchResult.items.map((row, idx) => (
                  <div key={`${row.sha256}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-3 text-xs font-mono">
                    <span className="text-[#8B9BB0] truncate max-w-[35%]">{row.input}</span>
                    <span className="text-[#22D3EE] truncate flex-1 text-right">{row.sha256}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Encoders */}
      {tool === 'encode' && (
        <div className="deck-surface rounded-xl p-4 space-y-3">
          <textarea
            value={encInput}
            onChange={(e) => setEncInput(e.target.value)}
            placeholder="Input text or encoded string..."
            rows={4}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
          />
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['b64e', 'Base64 Encode'],
                ['b64d', 'Base64 Decode'],
                ['urle', 'URL Encode'],
                ['urld', 'URL Decode'],
                ['hexe', 'To Hex'],
                ['hexd', 'From Hex'],
              ] as const
            ).map(([op, label]) => (
              <button
                key={op}
                type="button"
                onClick={() => runEncoder(op)}
                className="px-3 py-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] hover:border-[#22D3EE] text-[#E6EDF3] rounded-lg"
              >
                {label}
              </button>
            ))}
          </div>
          {encError && <p className="text-xs text-[#FCA5A5]">{encError}</p>}
          {encOutput && (
            <div className="relative">
              <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-mono text-[#10B981] whitespace-pre-wrap break-all">
                {encOutput}
              </pre>
              <button
                type="button"
                onClick={() => copyText(encOutput, 'Result copied', false)}
                className="absolute top-2 right-2 p-1.5 text-[#8B9BB0] hover:text-white bg-[#0D1117] rounded border border-[#1E2736]"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* JSON Formatter */}
      {tool === 'json' && (
        <div className="deck-surface rounded-xl p-4 space-y-3">
          <textarea
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            rows={5}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none focus:border-[#22D3EE]"
          />
          <div className="flex gap-2">
            <button type="button" onClick={() => formatJson(true)} className="px-3.5 py-1.5 text-xs font-medium bg-[#22D3EE] text-[#06080B] rounded-lg">
              Pretty Print
            </button>
            <button type="button" onClick={() => formatJson(false)} className="px-3.5 py-1.5 text-xs font-medium bg-[#131922] border border-[#1E2736] text-white rounded-lg">
              Minify
            </button>
          </div>
          {jsonError && <p className="text-xs text-[#FCA5A5]">{jsonError}</p>}
          {jsonOutput && (
            <pre className="p-3 bg-[#06080B] border border-[#1E2736] rounded-lg text-xs font-mono text-[#10B981] overflow-x-auto max-h-72">
              {jsonOutput}
            </pre>
          )}
        </div>
      )}

      {/* Regex Tester */}
      {tool === 'regex' && (
        <div className="deck-surface rounded-xl p-4 space-y-3">
          <div className="flex gap-2">
            <input
              value={regexPattern}
              onChange={(e) => setRegexPattern(e.target.value)}
              placeholder="Regex pattern"
              className="flex-1 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-[#22D3EE] outline-none"
            />
            <input
              value={regexFlags}
              onChange={(e) => setRegexFlags(e.target.value)}
              placeholder="gi"
              className="w-16 bg-[#06080B] border border-[#1E2736] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none text-center"
            />
          </div>
          <textarea
            value={regexText}
            onChange={(e) => setRegexText(e.target.value)}
            rows={4}
            className="w-full bg-[#06080B] border border-[#1E2736] rounded-lg p-3 text-xs font-mono text-white outline-none"
          />
          {regexResult.error ? (
            <p className="text-xs text-[#FCA5A5]">{regexResult.error}</p>
          ) : (
            <div className="text-xs font-mono text-[#10B981]">
              {regexResult.matches.length} match{regexResult.matches.length === 1 ? '' : 'es'}
              {regexResult.matches.length > 0 && `: ${regexResult.matches.join('  |  ')}`}
            </div>
          )}
        </div>
      )}

      {/* Cryptographic Key / Token Generators */}
      {tool === 'gen' && (
        <div className="deck-surface rounded-xl p-4 space-y-3">
          {[
            {
              label: 'UUID v4',
              val: genUuid,
              regen: () => setGenUuid(randomUuid()),
            },
            {
              label: '256-bit Hex Token',
              val: genHex,
              regen: () => setGenHex(hexFromBytes(crypto.getRandomValues(new Uint8Array(32)))),
            },
            {
              label: '24-Char Strong Password',
              val: genPass,
              regen: () => setGenPass(generateStrongPassword(24)),
            },
          ].map((row) => (
            <div key={row.label} className="bg-[#06080B] border border-[#1E2736] rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-mono text-[#8B9BB0]">{row.label}</div>
                <div className="text-xs font-mono text-[#22D3EE] break-all mt-0.5">{row.val}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button type="button" onClick={row.regen} className="p-2 text-[#8B9BB0] hover:text-white bg-[#131922] border border-[#1E2736] rounded-lg" title="Regenerate">
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => copyText(row.val, `${row.label} copied`, false)} className="px-2.5 py-2 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg">
                  Copy
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Linux Chmod Calculator */}
      {tool === 'chmod' && (
        <div className="deck-surface rounded-xl p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(['owner', 'group', 'other'] as const).map((scope) => (
              <div key={scope} className="bg-[#06080B] border border-[#1E2736] rounded-lg p-3 space-y-2">
                <div className="text-xs font-semibold text-white capitalize">{scope}</div>
                {(['r', 'w', 'x'] as const).map((bit) => (
                  <label key={bit} className="flex items-center gap-2 text-xs text-[#C9D4E0] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={perm[scope][bit]}
                      onChange={(e) =>
                        setPerm((prev) => ({
                          ...prev,
                          [scope]: { ...prev[scope], [bit]: e.target.checked },
                        }))
                      }
                      className="accent-[#22D3EE]"
                    />
                    {bit === 'r' ? 'Read (4)' : bit === 'w' ? 'Write (2)' : 'Execute (1)'}
                  </label>
                ))}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#06080B] border border-[#1E2736] rounded-lg p-3.5">
            <div className="font-mono text-sm text-[#22D3EE]">
              chmod {octal} &lt;target&gt; <span className="text-[#8B9BB0] ml-2">({symbolic})</span>
            </div>
            <button
              type="button"
              onClick={() => copyText(`chmod ${octal}`, 'Chmod command copied', false)}
              className="px-3 py-1.5 text-xs text-[#22D3EE] bg-[#132230] border border-[#22D3EE]/30 rounded-lg"
            >
              Copy
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
