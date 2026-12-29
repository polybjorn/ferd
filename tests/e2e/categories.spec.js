// Manage categories: adding one, renaming, recolouring and reordering, hiding
// one by default, and removing one that places and areas still use. A save
// replaces the account's whole label map, so each test reads that map back
// from the server as well as reopening the dialog after a reload.
const { test, expect } = require('@playwright/test');
const { fence, openSettings, signUp, dialog, isPhone } = require('./helpers');

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {Record<string, { label: string, color?: number, order?: number }>} Labels */

const SPOT = { lat: 59.43, lon: 5.11 };
const RING = [[5.11, 59.43], [5.12, 59.43], [5.12, 59.44], [5.11, 59.43]];
/** @type {Labels} */
const THREE = {
  huts: { label: 'Huts', color: 3, order: 0 },
  lakes: { label: 'Lakes', color: 5, order: 1 },
  peaks: { label: 'Peaks', color: 7, order: 2 },
};

/**
 * Write labels, places and areas straight to the account, then reload so the
 * app pulls them.
 * @param {Page} page
 * @param {{ labels?: Labels, places?: Record<string, string>, areas?: Record<string, string> }} data places and areas are id -> category
 */
async function seed(page, { labels = {}, places = {}, areas = {} }) {
  const changes = [
    ...Object.entries(labels).map(([id, data]) => ({ kind: 'label', id, op: 'put', data })),
    ...Object.entries(places).map(([id, category]) => ({ kind: 'place', id, op: 'put', data: { ...SPOT, name: `Place ${id}`, category } })),
    ...Object.entries(areas).map(([id, category]) => ({
      kind: 'area', id, op: 'put', data: { name: `Area ${id}`, category, geometry: { type: 'Polygon', coordinates: [RING] } },
    })),
  ];
  const res = await page.request.post('/api/sync/batch', { data: { changes } });
  expect(res.ok(), `sync batch answered ${res.status()}: ${await res.text()}`).toBe(true);
  await reload(page);
}

async function reload(/** @type {Page} */ page) {
  await page.reload();
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible();
}

async function openCategories(/** @type {Page} */ page) {
  await openSettings(page, 'lists');
  await page.locator('#s-manage-cats').click();
  await expect(dialog(page).locator('h2')).toHaveText('Manage categories');
}

/** Save, and wait for the dialog to close over Settings. */
async function save(/** @type {Page} */ page) {
  await page.locator('#cat-save').click();
  await expect(page.locator('#cat-rows')).toHaveCount(0);
}

/** The account's label map on the server. */
async function serverLabels(/** @type {Page} */ page) {
  return (await (await page.request.get('/api/me/category-labels')).json()).category_labels;
}

/** Slug by slug, the category of every place or area on the server. */
async function serverCategories(/** @type {Page} */ page, /** @type {'places' | 'areas'} */ kind) {
  const rows = await (await page.request.get(`/api/${kind}`)).json();
  return Object.fromEntries(rows.map((/** @type {{ id: string, category?: string }} */ r) => [r.id, r.category || '']));
}

const row = (/** @type {Page} */ page, /** @type {string} */ slug) =>
  page.locator(`.cat-row[data-id="${slug}"]`);

/** Open a row's fields. */
async function open(/** @type {Page} */ page, /** @type {string} */ slug) {
  await row(page, slug).locator('.edit-row-open').click();
  await expect(page.locator('.edit-row-body'), 'one row is open at a time').toHaveCount(1);
  return row(page, slug);
}

const remove = async (/** @type {Page} */ page, /** @type {string} */ slug) =>
  (await open(page, slug)).getByRole('button', { name: 'Remove category' }).click();

/** The labels in the order the dialog shows them. */
const shown = (/** @type {Page} */ page) => page.locator('.cat-row .edit-row-name').allTextContents();

