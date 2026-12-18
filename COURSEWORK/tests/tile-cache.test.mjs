import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const appUrl = new URL('../src/app.js', import.meta.url);
const mapUrl = new URL('../src/map-view.mjs', import.meta.url);
const swUrl = new URL('../sw.js', import.meta.url);

test('application registers tile service worker', async () => {
  const source = await readFile(fileURLToPath(appUrl), 'utf8');
  assert.match(
    source,
    /navigator\.serviceWorker\s*\n?\s*\.\s*register\('\.\/sw\.js'/u,
  );
});

test('map keeps the configured tile buffer', async () => {
  const source = await readFile(fileURLToPath(mapUrl), 'utf8');
  assert.match(source, /keepBuffer:\s*24/u);
});

test('service worker uses cache-first map tile handling', async () => {
  const source = await readFile(fileURLToPath(swUrl), 'utf8');
  assert.match(source, /cache\.match\(request\)/u);
  assert.match(source, /cache\.put\(request/u);
  assert.match(source, /url\.pathname\.startsWith\('\/osmfr\/'\)/u);
});

test('A failed cache write still returns the downloaded tile', async () => {
  const vm = await import('node:vm');
  const source = await readFile(swUrl, 'utf8');
  const handlers = {};
  const tile = {ok: true, clone: () => ({})};
  let writes = 0;
  const cache = {
    match: async () => undefined,
    async put() {
      writes++;
      throw new Error('Quota exceeded');
    },
  };
  vm.runInNewContext(source, {
    URL,
    console: {warn() {}},
    self: {addEventListener: (key, fn) => { handlers[key] = fn; }},
    caches: {open: async () => cache},
    fetch: async () => tile,
  });
  let response;
  handlers.fetch({
    request: {
      method: 'GET',
      destination: 'image',
      url: 'https://a.tile.openstreetmap.fr/osmfr/2/2/1.png',
    },
    respondWith(value) {
      response = value;
    },
  });
  assert.equal(await response, tile);
  assert.equal(writes, 1);
});
