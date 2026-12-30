// Leaflet pans the map until a card fits, but at the edge of the world the map
// is held and cannot pan. The card has to give way there.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, openSettings, signIn, signUp } = require('./helpers');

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
  await page.addInitScript(() => localStorage.setItem('place-cards', 'pin'));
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

const LONG = 'Walked here from the ferry and stayed until closing time. '.repeat(12);
const TAGS = ['Byzantine', 'Ottoman', 'Architecture', 'Museum', 'Mosque', 'World heritage', 'Istanbul', 'Mosaics'];
const FULL = {
  name: 'The great church of the holy wisdom, later a mosque, a museum and a mosque again', local_name: 'Ayasofya-i Kebir Cami-i Şerifi '.repeat(4),
  lat: 41.0086, lon: 28.98, category: 'culture', visited: true, date_visited: '2024-09-28', rating: 4, note: LONG, tags: TAGS,
  image: '/icons/icon-512.png', image_credit: 'A photographer, CC BY-SA 4.0',
  sources: ['https://en.wikipedia.org/wiki/Hagia_Sophia', 'https://example.org/a/long/path', 'https://example.com/other'],
};
const PLAIN = { name: 'Quiet beach', lat: 41.0086, lon: 28.98, category: 'nature', visited: false, note: '', tags: [], sources: [] };

/** Opens a card and waits for the map to rest. @param {import('@playwright/test').Page} page @param {any} place */
async function openCard(page, place) {
  await page.evaluate(async place => {
    const { state } = await import('/app/core.js');
    const { openPlacePopup } = await import('/app/map/map-actions.js');
    const map = /** @type {any} */ (state.currentMap);
    map.closePopup();
    map.setView([place.lat, place.lon], 9, { animate: false });
    openPlacePopup(map, place);
  }, place);
  await atRest(page);
}

/** @param {import('@playwright/test').Page} page */
async function atRest(page) {
  // The card before it fades out first.
  await expect(page.locator('.leaflet-popup')).toHaveCount(1);
  await page.waitForTimeout(100);
  await expect.poll(() => page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    return !!(/** @type {any} */ (state.currentMap))._panAnim?._inProgress;
  })).toBe(false);
}

/** Where the card, the pin and what it must stay clear of are. @param {import('@playwright/test').Page} page @param {any} place */
function measure(page, place) {
  return page.evaluate(async place => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    const card = /** @type {Element} */ (document.querySelector('.leaflet-popup')).getBoundingClientRect();
    const frame = map.getContainer().getBoundingClientRect();
    const pin = map.latLngToContainerPoint([place.lat, place.lon]);
    const shown = [...document.querySelectorAll('.app-nav, .leaflet-top .leaflet-control')].map(e => e.getBoundingClientRect())
      .filter(r => r.height && r.left < card.right && r.right > card.left).map(r => r.bottom);
    return {
      top: card.top, bottom: card.bottom, left: card.left, right: card.right,
      over: Math.max(0, ...shown), width: innerWidth, height: innerHeight,
      pinX: frame.left + pin.x, pinY: frame.top + pin.y,
    };
  }, place);
}

/** @param {import('@playwright/test').Page} page @param {any} place */
async function expectInside(page, place) {
  const at = await measure(page, place);
  expect(at.left, 'left edge').toBeGreaterThanOrEqual(0);
  expect(at.right, 'right edge').toBeLessThanOrEqual(at.width);
  expect(at.bottom, 'foot').toBeLessThanOrEqual(at.height);
  expect(at.top, 'top, under the controls').toBeGreaterThanOrEqual(at.over);
  return at;
}

/** @param {import('@playwright/test').Page} page @param {string | undefined} baseURL */
async function onMap(page, baseURL) {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  await expect(page.locator('canvas.place-canvas-layer')).toBeAttached();
  return fenced;
}

test('a full card stays small, and More opens all of it', async ({ page, baseURL }) => {
  const fenced = await onMap(page, baseURL);
  await openCard(page, FULL);
  const card = page.locator('.leaflet-popup');
  await expectInside(page, FULL);

  // Whole tags, and a count of the rest.
  const tags = await card.locator('.popup-tag').allTextContents();
  expect(tags.length).toBeGreaterThan(0);
  expect(tags.length).toBeLessThan(TAGS.length);
  await expect(card.locator('.popup-tag-count')).toHaveText(`+${TAGS.length - tags.length}`);
  await expect(card.locator('.popup-links')).toHaveCount(0);

  const picture = card.locator('.popup-picture');
  const before = await picture.boundingBox();
  await card.locator('.popup-more').click();
  await atRest(page);
  await expect(card.locator('.popup-more')).toHaveAttribute('aria-expanded', 'true');
  await expect(card.locator('.popup-tag')).toHaveCount(TAGS.length);
  await expect(card.locator('.popup-links a')).toHaveCount(3);
  await expect(card.locator('.popup-credit')).toContainText(FULL.image_credit);
  await expect(card.locator('.popup-credit.shown')).toBeAttached();
  const after = await picture.boundingBox();
  expect(Math.abs((after?.width || 0) - (before?.width || 0)), 'picture width on opening').toBeLessThan(1.5);
  expect(Math.abs((after?.height || 0) - (before?.height || 0)), 'picture height on opening').toBeLessThan(1.5);
  await expectInside(page, FULL);

  await card.locator('.popup-more').click();
  await expect(card.locator('.popup-links')).toHaveCount(0);
  expect(fenced.errors).toEqual([]);
});

