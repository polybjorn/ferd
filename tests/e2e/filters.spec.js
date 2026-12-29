// The map's filter panel (its Places and Routes tabs, a category row and the
// status choice), the phone's Filters sheet in its place, and a list page's
// filter popover with "Clear filters". On a phone, a list's controls come and
// go with the bottom bar.
const { test, expect } = require('@playwright/test');
const { fence, signIn, signUp, isPhone, dialog } = require('./helpers');

test('the map filter panel switches tabs, toggles a category and picks a status', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  test.skip(isPhone(info), 'a phone has the Filters sheet instead, tested below');

  const placesHead = page.locator('.panel-head[aria-controls="places-section"]');
  const routesHead = page.locator('.panel-head[aria-controls="routes-section"]');
  await placesHead.click();
  await expect(placesHead).toHaveAttribute('aria-expanded', 'true');
  const castle = page.locator('#places-body .filter-row[data-cat="castle"]');
  await expect(castle).toBeVisible();

  await routesHead.click();
  await expect(routesHead).toHaveAttribute('aria-expanded', 'true');
  await expect(placesHead).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#routes-body .filter-row[data-region]').first()).toBeVisible();

  await placesHead.click();
  await castle.click();
  await expect(castle).toHaveAttribute('aria-pressed', 'false');
  await castle.click();
  await expect(castle).toHaveAttribute('aria-pressed', 'true');

  const status = page.locator('#panel-status');
  const allShown = /(\d+) of \1 shown/;
  await expect(status).toContainText(allShown);
  await status.getByRole('radio', { name: 'Visited' }).check();
  await expect(status).not.toContainText(allShown);
  await status.getByRole('radio', { name: 'All' }).check();
  await expect(status).toContainText(allShown);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('the phone Filters sheet toggles a category, picks a status and resets', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'the sheet is the phone layout');
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);

  await page.locator('#map-filter-btn').click();
  const sheet = dialog(page);
  await expect(sheet.locator('h2')).toHaveText('Filters');
  const places = sheet.getByRole('region', { name: /^Places/ });
  const allShown = /(\d+) of \1 shown/;
  await expect(places).toContainText(allShown);
  const castles = places.getByRole('button', { name: /^Castles\b/ });
  await expect(castles).toHaveAttribute('aria-pressed', 'true');
  const reset = sheet.getByRole('button', { name: 'Reset' });
  await expect(reset).toBeDisabled();

  await castles.click();
  await expect(castles).toHaveAttribute('aria-pressed', 'false');
  await expect(places).not.toContainText(allShown);
  await expect(reset).toBeEnabled();

  await reset.click();
  await expect(castles).toHaveAttribute('aria-pressed', 'true');
  await expect(places).toContainText(allShown);

  const planned = places.getByRole('radio', { name: 'Planned' });
  await planned.check();
  await expect(places).not.toContainText(allShown);
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(planned).not.toBeChecked();
  await expect(places.getByRole('radio', { name: 'All' })).toBeChecked();

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a list filter narrows the list and "Clear filters" restores it', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  // Straight to the list: getting there is the navigation tests' business.
  await signIn(page, '#/places');

  const cards = page.locator('.place-card');
  await expect(cards.first()).toBeVisible();
  const all = await cards.count();

  await page.locator('#filter-btn').click();
  await expect(page.locator('#filter-popover')).toBeVisible();
  await page.locator('#filter-category').selectOption('castle', { force: true });
  await expect(page.locator('#filter-btn')).toHaveClass(/\bhas-active\b/);
  await expect(cards.first()).toBeVisible();
  const castles = await cards.count();
  expect(castles).toBeLessThan(all);
  await expect(page.locator('#result-count')).toHaveText(String(castles));

  await page.locator('#filter-clear').click();
  await expect(page.locator('#filter-btn')).not.toHaveClass(/\bhas-active\b/);
  await expect(cards).toHaveCount(all);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('an unused list filter opens on All, and All switches it off again', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page, '#/routes');
  const cards = page.locator('.route-card');
  await expect(cards.first()).toBeVisible();
  const all = await cards.count();
  await page.locator('#filter-btn').click();

  const status = page.locator('#filter-status');
  const options = page.locator('.select-popover .select-option');
  await status.click();
  await expect(options).toHaveText(['All', 'Completed', 'Planned']);
  await expect(options.first()).toHaveClass(/\bactive\b/);
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await options.nth(2).click();
  await expect(cards).not.toHaveCount(all);

  await status.click();
  await expect(options.nth(2)).toHaveClass(/\bactive\b/);
  await options.first().click();
  await expect(cards).toHaveCount(all);
  await expect(page.locator('#filter-btn')).not.toHaveClass(/\bhas-active\b/);
  expect(fenced.errors).toEqual([]);
});

test.describe('in Norwegian, with the longer labels', () => {
  test.use({ locale: 'nb-NO' });
  test('the filter menu shows every choice in full and stays on screen', async ({ page, baseURL }, info) => {
    const fenced = await fence(page, /** @type {string} */ (baseURL));
    if (isPhone(info)) await page.setViewportSize({ width: 320, height: 700 });
    await signIn(page, '#/places');
    await expect(page.locator('.place-card').first()).toBeVisible();
    await page.locator('#filter-btn').click();
    const menu = page.locator('#filter-popover');
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Grupper etter forbokstav');
    await expect(menu).toBeInViewport({ ratio: 1 });

    const cut = await menu.locator('select').evaluateAll(selects => selects.flatMap(el => {
      const select = /** @type {HTMLSelectElement} */ (el);
      const style = getComputedStyle(select);
      const pen = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
      // Firefox leaves the font shorthand empty.
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return [...select.options].filter(o => pen.measureText(o.text).width > room).map(o => o.text);
    }));
    expect(cut).toEqual([]);

    expect(fenced.external).toEqual([]);
    expect(fenced.errors).toEqual([]);
  });
});

