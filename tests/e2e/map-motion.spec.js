// Pins, lines and areas are separate layers over the tiles, and each has
// drifted from them or changed thickness during some gesture. These tests
// measure all of them against the tiles on every frame, on both maps, so a new
// layer or gesture is judged by the same rule.
const { test, expect } = require('@playwright/test');
const { fence, signIn } = require('./helpers');

// Rounding of the tiles' and the layers' own origins, each to a whole pixel.
const SLACK = 1.6;
// A line's points are rounded once more on top of its layer's origin.
const POINT_SLACK = 2.5;
// How far a line's shape may stray from its track while the fingers move.
// Points rounded one by one stray up to 0.7 px, a new way on every frame,
// which shows as a shaking line.
const SHAPE_SLACK = 0.1;

/**
 * Pinches the open map and reports what every frame showed.
 * @param {import('@playwright/test').Page} page
 * @param {{ from?: number, at: [number, number], levels: number, lat?: number, lng?: number }} pinch
 *   `at` is the fingers' midpoint as a share of the map, `levels` how far to zoom.
 */
function pinchAndWatch(page, pinch) {
  return page.evaluate(async ({ from, at, levels, lat, lng }) => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    const places = /** @type {any} */ (state._placeClusterGroup);
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));
    if (from !== undefined) map.setView([lat, lng], map.getMinZoom() + from, { animate: false });
    await wait(500);

    const box = map.getContainer().getBoundingClientRect();
    /** @type {any} */
    let tiles;
    map.eachLayer((/** @type {any} */ l) => { if (l._levels && !tiles) tiles = l; });
    const shown = (/** @type {Element} */ el) => {
      const r = el.getBoundingClientRect();
      // An animated zoom scales the element around the tile levels, not each level.
      let s = 1;
      for (let e = /** @type {Element | null} */ (el); e && e !== map._mapPane; e = e.parentElement) s *= Math.abs(new DOMMatrixReadOnly(getComputedStyle(e).transform).a);
      return { x: r.left - box.left, y: r.top - box.top, s };
    };
    // Where the tiles show a point given in pixels at some zoom.
    const onTiles = (/** @type {any} */ px, /** @type {number} */ zoom) => {
      const level = tiles._level;
      const t = shown(level.el);
      const p = px.multiplyBy(map.getZoomScale(level.zoom, zoom)).subtract(level.origin);
      return new L.Point(t.x + p.x * t.s, t.y + p.y * t.s);
    };
    const start = map.getCenter();
    const ref = map.project(start, 5);

    /** @type {{ key: string, x: number, y: number, px: any }[]} */
    let marks = [];
    /** @type {{ zoom: number, corner: any }} */
    let gl = { zoom: 0, corner: null };
    const glCanvas = document.querySelector('#map canvas.gl-routes');
    const noteDrawn = () => {
      if (map._animatingZoom) return;
      const zoom = map.getZoom();
      const corner = map.project(map.getCenter(), zoom).subtract(map.getSize().divideBy(2));
      gl = { zoom, corner };
      const origin = corner.round();
      marks = ((places && places._map === map && places._visibleFeatures) || []).map((/** @type {any} */ f) => {
        const [flng, flat] = f.geometry.coordinates;
        const at = map.project([flat, flng], zoom).subtract(origin);
        return { key: f.properties.cluster ? `cluster ${flat} ${flng}` : f.properties.place.id, x: at.x, y: at.y, px: map.project([flat, flng], 5) };
      });
    };
    map.on('move zoom zoomend moveend', noteDrawn);
    noteDrawn();

    const seen = {
      minZoom: map.getMinZoom(), lowest: Infinity, marks: 0, frames: 0,
      /** @type {Record<string, number>} */ drift: {},
      /** @type {number[]} */ strokes: [],
      shape: 0, shapePoints: 0,
      slid: 0, transitions: 0, adrift: 0, misread: 0, regrouped: false, stuck: false,
    };
    /** @type {Record<string, number>} */
    let drift = {};
    const worst = (/** @type {string} */ layer, /** @type {number} */ px) => { drift[layer] = Math.max(drift[layer] || 0, px); };
    /** @type {any} */
    let landedAt = null;
    let phase = 'pinch', watching = true;
    let groupsBefore = '';
    map.once('zoomend', () => { phase = 'landed'; });
    const line = document.querySelector('#map .leaflet-overlay-pane svg path[stroke-width]');
    // The furthest any point of the track is from the line drawn for it. Taken
    // in the layer's own pixels, so rounding of the whole layer is left out.
    const strayed = (/** @type {any} */ renderer) => {
      const bounds = renderer._bounds, origin = map.getPixelOrigin();
      let most = 0;
      for (const l of /** @type {any[]} */ (Object.values(renderer._layers))) {
        if (!l.getLatLngs || !l._path) continue;
        const parts = (l._path.getAttribute('d') || '').split('M').filter(Boolean)
          .map((/** @type {string} */ part) => part.split('L').map(p => { const [x, y] = p.split(/[ ,]/).map(Number); return new L.Point(x, y); }));
        const track = l.getLatLngs().flat(2);
        const step = Math.max(1, Math.floor(track.length / 60));
        for (let i = 0; i < track.length; i += step) {
          const at = map.project(track[i], map.getZoom()).subtract(origin);
          if (!bounds.contains(at)) continue;
          let near = Infinity;
          for (const part of parts) for (let k = 1; k < part.length; k++) near = Math.min(near, L.LineUtil.pointToSegmentDistance(at, part[k - 1], part[k]));
          if (near < Infinity) { most = Math.max(most, near); seen.shapePoints++; }
        }
      }
      return most;
    };
    const compare = () => {
      drift = {};
      if (places && places._map === map && getComputedStyle(places._canvas).visibility !== 'hidden') {
        const c = shown(places._canvas);
        for (const m of marks) {
          worst('pins', onTiles(m.px, 5).distanceTo([c.x + m.x * c.s, c.y + m.y * c.s]));
          seen.marks++;
        }
      }
      if (glCanvas && gl.corner) { const c = shown(glCanvas); worst('WebGL lines', onTiles(gl.corner, gl.zoom).distanceTo([c.x, c.y])); }
      for (const [name, key] of [['areas', '_areaRenderer'], ['countries', '_countryRenderer'], ['SVG lines', '_routeRenderer'], ['detail line', '_detailRenderer']]) {
        const r = /** @type {any} */ (state)[key];
        if (!r || r._map !== map || !r._container || !r._center) continue;
        const c = shown(r._container);
        const corner = map.project(r._center, r._zoom).subtract(map.getSize().multiplyBy(0.5 + r.options.padding));
        worst(name, onTiles(corner, r._zoom).distanceTo([c.x, c.y]));
      }
      const detail = /** @type {any} */ (state)._detailRenderer;
      if (detail && detail._map === map) {
        const c = shown(detail._container);
        const [vx, vy] = detail._container.getAttribute('viewBox').split(' ').map(Number);
        for (const l of /** @type {any[]} */ (Object.values(detail._layers))) {
          const first = l.getLatLngs && l.getLatLngs().flat(2)[0];
          const drawn = /^M(-?[\d.]+)[ ,]?(-?[\d.]+)/.exec((l._path && l._path.getAttribute('d')) || '');
          if (!first || !drawn) continue;
          const at = onTiles(map.project(first, 5), 5);
          if (at.x < 0 || at.y < 0 || at.x > box.width || at.y > box.height) continue;
          worst('line points', at.distanceTo([c.x + (+drawn[1] - vx) * c.s, c.y + (+drawn[2] - vy) * c.s]));
        }
        if (phase === 'pinch' && !map._animatingZoom) seen.shape = Math.max(seen.shape, strayed(detail));
      }
      if (!line || glCanvas) return 0;
      const svg = /** @type {Element} */ (/** @type {SVGElement} */ (line).ownerSVGElement);
      return shown(svg).s * parseFloat(getComputedStyle(line).strokeWidth);
    };
    const moving = () => [...map.getContainer().querySelectorAll('.leaflet-zoom-animated')].map(el => getComputedStyle(el).transform).join() + (line ? getComputedStyle(line).strokeWidth : '');
    // In the last millisecond of a zoom WebKit can report an early scale for an
    // animation whose own progress says it is done, so the two contradict.
    const misread = () => [...map.getContainer().querySelectorAll('.leaflet-zoom-animated')].some(el => {
      const done = el.getAnimations().some(a => a.playState === 'running' && Number(a.effect?.getComputedTiming().progress) > 0.999);
      return done && Math.abs(shown(el).s - Math.abs(new DOMMatrixReadOnly(/** @type {HTMLElement} */ (el).style.transform).a)) > 0.01;
    });
    const measure = () => {
      seen.frames++;
      seen.lowest = Math.min(seen.lowest, map.getZoom());
      // WebKit can move the animation clock on between two reads, which would
      // compare layers at different moments. Such a reading is taken again.
      let stroke = 0;
      for (let tries = 0, before = ''; tries < 5; tries++) {
        before = moving();
        stroke = compare();
        if (moving() === before) break;
      }
      if (misread()) { seen.misread++; return; }
      for (const [layer, px] of Object.entries(drift)) seen.drift[layer] = Math.max(seen.drift[layer] || 0, px);
      if (stroke) seen.strokes.push(stroke);
      if (phase === 'landed') {
        const now = onTiles(ref, 5);
        if (landedAt) seen.slid = Math.max(seen.slid, now.distanceTo(landedAt));
        else landedAt = now;
      }
    };
    // Read from a resize callback, which runs after every frame callback and
    // before the paint: in a frame callback of its own this could pair a new
    // scale with the last frame's line width.
    const probe = document.body.appendChild(document.createElement('div'));
    probe.style.cssText = 'position:fixed;visibility:hidden;inline-size:1px;block-size:1px';
    new ResizeObserver(() => { if (watching) measure(); }).observe(probe);
    const loop = () => {
      if (!watching) { probe.remove(); return; }
      probe.style.inlineSize = probe.style.inlineSize === '1px' ? '2px' : '1px';
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    // The handler's own entry points: WebKit has no way to send two fingers.
    const fingers = (/** @type {number} */ d) => ({
      touches: [-d, d].map(dx => ({ clientX: box.left + box.width * at[0] + dx, clientY: box.top + box.height * at[1] })),
      preventDefault() {}, stopPropagation() {},
    });
    const spread = levels < 0 ? box.width * 0.45 : box.width * 0.1;
    const touch = (/** @type {string} */ type, /** @type {any} */ f) => f.touches.forEach((/** @type {any} */ t, /** @type {number} */ i) => map._mapPane.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, view: window, pointerId: 11 + i, pointerType: 'touch', isPrimary: !i, ...t })));
    touch('pointerdown', fingers(spread));
    for (let i = 1; i <= 20; i++) { touch('pointermove', fingers(spread * 2 ** (levels * i / 20))); await frame(); }
    await frame();
    const groups = () => ((places && places._visibleFeatures) || []).map((/** @type {any} */ f) => f.geometry.coordinates.join()).sort().join(' ');
    groupsBefore = groups();
    const settledIn = new Promise(r => map.once('zoomend', r));
    touch('pointerup', fingers(spread * 2 ** levels));
    // Which layer the browser starts first depends on how busy it is, so the
    // start times are compared and not only where the layers are seen.
    const starts = map.getPane('mapPane').getAnimations({ subtree: true })
      .filter((/** @type {any} */ a) => a.transitionProperty === 'transform').map((/** @type {any} */ a) => a.startTime);
    seen.transitions = starts.length;
    seen.adrift = starts.filter((/** @type {any} */ s) => s === null || s !== starts[0]).length;
    await settledIn;
    seen.regrouped = !!places && groups() !== groupsBefore;
    await wait(700);
    watching = false;
    map.off('move zoom zoomend moveend', noteDrawn);
    seen.stuck = !!document.querySelector('.place-glider') || (!!places && places._map === map && places._canvas.style.visibility === 'hidden');
    return seen;
  }, pinch);
}

