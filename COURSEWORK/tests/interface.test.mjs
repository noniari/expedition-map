import {readCollection} from './fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import * as utils from '../src/validation.mjs';
import {createExpeditionSearch} from '../src/search.mjs';
const load = (name) => readFile(new URL('../' + name, import.meta.url), 'utf8');
const data = await readCollection();
const source = (await load('src/details.mjs')).replace(/^export /gm, '') + (await load('src/app.js')).replace(/^import [^;]+;/gm, '');

class Element {
  children = [];
  value = '';
  style = {
    setProperty() {}
  };
  attributes = {};
  events = {};
  set textContent(value) {
    this.children = [String(value)];
  }
  get textContent() {
    return this.children.map((x) => x.textContent ?? x).join('');
  }
  append(...items) {
    this.children.push(...items);
  }
  replaceChildren(...items) {
    this.children = items;
  }
  add(item) {
    this.append(item);
  }
  setAttribute(k, v) {
    this.attributes[k] = v;
  }
  getAttribute(k) {
    return this.attributes[k];
  }
  addEventListener(k, fn) {
    this.events[k] = fn;
  }
  fire(k, value) {
    if (this.disabled) {
      throw Error('Disabled control');
    }
    if (value !== undefined) {
      this.value = value;
    }
    this.events[k]();
  }
  querySelectorAll(selector) {
    return this.children.filter((x) => x.className === selector.slice(1));
  }
}

async function start(ok = true) {
  const elements = {};
  const get = (id) => elements[id] ??= new Element();
  for (const [id, value] of Object.entries({
    'start-year': '1897',
    'end-year': '2026',
    'expedition-region': 'all',
    'expedition-type': 'all'
  })) get(id).value = value;
  let features = [];
  const map = {
    show(items) {
      features = items;
    },
    clear() {
      features = [];
    }
  };
  vm.runInNewContext(source, {
    ...utils,
    createExpeditionSearch,
    loadCollection: async () => {
      if (!ok) {
        throw Error('HTTP 503');
      }
      return data;
    },
    createMapView: () => map,
    L: {},
    Option: Element,
    document: {
      querySelector: (s) => get(s.slice(1)),
      createElement: () => new Element(),
      createDocumentFragment: () => new Element()
    },
    console: {
      error() {}
    },
    navigator: {}
  });
  await new Promise((resolve) => setImmediate(resolve));
  return {
    get,
    search: (q) => get('expedition-search').fire('input', q),
    reset: () => get('expedition-reset').fire('click'),
    all: get('show-all-expeditions'),
    list: get('expedition-list'),
    card: get('expedition-details'),
    check(n, lines, points) {
      assert.equal(get('expedition-list').querySelectorAll('.expedition-option').length, n);
      const routes = features.filter((x) => x.properties.kind === 'route');
      const ids = new Set(routes.map((x) => x.properties.expeditionId));
      assert.equal(routes.length, lines);
      assert.equal(features.length - lines, points);
      assert.ok(features.every((x) => ids.has(x.properties.expeditionId)));
      assert.deepEqual(features.map((x) => x.properties.expeditionId).sort().join(','), data.features.filter((x) => ids.has(x.properties.expeditionId)).map((x) => x.properties.expeditionId).sort().join(','));
    }
  };
}

test('Initial selection', async () => {
  const a = await start();
  a.check(30, 1, 2);
  assert.match(a.card.textContent, /Бельжика/);
});

test('Compare linked points', async () => {
  const a = await start();
  a.search('Мирный');
  a.all.fire('click');
  a.check(2, 2, 4);
  assert.match(a.card.textContent, /Сравнение маршрутов/);
});

test('Select one after comparison', async () => {
  const a = await start();
  a.search('Мирный');
  a.all.fire('click');
  a.list.children.find((x) => x.textContent.includes('бурению')).fire('click');
  a.check(2, 1, 2);
  assert.match(a.card.textContent, /бурению/);
});

test('Reset initial card', async () => {
  const a = await start();
  a.search('2012');
  a.reset();
  a.check(30, 1, 2);
  assert.match(a.card.textContent, /Бельжика/);
});

test('Empty selection clears old data', async () => {
  const a = await start();
  a.get('start-year').fire('input', '2013');
  a.check(0, 0, 0);
  assert.equal(a.card.textContent, '');
  assert.equal(a.all.disabled, true);
});

test('Reversed years', async () => {
  const a = await start();
  a.get('start-year').fire('input', '2013');
  a.get('end-year').fire('input', '2010');
  a.check(0, 0, 0);
  assert.match(a.get('results-count').textContent, /Укажите целые годы/);
});

test('Region and year', async () => {
  const a = await start();
  a.get('expedition-region').fire('change', 'Море Росса');
  a.search('1911');
  a.check(2, 1, 2);
  assert.match(a.list.textContent, /Сирасэ/);
  assert.match(a.list.textContent, /Амундсена/);
});

test('Unavailable collection blocks search', async () => {
  const a = await start(false);
  a.check(0, 0, 0);
  assert.match(a.get('results-count').textContent, /не загрузились/);
  assert.equal(a.all.disabled, true);
  assert.equal(a.get('expedition-search').disabled, true);
});
