'use strict';
// "Add to catalog" sends a cleaned copy of a place, cut out of the app between
// the CLEAN-PLACE markers.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const m = /CLEAN-PLACE-BEGIN[^\n]*\n([\s\S]*?)\n\/\/ CLEAN-PLACE-END/.exec(require('./app-source'));
assert.ok(m, 'CLEAN-PLACE markers not found in app/');
const ctx = vm.createContext({});
vm.runInContext(m[1] + '\nglobalThis.cleanPlace = cleanPlace;', ctx);
const clean = p => JSON.parse(JSON.stringify(ctx.cleanPlace(p)));

test('a promoted place keeps its picture, credit, focus, tags and Wikidata ID', () => {
  const place = {
    name: 'A', lat: 1, lon: 2, image: 'https://example.org/a.jpg', image_focus: 'top',
    image_credit: 'Jane Doe, CC0', tags: ['unesco'], wikidata: 'Q1',
  };
  assert.deepEqual(clean({ ...place, id: '0123abcd', _slug: 'a', from_catalog: 'B', catalog_skip: {} }), place);
});

test('an empty field is left out', () => {
  assert.deepEqual(clean({ name: 'A', lat: 0, lon: 0, visited: false, category: '', image: '', note: undefined }), {
    name: 'A', lat: 0, lon: 0, visited: false,
  });
});
