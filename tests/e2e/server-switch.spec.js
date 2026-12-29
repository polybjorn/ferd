// Picking, changing and leaving a server, as in the Android app: the page and
// the API are on different origins. Both servers here are answered by the test,
// so the page's own policy, which allows only its own origin, is bypassed.
const { test, expect } = require('@playwright/test');
const { isPhone, dialog } = require('./helpers');

test.use({ bypassCSP: true, serviceWorkers: 'block' });

const HOME = 'https://home.example.com';
const AWAY = 'https://away.example.com';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

/**
 * Open the app with `stored` in its storage and both servers answering.
 * @param {import('@playwright/test').Page} page
 * @param {Record<string, string>} stored
 * @param {{ down?: boolean, syncDown?: () => boolean, publicMaps?: string[], hash?: string }} [opts]
 */
async function open(page, stored, { down = false, syncDown = () => false, publicMaps = [], hash = '' } = {}) {
  const calls = /** @type {string[]} */ ([]);
  await page.addInitScript(entries => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, stored);
  await page.route(url => url.hostname.endsWith('.example.com'), route => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (/** @type {unknown} */ body, status = 200) => route.fulfill({ status, json: body, headers: CORS });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    calls.push(`${request.method()} ${url.origin}${url.pathname}`);
    if (down) return route.abort();
    if (url.pathname === '/api/health') return json({ status: 'ok', version: 'test' });
    if (url.pathname === '/api/state') {
      const signedIn = request.headers().authorization === 'Bearer kept-token';
      return json({ authenticated: signedIn, username: signedIn ? 'kari' : null, has_users: true, registration_open: false });
    }
    if (url.pathname === '/api/public-maps') return json({ usernames: publicMaps });
    if (url.pathname === '/api/sync/changes' && syncDown()) return json({}, 500);
    if (url.pathname === '/api/sync/changes') return json({ epoch: 'test', rev: 0, next: 0, more: false, changes: [] });
    if (url.pathname === '/api/logout') return json({ ok: true });
    return json({}, 404);
  });
  await page.route(/tile\./, route => route.abort());
  await page.goto('/' + hash);
  return calls;
}

/** Press an entry of the phone's Settings list or the wide screen's menu. */
async function pick(/** @type {import('@playwright/test').Page} */ page, /** @type {boolean} */ phone, /** @type {string} */ action) {
  await page.locator(phone ? '#bar-settings' : '#auth-menu-btn').click();
  await page.locator(`${phone ? '.settings-index' : '#auth-menu'} [data-action=${action}]`).click();
}

const stored = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ key) =>
  page.evaluate(k => localStorage.getItem(k), key);

test('Change server on the sign-in page has a way back', async ({ page }) => {
  await open(page, { 'ferd-server': HOME });
  await expect(page.locator('.signin-server-host')).toHaveText('home.example.com');
  await page.locator('#signin-change-server').click();
  await expect(page.locator('#srv-url')).toHaveValue(HOME);
  // Settings' stylesheet is not loaded here, so the arrow needs its own size.
  expect((await page.locator('#srv-back svg').boundingBox())?.width).toBeGreaterThan(12);
  await page.locator('#srv-back').click();
  await expect(page.locator('#auth-username')).toBeVisible();
  expect(await stored(page, 'ferd-server')).toBe(HOME);
});

test('an unreachable server is named in the chosen language', async ({ page }) => {
  await open(page, { 'ferd-server': HOME, lang: 'nb' }, { down: true });
  await expect(page.locator('#srv-error')).toContainText(`Fikk ikke kontakt med ${HOME}`);
  await expect(page.locator('#srv-local')).toBeVisible();
  await expect(page.locator('#srv-back')).toHaveCount(0);
});

test('public maps open on the server, not in the app', async ({ page }) => {
  await open(page, { 'ferd-server': HOME }, { publicMaps: ['ola'] });
  await page.locator('.signin-public-toggle').click();
  await expect(page.locator('.public-maps-item')).toHaveAttribute('href', `${HOME}/u/ola/`);
});

