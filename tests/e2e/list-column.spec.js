// The lists beside the map on a wide window, and as pages on a narrower one.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, signIn } = require('./helpers');

test.beforeEach(async ({ page, baseURL }) => { await fence(page, /** @type {string} */ (baseURL)); });

test('a list opens over the same map, and closing it gives the map back', async ({ page }, info) => {
  test.skip(isPhone(info), 'a phone shows lists as pages');
  await signIn(page);
  await expect(page.locator('#map')).toBeVisible();
  await page.locator('#map').evaluate(el => { el.dataset.same = 'yes'; });

  await page.locator('#tab-places').click();
  const column = page.locator('#list-column');
  await expect(column.getByRole('heading', { name: 'Places', level: 2 })).toBeVisible();
  await expect(column.locator('.place-card').first()).toBeVisible();
  await expect(page.locator('#map[data-same]')).toBeVisible();
  await expect(page.locator('.map-panel')).toBeHidden();

  await page.locator('#tab-routes').click();
  await expect(column.getByRole('heading', { name: 'Routes', level: 2 })).toBeVisible();
  await expect(column.locator('.route-card').first()).toBeVisible();
  await expect(column.locator('.place-card')).toHaveCount(0);

  await page.locator('#list-column-close').click();
  await expect(column).toHaveCount(0);
  await expect(page.locator('#map[data-same]')).toBeVisible();
  await expect(page.locator('.map-panel')).toBeVisible();
  await expect(page.locator('#map-add-btn')).toBeVisible();
});

test('a list closed and opened again is where it was scrolled', async ({ page }, info) => {
  test.skip(isPhone(info), 'a phone shows lists as pages');
  await page.setViewportSize({ width: 1280, height: 400 });
  await signIn(page, '#/places');
  const body = page.locator('#list-column-body');
  await expect(body.locator('.place-card').first()).toBeVisible();
  const y = await body.evaluate(el => { el.scrollTop = 120; return el.scrollTop; });
  expect(y, 'the list is long enough to scroll').toBe(120);

  await page.locator('#list-column-close').click();
  await expect(body).toHaveCount(0);
  await page.locator('#tab-places').click();
  await expect(body.locator('.place-card').first()).toBeAttached();
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBe(120);
});

test('clicking a place opens it clear of the column and keeps the list', async ({ page }, info) => {
  test.skip(isPhone(info), 'a phone shows lists as pages');
  await signIn(page, '#/places');
  const column = page.locator('#list-column');
  for (const name of ['Roman Bridge', 'Summit Cross']) {
    await column.getByText(name, { exact: true }).click();
    const popup = page.locator('.leaflet-popup', { hasText: name });
    await expect(popup).toBeVisible();
    await expect.poll(async () => {
      const box = await popup.boundingBox();
      const edge = await column.boundingBox();
      return !!box && !!edge && box.x >= edge.x + edge.width;
    }).toBe(true);
  }
  await expect(page).toHaveURL(/#\/places$/);
  await expect(column).toBeVisible();
});

test('the list and the map share what is filtered out', async ({ page }, info) => {
  test.skip(isPhone(info), 'a phone shows lists as pages');
  await signIn(page, '#/places');
  const column = page.locator('#list-column');
  const shown = () => page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    const cg = /** @type {any} */ (state)._placeClusterGroup;
    return cg._supercluster.getClusters([-180, -85, 180, 85], 18).map((/** @type {any} */ f) => f.properties.place.name).sort();
  });
  await expect(column.locator('.place-card')).toHaveCount(8);
  await column.locator('#search-input').fill('bridge');
  await expect(column.locator('.place-card')).toHaveCount(1);
  await expect.poll(shown).toEqual(['Roman Bridge']);

  await page.locator('#list-column-close').click();
  await expect.poll(async () => (await shown()).length).toBe(8);

  await page.evaluate(async () => {
    const { state } = await import('/app/core.js');
    state.hiddenCategories.add(state.places.find(p => p.name === 'Roman Bridge').category);
  });
  await page.locator('#tab-places').click();
  await column.locator('#search-input').fill('');
  await expect(column.locator('.place-card')).toHaveCount(7);
  await expect(column.locator('.list-hidden')).toContainText('1 hidden on the map');
  await column.locator('#list-show-all').click();
  await expect(column.locator('.place-card')).toHaveCount(8);
});

test('a list follows the window between column and page', async ({ page }, info) => {
  test.skip(isPhone(info), 'a phone never gets the column');
  await signIn(page, '#/places');
  await expect(page.locator('#list-column .place-card').first()).toBeVisible();
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(page.locator('#list-column')).toHaveCount(0);
  await expect(page.locator('.place-card').first()).toBeVisible();
  await expect(page.locator('#map')).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#list-column .place-card').first()).toBeVisible();
});
