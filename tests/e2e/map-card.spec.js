// Leaflet pans the map until a card fits, but at the edge of the world the map
// is held and cannot pan. The card has to give way there.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, signIn } = require('./helpers');

/** @type {[string, number, number][]} */
const EDGES = [
  ['west', 19.42, -155.29], ['east', -16.85, 179.97], ['north', 78.22, 15.65],
  ['south', -77.85, 166.67], ['north-west', 71.29, -156.79],
];
// How far each pin style reaches below its point, in marker sizes.
const HANGS = { ring: 0, dot: 0, pin: 1, tag: 1.1 };

/** Opens a card for each edge at the lowest zoom and measures it. */
function openEach(/** @type {import('@playwright/test').Page} */ page, /** @type {typeof HANGS} */ hangs) {
  return page.evaluate(async ({ edges, hangs }) => {
    const { state } = await import('/app/core.js');
    const { openPlacePopup } = await import('/app/map/map-actions.js');
    const { getMarkerSize } = await import('/app/theme.js');
    const map = /** @type {any} */ (state.currentMap);
    const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));
    const covered = document.getElementById('list-column')?.offsetWidth || 0;
    const seen = [];
    for (const [style, hang] of Object.entries(hangs)) {
      localStorage.setItem('pin-style', style);
      for (const [name, lat, lon] of edges) {
        map.closePopup();
        map.setView([lat, lon], map.getMinZoom(), { animate: false });
        await wait(50);
        const popup = openPlacePopup(map, /** @type {any} */ ({ name, lat, lon, category: 'nature', visited: true, note: 'A note of several lines. '.repeat(8), image: '/icons/icon-512.png', tags: [], sources: [] }));
        const card = /** @type {Element} */ (popup.getElement().querySelector('.leaflet-popup-content-wrapper'));
        // A busy phone browser takes far longer than the pan's own 250 ms.
        do await wait(100); while (map._panAnim?._inProgress);
        const frame = map.getContainer().getBoundingClientRect();
        const box = card.getBoundingClientRect();
        const tip = /** @type {Element} */ (popup.getElement().querySelector('.leaflet-popup-tip-container')).getBoundingClientRect();
        const pin = map.latLngToContainerPoint([lat, lon]);
        const x = frame.left + pin.x, y = frame.top + pin.y;
        const below = box.top > y;
        seen.push({
          card: `${style} ${name}`,
          room: Math.min(box.left - frame.left - covered, box.top - frame.top, frame.right - box.right, frame.bottom - box.bottom),
          aside: Math.abs(tip.left + tip.width / 2 - x),
          clear: below ? box.top - y - hang * getMarkerSize() : y - box.bottom,
          joined: x > box.left && x < box.right,
        });
      }
    }
    return seen;
  }, { edges: EDGES, hangs });
}

/** @param {Awaited<ReturnType<typeof openEach>>} seen */
function expectWhole(seen) {
  for (const { card, room, aside, clear, joined } of seen) {
    expect.soft(room, `${card}: room around the card, px`).toBeGreaterThanOrEqual(0);
    expect.soft(aside, `${card}: tip beside its pin, px`).toBeLessThan(1.5);
    expect.soft(clear, `${card}: gap between pin and card, px`).toBeGreaterThan(0);
    expect.soft(clear, `${card}: gap between pin and card, px`).toBeLessThan(50);
    expect.soft(joined, `${card}: the pin is within the card's width`).toBe(true);
  }
}

test('a card at the edge of the world is whole, with its tip on the pin', async ({ page, baseURL }) => {
  test.slow();
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  await expect(page.locator('canvas.place-canvas-layer')).toBeAttached();
  expectWhole(await openEach(page, HANGS));
  expect(fenced.errors).toEqual([]);
});

test('beside the list column a card at the edge stays out from under it', async ({ page, baseURL }, info) => {
  test.skip(isPhone(info), 'the list column is for wide screens');
  await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  await expect(page.locator('canvas.place-canvas-layer')).toBeAttached();
  await page.evaluate(() => { location.hash = '#/places'; });
  await expect(page.locator('#list-column')).toBeVisible();
  expectWhole(await openEach(page, /** @type {any} */ ({ ring: 0 })));

  // Closing it takes the extra room to the west away again.
  const past = await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    map.closePopup();
    map.setView([19, -170], map.getMinZoom(), { animate: false });
    location.hash = '#/';
    await new Promise(r => setTimeout(r, 900));
    return map.project([0, -200]).x - map.getPixelBounds().min.x;
  });
  expect(past, 'the view past the west limit, px').toBeLessThan(1.6);
});
