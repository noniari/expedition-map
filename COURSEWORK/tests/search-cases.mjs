import assert from 'node:assert/strict';
import {createExpeditionSearch} from '../src/search.mjs';
import {getRouteFeatures} from '../src/validation.mjs';
import {readCollection} from './fixture.mjs';

const data = await readCollection();
const points = data.features.filter((f) => f.properties.kind === 'observation');
const search = createExpeditionSearch(getRouteFeatures(data), points);
const cases = [
  ['Восток', ['vostok-drilling-expedition', 'second-soviet-expedition']],
  ['Восток 1957', ['second-soviet-expedition']],
  ['Сева', ['jare-first-expedition']],
  ['Порт Локрой', ['operation-tabarin']],
  ['Амуднсен', ['amundsen-south-pole-expedition']],
  ['2013–2026', []],
];

for (const [query, expected] of cases) {
  const results = search({
    query,
    region: 'all',
    type: 'all',
    startYear: 1897,
    endYear: 2026,
  });
  const actual = results.map((item) => item.properties.expeditionId);
  assert.deepEqual(actual, expected, query);
  console.log('PASS', query, JSON.stringify(actual));
}
