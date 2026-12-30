// Import a GPX route through the Add dialog, open its detail page from the
// Routes list, and check the elevation graph draws.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, signUp, dialog, openSettings } = require('./helpers');

/**
 * A short climb, as one track per entry in `tracks` (each a track name), and
 * with an elevation on every point unless `ele` is false.
 */
function gpx(/** @type {string[]} */ tracks, ele = true) {
  const trk = (/** @type {string} */ name, /** @type {number} */ t) => {
    const points = Array.from({ length: 20 }, (_, i) => {
      const lat = (46.46 + (t * 20 + i) * 0.002).toFixed(4);
      const lon = (9.80 + (t * 20 + i) * 0.001).toFixed(4);
      return `<trkpt lat="${lat}" lon="${lon}">${ele ? `<ele>${400 + (t * 20 + i) * 15}</ele>` : ''}</trkpt>`;
    });
    const xmlName = name.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<trk><name>${xmlName}</name><trkseg>${points.join('')}</trkseg></trk>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ferd-e2e" xmlns="http://www.topografix.com/GPX/1/1">
  ${tracks.map(trk).join('\n  ')}
</gpx>
`;
}

/**
 * Import a route through the Add dialog and open its detail page from the
 * Routes list.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').TestInfo} info
 * @param {string} name
 * @param {string} text the GPX
 */
async function importAndOpen(page, info, name, text) {
  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#add-tabs [data-tab="route"]').click();
  await expect(page.locator('#add-tabs [data-tab="route"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#g-name').fill(name);
  await page.locator('#gpx-form input[type=file]').setInputFiles({
    name: 'e2e-route.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(text),
  });
  await page.locator('#gpx-submit').click();
  await expect(page.locator('#add-tabs')).toBeHidden();

  if (isPhone(info)) {
    await page.locator('#bar-lists').click();
    await page.locator('.list-tab[href="#/routes"]').click();
  } else {
    await page.locator('#tab-routes').click();
  }
  await page.locator('#search-input').fill(name);
  const card = page.locator('.route-card').filter({ hasText: name });
  await expect(card).toHaveCount(1);
  await card.click();
}

/** Delete the open route through the edit dialog, so the list stays the size it was. */
async function deleteOpenRoute(/** @type {import('@playwright/test').Page} */ page) {
  await page.locator('#route-edit-btn').click();
  const edit = dialog(page);
  await expect(edit.locator('h2')).toHaveText('Edit route');
  await edit.getByRole('button', { name: 'Delete' }).click();
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.ui-dialog[open]')).toHaveCount(0);
}

test('imports a GPX route and draws its elevation graph', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E route';
  await signUp(page, info);
  await importAndOpen(page, info, name, gpx([name]));

  // The detail page: the elevation graph draws a filled area from the track.
  const graph = page.locator('#elevation-container');
  await expect(graph).toBeVisible();
  await expect(graph.locator('svg path.area')).toHaveAttribute('d', /\d/);
  const figures = page.locator('.elev-figure');
  await expect(figures).toHaveText([/\d kmDistance$/, /\d mClimb$/, /\d mDescent$/, /\d mHighest$/]);
  // Each axis carries its unit on the last number only.
  await expect(graph.locator('.x.axis .tick text').last()).toHaveText(/\d km$/);
  await expect(graph.locator('.x.axis .tick text').first()).toHaveText(/\d$/);
  await expect(graph.locator('.y.axis .tick text').last()).toHaveText(/\d m$/);
  await expect(graph.locator('.elev-top')).toHaveCount(1);

  // The title collapses the graph, and the expand control hides it all.
  const title = page.locator('#single-elev-title');
  await expect(title).toHaveAttribute('title', 'Show or hide the graph');
  await title.click();
  await expect(graph).toHaveClass(/collapsed/);
  await expect(title).toHaveAttribute('aria-expanded', 'false');
  await expect(figures).toHaveCount(4);
  await title.click();
  await expect(graph).not.toHaveClass(/collapsed/);
  const expand = page.locator('.map-expand-btn');
  await expect(expand).toHaveAttribute('aria-label', 'Expand map');
  await expect(expand.locator('svg')).toHaveCount(2);
  await expand.click();
  await expect(page.locator('.detail-layout')).toHaveClass(/map-expanded/);
  await expect(expand).toHaveAttribute('aria-label', 'Collapse map');
  await expand.click();
  await expect(expand).toHaveAttribute('aria-label', 'Expand map');

  await deleteOpenRoute(page);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

// The picture used to be a bitmap, stretched to the new size, line and all,
// until the file had been read again.
test('a route picture keeps its line width when the view changes', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E line width';
  await signUp(page, info);
  await importAndOpen(page, info, name, gpx([name]));
  await page.goBack();
  const thumb = page.locator('.route-card').filter({ hasText: name }).locator('.route-thumb');
  const pick = async (/** @type {string} */ view) => {
    await page.locator('#view-btn').click();
    await page.locator(`#view-popover [data-view="${view}"]`).click();
  };
  const line = thumb.locator('.route-line');
  await pick('compact');
  await expect(line).toHaveAttribute('d', /^M[\d.]+ [\d.]+L/);
  await expect(line).toHaveCSS('stroke-width', '2px');
  const small = await thumb.boundingBox();

  // With the file out of reach, nothing can be redrawn after the switch.
  await page.route('**/gpx/**', r => r.abort());
  await pick('gallery');
  await expect.poll(async () => (await thumb.boundingBox())?.width).toBeGreaterThan((small?.width || 0) * 2);
  await expect(line).toHaveAttribute('d', /^M[\d.]+ [\d.]+L/);
  await expect(line).toHaveCSS('vector-effect', 'non-scaling-stroke');
  await expect(line).toHaveCSS('stroke-width', '3px');

  expect(fenced.external).toEqual([]);
  expect(fenced.errors.filter(e => !/gpx|Failed to load|ERR_FAILED/i.test(e))).toEqual([]);
});

