import assert from 'node:assert/strict';
import test from 'node:test';
import {fetchAuditUrl, validateAuditUrl} from './audit-url.mjs';

test('allows known HTTPS audit hosts', () => {
  assert.equal(
    validateAuditUrl('https://ru.wikipedia.org/wiki/Антарктида').hostname,
    'ru.wikipedia.org',
  );
});

test('rejects private, non-HTTPS, non-allowlisted, and custom-port URLs', () => {
  for (const url of [
    'http://ru.wikipedia.org/wiki/Антарктида',
    'https://127.0.0.1/admin',
    'https://example.com/',
    'https://ru.wikipedia.org:8443/',
    'https://user@ru.wikipedia.org/',
  ]) {
    assert.throws(
      () => validateAuditUrl(url),
      /not an allowed HTTPS audit destination/u,
    );
  }
});

test('blocks a redirect to a private address before making another request', async () => {
  let requests = 0;
  await assert.rejects(
    fetchAuditUrl('https://unpkg.com/leaflet', { method: 'HEAD' }, async () => {
      requests += 1;
      return new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1/admin' },
      });
    }),
    /not an allowed HTTPS audit destination/u,
  );
  assert.equal(requests, 1);
});

test('follows redirects only to allowed hosts', async () => {
  const destinations = [];
  const response = await fetchAuditUrl(
    'https://unpkg.com/leaflet',
    { method: 'HEAD' },
    async (url, options) => {
      destinations.push([url.hostname, options.redirect]);
      if (destinations.length === 1) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://www.openstreetmap.org/copyright' },
        });
      }
      return new Response(null, {status: 200});
    },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(destinations, [
    ['unpkg.com', 'manual'],
    ['www.openstreetmap.org', 'manual'],
  ]);
});
