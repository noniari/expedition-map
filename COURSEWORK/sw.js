const TILE_CACHE = 'antarctic-expedition-tiles-v1';
const MAX_TILE_ENTRIES = 1500;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith('antarctic-expedition-'))
          .filter((cacheName) => cacheName !== TILE_CACHE)
          .map((cacheName) => caches.delete(cacheName)),
      );
      await self.clients.claim();
    })(),
  );
});

function isMapTile(request) {
  if (request.destination !== 'image') {
    return false;
  }

  const url = new URL(request.url);
  return (
    url.protocol === 'https:' &&
    url.hostname.endsWith('.tile.openstreetmap.fr') &&
    url.pathname.startsWith('/osmfr/')
  );
}

async function limitTileCache(cache) {
  const requests = await cache.keys();
  if (requests.length <= MAX_TILE_ENTRIES) {
    return;
  }

  const removals = requests
    .slice(0, requests.length - MAX_TILE_ENTRIES)
    .map((request) => cache.delete(request));
  await Promise.all(removals);
}

async function serveTile(request) {
  let cache;
  try {
    cache = await caches.open(TILE_CACHE);
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
  } catch {
    cache = null;
  }

  const response = await fetch(request, {mode: 'no-cors'});
  if (cache && (response.ok || response.type === 'opaque')) {
    try {
      await cache.put(request, response.clone());
      await limitTileCache(cache);
    } catch (error) {
      console.warn('Не удалось сохранить тайл', error);
    }
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && isMapTile(event.request)) {
    event.respondWith(serveTile(event.request));
  }
});
