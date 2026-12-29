// The list pages load through import() the first time each is opened
// (app/router.js). Three things must hold: a hash change that lands before the
// previous page's code does mounts only the newest page, a page left for
// another comes back as it was left (app/view.js), and every lazy file is in
// the service worker's precache, so each page still opens offline.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, signIn, signUp } = require('./helpers');

/** Hash -> a selector only that page draws. */
const PAGES = {
  '#/places': '.list-tab[aria-current="page"][href="#/places"]',
  '#/routes': '.list-tab[aria-current="page"][href="#/routes"]',
  '#/areas': '.list-tab[aria-current="page"][href="#/areas"]',
  '#/history': '.list-tab[aria-current="page"][href="#/history"]',
  '#/settings': '#app .settings-index',
};

test('a fast hash change mounts only the newest list page', async ({ page, baseURL }) => {
  await fence(page, /** @type {string} */ (baseURL));
  const requested = /** @type {string[]} */ ([]);
  /** @type {(() => void) | undefined} */
  let release;
  const held = new Promise(resolve => { release = () => resolve(undefined); });
  await page.route('**/app/places/places-page.js', async route => {
    requested.push(route.request().url());
    await held;
    await route.fallback();
  });
  await signIn(page);
  expect(requested, 'the places page is not part of the first load').toEqual([]);

  // A starts and stalls on its import; B arrives and finishes first.
  await page.evaluate(() => { location.hash = '#/places'; });
  await expect.poll(() => requested.length).toBe(1);
  await page.evaluate(() => { location.hash = '#/routes'; });
  await expect(page.locator(PAGES['#/routes'])).toBeAttached();

  // A's code arrives late and must not mount over B.
  /** @type {() => void} */ (release)();
  await page.evaluate(() => import('/app/places/places-page.js'));
  await page.waitForTimeout(300);
  await expect(page.locator(PAGES['#/routes'])).toBeAttached();
  await expect(page.locator(PAGES['#/places'])).toHaveCount(0);
});

test('the first visit to another list keeps the tabs on screen and fades nothing in', async ({ page, baseURL }, info) => {
  test.skip(!isPhone(info), 'the tabs are on a phone');
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  /** @type {(() => void) | undefined} */
  let release;
  const held = new Promise(resolve => { release = () => resolve(undefined); });
  await page.route('**/app/routes/routes-page.js', async route => { await held; await route.fallback(); });
  await signIn(page, '#/places');
  await expect(page.locator('.place-card').first()).toBeVisible();

  await page.locator('.list-tab[href="#/routes"]').click();
  await page.waitForTimeout(200);
  await expect(page.locator('.list-tabs'), 'the list left stays until the next is ready').toBeVisible();
  await expect(page.locator('.place-card').first()).toBeVisible();

  /** @type {() => void} */ (release)();
  await expect(page.locator(PAGES['#/routes'])).toBeVisible();
  await expect(page.locator('.place-card')).toHaveCount(0);
  const entrances = await page.locator('#app .fade-in').evaluateAll(els => els.map(el => getComputedStyle(el).animationName));
  expect(entrances.length).toBeGreaterThan(0);
  expect(entrances.filter(name => name !== 'none')).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a list page left for another and the map comes back as it was left', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  // The demo's places outgrow a short window, so there is a scroll to keep.
  if (!isPhone(info)) await page.setViewportSize({ width: 1024, height: 320 });
  await signIn(page, '#/places');
  await expect(page.locator('.place-card').first()).toBeVisible();
  const app = page.locator('#app');
  const y = await app.evaluate(el => { el.scrollTop = Math.min(240, el.scrollHeight - el.clientHeight); return el.scrollTop; });
  expect(y, 'the list is long enough to scroll').toBeGreaterThan(100);
  await page.locator('.place-card').first().evaluate(el => { /** @type {HTMLElement} */ (el).dataset.e2eKept = ''; });

  await page.evaluate(() => { location.hash = '#/areas'; });
  await expect(page.locator(PAGES['#/areas'])).toBeAttached();
  await expect(page.locator('.place-card'), 'the page left is out of the document').toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(page.locator('#map')).toBeAttached();
  await page.evaluate(() => { location.hash = '#/places'; });
  await expect(page.locator(PAGES['#/places'])).toBeAttached();
  // Two frames, for the scroll event the restore fires.
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  await expect(page.locator('.place-card[data-e2e-kept]'), 'the same cards, not a rebuild').toHaveCount(1);
  expect(await app.evaluate(el => el.scrollTop)).toBe(y);
  const entrances = await page.locator('#app .fade-in').evaluateAll(els => els.map(el => getComputedStyle(el).animationName));
  expect(entrances.length).toBeGreaterThan(0);
  expect(entrances.filter(name => name !== 'none'), 'no group fades in again').toEqual([]);
  await expect(page.locator('#add-place-btn'), 'the Add the router cleared is back').toBeAttached();
  if (isPhone(info)) await expect(page.locator('body'), 'the return is not a scroll down').not.toHaveClass(/bar-away/);
  expect(fenced.errors).toEqual([]);
});