/** @param {Awaited<ReturnType<typeof pinchAndWatch>>} seen */
function expectTogether(seen) {
  expect(seen.lowest, 'the pinch stops at the lowest zoom').toBeGreaterThanOrEqual(seen.minZoom);
  for (const [layer, px] of Object.entries(seen.drift)) expect(px, `${layer} stay on the tiles, px`).toBeLessThan(layer === 'line points' ? POINT_SLACK : SLACK);
  expect(seen.misread, 'frames left out as misread').toBeLessThanOrEqual(1);
  expect(seen.adrift, 'layers whose zoom transition starts on its own').toBe(0);
  expect(seen.stuck, 'the pins are back on their own canvas').toBe(false);
  expect(seen.slid, 'the map stands still once the zoom has ended, px').toBeLessThan(SLACK);
}

test('pins, lines and areas stay on the tiles through a pinch past the lowest zoom', async ({ page, baseURL }) => {
  // Six pinches in real time, about 12 s with nothing else running.
  test.slow();
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  await expect(page.locator('canvas.place-canvas-layer')).toBeAttached();
  for (const pinch of [
    { from: 0, lat: 60, lng: 10, at: [0.5, 0.5], levels: -1 },
    // Again from where that one ended: with nothing left to animate, Leaflet
    // ends the zoom inside the zoomanim event.
    { at: [0.5, 0.5], levels: -1 },
    { from: 1, lat: 60, lng: 10, at: [0.5, 0.5], levels: -1.4 },
    { from: 1, lat: 60, lng: 10, at: [0.3, 0.2], levels: -1.7 },
    { from: 2, lat: 45, lng: 5, at: [0.6, 0.7], levels: -0.7 },
    { from: 1, lat: 45, lng: 5, at: [0.4, 0.4], levels: 0.8 },
  ]) {
    const seen = await pinchAndWatch(page, /** @type {any} */ (pinch));
    await test.step(`${pinch.levels} levels at ${pinch.at}`, () => {
      expectTogether(seen);
      expect(seen.drift, 'the pins were measured').toHaveProperty('pins');
      expect(seen.regrouped, 'letting go does not split or merge the groups').toBe(false);
    });
  }
  expect(fenced.errors).toEqual([]);
});

