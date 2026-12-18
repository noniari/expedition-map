import {readCollection} from './fixture.mjs';
import {readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {fetchAuditUrl} from './audit-url.mjs';

const htmlUrl = new URL('../index.html', import.meta.url);
const mapModuleUrl = new URL('../src/map-view.mjs', import.meta.url);
const reportUrl = new URL('./link-audit-results.md', import.meta.url);
const collection = await readCollection();
const html = await readFile(fileURLToPath(htmlUrl), 'utf8');
const mapModule = await readFile(fileURLToPath(mapModuleUrl), 'utf8');
const entries = new Map();

function addEntry(url, category, relatedTo) {
  const entry = entries.get(url) || {
    url,
    categories: new Set(),
    related: new Set(),
  };
  entry.categories.add(category);
  if (relatedTo) {
    entry.related.add(relatedTo);
  }
  entries.set(url, entry);
}

for (const feature of collection.features) {
  const properties = feature.properties;
  if (properties.kind !== 'route') {
    continue;
  }
  const routeName = properties.name;
  for (const source of properties.sources || []) {
    addEntry(source.url, 'Wikipedia article', routeName);
  }
  for (const person of properties.participants || []) {
    addEntry(
      person.wikipedia,
      'Participant article',
      `${routeName}: ${person.name}`,
    );
  }
  for (const image of Object.values(properties.images || {})) {
    addEntry(image.wikipedia, 'Image article', routeName);
    addEntry(image.src, 'Wikimedia image', routeName);
  }
}

for (const match of html.matchAll(/(?:href|src)="(https:\/\/[^"]+)"/gu)) {
  addEntry(match[1], 'HTML dependency', 'index.html');
}
for (const match of mapModule.matchAll(/https:\/\/[^\s"'<>]+/gu)) {
  const template = match[0];
  const url = template
    .replace('{s}', 'a')
    .replace('{z}', '2')
    .replace('{x}', '2')
    .replace('{y}', '1')
    .replaceAll('&amp;', '&');
  addEntry(
    url,
    template.includes('{s}') ? 'Map tile sample' : 'Map attribution',
    'map-view.mjs',
  );
}

const articleEntries = [...entries.values()].filter(({categories}) =>
  [...categories].some((category) => category.includes('article')),
);
const articleTitles = new Map();
for (const entry of articleEntries) {
  const url = new URL(entry.url);
  const title = decodeURIComponent(
    url.pathname.slice('/wiki/'.length),
  ).replaceAll('_', ' ');
  articleTitles.set(title, [...(articleTitles.get(title) || []), entry]);
}

function normalizeTitle(title) {
  return title.replaceAll('_', ' ').normalize('NFC').toLocaleLowerCase('ru');
}

const titleList = [...articleTitles.keys()];
const apiUrl = new URL('https://ru.wikipedia.org/w/api.php');
apiUrl.search = new URLSearchParams({
  action: 'query',
  format: 'json',
  redirects: '1',
  titles: titleList.join('|'),
}).toString();
const apiResponse = await fetch(apiUrl, {
  headers: { 'User-Agent': 'AntarcticExpeditionAtlas/1.0 link audit' },
  signal: AbortSignal.timeout(20000),
});
if (!apiResponse.ok) {
  throw new Error(
    `Wikipedia API request failed with HTTP ${apiResponse.status}`,
  );
}

const apiResult = await apiResponse.json();
const query = apiResult.query;
const titleRedirects = new Map(
  [...(query.normalized || []), ...(query.redirects || [])].map(
    ({from, to}) => [normalizeTitle(from), to],
  ),
);
const pages = Object.values(query.pages);
const existingPages = new Map(
  pages
    .filter((page) => !('missing' in page))
    .map((page) => [normalizeTitle(page.title), page.title]),
);
const missingPages = new Set(
  pages
    .filter((page) => 'missing' in page)
    .map((page) => normalizeTitle(page.title)),
);

function getCanonicalTitle(title) {
  let current = title;
  for (let count = 0; count < 10; count += 1) {
    const next = titleRedirects.get(normalizeTitle(current));
    if (!next) {
      break;
    }
    current = next;
  }
  return current;
}

const results = [];
for (const [title, linkedEntries] of articleTitles) {
  const canonicalTitle = getCanonicalTitle(title);
  const exists =
    existingPages.has(normalizeTitle(canonicalTitle)) &&
    !missingPages.has(normalizeTitle(canonicalTitle));
  for (const entry of linkedEntries) {
    results.push({
      url: entry.url,
      category: [...entry.categories].join(', '),
      related: [...entry.related].join('; '),
      status: exists ? `HTTP ${apiResponse.status}; article exists` : 'MISSING',
      target: exists
        ? existingPages.get(normalizeTitle(canonicalTitle))
        : title,
      passed: exists,
    });
  }
}

async function checkHttpLink(entry) {
  try {
    let response = await fetchAuditUrl(entry.url, {
      method: 'HEAD',
      signal: AbortSignal.timeout(20000),
    });
    if (response.status === 405) {
      response = await fetchAuditUrl(entry.url, {
        headers: { Range: 'bytes=0-0' },
        signal: AbortSignal.timeout(20000),
      });
      await response.body?.cancel();
    }
    return {
      url: entry.url,
      category: [...entry.categories].join(', '),
      related: [...entry.related].join('; '),
      status: `HTTP ${response.status}`,
      target: response.url,
      passed: response.ok,
    };
  } catch (error) {
    return {
      url: entry.url,
      category: [...entry.categories].join(', '),
      related: [...entry.related].join('; '),
      status: `ERROR: ${error.message}`,
      target: entry.url,
      passed: false,
    };
  }
}

const httpEntries = [...entries.values()].filter(({categories}) =>
  [...categories].some((category) => !category.includes('article')),
);
for (let offset = 0; offset < httpEntries.length; offset += 4) {
  results.push(
    ...(await Promise.all(
      httpEntries.slice(offset, offset + 4).map(checkHttpLink),
    )),
  );
}

results.sort(
  (first, second) =>
    first.category.localeCompare(second.category) ||
    first.url.localeCompare(second.url),
);
const failures = results.filter(({passed}) => !passed);
const escapeCell = (value) =>
  String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const report = [
  '# External Link Audit',
  '',
  `Generated: ${new Date().toISOString()}`,
  `Unique article titles checked: ${articleTitles.size}`,
  `External URLs checked: ${results.length}`,
  `Failed links: ${failures.length}`,
  '',
  '| # | Category | Link | Target | Status | Referenced by |',
  '|---:|---|---|---|---|---|',
  ...results.map(
    (result, index) =>
      `| ${index + 1} | ${escapeCell(result.category)} | ${escapeCell(result.url)} | ${escapeCell(result.target)} | ${result.status} | ${escapeCell(result.related || '—')} |`,
  ),
  '',
];

await writeFile(fileURLToPath(reportUrl), report.join('\n'), 'utf8');
console.log(
  `Checked ${results.length} external URLs (${articleTitles.size} article titles): ${failures.length} failed.`,
);
console.log(`Detailed results: ${fileURLToPath(reportUrl)}`);
if (failures.length > 0) {
  process.exitCode = 1;
}
