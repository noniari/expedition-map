const allowedHosts = new Set([
  'a.tile.openstreetmap.fr',
  'commons.wikimedia.org',
  'openstreetmap.fr',
  'openstreetmap.org',
  'ru.wikipedia.org',
  'thumb.wikimedia.org',
  'unpkg.com',
  'upload.wikimedia.org',
  'www.openstreetmap.fr',
  'www.openstreetmap.org',
]);
const maxRedirects = 5;

export function validateAuditUrl(value) {
  const url = value instanceof URL ? value : new URL(value);
  if (
    url.protocol !== 'https:' ||
    !allowedHosts.has(url.hostname) ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error(
      `URL is not an allowed HTTPS audit destination: ${url.href}`,
    );
  }
  return url;
}

export async function fetchAuditUrl(value, options, fetcher = fetch) {
  let url = validateAuditUrl(value);

  for (let redirectCount = 0; ; redirectCount += 1) {
    const response = await fetcher(url, { ...options, redirect: 'manual' });
    if (
      response.status < 300 ||
      response.status >= 400 ||
      response.status === 304
    ) {
      return response;
    }

    const location = response.headers.get('location');
    if (!location) {
      return response;
    }
    await response.body?.cancel();
    if (redirectCount >= maxRedirects) {
      throw new Error(`URL exceeded the ${maxRedirects}-redirect limit`);
    }
    url = validateAuditUrl(new URL(location, url));
  }
}