test('signing out leads to changing server', async ({ page }, info) => {
  const phone = isPhone(info);
  const calls = await open(page, { 'ferd-server': HOME, 'ferd-token': 'kept-token' });
  await page.locator(phone ? '#bar-settings' : '#auth-menu-btn').click();
  const signOut = page.locator(`${phone ? '.settings-index' : '#auth-menu'} [data-action=signout]`);
  if (phone) await expect(signOut).toContainText('home.example.com');
  await signOut.click();
  await dialog(page).locator('[data-role=ok]').click();
  await page.locator('#signin-change-server').click();
  await page.locator('#srv-url').fill(AWAY);
  await page.locator('#srv-connect').click();
  await expect(page.locator('.signin-server-host')).toHaveText('away.example.com');
  expect(calls).toContain(`POST ${HOME}/api/logout`);
  expect(await stored(page, 'ferd-token')).toBeNull();
});

test('a server that never answers does not hold up signing out', async ({ page }, info) => {
  await open(page, { 'ferd-server': HOME, 'ferd-token': 'kept-token' });
  await page.route(`${HOME}/api/logout`, () => {});
  await pick(page, isPhone(info), 'signout');
  await dialog(page).locator('[data-role=ok]').click();
  await expect(page.locator('#auth-username')).toBeVisible({ timeout: 10000 });
  expect(await stored(page, 'ferd-token')).toBeNull();
});

test('a local map connects from the end of the list', async ({ page }, info) => {
  await open(page, { 'ferd-mode': 'local', 'ferd-server': HOME });
  await pick(page, isPhone(info), 'connect');
  await dialog(page).locator('[data-role=ok]').click();
  await expect(page.locator('#auth-username')).toBeVisible();
});

test('Settings opens when the map data cannot load', async ({ page }) => {
  let down = true;
  await open(page, { 'ferd-server': HOME, 'ferd-token': 'kept-token' }, { syncDown: () => down, hash: '#/settings' });
  await expect(page.locator('.settings-index')).toBeVisible();
  await expect(page.locator('.app-error')).toHaveCount(0);

  // The other pages say what is wrong instead of showing an empty map.
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(page.locator('.app-error')).toHaveText('Failed to load data');
  await expect(page.locator('#map')).toHaveCount(0);

  // Once a sync gets through, the map opens without a reload.
  down = false;
  const pulled = page.waitForResponse(r => r.url().includes('/sync/changes') && r.ok());
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await pulled;
  await expect(async () => {
    await page.evaluate(() => { location.hash = '#/settings'; });
    await expect(page.locator('.settings-index')).toBeVisible({ timeout: 2000 });
    await page.evaluate(() => { location.hash = '#/'; });
    await expect(page.locator('#map')).toBeVisible({ timeout: 2000 });
  }).toPass();
});

test('Try again opens the map once the data can load', async ({ page }) => {
  let down = true;
  await open(page, { 'ferd-server': HOME, 'ferd-token': 'kept-token' }, { syncDown: () => down });
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(page.locator('.app-error')).toBeVisible();

  // Still down: the same page comes back, not a blank one.
  const refused = page.waitForResponse(r => r.url().includes('/sync/changes') && r.status() === 500);
  await again.click();
  await refused;
  await expect(page.locator('.app-error')).toHaveText('Failed to load data');

  down = false;
  await again.click();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('.app-error')).toHaveCount(0);
});

test('signing out works from a page whose data cannot load', async ({ page }, info) => {
  await open(page, { 'ferd-server': HOME, 'ferd-token': 'kept-token' }, { syncDown: () => true });
  await expect(page.locator('.app-error')).toBeVisible();
  await pick(page, isPhone(info), 'signout');
  await dialog(page).locator('[data-role=ok]').click();
  await expect(page.locator('#auth-username')).toBeVisible();
  expect(await stored(page, 'ferd-token')).toBeNull();
});
