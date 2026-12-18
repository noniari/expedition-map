const MIN_YEAR = 1897;
const MAX_YEAR = 2026;
const MAX_MAP_LATITUDE = 85.051129;
const MAP_COLORS = new Set([
  'blue',
  'brown',
  'darkblue',
  'darkred',
  'gray',
  'green',
  'navy',
  'orange',
  'purple',
  'red',
  'steelblue',
]);
const MARKER_TYPES = new Set(['base', 'finish', 'observation']);

export function getRouteFeatures(collection) {
  if (
    collection?.type !== 'FeatureCollection' ||
    !Array.isArray(collection.features)
  ) {
    throw new TypeError('GeoJSON must be a FeatureCollection.');
  }

  return collection.features.filter(
    (feature) =>
      feature?.type === 'Feature' && feature.properties?.kind === 'route',
  );
}

function isValidPosition(position) {
  return (
    Array.isArray(position) &&
    position.length >= 2 &&
    Number.isFinite(position[0]) &&
    Number.isFinite(position[1]) &&
    position[0] >= -180 &&
    position[0] <= 180 &&
    position[1] >= -MAX_MAP_LATITUDE &&
    position[1] <= MAX_MAP_LATITUDE
  );
}

function isValidLine(coordinates) {
  return (
    Array.isArray(coordinates) &&
    coordinates.length >= 2 &&
    coordinates.every(isValidPosition) &&
    coordinates.every(
      (position, index) =>
        index === 0 || Math.abs(position[0] - coordinates[index - 1][0]) <= 180,
    )
  );
}

function isValidRouteGeometry(geometry) {
  if (geometry?.type === 'LineString') {
    return isValidLine(geometry.coordinates);
  }
  if (geometry?.type === 'MultiLineString') {
    return (
      Array.isArray(geometry.coordinates) &&
      geometry.coordinates.length > 0 &&
      geometry.coordinates.every(isValidLine)
    );
  }
  return false;
}

export function validateExpeditionCollection(collection) {
  const errors = [];
  if (
    collection?.type !== 'FeatureCollection' ||
    !Array.isArray(collection.features)
  ) {
    return ['GeoJSON must be a FeatureCollection with a features array.'];
  }

  const routes = getRouteFeatures(collection);
  const routeIds = new Set();
  const routeById = new Map();

  if (routes.length === 0) {
    errors.push('At least one route is required.');
  }

  routes.forEach((route, index) => {
    const properties = route.properties;
    const id = properties.expeditionId;
    const label = `Route ${index + 1}`;
    if (typeof id !== 'string' || id.length === 0 || routeIds.has(id)) {
      errors.push(`${label} has a missing or duplicate expeditionId.`);
    }
    routeIds.add(id);
    routeById.set(id, route);

    if (
      ![properties.name, properties.region, properties.period].every(
        (value) => typeof value === 'string' && value.length > 0,
      )
    ) {
      errors.push(`${label} is missing name, region, or period.`);
    }
    if (
      !Number.isInteger(properties.startYear) ||
      !Number.isInteger(properties.endYear) ||
      properties.startYear < MIN_YEAR ||
      properties.endYear > MAX_YEAR ||
      properties.startYear > properties.endYear
    ) {
      errors.push(`${label} has an invalid year range.`);
    }
    if (
      !['science', 'overland', 'transantarctic', 'research-voyage'].includes(
        properties.expeditionType,
      )
    ) {
      errors.push(`${label} has an invalid expeditionType.`);
    }
    if (
      !['verified', 'approximate', 'schematic'].includes(
        properties.routeAccuracy,
      )
    ) {
      errors.push(`${label} has an invalid routeAccuracy.`);
    }
    if (
      properties.searchAliases !== undefined &&
      (!Array.isArray(properties.searchAliases) ||
        properties.searchAliases.some(
          (alias) => typeof alias !== 'string' || alias.length === 0,
        ))
    ) {
      errors.push(`${label} has invalid search aliases.`);
    }
    if (!MAP_COLORS.has(properties.color)) {
      errors.push(`${label} has an unsupported map color.`);
    }
    if (!isValidRouteGeometry(route.geometry)) {
      errors.push(`${label} has invalid route geometry.`);
    }
    if (
      !Array.isArray(properties.sources) ||
      properties.sources.length === 0 ||
      properties.sources.some(
        (source) =>
          !source ||
          typeof source.label !== 'string' ||
          !source.label ||
          !isRussianWikipediaUrl(source.url),
      )
    ) {
      errors.push(
        `${label} must have at least one labelled Russian Wikipedia source.`,
      );
    }
    const images = properties.images;
    if (
      images !== undefined &&
      (!images ||
        typeof images !== 'object' ||
        Array.isArray(images) ||
        Object.values(images).some(
          (image) =>
            !image ||
            typeof image.alt !== 'string' ||
            typeof image.caption !== 'string' ||
            typeof image.credit !== 'string' ||
            typeof image.license !== 'string' ||
            !Number.isInteger(image.width) ||
            image.width <= 0 ||
            !Number.isInteger(image.height) ||
            image.height <= 0 ||
            !isWikimediaImageUrl(image.src) ||
            !isRussianWikipediaUrl(image.wikipedia),
        ))
    ) {
      errors.push(
        `${label} has an image missing an HTTPS URL, alternative text, caption, or credit.`,
      );
    }
    const participants = properties.participants;
    if (
      participants !== undefined &&
      (!Array.isArray(participants) ||
        participants.some(
          (person) =>
            !person ||
            typeof person.name !== 'string' ||
            typeof person.role !== 'string' ||
            typeof person.biography !== 'string' ||
            typeof person.imageAlt !== 'string' ||
            !isWikimediaImageUrl(person.image) ||
            !isRussianWikipediaUrl(person.wikipedia),
        ))
    ) {
      errors.push(
        `${label} has a participant with an invalid image or non-Russian Wikipedia link.`,
      );
    }
  });

  collection.features.forEach((feature, index) => {
    if (feature?.type !== 'Feature') {
      errors.push(`Feature ${index + 1} is invalid.`);
      return;
    }
    if (feature.properties?.kind === 'route') {
      return;
    }
    if (feature.properties?.kind !== 'observation') {
      errors.push(`Feature ${index + 1} has an unknown feature kind.`);
    }
    if (
      feature.properties?.color &&
      !MAP_COLORS.has(feature.properties.color)
    ) {
      errors.push(`Feature ${index + 1} has an unsupported map color.`);
    }
    if (
      feature.properties?.markerType &&
      !MARKER_TYPES.has(feature.properties.markerType)
    ) {
      errors.push(`Feature ${index + 1} has an unsupported marker type.`);
    }
    if (
      typeof feature.properties?.title !== 'string' ||
      feature.properties.title.length === 0
    ) {
      errors.push(`Feature ${index + 1} is missing a title.`);
    }
    if (
      feature.properties?.description !== undefined &&
      typeof feature.properties.description !== 'string'
    ) {
      errors.push(`Feature ${index + 1} has an invalid description.`);
    }

    const expeditionId = feature.properties?.expeditionId;
    if (!routeById.has(expeditionId)) {
      errors.push(`Feature ${index + 1} references an unknown expeditionId.`);
    }
    if (
      feature.geometry?.type !== 'Point' ||
      !isValidPosition(feature.geometry.coordinates)
    ) {
      errors.push(`Feature ${index + 1} has invalid point geometry.`);
    }
  });

  return errors;
}

function isWikimediaImageUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      ['thumb.wikimedia.org', 'upload.wikimedia.org'].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

function isRussianWikipediaUrl(value) {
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
