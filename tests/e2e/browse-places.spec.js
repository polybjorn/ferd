// A long place catalog is drawn a page at a time. The list is answered here,
// so the server's own catalog stays as it is.
const { test, expect } = require('@playwright/test');
const { fence, signUp } = require('./helpers');

const ENTRIES = Array.from({ length: 3000 }, (_, i) => ({
  name: `Entry ${String(i + 1).padStart(4, '0')}`, lat: 61, lng: 8,
}));

test('draws a long catalog 200 rows at a time', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await page.route('**/api/catalog', route => route.fulfill({ json: ENTRIES }));
  await signUp(page, info);

  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#add-tabs [data-tab="place"]').click();
  await page.locator('[data-view="catalog"]:visible').click();
  const rows = page.locator('#browse-places-list .catalog-row');
  const more = page.locator('#browse-place-more');
  await expect(rows).toHaveCount(200);

  await more.click();
  await expect(rows).toHaveCount(400);

  // A search reaches an entry that was not drawn, and starts from one page.
  const search = page.locator('#browse-place-filter');
  await search.fill('Entry 2999');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Entry 2999');
  await expect(more).toHaveCount(0);
  await search.fill('');
  await expect(rows).toHaveCount(200);

  // Select all covers the whole catalog, not only the rows on screen.
  await page.getByRole('button', { name: 'Select all' }).click();
  await expect(page.locator('#browse-place-add')).toHaveText('Add 3000 selected');

  expect(fenced.external).toEqual([]);
});
