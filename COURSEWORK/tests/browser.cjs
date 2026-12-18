const {
  chromium
} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const leaflet = process.env.LEAFLET_DIR || path.dirname(require.resolve('leaflet'));
const origin = 'http://127.0.0.1:41241';
const types = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  geojson: 'application/geo+json'
};

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined
  });
  try {
    const page = await browser.newPage({
      serviceWorkers: 'block'
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let unavailable = false;
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (route.request().resourceType() === 'image') {
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'
        });
      }
      if (url.origin !== origin) {
        return route.abort();
      }
      const name = url.pathname.slice(1) || 'index.html';
      if (unavailable && name === 'data/1897-1905.geojson') {
        return route.fulfill({
          status: 503
        });
      }
      if (!/^(index\.html|leaflet\.(js|css)|src\/[\w.-]+|data\/\d{4}-\d{4}\.geojson)$/.test(name)) {
        return route.abort();
      }
      const file = path.join(name.startsWith('leaflet.') ? leaflet : root, name);
      let body = fs.readFileSync(file, 'utf8');
      if (name === 'index.html') {
        body = body.replaceAll('https://unpkg.com/leaflet@1.9.4/dist/', '/').replace(/integrity="[^"]*"/g, '');
      }
      return route.fulfill({
        body,
        contentType: types[path.extname(name).slice(1)] + '; charset=utf-8'
      });
    });
    const el = (s) => page.locator(s);
    const search = (text) => el('#expedition-search').fill(text);
    const reset = () => el('#expedition-reset').click();
    const all = el('#show-all-expeditions');
    const card = el('#expedition-details');
    const count = async (rows, lines, points) => {
      assert.equal(await el('.expedition-option').count(), rows);
      assert.equal(await el('#map .leaflet-overlay-pane path').count(), lines);
      assert.equal(await el('#map .leaflet-marker-icon').count(), points);
    };
    await page.goto(origin);
    await el('.expedition-option').first().waitFor();
    console.log('Chromium', browser.version(), 'Leaflet', await page.evaluate(() => L.version));
    await count(30, 1, 2);
    assert.match(await card.textContent(), /Бельжика/);
    console.log('PASS 1 initial');
    await search('Мирный');
    await count(2, 1, 2);
    await all.click();
    await count(2, 2, 4);
    assert.equal(await el('.comparison-item').count(), 2);
    console.log('PASS 2 compare');
    await el('.expedition-option').filter({
      hasText: 'бурению'
    }).click();
    await count(2, 1, 2);
    assert.match(await card.textContent(), /бурению/);
    assert.equal(await all.getAttribute('aria-pressed'), 'false');
    console.log('PASS 3 select');
    await reset();
    await count(30, 1, 2);
    assert.match(await card.textContent(), /Бельжика/);
    console.log('PASS 4 reset');
    await el('#start-year').fill('2013');
    await count(0, 0, 0);
    assert.equal(await card.textContent(), '');
    assert.equal(await all.isDisabled(), true);
    console.log('PASS 5 empty');
    await el('#end-year').fill('2010');
    await count(0, 0, 0);
    assert.match(await el('#results-count').textContent(), /Укажите целые годы/);
    console.log('PASS 6 invalid years');
    await reset();
    await el('#expedition-region').selectOption('Море Росса');
    await search('1911');
    await count(2, 1, 2);
    assert.match(await el('#expedition-list').textContent(), /Сирасэ/);
    assert.match(await el('#expedition-list').textContent(), /Амундсена/);
    console.log('PASS 7 region and year');
    unavailable = true;
    await page.reload();
    await el('#results-count').filter({
      hasText: 'не загрузились'
    }).waitFor();
    assert.equal(await all.isDisabled(), true);
    assert.equal(await el('#expedition-search').isDisabled(), true);
    await count(0, 0, 0);
    assert.deepEqual(errors, []);
    console.log('PASS 8 data unavailable');
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
