const FILES = [
  '1897-1905.geojson',
  '1906-1911.geojson',
  '1912-1934.geojson',
  '1935-1945.geojson',
  '1946-1954.geojson',
  '1955-2026.geojson',
];

async function fetchPart(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${url.pathname}`);
  }
  return response.json();
}

export async function loadCollection(read = fetchPart) {
  const parts = await Promise.all(FILES.map(async (name) => {
    const url = new URL(`../data/${name}`, import.meta.url);
    const part = await read(url);
    if (part?.type !== 'FeatureCollection' || !Array.isArray(part.features)) {
      throw new Error(`Invalid GeoJSON: ${name}`);
    }
    return part.features;
  }));
  return {type: 'FeatureCollection', features: parts.flat()};
}
