import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shellQuote, sanitizeHttpUrl, checkUrlSafety, buildYtDlpCommand, detectClipTag } from '../src/lib/safety.ts';
import { DICTIONARIES, I18N_KEYS, LANGUAGES } from '../src/lib/i18n.ts';
import { normalizeDohProvider, DOH_ENDPOINTS } from '../server/upstream.ts';

test('shellQuote single-quotes values and escapes embedded quotes', () => {
  assert.equal(shellQuote('plain.mp4'), "'plain.mp4'");
  assert.equal(shellQuote(`it's.mp4`), `'it'\\''s.mp4'`);
  assert.equal(shellQuote('$(id).zip'), "'$(id).zip'");
  assert.equal(shellQuote('a"b'), "'a\"b'");
});

test('sanitizeHttpUrl accepts only http(s) and rejects script schemes', () => {
  assert.equal(sanitizeHttpUrl('example.com'), 'https://example.com/');
  assert.equal(sanitizeHttpUrl('http://example.com/a?b=1'), 'http://example.com/a?b=1');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(checkUrlSafety('javascript:alert(1)', []).safe, false);
  assert.equal(checkUrlSafety('data:text/html,x', []).safe, false);
  assert.equal(checkUrlSafety('https://evil.example/', ['evil.example']).safe, false);
  assert.equal(checkUrlSafety('https://sub.evil.example/', ['evil.example']).safe, false);
  assert.equal(checkUrlSafety('https://good.example/', ['evil.example']).safe, true);
});

test('buildYtDlpCommand quotes URLs safely and sanitises the cookie container path', () => {
  const cmd = buildYtDlpCommand({ id: 'j', label: 'x', url: "https://example.com/it's?id=1", format: 'mp3-320', cookieContainer: 'G1"; rm -rf /', embedMeta: true, trimSilence: false, transcribe: false, status: 'ready', createdAt: 0 }, 'termux');
  assert.ok(cmd.includes(`'https://example.com/it'\\''s?id=1'`));
  assert.ok(cmd.includes('cookies/g1rm-rf.txt'), 'container id sanitised inside the quoted path');
  assert.ok(!cmd.includes('"; rm'), 'no quote-break in the command');
});

test('detectClipTag flags obvious secrets', () => {
  assert.equal(detectClipTag('sk-abcdefghijklmnopqrstuvwx').sensitive, true);
  assert.equal(detectClipTag('123456').tag, 'OTP');
  assert.equal(detectClipTag('https://example.com').tag, 'URL');
  assert.equal(detectClipTag('meeting at 5pm').tag, 'Text');
});

test('every interface language defines every key', () => {
  for (const lang of LANGUAGES) {
    const dict = DICTIONARIES[lang.code];
    assert.ok(dict, `dictionary missing for ${lang.code}`);
    for (const key of I18N_KEYS) {
      assert.ok(dict[key] && dict[key].length > 0, `${lang.code} missing "${key}"`);
    }
  }
  assert.equal(LANGUAGES.find((l) => l.code === 'ar')?.dir, 'rtl');
});

test('normalizeDohProvider accepts known keys and https URLs only', () => {
  assert.equal(normalizeDohProvider('cloudflare'), DOH_ENDPOINTS.cloudflare);
  assert.equal(normalizeDohProvider('https://doh.example/dns-query'), 'https://doh.example/dns-query');
  assert.equal(normalizeDohProvider('http://insecure.example/dns-query'), null);
  assert.equal(normalizeDohProvider(''), null);
});
