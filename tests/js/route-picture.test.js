'use strict';
// The route pictures' map maths, run out of app/routes/route-picture.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('./app-source.js');

const block = /\/\/ ROUTE-PICTURE-BEGIN[^\n]*\n([\s\S]*?)\/\/ ROUTE-PICTURE-END/.exec(source);
assert.ok(block, 'ROUTE-PICTURE block exists');
const ctx = vm.createContext({});
vm.runInContext(block[1] + ';Object.assign(this, { worldPoint, trackOutline, pictureFrame, tileZoom, pictureTiles });', ctx);

const at = (lat, lon) => ({ lat, lon });
const haugesund = [at(59.41, 5.27), at(59.43, 5.30), at(59.45, 5.28)];
const percent = v => Number(v.slice(0, -1));

test('a position lands on the tile the map would use', () => {
  // Reference tile numbers from the OpenStreetMap wiki's own formula.
  const z = 14, n = 2 ** z, lat = 59.41 * Math.PI / 180;
  const p = ctx.worldPoint(at(59.41, 5.27));
  assert.equal(Math.floor(p.x * n), Math.floor((5.27 + 180) / 360 * n));
  assert.equal(Math.floor(p.y * n), Math.floor((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * n));
  assert.ok(Number.isFinite(ctx.worldPoint(at(90, 0)).y));
});

test('an outline keeps each segment apart and needs two points', () => {
  assert.equal(ctx.trackOutline([[at(59, 5)]]), null);
  assert.equal(ctx.trackOutline([]), null);
  const o = ctx.trackOutline([haugesund, [at(59.46, 5.3), at(59.47, 5.31)]]);
  assert.equal(o.d.match(/M/g).length, 2);
  assert.match(o.d, /^M[\d.]+ [\d.]+L/);
  assert.match(o.start, /^M[\d.]+ [\d.]+h/);
});

test('a route of several tracks is split by track, two segments of one staying together', () => {
  const o = ctx.trackOutline([haugesund, [at(59.46, 5.3), at(59.47, 5.31)], [at(59.48, 5.3), at(59.49, 5.31)]], [0, 0, 2]);
  assert.equal(o.parts.map(p => p.track).join(), '0,2');
  assert.equal(o.parts[0].d.match(/M/g).length, 2);
  assert.equal(o.parts.map(p => p.d).join(''), o.d);
  assert.equal(ctx.trackOutline([haugesund]).parts.length, 1);
});

test('the whole track lies inside the picture in every view', () => {
  const o = ctx.trackOutline([haugesund]);
  for (const view of ['compact', 'gallery']) {
    for (const onMap of [true, false]) {
      const f = ctx.pictureFrame(o, view, onMap);
      assert.ok((o.x - f.left) * f.scale > 0.01 && (o.x + o.w - f.left) * f.scale < 0.99, view);
      assert.ok((o.y - f.top) * f.scale > 0.01 && (o.y + o.h - f.top) * f.scale < f.ratio - 0.01, view);
    }
  }
});

test('a short or still track is not zoomed in past the map', () => {
  for (const seg of [[at(59.41, 5.27), at(59.41, 5.27)], [at(59.41, 5.27), at(59.4101, 5.27)]]) {
    const f = ctx.pictureFrame(ctx.trackOutline([seg]), 'gallery', true);
    assert.equal(f.scale, 40000);
    assert.ok(ctx.tileZoom(f.scale, 512) <= 17);
  }
});

test('the tiles cover the picture, and only a few are needed', () => {
  const o = ctx.trackOutline([haugesund]);
  for (const [view, width, most] of [['compact', 120, 6], ['gallery', 400, 12]]) {
    const f = ctx.pictureFrame(o, view, true);
    const tiles = ctx.pictureTiles(f, ctx.tileZoom(f.scale, width));
    assert.ok(tiles.length <= most, `${view}: ${tiles.length}`);
    const edge = (/** @type {string} */ a, /** @type {string} */ size) => tiles.map(x => percent(x.style[a]) + (size ? percent(x.style[size]) : 0));
    assert.ok(Math.min(...edge('left')) <= 0 && Math.max(...edge('left', 'width')) >= 100, view);
    assert.ok(Math.min(...edge('top')) <= 0 && Math.max(...edge('top', 'height')) >= 100, view);
    for (const x of tiles) assert.match(x.src, /^https:\/\/[abc]\.tile\.opentopomap\.org\/\d+\/\d+\/\d+\.png$/);
  }
});

test('a picture over the date line asks for tiles that exist', () => {
  const f = ctx.pictureFrame(ctx.trackOutline([[at(-17, 179.99), at(-17.01, 179.999)]]), 'gallery', true);
  const z = ctx.tileZoom(f.scale, 400);
  for (const x of ctx.pictureTiles(f, z)) assert.ok(Number(x.src.split('/')[4]) < 2 ** z);
});