test('a new category is named, checked and saved', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await openCategories(page);
  await expect(page.locator('#cat-rows')).toHaveText('No categories yet.');
  await expect(page.locator('#cat-save'), 'nothing to save yet').toBeDisabled();

  const name = page.locator('#cat-new-display'), add = page.locator('#cat-add'), error = page.locator('#cat-error');
  await add.click();
  await expect(error).toContainText('Display label required');
  await name.fill('!!!');
  await add.click();
  await expect(error).toContainText('no usable letters or digits');
  await expect(page.locator('.cat-row')).toHaveCount(0);

  await name.fill('Sea Caves');
  await expect(page.locator('#cat-new-slug-preview code')).toHaveText('sea-caves');
  await add.click();
  await expect(name).toHaveValue('');
  await expect(page.locator('.cat-row')).toHaveCount(1);

  await name.fill('sea caves');
  await add.click();
  await expect(error).toContainText('A category with slug "sea-caves" already exists');
  await expect(page.locator('.cat-row')).toHaveCount(1);

  await save(page);
  await expect.poll(() => serverLabels(page)).toEqual({ 'sea-caves': { label: 'Sea Caves', color: 0, order: 0 } });

  await reload(page);
  await openCategories(page);
  expect(await shown(page)).toEqual(['Sea Caves']);
  await expect(row(page, 'sea-caves').locator('.edit-row-count')).toHaveText('Unused');

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a new name, colour and order survive a reload', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await seed(page, { labels: THREE, places: { a0000001: 'huts' } });
  await openCategories(page);
  expect(await shown(page)).toEqual(['Huts', 'Lakes', 'Peaks']);

  await (await open(page, 'huts')).locator('.cat-display').fill('Cabins');
  await expect(row(page, 'huts').locator('.edit-row-count')).toHaveText('Edited');
  const lakes = await open(page, 'lakes'), color = lakes.locator('.cat-color-btn'), nine = lakes.locator('.cat-swatch[data-ci="9"]');
  const below = await lakes.locator('.edit-row-remove').boundingBox();
  await color.click();
  await expect(nine).toBeInViewport({ ratio: 1 });
  expect(await lakes.locator('.edit-row-remove').boundingBox(), 'the choices open over the page').toEqual(below);
  await page.keyboard.press('Escape');
  await expect(nine, 'Escape closes the choices and not the dialog').toBeHidden();
  await color.click();
  await nine.click();
  await expect(nine).toBeHidden();
  await expect(color).toBeFocused();
  await expect(color).toHaveAccessibleName('Color 10');

  // Drag the last row above the first by its handle.
  const handle = row(page, 'peaks').locator('.cat-drag');
  await handle.scrollIntoViewIfNeeded();
  const from = await handle.boundingBox(), to = await row(page, 'huts').boundingBox();
  if (!from || !to) throw new Error('the rows have no box to drag between');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => shown(page)).toEqual(['Peaks', 'Cabins', 'Lakes']);

  await save(page);
  await expect.poll(() => serverLabels(page)).toEqual({
    peaks: { label: 'Peaks', color: 7, order: 0 },
    huts: { label: 'Cabins', color: 3, order: 1 },
    lakes: { label: 'Lakes', color: 9, order: 2 },
  });
  expect(await serverCategories(page, 'places'), 'a rename leaves the places alone').toEqual({ a0000001: 'huts' });

  await reload(page);
  await openCategories(page);
  expect(await shown(page)).toEqual(['Peaks', 'Cabins', 'Lakes']);
  await expect((await open(page, 'lakes')).locator('.cat-swatch.active')).toHaveAttribute('data-ci', '9');
  await expect(page.locator('#cat-save')).toBeDisabled();

  // Colours follow the order shown.
  await page.locator('#cat-reset-colors').click();
  await save(page);
  await expect.poll(async () => Object.entries(await serverLabels(page)).map(([slug, l]) => [slug, l.color]).sort())
    .toEqual([['huts', 1], ['lakes', 2], ['peaks', 0]]);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('closing the dialog drops the edits', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await seed(page, { labels: THREE, places: { a0000001: 'huts' } });
  await openCategories(page);
  await remove(page, 'huts');
  await (await open(page, 'lakes')).locator('.cat-display').fill('Tarns');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#cat-rows')).toHaveCount(0);

  await page.locator('#s-manage-cats').click();
  await expect.poll(() => shown(page)).toEqual(['Huts', 'Lakes', 'Peaks']);
  expect(await serverLabels(page)).toEqual(THREE);
  expect(await serverCategories(page, 'places')).toEqual({ a0000001: 'huts' });

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('removing a category in use asks first, then clears it from places and areas', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await seed(page, {
    labels: THREE,
    places: { a0000001: 'huts', a0000002: 'huts', a0000003: 'lakes' },
    areas: { b0000001: 'huts', b0000002: 'lakes' },
  });
  await openCategories(page);

  await remove(page, 'huts');
  await expect(row(page, 'huts')).toHaveCount(0);
  await page.locator('#cat-save').click();
  const confirm = dialog(page);
  await expect(confirm.locator('h2')).toHaveText('Remove category in use?');
  await expect(confirm).toContainText('3 items will lose their category ("huts")');

  // Backing out writes nothing and keeps the dialog as it was.
  await confirm.getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page).locator('h2')).toHaveText('Manage categories');
  await expect(page.locator('.cat-row')).toHaveCount(2);
  expect(await serverLabels(page)).toEqual(THREE);
  expect(await serverCategories(page, 'places')).toEqual({ a0000001: 'huts', a0000002: 'huts', a0000003: 'lakes' });

  await page.locator('#cat-save').click();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#cat-rows')).toHaveCount(0);
  await expect.poll(async () => Object.keys(await serverLabels(page)).sort()).toEqual(['lakes', 'peaks']);
  await expect.poll(() => serverCategories(page, 'places')).toEqual({ a0000001: '', a0000002: '', a0000003: 'lakes' });
  await expect.poll(() => serverCategories(page, 'areas')).toEqual({ b0000001: '', b0000002: 'lakes' });

  // The category stays gone: nothing left on the map brings it back.
  await reload(page);
  await openCategories(page);
  expect(await shown(page)).toEqual(['Lakes', 'Peaks']);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a category hidden by default stays hidden after a reload', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await seed(page, { labels: THREE, places: { a0000001: 'huts', a0000002: 'lakes' } });
  await openCategories(page);
  // The tick box applies at once, with no Save.
  const hidden = (/** @type {string} */ slug) => row(page, slug).getByRole('img', { name: 'Hidden by default on the map' });
  const box = (await open(page, 'huts')).getByRole('checkbox', { name: 'Show on the map by default' });
  await expect(box).toBeChecked();
  await expect(hidden('huts')).toHaveCount(0);
  await box.click();
  await expect(box).not.toBeChecked();
  await expect(hidden('huts')).toBeVisible();
  await expect(page.locator('#cat-save')).toBeDisabled();

  await reload(page);
  // Pins are drawn on a canvas, so the filter's count stands in for them: it
  // asks the same function the map does.
  if (isPhone(info)) {
    await page.locator('#bar-map').click();
    await page.locator('#map-filter-btn').click();
    await expect(dialog(page).getByRole('region', { name: /^Places/ })).toContainText('1 of 2 shown');
    await page.keyboard.press('Escape');
  } else {
    await page.locator('.panel-head[aria-controls="places-section"]').click();
    await expect(page.locator('#panel-status')).toContainText('1 of 2 shown');
  }
  await openCategories(page);
  await expect(hidden('huts')).toBeVisible();
  await expect(hidden('lakes')).toHaveCount(0);
  await expect((await open(page, 'huts')).getByRole('checkbox')).not.toBeChecked();

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('an emptied name falls back to the slug and keeps the colour and order', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  // Lakes is used by nothing, so its label is all that keeps it in the list.
  await seed(page, { labels: { ...THREE, lakes: { label: 'Tarns', color: 5, order: 1 } }, places: { a0000001: 'huts' } });
  await openCategories(page);
  await (await open(page, 'huts')).locator('.cat-display').fill('');
  await (await open(page, 'lakes')).locator('.cat-display').fill('  ');
  await save(page);
  // Peaks stays as it was, so wait for a value only this save gives.
  await expect.poll(async () => (await serverLabels(page)).lakes?.label).toBe('Lakes');
  expect(await serverLabels(page)).toEqual(THREE);

  await reload(page);
  await openCategories(page);
  expect(await shown(page)).toEqual(['Huts', 'Lakes', 'Peaks']);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a category only areas use counts as in use', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await seed(page, { labels: THREE, places: { a0000001: 'lakes' }, areas: { b0000001: 'huts', b0000002: 'lakes' } });
  await openCategories(page);
  await expect(row(page, 'peaks').locator('.edit-row-count')).toHaveText('Unused');
  await expect(row(page, 'huts').locator('.edit-row-count')).toHaveText('1');
  await expect(row(page, 'lakes').locator('.edit-row-count')).toHaveText('2');

  const warning = page.locator('#cat-clear-warning');
  await expect(warning).toBeHidden();
  await remove(page, 'huts');
  await expect(warning).toHaveText('1 item will lose its category');
  await remove(page, 'lakes');
  await expect(warning).toHaveText('3 items will lose their category');

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('accented names make readable slugs, and a name stops at the length the server takes', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  // Saved by an older version, which dropped the letter.
  await seed(page, { labels: { 'b-t': { label: 'Båt', color: 4, order: 0 } } });
  await openCategories(page);
  const name = page.locator('#cat-new-display');
  for (const [label, slug] of [['Fjøs', 'fjos'], ['Å', 'a'], ['Bær', 'baer'], ['Bål', 'bal'], ['Bøl', 'bol'], ['Café_två', 'cafe_tva']]) {
    await name.fill(label);
    await expect(page.locator('#cat-new-slug-preview code')).toHaveText(slug);
    await page.locator('#cat-add').click();
    await expect(row(page, slug)).toHaveCount(1);
  }

  // Typed rather than filled: fill() ignores maxlength.
  const long = 'x'.repeat(85);
  await name.pressSequentially(long);
  await expect(name).toHaveValue(long.slice(0, 80));
  await name.fill('');
  const fjos = (await open(page, 'fjos')).locator('.cat-display');
  await fjos.fill('');
  await fjos.pressSequentially(long);
  await expect(fjos).toHaveValue(long.slice(0, 80));

  await save(page);
  await expect.poll(async () => Object.fromEntries(Object.entries(await serverLabels(page)).map(([slug, l]) => [slug, l.label]))).toEqual({
    'b-t': 'Båt', fjos: long.slice(0, 80), a: 'Å', baer: 'Bær', bal: 'Bål', bol: 'Bøl', cafe_tva: 'Café_två',
  });

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