test('route pictures show a map, and Line only asks for no tiles', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E picture';
  await signUp(page, info);
  await importAndOpen(page, info, name, gpx([name]));
  await page.goBack();
  const thumb = page.locator('.route-card').filter({ hasText: name }).locator('.route-thumb');
  const pick = async (/** @type {string} */ style) => {
    await openSettings(page, 'appearance');
    // The app draws its own list over the select where there is a mouse.
    await page.locator('#s-route-pictures').selectOption(style, { force: true });
    // On a phone Settings opens over its own page, not over the list.
    if (!isPhone(info)) await expect(thumb).toHaveAttribute('data-pictures', style);
    await page.keyboard.press('Escape');
    await expect(page.locator('.ui-dialog[open]')).toHaveCount(0);
    if (isPhone(info)) await page.evaluate(() => { location.hash = '#/routes'; });
    await expect(thumb).toHaveAttribute('data-pictures', style);
  };
  await page.locator('#view-btn').click();
  await page.locator('#view-popover [data-view="gallery"]').click();

  await expect(thumb).toHaveAttribute('data-pictures', 'muted');
  const tiles = thumb.locator('.route-tiles img');
  await expect(tiles.first()).toHaveAttribute('src', /^https:\/\/[abc]\.tile\.opentopomap\.org\//);
  expect(await tiles.count()).toBeLessThanOrEqual(16);
  await expect(page.locator('.route-credit')).toContainText('OpenTopoMap');

  await pick('color');
  await expect(tiles.first()).toBeVisible();
  await pick('line');
  await expect(tiles).toHaveCount(0);
  await expect(page.locator('.route-credit')).toHaveCount(0);

  // A fresh start on the list, with no map open behind it, as on a phone.
  await page.reload();
  await expect(thumb.locator('.route-line')).toHaveAttribute('d', /^M/);
  await expect(thumb.locator('path')).toHaveCount(1);
  await expect(tiles).toHaveCount(0);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

// The chart's modules arrive after the page is left, and must find nothing to do.
test('leaving a route before its elevation chart has loaded raises no error', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E left early';
  await signUp(page, info);
  /** @type {() => void} */
  let release = () => {};
  const held = new Promise(resolve => { release = () => resolve(undefined); });
  let asked = 0;
  await page.route('**/vendor/src/**', async r => { asked++; await held; await r.continue(); });
  await importAndOpen(page, info, name, gpx([name]));
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.goBack();
  await expect(page.locator('.route-card').filter({ hasText: name })).toBeVisible();
  release();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  expect(fenced.errors).toEqual([]);
});

test('on a phone, the name of an open route goes back like the arrow beside it', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a computer keeps the tabs over an open route');
  await fence(page, baseURL);
  await signUp(page, info);
  await importAndOpen(page, info, 'Back by name', gpx(['Climb']));
  const name = page.locator('.nav-brand');
  await expect(name).toContainText('Back by name');
  // Near its top edge: the whole height of the name answers, not its letters alone.
  await name.click({ position: { x: 20, y: 3 } });
  await expect(page).toHaveURL(/#\/routes$/);
});

test('on a phone, a long route name and the map credit stay clear of the map buttons', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a computer has the name in its menu and room for the credit');
  await fence(page, baseURL);
  await signUp(page, info);
  await importAndOpen(page, info, 'The very long ridge walk from the harbor to the far lighthouse', gpx(['Ridge']));
  await expect(page.locator('#route-edit-btn')).toBeVisible();
  const box = async (/** @type {string} */ q) => /** @type {NonNullable<Awaited<ReturnType<import('@playwright/test').Locator['boundingBox']>>>} */ (await page.locator(q).boundingBox());
  const name = await box('.nav-start');
  const layers = await box('.leaflet-control-layers');
  expect(layers.y).toBeCloseTo(name.y, 0);
  expect(name.x + name.width).toBeLessThan(layers.x);
  // The longest credit a map style has, whichever style the test opened with.
  await page.locator('.leaflet-control-attribution').evaluate(el => { el.textContent = '\u00a9 OpenStreetMap, NASA SRTM | \u00a9 OpenTopoMap (CC-BY-SA)'; });
  const edit = await box('#route-edit-btn');
  const credit = await box('.leaflet-control-attribution');
  expect(edit.x + edit.width).toBeLessThanOrEqual(credit.x);
  await page.locator('.leaflet-control-layers-toggle').click();
  await expect(page.locator('.leaflet-control-layers-expanded')).toBeVisible();
  expect((await box('.leaflet-control-layers')).y).toBeGreaterThanOrEqual(name.y + name.height);
});