test('a zoom ended before its transition lands every layer at once', async ({ page, baseURL }) => {
  await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  await expect(page.locator('canvas.place-canvas-layer')).toBeAttached();
  // Leaflet ends a zoom 250 ms in. A busy device runs late; this always does.
  await page.evaluate(() => {
    const late = new CSSStyleSheet();
    late.replaceSync('.leaflet-zoom-anim .leaflet-zoom-animated { transition-duration: 600ms !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, late];
  });
  const seen = await pinchAndWatch(page, { from: 1, lat: 45, lng: 5, at: [0.4, 0.4], levels: 0.7 });
  expectTogether(seen);
  expect(seen.drift, 'the pins were measured').toHaveProperty('pins');
});

test('the wheel never takes the map past its edge', async ({ page, baseURL }, info) => {
  test.skip(['android', 'iphone'].includes(info.project.name), 'a mouse wheel');
  await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  await expect(page.locator('canvas.place-canvas-layer')).toBeAttached();
  const past = await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    map.setView([70, 10], map.getMinZoom() + 1, { animate: false });
    await new Promise(r => setTimeout(r, 300));
    let most = 0;
    map.on('move', () => {
      const z = map.getZoom();
      const c = map.project(map.getCenter(), z).y;
      most = Math.max(most, map.getSize().y / 2 - c, c + map.getSize().y / 2 - 256 * 2 ** z);
    });
    const el = map.getContainer(), r = el.getBoundingClientRect();
    for (let i = 0; i < 4; i++) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 3, deltaMode: 1, clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.8, bubbles: true, cancelable: true }));
      await new Promise(f => setTimeout(f, 80));
    }
    await new Promise(f => setTimeout(f, 700));
    return most;
  });
  expect(past, 'empty space above or below the world, px').toBeLessThan(SLACK);
});

