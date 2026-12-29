// The Compact view keeps a column for pictures, so names line up whether or not
// an entry has one. The column is there only while some entry can fill it.
const { test, expect } = require('@playwright/test');
const { fence, signUp } = require('./helpers');

/** @typedef {import('@playwright/test').Page} Page */

const GOOD = 'https://pictures.example/good.png';
const BROKEN = 'https://pictures.example/broken.png';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/**
 * Give a new account places, name -> picture, and show both lists as Compact.
 * @param {Page} page @param {import('@playwright/test').TestInfo} info
 * @param {string} baseURL @param {Record<string, string>} pictures @param {string} [shown] the "show pictures" choice
 */
async function open(page, info, baseURL, pictures, shown = 'true') {
  await fence(page, baseURL);
  await page.route(GOOD, route => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route(BROKEN, route => route.fulfill({ status: 404, body: '' }));
  await page.addInitScript(show => {
    localStorage.setItem('places-view', 'compact');
    localStorage.setItem('history-view', 'compact');
    localStorage.setItem('show-image', show);
  }, shown);
  await signUp(page, info);
  const changes = Object.entries(pictures).map(([name, image], i) => ({
    kind: 'place', id: 'd000000' + i, op: 'put',
    data: { name, lat: 59.43, lon: 5.11 + i, category: 'nature', visited: true, ...(image && { image }) },
  }));
  const res = await page.request.post('/api/sync/batch', { data: { changes } });
  expect(res.ok(), `sync batch answered ${res.status()}: ${await res.text()}`).toBe(true);
  await page.reload();
}

const LISTS = /** @type {const} */ ([['#/places', '.place-card', '.name'], ['#/history', '.history-card', '.history-name']]);

/** How far each name starts from its card's left edge. @param {Page} page @param {string} card @param {string} name */
const indents = (page, card, name) => page.locator(card).evaluateAll((cards, sel) => cards.map(c =>
  Math.round(/** @type {Element} */ (c.querySelector(sel)).getBoundingClientRect().left - c.getBoundingClientRect().left)), name);

test('names stay in line beside a missing or broken picture', async ({ page, baseURL }, info) => {
  await open(page, info, /** @type {string} */ (baseURL), { Alpha: GOOD, Bravo: BROKEN, Charlie: '' });
  for (const [hash, card, name] of LISTS) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await expect(page.locator(card)).toHaveCount(3);
    await expect(page.locator(`${card} img`), 'the broken picture is gone').toHaveCount(1);
    const [first, ...rest] = await indents(page, card, name);
    expect(first).toBeGreaterThan(88);
    expect(rest).toEqual([first, first]);
  }
});

for (const [title, pictures, shown] of /** @type {[string, Record<string, string>, string][]} */ ([
  ['pictures are turned off', { Alpha: GOOD, Bravo: '' }, 'false'],
  ['no entry has a picture', { Alpha: '', Bravo: '' }, 'true'],
])) {
  test(`no picture column when ${title}`, async ({ page, baseURL }, info) => {
    await open(page, info, /** @type {string} */ (baseURL), pictures, shown);
    for (const [hash, card, name] of LISTS) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await expect(page.locator(card)).toHaveCount(2);
      for (const indent of await indents(page, card, name)) expect(indent).toBeLessThan(40);
    }
  });
}