test('text that is cut off opens the card, and text that is whole does not', async ({ page, baseURL }) => {
  await onMap(page, baseURL);
  const card = page.locator('.leaflet-popup');
  for (const part of ['.popup-note', '.popup-tags', '.popup-name']) {
    await openCard(page, FULL);
    await card.locator(part).click({ position: { x: 10, y: 8 } });
    await expect(card.locator('.popup-more'), part).toHaveAttribute('aria-expanded', 'true');
  }
  await openCard(page, { ...FULL, name: 'Short', note: LONG });
  await card.locator('.popup-name').click();
  await expect(card.locator('.popup-more')).toHaveAttribute('aria-expanded', 'false');
});

test('a card with little in it has no More and no empty rows', async ({ page, baseURL }) => {
  await onMap(page, baseURL);
  const card = page.locator('.leaflet-popup');
  await openCard(page, PLAIN);
  await expect(card.locator('.popup-name')).toHaveText('Quiet beach');
  await expect(card.locator('.popup-more, .popup-picture, .popup-tags, .popup-note, .popup-low')).toHaveCount(0);
  expect((await card.boundingBox())?.height).toBeLessThan(130);

  await openCard(page, { ...PLAIN, image: '/icons/not-there.png' });
  await expect(card.locator('.popup-picture'), 'a picture that fails gives its room back').toHaveCount(0);
});

test('Edit, the link and the credit each have a full-size target of their own', async ({ page, baseURL }) => {
  await onMap(page, baseURL);
  await openCard(page, { ...PLAIN, image: FULL.image, image_credit: FULL.image_credit, note: 'Go early.', sources: FULL.sources.slice(0, 1) });
  const card = page.locator('.leaflet-popup');
  const boxes = [];
  for (const sel of ['.popup-edit', '.popup-source-link', '.popup-credit-button']) {
    const box = await card.locator(sel).boundingBox();
    if (!box) throw new Error(`${sel} is not shown`);
    expect.soft(Math.min(box.width, box.height), sel).toBeGreaterThanOrEqual(43.5);
    boxes.push(box);
  }
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
    const apart = a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;
    expect(apart, 'the targets do not overlap').toBe(true);
  }));
  const picture = await card.locator('.popup-picture').boundingBox();
  const mark = await card.locator('.popup-credit-button svg').boundingBox();
  if (!picture || !mark) throw new Error('the picture is not shown');
  expect(mark.width * mark.height / (picture.width * picture.height), 'the mark leaves the picture clear').toBeLessThan(0.03);
  await expect(card.locator('.popup-credit')).toBeHidden();
  // Anywhere on the picture opens it, not just the mark.
  await card.locator('.popup-picture').click({ position: { x: picture.width - 10, y: 10 } });
  await expect(card.locator('.popup-credit')).toBeVisible();
  await expect(card.locator('.popup-credit')).toContainText(FULL.image_credit);
});

test('a long credit opens whole on rows of its own, between the picture and the note', async ({ page, baseURL }) => {
  await onMap(page, baseURL);
  const image_credit = 'A photographer with a long name, assent by email 9+10 June 2014, for the license by-sa attribution, CC BY-SA 4.0';
  await openCard(page, { ...PLAIN, image: FULL.image, image_credit, note: 'Go early.' });
  const card = page.locator('.leaflet-popup'), credit = card.locator('.popup-credit');
  const picture = card.locator('.popup-picture'), button = card.locator('.popup-credit-button');
  const size = await picture.boundingBox(), closed = await card.boundingBox();
  const settled = () => expect.poll(() => credit.evaluate(e => e.getAnimations().length)).toBe(0);
  await button.click();
  await expect(credit).toBeVisible();
  await settled();
  await expect(button.locator('svg'), 'no mark while the credit shows').toHaveCSS('opacity', '0');
  const [pic, row, note, box] = await Promise.all([picture, credit, card.locator('.popup-note'), card].map(x => x.boundingBox()));
  if (!size || !closed || !pic || !row || !note || !box) throw new Error('the card is not shown');
  expect(Math.abs(pic.height - size.height), 'the picture keeps its size').toBeLessThan(1);
  expect(row.y, 'below the picture').toBeGreaterThanOrEqual(pic.y + pic.height - 1);
  expect(row.y + row.height, 'above the note').toBeLessThanOrEqual(note.y + 1);
  expect(await credit.locator('.popup-credit-fold').evaluate(e => e.scrollHeight - e.clientHeight), 'nothing cut').toBeLessThanOrEqual(1);
  await button.click();
  await expect(credit).toBeHidden();
  await settled();
  await expect(button.locator('svg')).toHaveCSS('opacity', '1');
  expect(Math.abs((await card.boundingBox())?.height - closed.height), 'closed as it was').toBeLessThan(1);
});