test('the list popovers close on Escape and the View menu checks the chosen view', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  // The view syncs to the account, so not the demo one the other tests read.
  await signUp(page, info, '#/places');
  const res = await page.request.post('/api/sync/batch', {
    data: { changes: [{ kind: 'place', id: 'a0000001', op: 'put', data: { name: 'Fort', lat: 59.4, lon: 5.3, category: 'castle' } }] },
  });
  expect(res.ok(), `sync batch answered ${res.status()}`).toBe(true);
  await page.reload();
  await expect(page.locator('.place-card').first()).toBeVisible();

  await page.locator('#filter-btn').click();
  await expect(page.locator('#filter-popover')).toBeVisible();
  await expect(page.locator('#filter-btn')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#filter-popover')).toBeHidden();
  await expect(page.locator('#filter-btn')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#filter-btn')).toBeFocused();

  const menu = page.locator('#view-popover');
  await page.locator('#view-btn').click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.locator('#view-btn')).toBeFocused();

  await page.locator('#view-btn').click();
  await expect(menu.locator('[aria-checked="true"]')).toHaveCount(1);
  const other = menu.locator('[role="menuitemradio"][aria-checked="false"]').first();
  const view = await other.getAttribute('data-view');
  await other.click();
  await expect(menu).toBeHidden();
  await page.locator('#view-btn').click();
  await expect(menu.locator(`[data-view="${view}"]`)).toHaveAttribute('aria-checked', 'true');

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

// Typing right after the list mounts re-renders its sections while their fade-in
// runs, the case that left a section's cards hidden in WebKit (see
// .category-group in lists.css), so this takes no wait for the fade.
test('searching while the list is still fading in keeps the match visible', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page, '#/places');

  await expect(page.locator('.place-card').first()).toBeVisible();
  await page.locator('#search-input').fill('castle');
  await expect(page.locator('#result-count')).toHaveText('1');
  await expect(page.locator('.place-card').first()).toBeVisible();

  expect(fenced.errors).toEqual([]);
});

test("a phone list's tabs and controls leave and return with the bottom bar", async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a wide screen keeps the controls in the column');
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  // Short enough for the seeded lists to scroll.
  await page.setViewportSize({ width: 390, height: 420 });
  await signIn(page, '#/places');

  const top = page.locator('#app .list-top');
  const bar = page.locator('#bar-lists');
  const search = top.locator('#search-input');
  const scrollTo = (/** @type {number} */ y) => page.locator('#app').evaluate((el, to) => { el.scrollTop = to; }, y);
  const scrolled = () => page.locator('#app').evaluate(el => el.scrollTop);
  await expect(top.locator('.list-tabs')).toBeInViewport();

  // Still over its own place in the list, where leaving would show a gap.
  await scrollTo(30);
  await expect(bar).not.toBeInViewport();
  await expect(search).toBeInViewport({ ratio: 1 });

  await scrollTo(260);
  await expect(top).not.toBeInViewport();
  await scrollTo(240);
  await expect(bar).toBeInViewport();
  await expect(top.locator('.list-tabs')).toBeInViewport({ ratio: 1 });
  await expect(search).toBeInViewport({ ratio: 1 });
  expect(await scrolled(), 'the list stays where it was').toBe(240);

  // An open menu hangs from the controls, so they stay for it.
  await top.locator('#filter-btn').click();
  await scrollTo(270);
  await expect(bar).not.toBeInViewport();
  await expect(top.locator('#filter-popover')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(top).not.toBeInViewport();

  await scrollTo(250);
  await expect(search).toBeInViewport({ ratio: 1 });
  await search.fill('a');
  await expect.poll(scrolled, 'matches show from the first').toBe(0);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('History is a tab under Lists, and Settings the last item in the bar', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a computer has both in the bar at the top');
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page, '#/history');

  const title = page.locator('#app h1');
  await expect(title).toHaveText('History');
  await expect(page.locator('#bar-lists')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#app .list-top #search-input')).toBeVisible();
  await page.locator('#bar-map').click();
  await page.locator('#bar-lists').click();
  await expect(title, 'Lists opens on the tab last used').toHaveText('History');

  // Without History its tab goes, and Lists falls back to one that is on.
  await page.evaluate(async () => {
    const { setFeatureHidden } = await import('/app/prefs.js');
    setFeatureHidden('history', true);
    location.hash = '#/places';
  });
  await expect(page.locator('.list-tab[href="#/places"]')).toBeVisible();
  await expect(page.locator('.list-tab[href="#/history"]')).toHaveCount(0);
  await page.locator('#bar-map').click();
  await page.locator('#bar-lists').click();
  await expect(title).not.toHaveText('History');

  // The address from before Settings had its own page.
  await page.evaluate(() => { location.hash = '#/you'; });
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(title).toHaveText('Settings');
  await expect(page.locator('.settings-account')).toHaveText('demo');
  await expect(page.locator('#bar-settings')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#bar-signin')).toBeHidden();

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
