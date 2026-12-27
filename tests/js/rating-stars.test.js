'use strict';
// A rating reads the same everywhere it shows: five drawn stars, the missing
// ones faded, and the count as the picture's name.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');

const app = require('./app-source');
const VENDOR = path.join(__dirname, '..', '..', 'vendor');
const shape = /const STAR_PATH = '[^']+';/.exec(app);
const m = /function Stars\([\s\S]*?\n}/.exec(app);
assert.ok(shape && m, 'STAR_PATH and Stars not found in app/');

// htm bound to an h that keeps each element as plain data.
const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });

async function stars(rating) {
  const { default: htm } = await import(path.join(VENDOR, 'htm', 'htm.js'));
  const ctx = { html: htm.bind(h), t: (key, args) => `${key}:${args.count}` };
  vm.createContext(ctx);
  vm.runInContext(`${shape[0]}\n${m[0]}\nglobalThis.__stars = Stars;`, ctx);
  return ctx.__stars({ rating });
}

test('a rating draws five stars and fades the missing ones', async () => {
  for (const rating of [1, 3, 5]) {
    const svg = await stars(rating);
    const drawn = svg.children.filter(c => c.type === 'path');
    assert.equal(drawn.length, 5);
    assert.deepEqual(drawn.map(p => p.props.class === 'star-off'), [0, 1, 2, 3, 4].map(i => i >= rating));
  }
});

test('the picture is named by its count', async () => {
  const svg = await stars(4);
  assert.equal(svg.props.role, 'img');
  const title = svg.children.find(c => c.type === 'title');
  assert.equal(title.children.join(''), 'lists.stars:4');
});
