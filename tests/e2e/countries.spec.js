// Country names in the chosen language, on the lists and in the picker.
const { test, expect } = require('@playwright/test');
const { fence, isPhone, signUp } = require('./helpers');

test.use({ locale: 'nb-NO' });

test('the Places list names and sorts countries before any form has opened', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);
  // English order is Austria, Denmark, Germany; Norwegian is another.
  const changes = ['Austria', 'Denmark', 'Germany'].map((country, i) => ({
    kind: 'place', id: '0000000' + i, op: 'put', data: { name: 'In ' + country, lat: 50, lon: 10, category: 'peak', country },
  }));
  const res = await page.request.post('/api/sync/batch', { data: { changes } });
  expect(res.ok(), `sync batch answered ${res.status()}`).toBe(true);
  await page.goto('/#/places');
  await page.reload();

  await expect(page.locator('#filter-country option:not([value="all"])')).toHaveText(['Danmark', 'Tyskland', 'Østerrike']);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a country picked by its Norwegian name is stored by its listed one', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signUp(page, info);

  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#p-name').fill('Zugspitze');
  await page.locator('#p-coords').fill('47.42, 10.98');
  const country = page.locator('#p-country');
  await country.pressSequentially('Tysk');
  const option = page.getByRole('option', { name: 'Tyskland' });
  if (isPhone(info)) await option.tap();
  else await option.click();
  await expect(country).toHaveValue('Tyskland');
  await page.locator('#place-submit').click();
  await expect(page.locator('#add-tabs')).toBeHidden();

  await expect.poll(async () => (await (await page.request.get('/api/places')).json())
    .map((/** @type {{ country?: string }} */ p) => p.country)).toEqual(['Germany']);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
