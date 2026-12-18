import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile, readdir} from 'node:fs/promises';
import {loadCollection} from '../src/data.mjs';

test('Each period contains complete expeditions and matches the directory', async () => {
  const files = [];
  const result = await loadCollection(async (url) => {
    const name = url.pathname.split('/').pop();
    files.push(name);
    const [start, end] = name.slice(0, 9).split('-').map(Number);
    const part = JSON.parse(await readFile(url, 'utf8'));
    const routes = part.features.filter((f) => f.properties.kind === 'route');
    const ids = new Set(routes.map((f) => f.properties.expeditionId));
    for (const {properties} of routes) {
      assert.ok(properties.startYear >= start && properties.startYear <= end);
    }
    for (const {properties} of part.features) {
      assert.ok(ids.has(properties.expeditionId));
    }
    return part;
  });
  const dir = await readdir(new URL('../data/', import.meta.url));
  assert.deepEqual(files.sort(), dir.filter((f) => f.endsWith('.geojson')).sort());
  assert.equal(result.features.length, 96);
});

test('Reject a malformed part rather than show an incomplete map', async () => {
  await assert.rejects(loadCollection(async () => ({})), /Invalid GeoJSON/);
});
