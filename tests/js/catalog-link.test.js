'use strict';
// An imported place finds its catalog entry again, and an area its relation.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/** @param {...string} file under app/ */
const load = (...file) => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', ...file), 'utf8')
    .replace(/^import [\s\S]*?;$/gm, '')
    .replace(/^export /gm, '');
  const ctx = vm.createContext({ nameCollator: () => ({}) });
  vm.runInContext(src, ctx);
  return ctx;
};

const SHARED = 'https://example.org/both';
const linked = (place, catalog) => {
  const ctx = load('places-list.js');
  ctx.state = { _catalogCache: catalog };
  const entry = ctx.catalogEntryFor({ from_catalog: 'Old name', ...place });
  return entry && entry.name;
};

test('the Wikidata ID links a place before the name does', () => {
  const catalog = [{ name: 'Old name', wikidata: 'Q2' }, { name: 'New name', wikidata: 'Q1' }];
  assert.equal(linked({ wikidata: 'Q1' }, catalog), 'New name');
  assert.equal(linked({}, catalog), 'Old name');
  assert.equal(linked({ wikidata: 'Q3' }, catalog), 'Old name', 'a corrected ID keeps the link');
});

test('a shared source links a renamed entry, but not across two Wikidata IDs', () => {
  const catalog = [{ name: 'New name', wikidata: 'Q1', sources: [SHARED] }];
  assert.equal(linked({ sources: [SHARED] }, catalog), 'New name');
  assert.equal(linked({ sources: [SHARED], wikidata: 'Q2' }, catalog), null);
});

test('updating from the catalog takes its Wikidata ID, or keeps the one the place has', () => {
  const ctx = load('places-list.js');
  const refreshed = (place, entry) => ctx.buildCatalogRefreshPayload({ name: 'A', ...place }, { name: 'A', ...entry }).wikidata;
  assert.equal(refreshed({}, { wikidata: 'Q1' }), 'Q1');
  assert.equal(refreshed({ wikidata: 'Q2' }, { wikidata: 'Q1' }), 'Q1');
  assert.equal(refreshed({ wikidata: 'Q2' }, {}), 'Q2');
});

test('an area is already there by relation or by name', () => {
  const ctx = load('add', 'browse-areas.js');
  const have = area => {
    ctx.state = { areas: [area] };
    return vm.runInContext("haveArea({ name: 'Park', relation: 10 })", ctx);
  };
  assert.equal(have({ name: 'My park', relation: 10 }), true);
  assert.equal(have({ name: 'Park' }), true);
  assert.equal(have({ name: 'My park', relation: 11 }), false);
  assert.equal(have({ name: 'My park' }), false);
});

test('an area is stored with the relation only when the server answers with it', async () => {
  const ctx = load('add', 'browse-areas.js');
  const stored = async answer => {
    let area;
    ctx.api = async () => ({ geometry: {}, ...answer });
    ctx.dataLayer = { createArea: async a => { area = a; } };
    await ctx.importArea({ name: 'Park', relation: 10 });
    return area;
  };
  assert.equal((await stored({ relation: 10 })).relation, 10);
  assert.equal('relation' in await stored({}), false);
});