test('on a phone, the list of map styles opens beside a short route name', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a computer has the name in its menu');
  await fence(page, baseURL);
  await signUp(page, info);
  await importAndOpen(page, info, 'Ridge', gpx(['Ridge']));
  const layers = page.locator('.leaflet-control-layers');
  const top = (await layers.boundingBox())?.y;
  await page.locator('.leaflet-control-layers-toggle').click();
  await expect(layers).toHaveClass(/leaflet-control-layers-expanded/);
  // Polled past the opening animation, which scales the list.
  await expect.poll(async () => (await layers.boundingBox())?.y).toBeCloseTo(top ?? -1, 0);
  const name = await page.locator('.nav-start').boundingBox();
  const list = await layers.boundingBox();
  expect((name?.x ?? 0) + (name?.width ?? 999)).toBeLessThanOrEqual(list?.x ?? 0);
});

test('a route without elevation data shows its length and no graph', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E flat route';
  await signUp(page, info);
  await importAndOpen(page, info, name, gpx([name], false));

  await expect(page.locator('.no-elevation-notice')).toHaveText('No elevation data available for this route');
  await expect(page.locator('#elevation-container')).toHaveCount(0);
  await expect(page.locator('.elev-figure')).toHaveText([/\d kmDistance$/]);
  await expect(page.locator('.route-status')).toHaveText('Planned');

  await deleteOpenRoute(page);
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a route of several tracks graphs each segment on request', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E segmented route';
  await signUp(page, info);
  await importAndOpen(page, info, name, gpx(['01: First leg', 'Second leg <b>']));

  const toggle = page.locator('#elev-seg-toggle');
  await expect(toggle.locator('.elev-toggle-label')).toHaveText('Whole route');
  await expect(toggle.locator('.elev-toggle-count')).toHaveText('2 segments');
  const title = toggle.locator('.elev-toggle-label');
  await expect(title).toHaveText('Whole route');
  await expect(page.locator('#detail-elev-graph svg path.area')).toHaveAttribute('d', /\d/);
  const distance = page.locator('.elev-figure b').first();
  await expect(distance).toHaveText(/\d/);
  const whole = await distance.textContent();

  const list = page.locator('#elev-seg-list');
  await expect(list).toHaveClass(/collapsed/);
  const mapBox = () => page.locator('#map').boundingBox();
  const closed = await mapBox();
  await toggle.locator('.elev-toggle-label').click();
  await expect(list).not.toHaveClass(/collapsed/);
  // The open list pushes the details down, and the map stays as it was.
  await expect.poll(() => page.evaluate(() => {
    const box = (/** @type {string} */ q) => /** @type {Element} */ (document.querySelector(q)).getBoundingClientRect();
    return box('#elev-seg-list').height > 0 && box('#route-meta-mount > *').top >= box('#elev-seg-list').bottom - 1;
  })).toBe(true);
  expect(await mapBox()).toEqual(closed);
  await expect(list.locator('.seg-row')).toHaveCount(3);
  const totals = list.locator('.seg-row').first();
  await expect(totals).toHaveText(/^Whole route/);
  await expect(totals).toHaveClass(/active/);
  const rows = list.locator('.seg-row[data-seg]:not([data-seg=""])');
  await expect(rows).toHaveCount(2);
  // A leading number moves to the # column; a name without one is numbered.
  await expect(rows.nth(0).locator('.seg-num')).toHaveText('01');
  await expect(rows.nth(0).locator('.seg-name')).toHaveText('First leg');
  await expect(rows.nth(1).locator('.seg-num')).toHaveText('2');
  await expect(rows.nth(1).locator('.seg-name')).toHaveText('Second leg <b>');

  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveClass(/active/);
  await expect(totals).not.toHaveClass(/active/);
  await expect(title).toHaveText('Second leg <b>');
  await expect(distance).not.toHaveText(whole || '');
  await rows.nth(1).click();
  await expect(rows.nth(1)).not.toHaveClass(/active/);
  await expect(title).toHaveText('Whole route');
  await rows.nth(0).click();
  await expect(title).toHaveText('First leg');
  await totals.click();
  await expect(title).toHaveText('Whole route');
  await expect(totals).toHaveClass(/active/);

  await deleteOpenRoute(page);
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

// The route page and the elevation plugin load on first use, so this proves
// the worker's precache covers them: a deep link opened cold and offline
// still draws the graph.
test.describe('with the service worker', () => {
  test.use({ serviceWorkers: 'allow' });

  test('a route page reloads on its link, also offline, and draws its elevation graph', async ({ page, context }, info) => {
    const name = 'E2E offline route';
    await signUp(page, info);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await importAndOpen(page, info, name, gpx([name]));
    const graph = page.locator('#elevation-container');
    await expect(graph.locator('svg path.area')).toHaveAttribute('d', /\d/);
    const link = new URL(page.url()).hash;
    expect(link).toMatch(/^#\/routes\/route\//);

    await page.reload();
    await expect(graph.locator('svg path.area')).toHaveAttribute('d', /\d/);

    await context.setOffline(true);
    await page.reload();
    expect(new URL(page.url()).hash).toBe(link);
    await expect(graph.locator('svg path.area')).toHaveAttribute('d', /\d/);
    await context.setOffline(false);

    await deleteOpenRoute(page);
  });
});

test('a waypoint name from a GPX file shows as text, not as markup', async ({ page, baseURL }, info) => {
  await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  const name = 'E2E waypoint route';
  const wpt = '<wpt lat="46.4800" lon="9.8100"><name>Hut &lt;img src="x"&gt;</name><desc>&lt;i&gt;warm&lt;/i&gt;</desc><sym>Lodge</sym></wpt>';
  await importAndOpen(page, info, name, gpx([name]).replace('<trk>', `${wpt}<trk>`));

  await page.locator('.gpx-waypoint-icon').first().dispatchEvent('click');
  const popup = page.locator('.leaflet-popup-content');
  await expect(popup).toContainText('Hut <img src="x">');
  await expect(popup).toContainText('<i>warm</i>');
  await expect(popup.locator('img, i')).toHaveCount(0);
});

test('a route with one broken point still draws', async ({ page, baseURL }, info) => {
  await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  const name = 'E2E broken point route';
  await importAndOpen(page, info, name, gpx([name]).replace('</trkseg>', '<trkpt lat="46.48"></trkpt></trkseg>'));
  await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(1);
});

test('long details are cut short and open one at a time, and the map stays put', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E long route';
  await signUp(page, info);
  await importAndOpen(page, info, name, gpx([name]));
  await expect(page.locator('.elev-figure b').first()).toHaveText(/\d/);
  const more = page.locator('.route-more');
  await expect(more).toHaveCount(0);

  await page.evaluate(async () => {
    const { routes } = await import(/** @type {any} */ ('/app/store.js'));
    const next = structuredClone(routes.value);
    Object.assign(next.regions[0].routes[0], {
      notes: 'Take the first boat and walk back over the ridge. '.repeat(40) + 'x'.repeat(300),
      tags: Array.from({ length: 40 }, (_, i) => 'tag number ' + i),
      source: 'https://' + 'very-long-name.'.repeat(8) + 'example/route', difficulty: 'moderate',
      completed: true, date_completed: '2024-07-28', rating: 5,
    });
    next.regions[0].name = 'Region' + 'withoutanyspace'.repeat(12);
    routes.value = next;
  });
  await expect(more).toHaveCount(3);
  const button = (/** @type {string} */ kind) => page.locator('.route-' + kind + ' .route-more');
  await expect(button('tags')).toHaveText(/^\+\d+$/);
  const map = page.locator('#map');
  const layout = page.locator('.detail-layout');
  const wide = () => layout.evaluate(el => el.scrollWidth - el.clientWidth);
  const folded = await page.locator('.route-meta-panel').evaluate(el => el.clientHeight);
  expect(folded).toBeLessThan(200);
  expect(await wide()).toBe(0);
  const before = await map.boundingBox();

  for (const kind of ['region', 'tags', 'notes']) {
    // A short screen has to scroll to the button first; pressing it may not.
    await button(kind).evaluate(el => el.scrollIntoView({ block: 'center' }));
    const scrolled = await map.boundingBox();
    await button(kind).click();
    await expect(button(kind)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.route-fold.open')).toHaveCount(1);
    expect(await map.boundingBox()).toEqual(scrolled);
    expect(await wide()).toBe(0);
    const cut = await page.locator(`.route-${kind} .route-cut`).evaluate(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    expect(cut).toBe(false);

    await button(kind).click();
    await expect(page.locator('.route-fold.open')).toHaveCount(0);
    await layout.evaluate(el => { el.scrollTop = 0; });
    expect(await map.boundingBox()).toEqual(before);
    expect(await page.locator('.route-meta-panel').evaluate(el => el.clientHeight)).toBe(folded);
  }

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
