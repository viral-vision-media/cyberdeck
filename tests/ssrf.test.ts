import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateOrReservedIp, assertPublicUrl } from '../server/ssrfGuard.ts';

test('isPrivateOrReservedIp blocks loopback, private, link-local, CGNAT, multicast and reserved IPv4', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '172.31.255.255', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '198.18.0.1', '192.0.0.1']) {
    assert.equal(isPrivateOrReservedIp(ip), true, `${ip} should be blocked`);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.63.255.255', '198.20.0.1']) {
    assert.equal(isPrivateOrReservedIp(ip), false, `${ip} should be allowed`);
  }
});

test('isPrivateOrReservedIp blocks IPv6 loopback, ULA, link-local, multicast and v4-mapped private addresses', () => {
  for (const ip of ['::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
    assert.equal(isPrivateOrReservedIp(ip), true, `${ip} should be blocked`);
  }
  assert.equal(isPrivateOrReservedIp('2606:4700::1111'), false);
  assert.equal(isPrivateOrReservedIp('not-an-ip'), true);
});

test('assertPublicUrl rejects non-http schemes, local hostnames and private IPs', async () => {
  await assert.rejects(assertPublicUrl('file:///etc/passwd'), /Only http/);
  await assert.rejects(assertPublicUrl('ftp://example.com/x'), /Only http/);
  await assert.rejects(assertPublicUrl('http://localhost:3000/admin'), /Local and internal/);
  await assert.rejects(assertPublicUrl('http://printer.local'), /Local and internal/);
  await assert.rejects(assertPublicUrl('http://127.0.0.1/'), /Private, loopback/);
  await assert.rejects(assertPublicUrl('http://192.168.0.10/router'), /Private, loopback/);
  await assert.rejects(assertPublicUrl('http://[::1]/'), /Private, loopback/);
  await assert.rejects(assertPublicUrl('http://[::ffff:192.168.1.1]/'), /Private, loopback/);
  await assert.rejects(assertPublicUrl('not a url'), /Invalid URL/);
});

test('assertPublicUrl accepts public URLs (resolution skipped) and strips nothing', async () => {
  const ok = await assertPublicUrl('https://en.wikipedia.org/wiki/Cyberdeck', { skipResolve: true });
  assert.equal(ok.hostname, 'en.wikipedia.org');
  const withPort = await assertPublicUrl('http://8.8.8.8:8080/x?y=1', { skipResolve: true });
  assert.equal(withPort.port, '8080');
});

test('assertPublicUrl performs a DNS check when resolution is not skipped (public domain)', async () => {
  if (!process.env.NETWORK_TESTS) return; // opt-in: needs network
  const ok = await assertPublicUrl('https://example.com/');
  assert.equal(ok.hostname, 'example.com');
});