test('a route\'s own map keeps its line width through a pinch', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  // With a planned track too, which the page adds to the map on its own.
  await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const routes = /** @type {any} */ (state.manifest).regions.flatMap((/** @type {any} */ r) => r.routes);
    const route = routes.find((/** @type {any} */ r) => r.key === 'Demo Highlands/Lake Loop');
    route.plannedFile = route.file;
    location.hash = '#/routes/route/' + encodeURIComponent(route.key);
  });
  await page.waitForFunction(async () => {
    const { state } = await import('/app/core.js');
    const s = /** @type {any} */ (state);
    return s._detailRenderer && s._detailRenderer._map === s.currentMap && s.currentMap.getContainer().querySelector('path[stroke-dasharray]');
  });
  await page.waitForTimeout(800);
  for (const levels of [-1.6, 1.4]) {
    const seen = await pinchAndWatch(page, { at: [0.5, 0.5], levels });
    await test.step(`${levels} levels`, () => {
      expectTogether(seen);
      expect(seen.transitions, 'the line and the tiles both move').toBeGreaterThan(1);
      expect(seen.drift, 'the line was measured').toHaveProperty('line points');
      expect(seen.shapePoints, 'the shape was measured').toBeGreaterThan(200);
      expect(seen.shape, 'the line keeps the shape of its track, px').toBeLessThan(SHAPE_SLACK);
      expect(seen.strokes.length, 'the line width was measured').toBeGreaterThan(20);
      const usual = seen.strokes[0];
      expect(Math.min(...seen.strokes) / usual, 'thinnest, as a share of the usual width').toBeGreaterThan(0.93);
      expect(Math.max(...seen.strokes) / usual, 'thickest, as a share of the usual width').toBeLessThan(1.07);
    });
  }
  expect(fenced.errors).toEqual([]);
});

