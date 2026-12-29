// Settings: a radio preference is still set after a reload, and a theme
// picked in Appearance applies to the page at once and after a reload.
// Both preferences sync to the account, so each test signs up its own.
const { test, expect } = require('@playwright/test');
const { dialog, fence, isPhone, openSettings, signIn, signUp } = require('./helpers');

/** The sync state the store keeps on the device, after writing `next` over it when given. */
function savedSync(/** @type {import('@playwright/test').Page} */ page, /** @type {any} */ next = null) {
  return page.evaluate(value => new Promise((resolve, reject) => {
    const open = indexedDB.open('ferd');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('meta', 'readwrite'), meta = tx.objectStore('meta');
      /** @type {any} */
      let found = null;
      meta.openCursor().onsuccess = e => {
        const cur = /** @type {IDBRequest<IDBCursorWithValue | null>} */ (e.target).result;
        if (!cur) return;
        if (String(cur.key).startsWith('sync::')) { found = cur.value; if (value) cur.update(value); }
        cur.continue();
      };
      tx.oncomplete = () => { db.close(); resolve(found); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }), next);
}

test('a radio preference survives a reload', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);

  await openSettings(page);
  const imperial = page.getByRole('radio', { name: 'Imperial' });
  await expect(imperial).not.toBeChecked();
  await imperial.check();
  await expect(imperial).toBeChecked();

  await page.reload();
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible();
  await openSettings(page);
  await expect(page.getByRole('radio', { name: 'Imperial' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Metric' })).not.toBeChecked();

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a tick box hides its feature or field at once and after a reload', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);

  await openSettings(page);
  const shown = page.getByRole('group', { name: 'Show in Ferd' });
  const fields = page.getByRole('group', { name: 'Optional fields' });
  await shown.getByText('Routes', { exact: true }).click();
  await fields.getByText('Rating', { exact: true }).click();
  await expect(shown.getByRole('checkbox', { name: 'Routes' })).not.toBeChecked();
  if (!isPhone(info)) await expect(page.locator('#tab-routes')).toBeHidden();

  await page.reload();
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible();
  await openSettings(page);
  await expect(shown.getByRole('checkbox', { name: 'Routes' })).not.toBeChecked();
  await expect(shown.getByRole('checkbox', { name: 'Places' })).toBeChecked();
  await expect(fields.getByRole('checkbox', { name: 'Rating' })).not.toBeChecked();
  await expect(fields.getByRole('checkbox', { name: 'Tags' })).toBeChecked();

  if (isPhone(info)) await page.locator('.settings-back').click();
  await page.locator('.settings-nav:visible [data-page="map"]').click();
  const zoom = page.getByRole('group', { name: 'Buttons on the map' }).getByRole('checkbox', { name: 'Zoom' });
  const before = await zoom.isChecked();
  await zoom.click();
  await expect(zoom).toBeChecked({ checked: !before });

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a theme switch applies at once and after a reload', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  const root = page.locator('html');
  const theme = 'dracula';

  await openSettings(page, 'appearance');
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const before = await background();
  await expect(root).not.toHaveAttribute('data-theme', theme);
  await page.locator('#s-theme').selectOption(theme, { force: true });
  await expect(root).toHaveAttribute('data-theme', theme);
  await expect.poll(background).not.toBe(before);

  await page.reload();
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible();
  await expect(root).toHaveAttribute('data-theme', theme);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a language switch redraws open views at once and survives a reload', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  const root = page.locator('html');
  await expect(root).toHaveAttribute('lang', 'en');

  await openSettings(page);
  await page.locator('#s-language').selectOption('nb', { force: true });
  await expect(root).toHaveAttribute('lang', 'nb');
  await expect(page.locator('.settings-nav [data-page="general"]')).toHaveText(/^\s*Generelt/);
  await expect(page.getByRole('heading', { name: 'Språk og enheter' })).toBeVisible();
  // The English heading is gone, and no key shows in place of its text.
  await expect(page.getByRole('heading', { name: 'Language and units' })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('settings.general.');

  await page.reload();
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible();
  await expect(root).toHaveAttribute('lang', 'nb');

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a hand-marked country is added, listed and removed in Settings', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);

  await openSettings(page, 'lists');
  await page.locator('#s-manage-countries').click();
  await expect(page.locator('#s-country-off')).toBeVisible();
  const add = page.locator('#s-country-add-btn');
  await expect(add).toBeDisabled();
  await page.locator('#s-country-add').fill('Italy');
  await expect(add).toBeEnabled();
  // The row shows before the write lands, and a reload then would drop it.
  const saved = page.waitForResponse(r => r.url().includes('/api/sync/batch') && r.ok());
  await add.click();
  await saved;
  const row = page.locator('#s-country-list .ui-list-item', { hasText: 'Italy' });
  await expect(row).toBeVisible();
  await expect(page.locator('#s-country-add')).toHaveValue('');

  await page.reload();
  await openSettings(page, 'lists');
  await page.locator('#s-manage-countries').click();
  await expect(row).toBeVisible();
  await row.locator('.country-remove').click();
  await expect(row).toHaveCount(0);

  // A reload closes the open dialog.
  await page.reload();
  await openSettings(page, 'general');
  await page.locator('#s-feat-countries').check();
  await page.reload();
  await openSettings(page, 'lists');
  await page.locator('#s-manage-countries').click();
  await expect(page.locator('#s-country-list')).toBeAttached();
  await expect(page.locator('#s-country-off')).toHaveCount(0);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a country marked elsewhere while this device ran 2.0 arrives after the update', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await expect.poll(() => savedSync(page)).toBeTruthy();

  // Off the app, so nothing syncs while the other device writes.
  await page.goto('/site-config.json');
  const res = await page.request.post('/api/sync/batch', { data: { changes: [{ kind: 'country', op: 'put', id: 'IT', data: {} }] } });
  expect(res.ok(), `batch answered ${res.status()}`).toBe(true);
  const head = await (await page.request.get('/api/sync/changes?since=0')).json();
  expect(head.changes.map((/** @type {any} */ c) => c.id)).toContain('IT');
  // What 2.0 saves after a pull that held a kind it skips.
  await savedSync(page, { rev: head.rev, epoch: head.epoch });

  await page.goto('/');
  await openSettings(page, 'lists');
  await page.locator('#s-manage-countries').click();
  await expect(page.locator('#s-country-list .ui-list-item', { hasText: 'Italy' })).toBeVisible();

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a phone goes from the list of pages to a page and back', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'a computer shows the list beside the page');
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);

  await openSettings(page, '');
  await expect(page.locator('#settings-body [data-panel]')).toHaveCount(0);
  await page.locator('.settings-nav [data-page="map"]').click();
  await expect(page.locator('#settings-body [data-panel="map"]')).toBeVisible();
  const back = page.locator('.settings-back');
  await expect(back).toBeFocused();
  await expect(page.locator('.ui-dialog-close'), 'the arrow is the one way out').toBeHidden();
  await back.getByText('Map').click();
  await expect(page.locator('.settings-nav [data-page="map"]')).toBeFocused();
  await expect(page.locator('#settings-body')).toHaveCount(0);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a page goes back to its defaults, and the same button takes that back', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await openSettings(page, '');
  const reset = page.locator('.settings-reset');
  const goTo = async (/** @type {string} */ name) => {
    if (isPhone(info) && await page.locator('.settings-back').count()) await page.locator('.settings-back').click();
    await page.locator(`.settings-nav:visible [data-page="${name}"]`).click();
    await expect(page.locator(`#settings-body [data-panel="${name}"]`)).toBeVisible();
  };
  for (const name of ['general', 'appearance', 'map']) {
    await goTo(name);
    await expect(reset, `a new account has the defaults on ${name}`).toHaveCount(0);
  }

  await goTo('general');
  const routes = page.getByRole('group', { name: 'Show in Ferd' }).getByRole('checkbox', { name: 'Routes' });
  await routes.click();
  await expect(reset).toHaveText('Reset to defaults');
  await reset.click();
  await expect(routes).toBeChecked();
  await expect(reset).toHaveText('Undo reset');
  await expect(reset).toBeFocused();
  await reset.click();
  await expect(routes).not.toBeChecked();
  await reset.click();
  await expect(routes).toBeChecked();
  await goTo('map');
  await goTo('general');
  await expect(reset, 'leaving the page settles the reset').toHaveCount(0);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('the dialogs behind Lists are sheets on a phone, and Save waits for a change', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page);
  await openSettings(page, 'lists');
  for (const id of ['#s-manage-countries', '#s-manage-regions']) {
    await page.locator(id).click();
    const handle = dialog(page).locator('.ui-dialog-handle');
    if (isPhone(info)) await expect(handle).toBeVisible();
    else await expect(handle).toBeHidden();
    if (id === '#s-manage-regions') {
      const save = page.locator('#rgn-save');
      await expect(save).toBeDisabled();
      await page.locator('.rgn-row .edit-row-open').first().click();
      const name = page.locator('.rgn-name');
      const old = await name.inputValue();
      await name.fill(old + ' x');
      await expect(save).toBeEnabled();
      await name.fill(old);
      await expect(save).toBeDisabled();
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings-body [data-panel="lists"]')).toBeVisible();
  }

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('hidden optional fields follow the account to another device', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await openSettings(page, 'general');
  const fields = ['date', 'image', 'local-name', 'note', 'rating', 'tags'];
  for (const f of fields) await page.locator(`input[data-field="${f}"]`).uncheck();
  await expect.poll(async () => {
    const saved = await (await page.request.get('/api/me/prefs')).json();
    return fields.filter(f => saved['show-' + f] !== 'false');
  }).toEqual([]);

  // The session is a cookie, so without its storage this is a new device.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openSettings(page, 'general');
  for (const f of fields) await expect(page.locator(`input[data-field="${f}"]`)).not.toBeChecked();

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('an empty map opens on the world', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  await page.evaluate(() => localStorage.removeItem('last-view'));
  await page.goto('/');
  const view = () => page.evaluate(async () => {
    const { state } = await import(/** @type {any} */ ('/app/core.js'));
    const map = state.currentMap;
    return map && { lon: Math.round(map.getCenter().lng), extra: map.getZoom() - Math.max(2, map.getMinZoom()) };
  });
  await expect.poll(view).toEqual({ lon: 0, extra: 0 });

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
