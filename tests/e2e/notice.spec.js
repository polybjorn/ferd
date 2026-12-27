// Ferd's own messages at the bottom of the screen. A message shown from an
// open dialog has to sit inside it, since the browser covers everything else.
const { test, expect } = require('@playwright/test');
const { dialog, fence, isPhone, openSettings, signUp } = require('./helpers');

/** Records every browser pop-up, none of which should appear. */
function popups(/** @type {import('@playwright/test').Page} */ page) {
  const seen = /** @type {string[]} */ ([]);
  page.on('dialog', d => { seen.push(d.message()); d.dismiss(); });
  return seen;
}

/** Whether the element is what a press at its centre would hit, at the bottom of the screen. */
function reachable(/** @type {import('@playwright/test').Locator} */ el) {
  return el.evaluate(node => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === node || node.contains(hit))
      && r.top > window.innerHeight / 2 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
  });
}

test('a failed change in Settings is told inside the dialog and stays until closed', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const seen = popups(page);
  await signUp(page, info);
  await page.route('**/api/me/publish', r => r.fulfill({
    status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'disk full' }),
  }));
  await openSettings(page, 'account');
  const toggle = dialog(page).locator('#settings-body [data-panel="account"] input[type=checkbox]').first();
  await toggle.click({ force: true });

  const notice = page.locator('#app-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Could not make your map public: disk full');
  await expect(notice).toHaveAttribute('role', 'alert');
  await expect(toggle).not.toBeChecked();
  await expect.poll(() => reachable(notice)).toBe(true);

  // It outlives the dialog, then its button closes it.
  await page.keyboard.press('Escape');
  await expect(page.locator('.ui-dialog')).toHaveCount(0);
  await expect(notice).toBeVisible();
  await expect.poll(() => reachable(notice)).toBe(true);
  await page.waitForTimeout(5000);
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Close' }).click();
  await expect(notice).toHaveCount(0);

  expect(seen).toEqual([]);
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('Copy link says the link was copied, and the message goes away', async ({ page, baseURL }, info) => {
  test.skip(isPhone(info), 'the menu opens on a right click');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (/** @type {string} */ s) => { /** @type {any} */ (window).copied = s; } },
    });
  });
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const seen = popups(page);
  await signUp(page, info);
  const created = await page.request.post('/api/sync/batch', {
    data: { changes: [{ kind: 'place', op: 'put', id: 'e2e0ab35', data: { name: 'E2E copy link', lat: 46.47, lon: 9.82 } }] },
  });
  expect(created.ok(), `sync answered ${created.status()}`).toBe(true);
  await page.reload();
  const map = page.locator('.leaflet-container').first();
  await expect(map).toBeVisible();
  await page.waitForLoadState('networkidle');
  // The focus link centres the pin, so a right click at the middle lands on it.
  await page.evaluate(() => { location.hash = '#/place/e2e-copy-link'; });
  await expect(page.locator('.leaflet-popup').filter({ hasText: 'E2E copy link' })).toBeVisible();
  await page.keyboard.press('Escape');
  const box = await map.boundingBox();
  if (!box) throw new Error('the map has no box');
  await map.click({ button: 'right', position: { x: box.width / 2, y: box.height / 2 } });
  await page.getByRole('menuitem', { name: 'Copy link' }).click();
  const notice = page.locator('#app-notice');
  await expect(notice).toHaveText('Link copied');
  await expect(notice).toBeVisible();
  expect(await page.evaluate(() => /** @type {any} */ (window).copied)).toContain('#/place/e2e-copy-link');
  await expect(notice).toHaveCount(0, { timeout: 7000 });
  expect(seen).toEqual([]);
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a change the server refuses is named as refused, not as synced', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info, '#/places');
  await page.route('**/api/sync/batch', r => r.fulfill({
    status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'changes[0]: not accepted' }),
  }));
  await page.locator('#view-btn').click();
  await page.locator('#view-popover [data-view="gallery"]').click();
  await expect(page.locator('#pwa-sync-toast')).toContainText('1 change was refused by the server');
  await expect(page.locator('#pwa-sync-toast')).not.toContainText(/sync/i);
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
