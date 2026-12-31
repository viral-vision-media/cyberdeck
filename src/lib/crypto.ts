import type { EncryptedBlob, VaultPayload } from '../types/cyberdeck';

// OWASP recommends ≥ 600,000 iterations for PBKDF2-HMAC-SHA256 (2023+). Older blobs keep their own count and still decrypt.
export const PBKDF2_ITERATIONS = 600_000;
const PBKDF2_MIN_ITERATIONS = 120_000;

function requireSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('WebCrypto is unavailable on this origin. Open Cyberdeck via http://localhost or HTTPS to use the vault.');
  }
  return crypto.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const subtle = requireSubtle();
  const baseKey = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVault(payload: VaultPayload, passphrase: string): Promise<EncryptedBlob> {
  requireSubtle();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await requireSubtle().encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded
  );
  return {
    v: 1,
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: Date.now(),
  };
}

export async function decryptVault(blob: EncryptedBlob, passphrase: string): Promise<VaultPayload> {
  const salt = base64ToBytes(blob.salt);
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);
  const iterations = Math.max(PBKDF2_MIN_ITERATIONS, Number(blob.iterations) || PBKDF2_MIN_ITERATIONS);
  const key = await deriveKey(passphrase, salt, iterations);
  const plainBuffer = await requireSubtle().decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  const decoded = new TextDecoder().decode(plainBuffer);
  return JSON.parse(decoded) as VaultPayload;
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await requireSubtle().digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Base32 decoder for RFC 6238 TOTP secrets
function base32ToBytes(secret: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = alphabet.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(output);
}

export async function generateTotp(
  base32Secret: string,
  timestampMs: number = Date.now(),
  periodSeconds = 30
): Promise<{ code: string; remaining: number }> {
  const keyBytes = base32ToBytes(base32Secret);
  if (keyBytes.length === 0) {
    return { code: '------', remaining: periodSeconds };
  }
  const epoch = Math.floor(timestampMs / 1000);
  const counter = Math.floor(epoch / periodSeconds);
  const remaining = periodSeconds - (epoch % periodSeconds);

  const counterBytes = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = c & 0xff;
    c = Math.floor(c / 256);
  }

  const cryptoKey = await requireSubtle().importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const hmac = new Uint8Array(
    await requireSubtle().sign('HMAC', cryptoKey, counterBytes as BufferSource)
  );
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = (binary % 1_000_000).toString().padStart(6, '0');
  return { code: otp, remaining };
}

export interface PasswordAuditResult {
  score: number; // 0-100
  label: 'Weak' | 'Fair' | 'Strong' | 'Hardened';
  issues: string[];
}

export function auditPassword(password: string): PasswordAuditResult {
  const issues: string[] = [];
  let score = 0;

  if (!password) return { score: 0, label: 'Weak', issues: ['Empty password'] };
  if (password.length >= 16) score += 40;
  else if (password.length >= 12) score += 30;
  else if (password.length >= 8) score += 15;
  else issues.push('Shorter than 12 characters');

  if (/[a-z]/.test(password)) score += 15;
  else issues.push('Missing lowercase letters');

  if (/[A-Z]/.test(password)) score += 15;
  else issues.push('Missing uppercase letters');

  if (/\d/.test(password)) score += 15;
  else issues.push('Missing digits');

  if (/[^a-zA-Z0-9]/.test(password)) score += 15;
  else issues.push('Missing symbols');

  if (/(.)\1{2,}/.test(password)) {
    score = Math.max(0, score - 15);
    issues.push('Contains repeated character sequence');
  }

  const label: PasswordAuditResult['label'] =
    score >= 85 ? 'Hardened' : score >= 65 ? 'Strong' : score >= 40 ? 'Fair' : 'Weak';

  return { score: Math.min(100, score), label, issues };
}

export function generateStrongPassword(length = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*-_=+';
  const arr = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}
