'use strict';
// Browse leaves out the catalog places the map already has.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'add', 'browse.js'), 'utf8')
  .replace(/^import [\s\S]*?;$/gm, '')
  .replace(/^export /gm, '');
const ctx = vm.createContext({});
vm.runInContext(src, ctx);

const offered = (places, entries) => {
  ctx.state = { places };
  return Array.from(ctx.notYetImported(entries), e => e.name);
};

const SHARED = 'https://en.wikipedia.org/wiki/Arch_of_Galerius_and_Rotunda';
const ARCH = { name: 'Arch of Galerius', lat: 40.63224, lon: 22.95174, sources: [SHARED] };
const ROTUNDA = { name: 'Rotunda of Galerius', lat: 40.6333, lon: 22.9528, sources: [SHARED] };
const PAIR = [ARCH, ROTUNDA];
const imported = (e, extra) => ({ ...e, from_catalog: e.name, ...extra });

test('importing one of two entries that share a source leaves the other', () => {
  assert.deepEqual(offered([imported(ARCH)], PAIR), [ROTUNDA.name]);
  assert.deepEqual(offered([imported(ROTUNDA)], PAIR), [ARCH.name]);
  assert.deepEqual(offered([imported(ARCH, { name: 'My arch' })], PAIR), [ROTUNDA.name]);
});

test('a place with no catalog lineage hides its own entry, as a promoted one does', () => {
  assert.deepEqual(offered([{ ...ARCH }], PAIR), [ROTUNDA.name]);
  assert.deepEqual(offered([{ ...ARCH, sources: [] }], PAIR), [ROTUNDA.name]);
  assert.deepEqual(offered([{ ...ARCH, name: 'My arch' }], [ARCH]), []);
});

test('a namesake or a shared link far away hides nothing', () => {
  const far = { name: ARCH.name, lat: 41.9, lon: 12.5 };
  assert.deepEqual(offered([far], [ARCH]), [ARCH.name]);
  assert.deepEqual(offered([{ ...far, name: 'Hotel', sources: [SHARED] }], [ARCH]), [ARCH.name]);
  assert.deepEqual(offered([{ name: ARCH.name }], [ARCH]), [ARCH.name]);
});

test('the Wikidata ID matches a renamed and moved place', () => {
  const entry = { ...ARCH, wikidata: 'Q1' };
  assert.deepEqual(offered([{ name: 'Mine', lat: 0, lon: 0, wikidata: 'Q1' }], [entry, ROTUNDA]), [ROTUNDA.name]);
});

test('a shared source does not match across two Wikidata IDs', () => {
  const place = imported(ARCH, { from_catalog: 'Old name', name: 'Old name', wikidata: 'Q1' });
  const entries = [{ ...ARCH, wikidata: 'Q1' }, { ...ROTUNDA, wikidata: 'Q2' }];
  assert.deepEqual(offered([place], entries), [ROTUNDA.name]);
});

test('a place imported before the entry was renamed still matches by source', () => {
  const place = { name: 'Old name', from_catalog: 'Old name', sources: ARCH.sources };
  assert.deepEqual(offered([place], [ARCH]), []);
});