test('a drag begun during a zoom moves the map and ends where it was let go', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('no map');
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  // Pressed and moved in the page: a round trip per step could outlast the zoom.
  const seen = await page.evaluate(async ({ x, y }) => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));
    const zoom = map.getMinZoom() + 4;
    map.setView([46.5, 9.5], zoom, { animate: false });
    await wait(300);
    map.setZoom(zoom - 2);
    while (!map._animatingZoom) await frame();
    const at = map.project([46.5, 9.5], zoom - 2);
    const mouse = (/** @type {string} */ type, /** @type {number} */ dx) =>
      map._mapPane.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true, view: window, button: 0, clientX: x + dx, clientY: y }));
    let during = 0;
    map.on('drag', () => { if (map._animatingZoom) during++; });
    mouse('pointerdown', 0);
    for (let i = 1; i <= 30; i++) { mouse('pointermove', -3 * i); await frame(); }
    while (map._animatingZoom) await frame();
    // Held still first, so the map does not glide on.
    await wait(300);
    mouse('pointerup', -90);
    await wait(100);
    const end = map.project(map.getCenter(), zoom - 2).subtract(at);
    return { during, zoom: map.getZoom() - (zoom - 2), x: end.x, y: end.y };
  }, { x, y });
  expect(seen.during, 'drags while the zoom ran').toBeGreaterThan(0);
  expect(seen.zoom).toBe(0);
  expect(Math.abs(seen.x - 90), 'px from where the drag put it').toBeLessThanOrEqual(SLACK);
  expect(Math.abs(seen.y)).toBeLessThanOrEqual(SLACK);
  expect(fenced.errors).toEqual([]);
});

