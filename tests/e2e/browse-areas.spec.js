// Import an area from the area catalog. The list comes from the real server
// and catalog-areas.json; the Overpass fetch behind the import is answered
// here, so no test reaches OpenStreetMap.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, signUp } = require('./helpers');

const JOTUNHEIMEN = 269939;
const GEOMETRY = {
  type: 'Polygon',
  coordinates: [[[8.0, 61.4], [8.9, 61.4], [8.9, 61.8], [8.0, 61.8], [8.0, 61.4]]],
};

test('imports a catalog area through the server', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  /** @type {any[]} */
  const asked = [];
  await page.route('**/api/catalog/areas/geometry', route => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: {
      geometry: GEOMETRY, points: 5, polygons: 1, tolerance_m: 5,
      source: `https://www.openstreetmap.org/relation/${JOTUNHEIMEN}`, credit: 'Area data (c) OpenStreetMap contributors, ODbL',
      relation: JOTUNHEIMEN,
    } });
  });
  await signUp(page, info);

  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#add-tabs [data-tab="area"]').click();
  await page.locator('[data-view="catalog"]:visible').click();
  const row = page.locator(`#browse-areas-list [data-relation="${JOTUNHEIMEN}"]`);
  await expect(row).toContainText('Jotunheimen National Park');
  await row.getByRole('checkbox').check();
  await page.locator('#browse-area-add').click();
  await expect(page.locator('.ui-dialog[open]')).toHaveCount(0);
  expect(asked).toEqual([{ relation: JOTUNHEIMEN }]);

  // The map fits the new area, and on a phone that move tucks the bar away
  // (bar-motion.js) until the map is tapped.
  if (isPhone(info)) {
    await expect(page.locator('body')).toHaveClass(/\bbar-away\b/);
    const map = page.locator('.leaflet-container').first();
    const box = await map.boundingBox();
    if (!box) throw new Error('the map has no box');
    await map.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page.locator('body')).not.toHaveClass(/\bbar-away\b/);
  }

  // Opened again, the entry says it is already there.
  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#add-tabs [data-tab="area"]').click();
  await page.locator('[data-view="catalog"]:visible').click();
  await expect(row.getByRole('checkbox')).toBeDisabled();
  await expect(row).toContainText('Imported');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ui-dialog[open]')).toHaveCount(0);

  await page.evaluate(() => { location.hash = '#/areas'; });
  await expect(page.locator('.area-card').filter({ hasText: 'Jotunheimen National Park' })).toHaveCount(1);

  expect(fenced.external).toEqual([]);
});

// On the map kept on the phone nothing here can be added, so the footer would
// only hold empty space the list can use.
test('a catalog that cannot import gives the height to its list', async ({ page, baseURL }, info) => {
  await fence(page, /** @type {string} */ (baseURL));
  let first = '';
  await page.route('**/api/catalog/areas', async route => {
    const res = await route.fetch();
    const catalog = await res.json();
    first = catalog.entries[0].name;
    await route.fulfill({ json: { ...catalog, importable: false } });
  });
  await signUp(page, info);

  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#add-tabs [data-tab="area"]').click();
  const name = page.locator('.add-pane:not([hidden]) input[type="text"]').first();
  await name.fill('Typed before looking');
  await page.locator('[data-view="catalog"]:visible').click();

  const list = page.locator('#browse-areas-list');
  await expect(list.locator('.catalog-row').first()).toBeVisible();
  await expect(page.locator('.ui-dialog[open] .ui-dialog-actions:visible')).toHaveCount(0);

  await expect(list.locator('.catalog-row').first()).toContainText(first);
  const hint = list.getByText("This server can't add from this list.");
  await expect(hint).toBeInViewport();
  await list.evaluate(el => { el.scrollTop = 400; });
  await expect(hint).not.toBeInViewport();

  await expect(list.getByRole('link', { name: 'Source: Jotunheimen National Park' })).toHaveCount(1);

  const back = page.getByRole('button', { name: 'Back to the form' });
  await expect(back).toBeFocused();
  await back.click();
  await expect(name).toHaveValue('Typed before looking');
  await expect(page.locator('[data-view="catalog"]:visible')).toBeFocused();
});
