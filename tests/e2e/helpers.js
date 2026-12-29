// Shared setup for the browser tests: the network fence the smoke test
// started with, a sign-in, and selectors that differ between the desktop and
// phone layouts.
//
// The projects run at once against one server. A test that only reads signs in
// as the demo account and its seeded data. A test that writes (adds, deletes,
// or sets a synced preference) signs up an empty account of its own with
// signUp, so no page another test has open sees its half-done state. fence()
// holds that rule: a write as the demo account is refused and fails the test.
const fs = require('node:fs');
const path = require('node:path');
const { expect } = require('@playwright/test');

// Mirrors E2E_USER / E2E_PASSWORD in tests/e2e/server.py.
const USER = 'demo';
const PASSWORD = 'demo-password-1';

const SITE_CONFIG = fs.readFileSync(path.join(__dirname, '..', '..', 'site-config.example.json'));
// A 1x1 transparent PNG; Leaflet stretches it to the tile size.
const TILE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
// The paths that write to the account signed in: its map, its settings, its
// sessions. Sign-in, the admin's own actions and catalog reads are not here.
const ACCOUNT_WRITE = /^\/api\/(sync\/batch|gpx|regions\/|me\/|sessions\/|change-password)/;
const TILE_HOST = /(^|\.)tile\.(openstreetmap|opentopomap)\.org$/;

/**
 * Keep the page on the test server: tiles get a blank PNG, site-config.json
 * (gitignored, so absent in CI) gets the example, and any other host is
 * aborted and recorded. A Content-Security-Policy violation counts as an
 * error: the test server enforces both policies, and each engine logs what it
 * blocks to the console in words of its own that all name the policy.
 * A write as the demo account is refused, and fails the test by name: what it
 * saved would reach every later test, and a retry too, since the server lives
 * as long as the run. Returns the lists the test asserts on.
 * @param {import('@playwright/test').Page} page
 * @param {string} baseURL
 */
async function fence(page, baseURL) {
  const origin = new URL(baseURL).origin;
  const fenced = { external: /** @type {string[]} */ ([]), errors: /** @type {string[]} */ ([]), tiles: 0 };
  page.on('pageerror', err => fenced.errors.push(`page error: ${err.message}`));
  page.on('console', msg => {
    if (msg.type() === 'error' && /content.security.policy/i.test(msg.text())) fenced.errors.push(`csp: ${msg.text()}`);
  });
  // A Trusted Types block throws in the page, and app code that catches the
  // throw leaves no page error, so every violation the document sees is logged
  // where the listener above reads it.
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e => {
      console.error(`Content Security Policy violation: ${e.disposition} ${e.effectiveDirective} `
        + `${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`);
    });
  });
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      if (request.method() !== 'GET' && ACCOUNT_WRITE.test(url.pathname) && await isDemo(page)) {
        const what = `${request.method()} ${url.pathname} ${(request.postData() || '').slice(0, 300)}`;
        expect.soft(what, 'a test that writes signs up its own account with signUp, not the demo one').toBe('');
        return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"the demo account is read-only in tests"}' });
      }
      if (url.pathname === '/site-config.json') {
        return route.fulfill({ contentType: 'application/json', body: SITE_CONFIG });
      }
      return route.fallback();
    }
    if (TILE_HOST.test(url.hostname)) {
      fenced.tiles++;
      return route.fulfill({ contentType: 'image/png', body: TILE_PNG });
    }
    fenced.external.push(url.href);
    return route.abort('blockedbyclient');
  });
  return fenced;
}

/** Whether the page is signed in as the demo account every test shares. */
async function isDemo(/** @type {import('@playwright/test').Page} */ page) {
  const state = await (await page.request.get('/api/state')).json();
  return !!state.authenticated && state.username === USER;
}

// Room for the app's own retry of a stalled session check (STATE_TIMEOUT_MS
// in app/main.js) on a loaded CI runner.
const FIRST_LOAD_MS = 12_000;

/**
 * Sign in through the API and open the app at hash.
 * @param {import('@playwright/test').Page} page
 */
async function signIn(page, hash = '') {
  const login = await page.request.post('/api/login', { data: { username: USER, password: PASSWORD } });
  expect(login.ok(), `login answered ${login.status()}`).toBe(true);
  await page.goto('/' + hash);
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible({ timeout: FIRST_LOAD_MS });
}

/**
 * Sign up a fresh, empty account (the test server leaves registration open),
 * which signs the page in, and open the app at hash.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').TestInfo} info
 */
async function signUp(page, info, hash = '') {
  const username = `e2e-${info.project.name}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const res = await page.request.post('/api/register', { data: { username, password: PASSWORD } });
  expect(res.ok(), `register answered ${res.status()}`).toBe(true);
  await page.goto('/' + hash);
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible({ timeout: FIRST_LOAD_MS });
  return username;
}

/** A phone project has the bottom bar in place of the top nav. */
function isPhone(/** @type {import('@playwright/test').TestInfo} */ info) {
  return ['android', 'iphone'].includes(info.project.name);
}

/** The open modal: the newest dialog in the stack. */
function dialog(/** @type {import('@playwright/test').Page} */ page) {
  return page.locator('.ui-dialog').last();
}

/**
 * Open Settings from the menu or the phone's bar, on the named page. An empty
 * name leaves it as it opens, which on a phone is the list of pages.
 */
async function openSettings(/** @type {import('@playwright/test').Page} */ page, name = 'general') {
  await page.locator('#auth-menu-btn:visible, #bar-settings:visible').click();
  const nav = page.locator('.settings-nav:visible');
  const item = page.locator('#auth-menu [data-action=settings]:visible');
  await expect(item.or(nav).first()).toBeVisible();
  if (await item.count()) await item.click();
  await expect(nav).toBeVisible();
  if (!name) return;
  await nav.locator(`[data-page="${name}"]`).click();
  await expect(page.locator(`#settings-body [data-panel="${name}"]`)).toBeVisible();
}

/**
 * Fill a field to just under its limit, then type past it. fill() ignores
 * maxlength, so only the typed end shows the limit.
 */
async function typePast(/** @type {import('@playwright/test').Locator} */ field, /** @type {number} */ max) {
  await field.fill('x'.repeat(max - 2));
  await field.press('End');
  await field.pressSequentially('xxxxx');
  await expect(field).toHaveValue('x'.repeat(max));
}

module.exports = { USER, PASSWORD, FIRST_LOAD_MS, fence, signIn, signUp, isPhone, dialog, openSettings, typePast };