test('on a phone the card sits at the bottom with the place in view above it', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a computer keeps the card at the pin');
  await onMap(page, baseURL);
  const card = page.locator('.leaflet-popup');
  for (const size of [page.viewportSize() || { width: 390, height: 664 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    await openCard(page, FULL);
    await expect(card).toHaveClass(/popup-docked/);
    const at = await expectInside(page, FULL);
    expect(at.pinY, 'the pin, over the card').toBeLessThan(at.top);
    expect(at.pinY, 'the pin, on the screen').toBeGreaterThan(0);
    await expect(page.locator('.place-selected')).toHaveCount(1);
  }
  // The map moves under a docked card.
  const rest = await card.boundingBox();
  await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    /** @type {any} */ (state.currentMap).panBy([0, 60], { animate: false });
  });
  expect((await card.boundingBox())?.x).toBe(rest?.x);
  await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    /** @type {any} */ (state.currentMap).closePopup();
  });
  await expect(page.locator('.place-selected')).toHaveCount(0);
});

test('the bottom bar coming back does not push the card over its place', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a computer has no bottom bar');
  await onMap(page, baseURL);
  await openCard(page, PLAIN);
  const top = (await measure(page, PLAIN)).top;
  // The place just above where the card stands without the bar.
  await page.evaluate(async ({ place, top }) => {
    const { state } = await import('/app/core.js');
    const { openPlacePopup } = await import('/app/map/map-actions.js');
    const map = /** @type {any} */ (state.currentMap);
    map.closePopup();
    map.setView([place.lat, place.lon], 9, { animate: false });
    map.panBy([0, map.getSize().y / 2 - top - 10], { animate: false });
    document.body.classList.add('bar-away');
    openPlacePopup(map, place);
  }, { place: PLAIN, top });
  await atRest(page);
  await page.evaluate(() => document.body.classList.remove('bar-away'));
  await page.waitForTimeout(400);
  const at = await measure(page, PLAIN);
  expect(at.pinY, 'the pin, over the card').toBeLessThan(at.top);
});

test('a second tap on a pin keeps its card, and cards leave the bottom bar as it is', async ({ page, baseURL }, info) => {
  const fenced = await onMap(page, baseURL);
  const body = page.locator('body');
  const tapPin = async () => {
    const at = await page.evaluate(async () => {
      const { state } = await import('/app/core.js');
      const map = /** @type {any} */ (state.currentMap);
      const place = /** @type {any} */ (state.places)[0];
      const frame = map.getContainer().getBoundingClientRect();
      const pin = map.latLngToContainerPoint([place.lat, place.lon]);
      return { x: frame.left + pin.x, y: frame.top + pin.y };
    });
    await (isPhone(info) ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  };
  // Above the middle, so no card has to move the map.
  await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const map = /** @type {any} */ (state.currentMap);
    const place = /** @type {any} */ (state.places)[0];
    map.setView([place.lat, place.lon], 15, { animate: false });
    map.panBy([0, innerWidth < 700 ? 100 : -150], { animate: false });
  });
  // The wait outlasts the one that tells a tap from a double tap.
  const settled = () => page.waitForTimeout(500);
  await settled();
  await expect(body).toHaveClass(/\bbar-away\b/);

  const card = page.locator('.leaflet-popup');
  await tapPin();
  await expect(card).toHaveCount(1);
  await settled();
  await expect(body, 'a card opened').toHaveClass(/\bbar-away\b/);

  await card.evaluate(el => { el.dataset.first = 'yes'; });
  await tapPin();
  await settled();
  await expect(card).toHaveCount(1);
  await expect(card, 'the same card').toHaveAttribute('data-first', 'yes');
  await expect(body, 'the pin tapped again').toHaveClass(/\bbar-away\b/);

  const frame = await page.locator('#map').boundingBox();
  if (!frame) throw new Error('the map has no box');
  const bare = { x: frame.x + frame.width * 0.2, y: frame.y + frame.height * 0.4 };
  const tapBare = () => (isPhone(info) ? page.touchscreen.tap(bare.x, bare.y) : page.mouse.click(bare.x, bare.y));
  await tapBare();
  await expect(card).toHaveCount(0);
  await settled();
  await expect(body, 'a card closed').toHaveClass(/\bbar-away\b/);
  await tapBare();
  await expect(body, 'a tap on the bare map').not.toHaveClass(/\bbar-away\b/);
  expect(fenced.errors).toEqual([]);
});

