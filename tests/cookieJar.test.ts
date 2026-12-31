import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CookieJar, parseSetCookie, sanitizeContainerId } from '../server/cookieJar.ts';

const url = (u: string) => new URL(u);

test('parseSetCookie reads attributes and applies RFC default-path rules', () => {
  const c = parseSetCookie('sid=abc123; Domain=.example.com; Path=/app; Max-Age=3600; Secure; HttpOnly; SameSite=Lax', url('https://shop.example.com/app/page'));
  assert.ok(c);
  assert.equal(c.name, 'sid');
  assert.equal(c.value, 'abc123');
  assert.equal(c.domain, 'example.com');
  assert.equal(c.hostOnly, false);
  assert.equal(c.path, '/app');
  assert.equal(c.secure, true);
  assert.equal(c.httpOnly, true);
  assert.equal(c.sameSite, 'lax');
  assert.ok(c.expiresAt !== null && c.expiresAt > Date.now() + 3500_000);

  const hostOnly = parseSetCookie('a=b', url('https://example.com/deep/dir/file'));
  assert.ok(hostOnly);
  assert.equal(hostOnly.domain, 'example.com');
  assert.equal(hostOnly.hostOnly, true);
  assert.equal(hostOnly.path, '/deep/dir');
});

test('parseSetCookie ignores cookies for unrelated domains and detects deletion', () => {
  const c = parseSetCookie('x=1; Domain=evil.com', url('https://good.com/'));
  assert.ok(c);
  assert.equal(c.domain, 'good.com'); // domain attribute refused, cookie stays host-only
  const del = parseSetCookie('x=; Max-Age=0', url('https://good.com/'));
  assert.ok(del);
  assert.equal(del.expiresAt, 0);
  assert.equal(parseSetCookie('garbage', url('https://good.com/')), null);
});

test('CookieJar partitions by container and matches domain, path and secure rules', () => {
  const jar = new CookieJar();
  jar.absorb('G1', url('https://a.example.com/login'), ['session=one; Path=/; HttpOnly', 'tracker=t; Domain=example.com; Path=/']);
  jar.absorb('G2', url('https://a.example.com/login'), ['session=two; Path=/']);

  assert.equal(jar.headerFor('G1', url('https://a.example.com/home')), 'session=one; tracker=t');
  assert.equal(jar.headerFor('G2', url('https://a.example.com/home')), 'session=two');
  assert.equal(jar.jsView('G1', url('https://a.example.com/home')), 'tracker=t'); // HttpOnly hidden from JS
  assert.equal(jar.headerFor('G1', url('https://other.example.com/')), 'tracker=t'); // domain cookie
  assert.equal(jar.headerFor('G1', url('http://a.example.com/')), 'session=one; tracker=t');

  jar.absorb('G1', url('https://a.example.com/secure'), ['tok=s; Path=/secure; Secure']);
  assert.equal(jar.headerFor('G1', url('http://a.example.com/secure/x')), 'session=one; tracker=t');
  assert.ok(jar.headerFor('G1', url('https://a.example.com/secure/x')).includes('tok=s'));
  assert.equal(jar.headerFor('G1', url('https://a.example.com/other')), 'session=one; tracker=t');
});

test('CookieJar replaces and deletes cookies, clears containers, expires by Max-Age', () => {
  const jar = new CookieJar();
  jar.absorb('G1', url('https://x.com/'), ['a=1; Path=/']);
  jar.absorb('G1', url('https://x.com/'), ['a=2; Path=/']);
  assert.equal(jar.headerFor('G1', url('https://x.com/')), 'a=2');
  jar.absorb('G1', url('https://x.com/'), ['a=; Path=/; Max-Age=0']);
  assert.equal(jar.headerFor('G1', url('https://x.com/')), '');
  jar.absorb('G1', url('https://x.com/'), ['b=1; Path=/; Max-Age=1', 'c=1; Path=/']);
  assert.equal(jar.count('G1'), 2);
  assert.equal(jar.clear('G1'), 2);
  assert.equal(jar.count('G1'), 0);
  assert.equal(jar.containerCount(), 0);
});

test('sanitizeContainerId keeps only safe characters', () => {
  assert.equal(sanitizeContainerId('G 1/../x'), 'G1x');
  assert.equal(sanitizeContainerId(''), 'default');
  assert.equal(sanitizeContainerId(undefined), 'default');
  assert.equal(sanitizeContainerId('a'.repeat(50)).length, 32);
});
