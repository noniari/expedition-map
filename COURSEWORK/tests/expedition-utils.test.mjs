import {readCollection} from './fixture.mjs';
import {filterExpeditions} from '../src/search.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRouteFeatures,
  validateExpeditionCollection,
} from '../src/validation.mjs';

const route = (
  id,
  name,
  startYear,
  endYear,
  expeditionType,
  region = 'Антарктида',
) => ({
  type: 'Feature',
  properties: {
    expeditionId: id,
    kind: 'route',
    name,
    region,
    period: `${startYear}–${endYear}`,
    startYear,
    endYear,
    expeditionType,
    routeAccuracy: 'approximate',
    sources: [{ label: 'Источник', url: 'https://example.org/source' }],
  },
  geometry: {
    type: 'LineString',
    coordinates: [
      [0, -60],
      [1, -61],
    ],
  },
});

function getPositions(coordinates) {
  if (typeof coordinates[0] === 'number') {
    return [coordinates];
  }
  return coordinates.flatMap(getPositions);
}

test('extracts routes and ignores observation points', () => {
  const collection = {
    type: 'FeatureCollection',
    features: [
      route('discovery', 'Discovery', 1901, 1904, 'science'),
      {
        type: 'Feature',
        properties: { kind: 'observation' },
        geometry: { type: 'Point', coordinates: [0, 0] },
      },
    ],
  };

  assert.deepEqual(getRouteFeatures(collection), [collection.features[0]]);
});

test('filters by case-insensitive search, type, region, and overlapping years', () => {
  const routes = [
    route('discovery', 'Discovery', 1901, 1904, 'science'),
    route(
      'transantarctic',
      'Commonwealth Trans-Antarctic',
      1955,
      1958,
      'overland',
    ),
    route(
      'research',
      'Ocean Research Voyage',
      2016,
      2017,
      'research-voyage',
      'Южный океан',
    ),
  ];

  const filtered = filterExpeditions(routes, {
    query: 'COMMONWEALTH',
    region: 'Антарктида',
    type: 'overland',
    startYear: 1957,
    endYear: 1960,
  });

  assert.deepEqual(
    filtered.map(({properties}) => properties.expeditionId),
    ['transantarctic'],
  );
});

test('finds an expedition by a year inside its date range', () => {
  const routes = [route('terra-nova', 'Terra Nova', 1910, 1913, 'science')];
  const filtered = filterExpeditions(routes, {
    query: '1912',
    region: 'all',
    type: 'all',
    startYear: 1900,
    endYear: 2026,
  });

  assert.equal(filtered.length, 1);
});

test('search normalizes diacritics, finds stop names, and tolerates a transposed typo', () => {
  const first = route(
    'shackleton',
    'Исследование Антарктиды',
    1914,
    1917,
    'science',
  );
  first.properties.searchAliases = ['Nimród expedition', 'Ernest Shackleton'];
  const second = route('other', 'Другая экспедиция', 1901, 1903, 'science');
  const observations = [
    {
      type: 'Feature',
      properties: {
        kind: 'observation',
        expeditionId: 'other',
        title: 'Станция Сёва',
      },
      geometry: { type: 'Point', coordinates: [0, -60] },
    },
  ];
  const filters = {
    query: 'shackelton',
    region: 'all',
    type: 'all',
    startYear: 1900,
    endYear: 2026,
  };

  assert.deepEqual(
    filterExpeditions([first, second], filters).map(
      ({properties}) => properties.expeditionId,
    ),
    ['shackleton'],
  );
  assert.deepEqual(
    filterExpeditions([first, second], {
      ...filters,
      query: 'Nimrod of expedition',
    }).map(({properties}) => properties.expeditionId),
    ['shackleton'],
  );
  assert.deepEqual(
    filterExpeditions(
      [first, second],
      { ...filters, query: 'станция сева' },
      observations,
    ).map(({properties}) => properties.expeditionId),
    ['other'],
  );
});