test('on a phone on its side the card leaves the place in view beside it', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'for phones');
  await page.setViewportSize({ width: 740, height: 360 });
  await onMap(page, baseURL);
  await openCard(page, FULL);
  await expect(page.locator('.leaflet-popup')).toHaveClass(/popup-docked/);
  const at = await expectInside(page, FULL);
  expect(at.pinX, 'the pin, beside the card').toBeGreaterThan(at.right);
  expect(at.pinX).toBeLessThan(at.width);
});

test('the card setting puts it back at the pin', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'the setting is for phones');
  await fence(page, /** @type {string} */ (baseURL));
  // The setting syncs to the account, so not the demo one the other tests read.
  await signUp(page, info);
  await openSettings(page, 'appearance');
  await page.locator('[name="place-cards"][value="pin"]').check({ force: true });
  await page.goto('/#/');
  await expect(page.locator('canvas.place-canvas-layer')).toBeAttached();
  await openCard(page, FULL);
  await expect(page.locator('.leaflet-popup')).not.toHaveClass(/popup-docked/);
  await expect(page.locator('.leaflet-popup-tip')).toBeVisible();
  await expectInside(page, FULL);
});

test('route and area cards hold extremes too', async ({ page, baseURL }) => {
  const fenced = await onMap(page, baseURL);
  const card = page.locator('.leaflet-popup');
  for (const kind of ['route', 'area']) {
    await page.evaluate(async ({ kind, long, tags }) => {
      const { state } = await import('/app/core.js');
      const views = await import('/app/map/popups.js');
      const map = /** @type {any} */ (state.currentMap);
      const list = (/** @type {boolean} */ route) => Array.from({ length: 30 }, (_, i) => ({ label: `Entry ${i} ` + 'long '.repeat(12), done: i % 2 === 0, route, go() {} }));
      const name = 'A very long name for one thing on the map '.repeat(4);
      const el = kind === 'route'
        ? views.cardElement(views.RoutePopup, { route: { key: 'k', name, region: 'Rogaland', completed: true, date_completed: '2024-06-01', rating: 4, difficulty: 'expert', tags, notes: long, source: 'https://example.org/a/b' }, region: { name: 'Rogaland' } })
        : views.cardElement(views.AreaPopup, { area: { name, category: 'nature', note: long }, visited: true, places: list(false), routes: Promise.resolve(list(true)), onEdit() {}, close() {} });
      map.closePopup();
      map.setView([41, 29], 9, { animate: false });
      new (/** @type {any} */ (window)).L.Popup({ closeButton: false, card: true }).setLatLng([41, 29]).setContent(el).openOn(map);
    }, { kind, long: LONG, tags: TAGS });
    await atRest(page);
    await expectInside(page, { lat: 41, lon: 29 });
    await card.locator('.popup-more').click();
    await atRest(page);
    await expectInside(page, { lat: 41, lon: 29 });
    const wide = await card.locator('.popup-body').evaluate(e => e.scrollWidth - e.clientWidth);
    expect(wide, `${kind}: text past the side, px`).toBeLessThanOrEqual(0);
  }
  expect(fenced.errors).toEqual([]);
});

test('the map credit button is out of sight behind a docked card', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'the button is on a phone');
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  const button = page.locator('.map-credit-toggle');
  // The full credit gives way to its button after five seconds.
  await expect(button).toBeVisible({ timeout: 10_000 });
  await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const { openPlacePopup } = await import('/app/map/map-actions.js');
    openPlacePopup(/** @type {any} */ (state.currentMap), /** @type {any} */ ({ name: 'Here', lat: 60, lon: 7, category: 'nature', tags: [], sources: [] }));
  });
  await expect(page.locator('.popup-docked')).toBeVisible();
  await expect(button).toBeHidden();
  await page.evaluate(() => import('/app/core.js').then(({ state }) => /** @type {any} */ (state.currentMap).closePopup()));
  await expect(button).toBeVisible();
  expect(fenced.errors).toEqual([]);
});
