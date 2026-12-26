'use strict';
// Runs the whole of sw.js against an in-memory Cache Storage.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SW = fs.readFileSync(path.join(__dirname, '..', '..', 'sw.js'), 'utf8');
const TILE = 'https://a.tile.opentopomap.org/4/8/5.png';
const keyOf = r => (typeof r === 'string' ? r : r.url);

function storage() {
  const stores = new Map();
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async r => m.get(keyOf(r)),
      put: async (r, res) => { m.set(keyOf(r), res); },
      addAll: async rs => { for (const r of rs) m.set(keyOf(r), 'shell'); },
      keys: async () => [...m.keys()].map(url => ({ url })),
      delete: async r => m.delete(keyOf(r)),
    };
  };
  return { stores, open, keys: async () => [...stores.keys()], delete: async n => stores.delete(n), match: async () => undefined };
}

function worker(version, caches, fetch) {
  const on = {};
  const self = {
    addEventListener: (type, fn) => { on[type] = fn; },
    registration: { scope: 'https://ferd.example/' },
    location: { origin: 'https://ferd.example' },
    clients: { claim: async () => {} },
  };
  class Request { constructor(url) { this.url = url; } }
  const Response = { error: () => 'network error' };
  vm.runInNewContext(SW.replace('__FERD_CACHE_VERSION__', version), { self, caches, fetch, URL, Request, Response });
  const lifecycle = async type => { let p; on[type]({ waitUntil: x => { p = x; } }); await p; };
  return {
    update: async () => { await lifecycle('install'); await lifecycle('activate'); },
    get: async url => { let p; on.fetch({ request: { url, method: 'GET' }, respondWith: x => { p = x; } }); return p; },
  };
}

const offline = async () => { throw new Error('offline'); };

test('a viewed tile still loads offline after an update', async () => {
  const caches = storage();
  const tile = { ok: true, clone: () => 'saved tile' };
  const before = worker('ferd-aaaaaaaaaa', caches, async () => tile);
  await before.update();
  assert.equal(await before.get(TILE), tile);

  const after = worker('ferd-bbbbbbbbbb', caches, offline);
  await after.update();
  assert.equal(await after.get(TILE), 'saved tile');
  assert.equal(await after.get(TILE.replace('5.png', '6.png')), 'network error');
  assert.deepEqual([...caches.stores.keys()].sort(), ['ferd-bbbbbbbbbb-shell', 'ferd-tiles']);
});

test('an update trims the oldest tiles past the cap', async () => {
  const caches = storage();
  const cache = await caches.open('ferd-tiles');
  for (let i = 0; i < 2600; i++) await cache.put(`tile-${i}`, 'saved tile');
  await worker('ferd-bbbbbbbbbb', caches, offline).update();
  const left = await cache.keys();
  assert.equal(left.length, 2250);
  assert.equal(left[0].url, 'tile-350');
});

const TABLE = 'https://ferd.example/app/i18n-nb.js';

test('the language in use still loads offline after an update, and only it is kept', async () => {
  const caches = storage();
  const body = name => ({ ok: true, clone: () => name });
  const before = worker('ferd-aaaaaaaaaa', caches, async req => body('table ' + req.url));
  await before.update();
  assert.equal((await before.get(TABLE + '?v=ferd-aaaaaaaaaa')).ok, true);

  const after = worker('ferd-bbbbbbbbbb', caches, offline);
  await after.update();
  assert.equal(await after.get(TABLE), 'table ' + TABLE + '?v=ferd-aaaaaaaaaa');
  assert.equal(await after.get(TABLE.replace('nb', 'pl')), 'network error');

  const online = worker('ferd-bbbbbbbbbb', caches, async req => body('table ' + req.url));
  await online.get(TABLE.replace('nb', 'pl'));
  assert.deepEqual((await (await caches.open('ferd-lang')).keys()).map(k => k.url), [TABLE.replace('nb', 'pl')]);
  assert.deepEqual([...caches.stores.keys()].sort(), ['ferd-bbbbbbbbbb-shell', 'ferd-lang', 'ferd-tiles']);
});