test('History comes back from the map as it was left', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page, '#/history');
  const card = page.locator('.history-card').first();
  await expect(card).toBeVisible();
  await card.evaluate(el => { /** @type {HTMLElement} */ (el).dataset.e2eKept = ''; });

  await page.evaluate(() => { location.hash = '#/'; });
  await expect(page.locator('#map')).toBeAttached();
  await expect(page.locator('.history-list')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/history'; });
  await expect(page.locator('.history-list')).toHaveCount(1);

  await expect(page.locator('.history-card[data-e2e-kept]'), 'the same card, not a rebuild').toHaveCount(1);
  await expect(page.locator('#hist-add-btn'), 'the Add the router cleared is back').toBeAttached();
  expect(fenced.errors).toEqual([]);
});

test('a kept list page re-rendering in the background leaves the Add of the page shown', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page, '#/places');
  await expect(page.locator('#add-place-btn')).toBeAttached();
  await page.evaluate(() => { location.hash = '#/history'; });
  await expect(page.locator('#hist-add-btn')).toBeAttached();

  // What a sync does: a new places array, which the kept Places page follows.
  await page.evaluate(() => import('/app/store.js').then(s => { s.places.value = [...s.places.value]; }));
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  await expect(page.locator('#hist-add-btn')).toBeAttached();
  await expect(page.locator('#add-place-btn')).toHaveCount(0);
  expect(fenced.errors).toEqual([]);
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });

  test('each list page opens offline after one online load', async ({ page, context }, info) => {
    await signUp(page, info);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    await context.setOffline(true);
    for (const [hash, marker] of Object.entries(PAGES)) {
      await page.goto('/' + hash);
      await expect(page.locator(marker).first(), hash).toBeAttached();
    }
  });
});

// A resize leaves Leaflet's moveend armed for 200ms, and a list opened in that
// window removes the map under it.
test('a list opened just after a resize leaves the map without an error', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  // Places once first: its first visit waits on import(), which can outlast
  // the 200ms and leave the map in place until the timer has fired.
  await signIn(page, '#/places');
  await expect(page.locator(PAGES['#/places'])).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(page.locator('.leaflet-container').first()).toBeVisible();
  const { width, height } = /** @type {{ width: number, height: number }} */ (page.viewportSize());
  await page.setViewportSize({ width: width - 100, height });
  // Leaflet handles the resize on the next frame, and only then arms the timer.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.evaluate(() => { location.hash = '#/places'; });
  await expect(page.locator(PAGES['#/places'])).toHaveCount(1);
  // Past the 200ms the moveend waits.
  await page.waitForTimeout(400);
  expect(fenced.errors).toEqual([]);
});