test('a pinch begun during a zoom takes over from the view shown', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  const seen = await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    const frame = () => new Promise(r => requestAnimationFrame(r));
    const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));
    const zoom = map.getMinZoom() + 4;
    map.setView([46.5, 9.5], zoom, { animate: false });
    await wait(300);
    const box = map.getContainer().getBoundingClientRect();
    const touch = (/** @type {string} */ type, /** @type {number} */ d) => [-d, d].forEach((dx, i) => map._mapPane.dispatchEvent(new PointerEvent(type, {
      pointerId: 11 + i, pointerType: 'touch', isPrimary: !i, bubbles: true, cancelable: true, view: window,
      clientX: box.left + box.width / 2 + dx, clientY: box.top + box.height / 3 })));
    const levels = () => {
      /** @type {any} */
      let found = {};
      map.eachLayer((/** @type {any} */ l) => { if (l._levels && Object.keys(l._levels).length) found = l._levels; });
      return found;
    };
    // Where two places show on the screen, read from the tiles themselves.
    const spots = () => {
      const [z, level] = /** @type {[string, any]} */ (Object.entries(levels()).pop());
      const box0 = map.getContainer().getBoundingClientRect();
      let m = new DOMMatrixReadOnly();
      for (let el = level.el; el !== map._mapPane; el = el.parentElement) m = new DOMMatrixReadOnly(getComputedStyle(el).transform).multiply(m);
      const pane = map._getMapPanePos();
      return [[46.5, 9.5], [47, 10.5]].map(at => {
        const p = map.project(at, +z).subtract(level.origin);
        return { x: box0.left + pane.x + m.e + p.x * m.a, y: box0.top + pane.y + m.f + p.y * m.a };
      });
    };
    const scale = () => new DOMMatrixReadOnly(getComputedStyle(map._proxy).transform).a;
    const still = scale();
    let running = false;
    // On a busy machine one frame can outlast the whole zoom, so it starts over until caught halfway.
    for (let tries = 0; !running && tries < 30; tries++) {
      map.setView([46.5, 9.5], zoom, { animate: false });
      await wait(100);
      map.setZoom(zoom - 2, { animate: true });
      while (!map._animatingZoom) await frame();
      while (map._animatingZoom && scale() > still * 0.95) await frame();
      running = map._animatingZoom;
    }
    const before = spots();
    touch('pointerdown', 60);
    const after = spots();
    const taken = map.pinchZoom._zooming;
    const from = map.getZoom();
    for (let i = 1; i <= 5; i++) { touch('pointermove', 60 * 2 ** (i / 5)); await frame(); }
    await frame();
    const pinched = map.getZoom() - from;
    // Let go before the first zoom's own end timer is due.
    const began = performance.now();
    const ended = new Promise(r => map.once('zoomend', () => r(performance.now() - began)));
    touch('pointerup', 120);
    const lasted = map._animatingZoom ? await ended : null;
    return { running, taken, from: from - zoom, pinched, lasted, end: map.getZoom() % 1,
      jump: Math.max(...before.map((b, i) => Math.hypot(b.x - after[i].x, b.y - after[i].y))) };
  });
  expect(seen.running, 'the zoom was still running').toBe(true);
  expect(seen.taken, 'the pinch began').toBe(true);
  expect(seen.from, 'levels from the zoom it left').toBeLessThan(0);
  expect(seen.from).toBeGreaterThan(-2);
  // The zoom runs on between the two readings, which can take it past SLACK.
  expect(seen.jump, 'px the map jumped as the fingers landed').toBeLessThanOrEqual(5);
  expect(seen.pinched, 'levels the fingers zoomed').toBeCloseTo(1, 1);
  if (seen.lasted !== null) expect(seen.lasted, 'ms the zoom after the pinch ran').toBeGreaterThan(200);
  expect(seen.end).toBe(0);
  expect(fenced.errors).toEqual([]);
});

test('a zoom out never uncovers a map without tiles', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  /** @type {(value?: unknown) => void} */
  let release = () => {};
  const held = new Promise(r => { release = r; });
  let holding = false;
  await page.route(/tile\.(openstreetmap|opentopomap)\.org/, async route => {
    if (holding) await held;
    return route.fallback();
  });
  await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    /** @type {any} */ (state.currentMap).setView([46.5, 9.5], 10, { animate: false });
  });
  await page.waitForTimeout(1000);
  await expect(page.locator('#map img.leaflet-tile:not(.leaflet-tile-loaded)')).toHaveCount(0);
  holding = true;
  const least = await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    const box = map.getContainer().getBoundingClientRect();
    map.setZoom(7);
    let least = 1;
    const until = performance.now() + 700;
    while (performance.now() < until) {
      await new Promise(r => requestAnimationFrame(r));
      const tiles = [...map.getPane('tilePane').querySelectorAll('.leaflet-tile-loaded')].map(t => t.getBoundingClientRect());
      let covered = 0;
      for (let i = 0; i < 100; i++) {
        const x = box.left + (i % 10 + 0.5) * box.width / 10, y = box.top + (Math.floor(i / 10) + 0.5) * box.height / 10;
        if (tiles.some(t => x >= t.left && x < t.right && y >= t.top && y < t.bottom)) covered++;
      }
      least = Math.min(least, covered / 100);
    }
    return least;
  });
  release();
  expect(least, 'share of the map under a tile').toBe(1);
  expect(fenced.errors).toEqual([]);
});
