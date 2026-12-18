const SEARCH_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'the',
  'to',
  'в',
  'во',
  'для',
  'до',
  'за',
  'из',
  'к',
  'на',
  'над',
  'о',
  'об',
  'от',
  'по',
  'под',
  'при',
  'с',
  'со',
  'через',
  'и',
]);

function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('ru')
    .replace(/ё/g, 'е')
    .replace(/[^a-z0-9а-я]+/giu, ' ')
    .trim();
}

function isOneEditAway(first, second) {
  if (Math.abs(first.length - second.length) > 1 || first === second) {
    return false;
  }

  if (first.length === second.length) {
    const differences = [];
    for (let index = 0; index < first.length; index += 1) {
      if (first[index] !== second[index]) {
        differences.push(index);
      }
      if (differences.length > 2) {
        return false;
      }
    }
    if (differences.length === 1) {
      return true;
    }
    return (
      differences.length === 2 &&
      differences[1] === differences[0] + 1 &&
      first[differences[0]] === second[differences[1]] &&
      first[differences[1]] === second[differences[0]]
    );
  }

  const shorter = first.length < second.length ? first : second;
  const longer = first.length < second.length ? second : first;
  let shortIndex = 0;
  let longIndex = 0;
  let skipped = false;
  while (shortIndex < shorter.length && longIndex < longer.length) {
    if (shorter[shortIndex] === longer[longIndex]) {
      shortIndex += 1;
      longIndex += 1;
    } else if (skipped) {
      return false;
    } else {
      skipped = true;
      longIndex += 1;
    }
  }
  return true;
}

function matchToken(queryToken, fieldTokens) {
  let bestMatch = 0;
  for (const fieldToken of fieldTokens) {
    if (fieldToken === queryToken) {
      return 3;
    }
    if (queryToken.length >= 3 && fieldToken.includes(queryToken)) {
      bestMatch = Math.max(bestMatch, 2);
    } else if (
      queryToken.length >= 5 &&
      isOneEditAway(queryToken, fieldToken)
    ) {
      bestMatch = Math.max(bestMatch, 1);
    }
  }
  return bestMatch;
}

function getYearQuery(query) {
  const match = query.match(
    /(?<!\d)((?:18|19|20)\d{2})\s*(?:-|–|—|\/|до|to)\s*((?:(?:18|19|20)\d{2})|\d{2})(?!\d)/iu,
  );
  if (match) {
    const first = Number(match[1]);
    let second =
      match[2].length === 2
        ? Math.floor(first / 100) * 100 + Number(match[2])
        : Number(match[2]);
    if (match[2].length === 2 && second < first && first - second > 50) {
      second += 100;
    }
    return {
      range: {start: Math.min(first, second), end: Math.max(first, second)},
      remainingQuery: query.replace(match[0], ' '),
    };
  }

  const matchYear = query.match(/(?<!\d)((?:18|19|20)\d{2})(?!\d)/u);
  return matchYear
    ? {
        year: Number(matchYear[1]),
        remainingQuery: query.replace(matchYear[0], ' '),
      }
    : {remainingQuery: query};
}

function getSearchFields(properties, expeditionObservations) {
  const participants = properties.participants || [];
  const sources = properties.sources || [];

  return [
    {weight: 12, value: properties.name},
    {weight: 10, value: properties.searchAliases || []},
    {
      weight: 8,
      value: `${properties.period} ${properties.startYear} ${properties.endYear}`,
    },
    {weight: 6, value: properties.region},
    {
      weight: 6,
      value: expeditionObservations.map(({properties: point}) => point.title),
    },
    {weight: 5, value: participants.map((person) => person.name)},
    {weight: 3, value: participants.map((person) => person.role)},
    {weight: 2, value: [properties.description, properties.routeNote]},
    {
      weight: 2,
      value: expeditionObservations.map(
        ({properties: point}) => point.description,
      ),
    },
    {weight: 1, value: sources.map((source) => source.label)},
  ].map(({weight, value}) => ({
    weight,
    tokens: normalizeSearchText(Array.isArray(value) ? value.join(' ') : value)
      .split(' ')
      .filter(Boolean),
  }));
}

function getSearchScore(queryTokens, fields) {
  let score = 0;
  for (const queryToken of queryTokens) {
    let bestScore = 0;
    for (const field of fields) {
      const match = matchToken(queryToken, field.tokens);
      bestScore = Math.max(bestScore, match * field.weight);
    }
    if (bestScore === 0) {
      return undefined;
    }
    score += bestScore;
  }
  return score;
}

export function createExpeditionSearch(routes, observations = []) {
  const observationsByExpedition = new Map();
  for (const observation of observations) {
    const id = observation.properties?.expeditionId;
    if (!observationsByExpedition.has(id)) {
      observationsByExpedition.set(id, []);
    }
    observationsByExpedition.get(id).push(observation);
  }

  const indexedRoutes = routes.map((route) => ({
    route,
    fields: getSearchFields(
      route.properties,
      observationsByExpedition.get(route.properties.expeditionId) || [],
    ),
  }));

  return (filters) => {
    const rawQuery = String(filters.query ?? '').trim();
    const {range, year, remainingQuery} = getYearQuery(rawQuery);
    const normalizedQuery = normalizeSearchText(remainingQuery);
    const queryTokens = normalizedQuery
      .split(' ')
      .filter((token) => token && !SEARCH_STOP_WORDS.has(token));
    const minYear = Number(filters.startYear);
    const maxYear = Number(filters.endYear);
    if (normalizedQuery && queryTokens.length === 0) {
      return [];
    }

    const matches = [];
    for (const {route, fields} of indexedRoutes) {
      const {properties} = route;
      if (filters.region !== 'all' && properties.region !== filters.region) {
        continue;
      }
      if (filters.type !== 'all' && properties.expeditionType !== filters.type) {
        continue;
      }
      if (properties.startYear > maxYear || properties.endYear < minYear) {
        continue;
      }

      const yearScore = range
        ? properties.startYear <= range.end && properties.endYear >= range.start
          ? 12
          : undefined
        : year === undefined
          ? 0
          : year >= properties.startYear && year <= properties.endYear
            ? 12
            : undefined;
      if (yearScore === undefined) {
        continue;
      }

      const textScore = getSearchScore(queryTokens, fields);
      if (textScore === undefined) {
        continue;
      }
      matches.push({route, score: yearScore + textScore});
    }

    matches.sort(
      (first, second) =>
        second.score - first.score ||
        first.route.properties.startYear - second.route.properties.startYear ||
        first.route.properties.name.localeCompare(
          second.route.properties.name,
          'ru',
        ),
    );
    return matches.map(({route}) => route);
  };
}

export function filterExpeditions(routes, filters, observations = []) {
  return createExpeditionSearch(routes, observations)(filters);
}