test('search supports year ranges and ranks exact names before aliases', () => {
  const exact = route('nimrod', 'Nimrod', 1907, 1909, 'overland');
  const alias = route(
    'other-nimrod',
    'Другая экспедиция',
    1901,
    1903,
    'science',
  );
  alias.properties.searchAliases = ['Nimrod'];
  const filters = {
    query: 'Nimrod',
    region: 'all',
    type: 'all',
    startYear: 1900,
    endYear: 2026,
  };

  assert.deepEqual(
    filterExpeditions([alias, exact], filters).map(
      ({properties}) => properties.expeditionId,
    ),
    ['nimrod', 'other-nimrod'],
  );
  assert.deepEqual(
    filterExpeditions(
      [
        route('early', 'Early expedition', 1901, 1904, 'science'),
        route('late', 'Late expedition', 1903, 1908, 'science'),
        route('outside', 'Outside expedition', 1910, 1911, 'science'),
      ],
      { ...filters, query: '1903–1905' },
    ).map(({properties}) => properties.expeditionId),
    ['early', 'late'],
  );
  assert.deepEqual(
    filterExpeditions(
      [
        route('early', 'Early expedition', 1901, 1904, 'science'),
        route('late', 'Late expedition', 1903, 1908, 'science'),
        route('outside', 'Outside expedition', 1910, 1911, 'science'),
      ],
      { ...filters, query: '1903–05' },
    ).map(({properties}) => properties.expeditionId),
    ['early', 'late'],
  );
});

test('rejects invalid coordinates, colors, and non-article source links', () => {
  const invalid = route('bad', 'Bad route', 2000, 1999, 'science');
  invalid.geometry.coordinates[1][1] = -95;
  invalid.properties.sources = [
    { label: 'Off-site source', url: 'https://example.org/source' },
  ];
  invalid.properties.color = 'red; background: url(https://example.org)';
  const errors = validateExpeditionCollection({
    type: 'FeatureCollection',
    features: [invalid],
  });

  assert.ok(errors.some((error) => error.includes('invalid year range')));
  assert.ok(errors.some((error) => error.includes('invalid route geometry')));
  assert.ok(errors.some((error) => error.includes('Russian Wikipedia source')));
  assert.ok(errors.some((error) => error.includes('unsupported map color')));
});

test('rejects Wikipedia search pages as sources', () => {
  const invalid = route('search-link', 'Search link', 2000, 2001, 'science');
  invalid.properties.sources = [
    {
      label: 'Wikipedia search',
      url: 'https://ru.wikipedia.org/w/index.php?title=Служебная:Поиск&search=Антарктика',
    },
  ];

  const errors = validateExpeditionCollection({
    type: 'FeatureCollection',
    features: [invalid],
  });

  assert.ok(errors.some((error) => error.includes('Russian Wikipedia source')));
});

test('rejects invalid search aliases', () => {
  const invalid = route('aliases', 'Bad aliases', 2000, 2001, 'science');
  invalid.properties.searchAliases = ['valid', 42];

  const errors = validateExpeditionCollection({
    type: 'FeatureCollection',
    features: [invalid],
  });

  assert.ok(errors.some((error) => error.includes('invalid search aliases')));
});

test('rejects route lines that cross the antimeridian without a segment break', () => {
  const invalid = route('dateline', 'Dateline route', 2000, 2001, 'science');
  invalid.geometry.coordinates = [
    [179, -60],
    [-179, -61],
  ];

  const errors = validateExpeditionCollection({
    type: 'FeatureCollection',
    features: [invalid],
  });

  assert.ok(errors.some((error) => error.includes('invalid route geometry')));
});

test('project GeoJSON passes runtime validation', async () => {
  const collection = await readCollection();

  assert.deepEqual(validateExpeditionCollection(collection), []);
  const routes = getRouteFeatures(collection);
  assert.equal(routes.length, 30);
  const chronological = filterExpeditions(routes, {
    query: '',
    region: 'all',
    type: 'all',
    startYear: 1897,
    endYear: 2026,
  });
  const expectedYears = routes
    .map(({properties}) => properties.startYear)
    .sort((first, second) => first - second);
  assert.deepEqual(
    chronological.map(({properties}) => properties.startYear),
    expectedYears,
  );

  const routeById = new Map(
    routes.map((feature) => [feature.properties.expeditionId, feature]),
  );
  collection.features
    .filter(({properties}) => properties.kind === 'observation')
    .forEach((point) => {
      const positions = getPositions(
        routeById.get(point.properties.expeditionId).geometry.coordinates,
      );
      assert.ok(
        positions.some(
          ([longitude, latitude]) =>
            longitude === point.geometry.coordinates[0] &&
            latitude === point.geometry.coordinates[1],
        ),
        `${point.properties.title} is not aligned with its route`,
      );
    });
});
