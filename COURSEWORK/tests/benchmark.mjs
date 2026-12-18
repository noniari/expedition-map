import {readCollection} from './fixture.mjs';
import {createExpeditionSearch} from '../src/search.mjs';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile, writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {
  getRouteFeatures,
  validateExpeditionCollection,
} from '../src/validation.mjs';

const appUrl = new URL('../src/app.js', import.meta.url);
const indexUrl = new URL('../index.html', import.meta.url);
const serviceWorkerUrl = new URL('../sw.js', import.meta.url);
const courseworkReportUrl = new URL('../report.md', import.meta.url);
const benchmarkReportUrl = new URL('./benchmark-results.md', import.meta.url);
const collection = await readCollection();
const appSource = await readFile(fileURLToPath(appUrl), 'utf8');
const indexHtml = await readFile(fileURLToPath(indexUrl), 'utf8');
const routes = getRouteFeatures(collection);
const observations = collection.features.filter(
  (feature) => feature.properties?.kind === 'observation',
);
const search = createExpeditionSearch(routes, observations);
const queryCases = [];
const testResults = [];
const defaultFilters = {
  region: 'all',
  type: 'all',
  startYear: 1897,
  endYear: 2026,
};

for (const route of routes) {
  const {
    expeditionId,
    name,
    searchAliases = [],
    startYear,
  } = route.properties;
  queryCases.push({
    category: 'Exact expedition name',
    query: name,
    expectedId: expeditionId,
    expectFirst: true,
  });
  queryCases.push({
    category: 'Expedition start year',
    query: String(startYear),
    expectedId: expeditionId,
  });
  if (searchAliases[0]) {
    queryCases.push({
      category: 'Search alias',
      query: searchAliases[0],
      expectedId: expeditionId,
    });
  }
  const observation = observations.find(
    (feature) => feature.properties.expeditionId === expeditionId,
  );
  if (observation) {
    queryCases.push({
      category: 'Observation place',
      query: observation.properties.title,
      expectedId: expeditionId,
    });
  }
}

function recordTest(name, check) {
  const start = performance.now();
  let error;
  try {
    check();
  } catch (caught) {
    error = caught;
  }
  testResults.push({
    name,
    result: error ? 'FAIL' : 'PASS',
    durationMs: performance.now() - start,
    details: error?.message || '',
  });
}

function runSearchCase(testCase) {
  const results = search({ ...defaultFilters, query: testCase.query });
  const matchingIndex = results.findIndex(
    (route) => route.properties.expeditionId === testCase.expectedId,
  );
  assert.notEqual(
    matchingIndex,
    -1,
    'Expected expedition is absent from search results',
  );
  if (testCase.expectFirst) {
    assert.equal(matchingIndex, 0, 'Exact expedition name should rank first');
  }
  return matchingIndex;
}

function getPositions(coordinates) {
  if (typeof coordinates[0] === 'number') {
    return [coordinates];
  }
  return coordinates.flatMap(getPositions);
}

function isDirectArticleUrl(value) {
  try {
    const url = new URL(value);
    const title = decodeURIComponent(url.pathname);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'ru.wikipedia.org' &&
      title.startsWith('/wiki/') &&
      !/^\/wiki\/(?:Special|Служебная):/u.test(title)
    );
  } catch {
    return false;
  }
}

recordTest('GeoJSON collection passes validation', () => {
  assert.deepEqual(validateExpeditionCollection(collection), []);
});
recordTest('Dataset contains exactly 30 expeditions', () => {
  assert.equal(routes.length, 30);
});
recordTest('Expedition identifiers are unique', () => {
  assert.equal(
    new Set(routes.map(({properties}) => properties.expeditionId)).size,
    routes.length,
  );
});
recordTest(
  'Static entry point references existing application assets and data',
  () => {
    assert.match(indexHtml, /href="src\/styles\.css"/u);
    assert.match(indexHtml, /src="src\/app\.js"/u);
    assert.ok(appSource.includes('loadCollection()'));
    assert.ok(
      existsSync(fileURLToPath(new URL('../src/styles.css', import.meta.url))),
    );
    assert.ok(
      existsSync(
        fileURLToPath(new URL('../src/map-view.mjs', import.meta.url)),
      ),
    );
    assert.ok(existsSync(new URL('../src/data.mjs', import.meta.url)));
    assert.ok(existsSync(fileURLToPath(serviceWorkerUrl)));
    assert.ok(existsSync(fileURLToPath(courseworkReportUrl)));
  },
);
recordTest('At least 100 data-backed search cases are generated', () => {
  assert.ok(
    queryCases.length >= 100,
    `Generated only ${queryCases.length} search cases`,
  );
});

