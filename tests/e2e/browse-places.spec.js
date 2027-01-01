// A long place catalog is drawn a page at a time. The list is answered here,
// so the server's own catalog stays as it is.
const { test, expect } = require('@playwright/test');
const { fence, signUp } = require('./helpers');

const ENTRIES = Array.from({ length: 3000 }, (_, i) => ({
  name: `Entry ${String(i + 1).padStart(4, '0')}`, lat: 61, lng: 8, category: i % 2 ? 'peak' : 'lake',
}));

test('draws a long catalog 200 rows at a time', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await page.route('**/api/catalog', route => route.fulfill({ json: ENTRIES }));
  await signUp(page, info);

  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#add-tabs [data-tab="place"]').click();
  await page.locator('[data-view="catalog"]:visible').click();
  const rows = page.locator('#browse-places-list .catalog-row');
  const list = page.locator('#browse-places-list');
  const scrollTop = () => list.evaluate(el => el.scrollTop);
  await expect(rows).toHaveCount(200);

  // Scrolling near the end draws the next page, once each time.
  for (const count of [400, 600]) {
    await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(rows).toHaveCount(count);
  }
  await expect(rows.last()).toContainText('Entry 0600');

  // A search reaches an entry that was not drawn, and starts over at the top.
  const search = page.locator('#browse-place-filter');
  await search.fill('Entry 2999');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Entry 2999');
  await search.fill('');
  await expect(rows).toHaveCount(200);
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(rows).toHaveCount(400);
  await search.fill('Entry');
  await expect(rows).toHaveCount(200);
  expect(await scrollTop()).toBe(0);

  // So does a filter picked after the list has grown.
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(rows).toHaveCount(400);
  await page.locator('#browse-place-filter-btn').click();
  await page.locator('#browse-place-category').selectOption('peak', { force: true });
  await expect(rows).toHaveCount(200);
  expect(await scrollTop()).toBe(0);
  await page.locator('#browse-place-clear').click();
  await page.locator('#browse-place-filter-btn').click();
  await expect(rows).toHaveCount(200);

  // Select all covers the whole catalog, not only the rows on screen.
  await page.getByRole('button', { name: 'Select all' }).click();
  await expect(page.locator('#browse-place-add')).toHaveText('Add 3000 selected');

  expect(fenced.external).toEqual([]);
});

test.describe('with the app in Norwegian', () => {
  test.use({ locale: 'nb-NO' });

  test('country names arriving late keep the filter, page and scroll', async ({ page, baseURL }, info) => {
    const fenced = await fence(page, /** @type {string} */ (baseURL));
    // Austria sorts first in English and last in Norwegian, so the option
    // picked is the one the re-sort moves.
    const entries = ENTRIES.map((e, i) => ({ ...e, country: ['Austria', 'Denmark', 'Germany'][i % 3] }));
    await page.route('**/api/catalog', route => route.fulfill({ json: entries }));
    /** @type {() => void} */
    let release = () => {};
    const held = new Promise(resolve => { release = () => resolve(undefined); });
    await page.route('**/country-names.json', async route => { await held; await route.continue(); });
    await signUp(page, info);

    await page.locator('#map-add-btn:visible, #bar-add:visible').click();
    await page.locator('#add-tabs [data-tab="place"]').click();
    await page.locator('[data-view="catalog"]:visible').click();
    const rows = page.locator('#browse-places-list .catalog-row');
    const list = page.locator('#browse-places-list');
    const select = page.locator('#browse-place-country');
    const options = select.locator('option:not([value="all"])');
    await expect(rows).toHaveCount(200);
    await expect(options).toHaveText(['Austria', 'Denmark', 'Germany']);
    await page.locator('#browse-place-filter-btn').click();
    await select.selectOption('Austria', { force: true });
    await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(rows).toHaveCount(400);
    const scroll = await list.evaluate(el => el.scrollTop);

    release();
    await expect(options).toHaveText(['Danmark', 'Tyskland', 'Østerrike']);
    await expect(select).toHaveValue('Austria');
    await expect(rows).toHaveCount(400);
    await expect(rows.first()).toContainText('Østerrike');
    expect(await list.evaluate(el => el.scrollTop)).toBe(scroll);

    expect(fenced.external).toEqual([]);
    expect(fenced.errors).toEqual([]);
  });
});
