// A place's whole life: add it with typed coordinates, find it in the list
// and on the map, rename it, and delete it.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, signUp, dialog, typePast } = require('./helpers');

/** Open the Places list, on a phone through Lists and its tab. */
async function openPlacesList(/** @type {import('@playwright/test').Page} */ page, /** @type {boolean} */ phone) {
  if (phone) {
    await page.locator('#bar-lists').click();
    await page.locator('.list-tab[href="#/places"]').click();
  } else {
    await page.locator('#tab-places').click();
  }
  await expect(page.locator('#search-input')).toBeVisible();
}

/** From the list, open the place's popup on the map and its Edit dialog. */
async function editFromList(/** @type {import('@playwright/test').Page} */ page, /** @type {boolean} */ phone, /** @type {string} */ name) {
  await openPlacesList(page, phone);
  const card = await placeCard(page, name);
  await card.click();
  const popup = page.locator('.leaflet-popup').filter({ hasText: name });
  await expect(popup).toBeVisible();
  await popup.getByRole('button', { name: 'Edit' }).click();
  const edit = dialog(page);
  await expect(edit.locator('h2')).toHaveText('Edit place');
  await expect(edit.locator('#e-name')).toHaveValue(name);
  return edit;
}

/** The card for one place, found through the list's search box. */
async function placeCard(/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ name) {
  await page.locator('#search-input').fill(name);
  return page.locator('.place-card').filter({ has: page.locator('.name', { hasText: name }) });
}

test('adds a place, shows it, edits it and deletes it', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const name = 'E2E place';
  const renamed = name + ' renamed';
  const phone = isPhone(info);
  await signUp(page, info);

  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await expect(page.locator('#add-tabs')).toBeVisible();
  await page.locator('#p-name').fill(name);
  await page.locator('#p-coords').fill('46.47, 9.82');
  await page.locator('#place-submit').click();
  await expect(page.locator('#add-tabs')).toBeHidden();

  // The list shows it, and a click on its card opens it on the map.
  let edit = await editFromList(page, phone, name);
  await edit.locator('#e-name').fill(renamed);
  await edit.locator('#e-name').press('Enter');
  await expect(edit).toBeHidden();

  edit = await editFromList(page, phone, renamed);
  await edit.locator('#e-delete').click();
  const confirm = dialog(page);
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.ui-dialog[open]')).toHaveCount(0);

  await openPlacesList(page, phone);
  await expect(await placeCard(page, renamed)).toHaveCount(0);
  // The store syncs the delete to the server after the fact.
  await expect.poll(async () => {
    const places = await (await page.request.get('/api/places')).json();
    return places.map((/** @type {{ name: string }} */ p) => p.name);
  }, { timeout: 15_000 }).not.toContain(renamed);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('the place forms stop at the lengths the server takes', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  const stored = async () => (await (await page.request.get('/api/places')).json())
    .map((/** @type {any} */ p) => [p.name.length, (p.category || '').length, (p.note || '').length]);

  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await typePast(page.locator('#p-name'), 200);
  await page.locator('#p-coords').fill('46.47, 9.82');
  await page.locator('#p-category').selectOption('__new__');
  await typePast(page.locator('#p-category-new'), 64);
  await typePast(page.locator('#p-note'), 2000);
  await page.locator('#place-submit').click();
  await expect(page.locator('#add-tabs')).toBeHidden();
  await expect.poll(stored, { timeout: 15_000 }).toEqual([[200, 64, 2000]]);

  const edit = await editFromList(page, isPhone(info), 'x'.repeat(200));
  await typePast(edit.locator('#e-note'), 2000);
  await edit.locator('#e-category').selectOption('__new__');
  await typePast(edit.locator('#e-category-new'), 64);
  await typePast(edit.locator('#e-name'), 200);
  await edit.locator('#e-name').fill('Short');
  await edit.locator('#e-name').press('Enter');
  await expect(edit).toBeHidden();
  await expect.poll(stored, { timeout: 15_000 }).toEqual([[5, 64, 2000]]);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('an empty list offers Add, and a search with no match offers Clear filters', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info, '#/places');
  const action = page.locator('#list-empty-action:visible');
  await expect(action).toHaveText('Add place');
  await action.click();
  await page.locator('#p-name').fill('Only place');
  await page.locator('#p-coords').fill('46.47, 9.82');
  await page.locator('#place-submit').click();
  // The list behind takes no typing until the dialog has closed.
  await expect(page.locator('.ui-dialog[open]')).toHaveCount(0);
  await expect(page.locator('.place-card')).toHaveCount(1);
  await expect(action).toHaveCount(0);

  const search = page.locator('#search-input');
  await search.fill('no such place');
  await expect(action).toHaveText('Clear filters');
  await action.click();
  await expect(search).toHaveValue('');
  await expect(page.locator('.place-card')).toHaveCount(1);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('the stars are buttons, and the chosen one clears on a second press', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('label:has(#p-visited), #p-visited').first().click();
  const rating = page.locator('.star-rating:visible');
  const three = rating.getByRole('button', { name: '3 stars' });
  await expect(three).toBeVisible();
  // The section slides open, and a star that moves between press and release takes no click.
  await page.locator('.ui-collapse', { has: three }).evaluate(el =>
    Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
  await three.click();
  await expect(three).toHaveAttribute('aria-pressed', 'true');
  await expect(rating).toHaveAttribute('data-value', '3');
  await three.press('Enter');
  await expect(three).toHaveAttribute('aria-pressed', 'false');
  await expect(rating).toHaveAttribute('data-value', '');

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a change saved online is not announced, one that had to wait is', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info, '#/places');
  const toast = page.locator('#pwa-sync-toast');
  const pick = async (/** @type {string} */ view) => {
    await page.locator('#view-btn').click();
    await page.locator(`#view-popover [data-view="${view}"]`).click();
  };
  const saved = async (/** @type {string} */ view) => {
    const sent = page.waitForResponse(r => r.url().endsWith('/sync/batch') && r.ok());
    const pulled = page.waitForResponse(r => r.url().includes('/sync/changes') && r.ok());
    await pick(view);
    await sent;
    await pulled;
    await page.waitForTimeout(300);
  };
  // The text stays after the toast hides, so an empty one was never shown.
  await saved('gallery');
  await expect(toast).toHaveText('');
  await saved('compact');
  await expect(toast).toHaveText('');

  // The server out of reach with the network up.
  let refused = 0;
  await page.route('**/api/sync/**', r => { refused++; return r.abort(); });
  await pick('gallery');
  await expect.poll(() => refused).toBeGreaterThan(0);
  await page.unroute('**/api/sync/**');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(toast).toHaveText('Synced 1 change');
  await expect(toast).toBeVisible();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