const routesById = new Map(
  routes.map((route) => [route.properties.expeditionId, route]),
);
for (const [index, observation] of observations.entries()) {
  recordTest(
    `Observation ${index + 1} aligns with its expedition route`,
    () => {
      const route = routesById.get(observation.properties.expeditionId);
      assert.ok(route, 'Observation references an unknown expedition');
      const positions = getPositions(route.geometry.coordinates);
      const [longitude, latitude] = observation.geometry.coordinates;
      assert.ok(
        positions.some(
          ([routeLongitude, routeLatitude]) =>
            routeLongitude === longitude && routeLatitude === latitude,
        ),
        'Observation coordinate is not a route vertex',
      );
    },
  );
  recordTest(`Observation ${index + 1} date fits its expedition period`, () => {
    const route = routesById.get(observation.properties.expeditionId);
    const years = [
      ...String(observation.properties.date || '').matchAll(
        /(?:18|19|20)\d{2}/gu,
      ),
    ].map(([year]) => Number(year));
    assert.ok(route, 'Observation references an unknown expedition');
    assert.ok(years.length > 0, 'Observation date does not include a year');
    assert.ok(
      years.every(
        (year) =>
          year >= route.properties.startYear &&
          year <= route.properties.endYear,
      ),
      `Observation years ${years.join(', ')} fall outside ${route.properties.period}`,
    );
  });
}

for (const [index, route] of routes.entries()) {
  recordTest(
    `Expedition ${index + 1} links to a direct Russian Wikipedia article`,
    () => {
      assert.ok(
        route.properties.sources.every(({url}) => isDirectArticleUrl(url)),
        'Source contains a search page or a non-Russian Wikipedia URL',
      );
    },
  );
}

for (const [index, testCase] of queryCases.entries()) {
  recordTest(
    `Search ${index + 1}: ${testCase.category} — ${testCase.query}`,
    () => runSearchCase(testCase),
  );
}

const warmupRounds = 5;
const measuredRounds = 25;
const queryDurations = [];
const heapBefore = process.memoryUsage().heapUsed;
let benchmarkDurationMs = 0;
const failedTests = testResults.filter(({result}) => result === 'FAIL');

if (failedTests.length === 0) {
  for (let round = 0; round < warmupRounds; round += 1) {
    queryCases.forEach(runSearchCase);
  }

  const benchmarkStart = performance.now();
  for (let round = 0; round < measuredRounds; round += 1) {
    for (const testCase of queryCases) {
      const start = performance.now();
      runSearchCase(testCase);
      queryDurations.push(performance.now() - start);
    }
  }
  benchmarkDurationMs = performance.now() - benchmarkStart;
}
const heapAfter = process.memoryUsage().heapUsed;
const sortedDurations = [...queryDurations].sort(
  (first, second) => first - second,
);
const percentile = (fraction) =>
  sortedDurations.length === 0
    ? 0
    : sortedDurations[
        Math.min(
          sortedDurations.length - 1,
          Math.ceil(sortedDurations.length * fraction) - 1,
        )
      ];
const totalDurationMs = testResults.reduce(
  (total, {durationMs}) => total + durationMs,
  0,
);

const escapeCell = (value) =>
  String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const testRows = testResults.map(
  ({name, result, durationMs, details}, index) =>
    `| ${index + 1} | ${escapeCell(name)} | ${result} | ${durationMs.toFixed(4)} | ${escapeCell(details || '—')} |`,
);
const report = [
  '# Automated Quality and Performance Results',
  '',
  `Generated: ${new Date().toISOString()}`,
  `Runtime: Node.js ${process.version} on ${process.platform}/${process.arch}`,
  '',
  '## Summary',
  '',
  '| Metric | Result |',
  '|---|---:|',
  `| Data-backed checks | ${testResults.length} |`,
  `| Passed | ${testResults.length - failedTests.length} |`,
  `| Failed | ${failedTests.length} |`,
  `| Expedition routes | ${routes.length} |`,
  `| Observation points | ${observations.length} |`,
  `| Search cases | ${queryCases.length} |`,
  `| Distinct search queries | ${new Set(queryCases.map((item) => item.query)).size} |`,
  `| Search benchmark rounds | ${measuredRounds} |`,
  `| Search benchmark operations | ${queryDurations.length} |`,
  `| Search benchmark total time (ms) | ${benchmarkDurationMs.toFixed(3)} |`,
  `| Search throughput (queries/s) | ${benchmarkDurationMs > 0 ? (queryDurations.length / (benchmarkDurationMs / 1000)).toFixed(2) : 'not run'} |`,
  `| Search latency p50 (ms) | ${percentile(0.5).toFixed(4)} |`,
  `| Search latency p95 (ms) | ${percentile(0.95).toFixed(4)} |`,
  `| Search latency max (ms) | ${(sortedDurations.at(-1) || 0).toFixed(4)} |`,
  `| Approximate heap change (bytes) | ${heapAfter - heapBefore} |`,
  `| Functional check time (ms) | ${totalDurationMs.toFixed(3)} |`,
  '',
  '## Individual Checks',
  '',
  '| # | Test | Result | Time (ms) | Details |',
  '|---:|---|---|---:|---|',
  ...testRows,
  '',
];

await writeFile(fileURLToPath(benchmarkReportUrl), report.join('\n'), 'utf8');
console.log(
  `Completed ${testResults.length} checks: ${testResults.length - failedTests.length} passed, ${failedTests.length} failed.`,
);
console.log(
  `Generated ${queryDurations.length} measured search operations in ${benchmarkDurationMs.toFixed(3)} ms.`,
);
console.log(`Detailed results: ${fileURLToPath(benchmarkReportUrl)}`);

if (failedTests.length > 0) {
  process.exitCode = 1;
}
