// Backup: on a map with no server the export zip is the only durable copy, so
// these restore one and read back what the app then holds. Each test's
// browser context has an IndexedDB of its own, so its on-device map is too.
// Python's zipfile reads the export, so a zip only Ferd can open fails here.
const { execFileSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { PASSWORD, FIRST_LOAD_MS, fence, isPhone, dialog } = require('./helpers');

const UNZIP = `
import io, json, sys, zipfile
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.testzip() is None
print(json.dumps({n: z.read(n).decode() for n in z.namelist()}))
`;
const ZIP = `
import io, json, sys, zipfile
out = io.BytesIO()
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
  for name, text in json.load(sys.stdin).items():
    z.writestr(name, text)
sys.stdout.buffer.write(out.getvalue())
`;

/** Every file in a zip as text, by name, with its checksum verified. @returns {Record<string, string>} */
function unzip(/** @type {Buffer} */ zip) {
  return JSON.parse(execFileSync('python3', ['-c', UNZIP], { input: zip, encoding: 'utf8' }));
}

/** A compressed zip, as the server writes; the app's own export is not. */
function deflated(/** @type {Record<string, string>} */ files) {
  return execFileSync('python3', ['-c', ZIP], { input: JSON.stringify(files) });
}

/**
 * The map in an export, for comparing two. prefs.json is the account's alone,
 * and routes.json is an index each side builds from the GPX.
 * @returns {Record<string, any>}
 */
function mapIn(/** @type {Buffer} */ zip) {
  return Object.fromEntries(Object.entries(unzip(zip))
    .filter(([name]) => !['prefs.json', 'routes.json'].includes(name))
    .map(([name, text]) => [name, name.endsWith('.json') ? JSON.parse(text) : text]));
}

/** The names of an export's places, sorted. @returns {string[]} */
function placesIn(/** @type {Buffer} */ zip) {
  return mapIn(zip)['places.json'].map((/** @type {{ name: string }} */ p) => p.name).sort();
}

const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ferd-e2e" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Kept route æøå</name><trkseg>${Array.from({ length: 20 }, (_, i) =>
    `<trkpt lat="${(46.46 + i * 0.002).toFixed(4)}" lon="${(9.8 + i * 0.001).toFixed(4)}"><ele>${400 + i * 15}</ele></trkpt>`).join('')}</trkseg></trk>
</gpx>
`;

async function appReady(/** @type {import('@playwright/test').Page} */ page) {
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible({ timeout: FIRST_LOAD_MS });
}

/** Open the app and pick "Local map" on the sign-in page. */
async function openLocalMap(/** @type {import('@playwright/test').Page} */ page) {
  await page.goto('/');
  await page.locator('#signin-local').click({ timeout: FIRST_LOAD_MS });
  await appReady(page);
}

async function addPlace(/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ name) {
  await page.locator('#map-add-btn:visible, #bar-add:visible').click();
  await page.locator('#p-name').fill(name);
  await page.locator('#p-coords-manual').click();
  await page.locator('#p-lat').fill('46.47');
  await page.locator('#p-lon').fill('9.82');
  await page.locator('#place-submit').click();
  await expect(page.locator('#add-tabs')).toBeHidden();
}

async function openBackup(/** @type {import('@playwright/test').Page} */ page) {
  await page.locator('#auth-menu-btn:visible, #bar-you:visible').click();
  await page.locator('#auth-menu [data-action=settings]:visible, #you-gear:visible').click();
  await page.locator('.account-sheet [data-action=settings]:visible, #settings-tabs [aria-pressed="true"]').first().click();
  await page.locator('#settings-tabs [data-tab="backup"]').click();
  await expect(page.locator('#s-local-export')).toBeVisible();
}

/** Click Export with the Backup tab open and return the zip it downloads. */
async function exportZip(/** @type {import('@playwright/test').Page} */ page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#s-local-export').click()]);
  expect(download.suggestedFilename()).toBe('ferd-local-export.zip');
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** Pick a file under Import, in merge mode or "Replace all", and start it. */
async function startImport(
  /** @type {import('@playwright/test').Page} */ page,
  /** @type {Buffer} */ buffer,
  /** @type {'merge' | 'replace'} */ mode,
) {
  await page.locator('#s-local-import-file').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer });
  await expect(page.locator('#s-local-import-name')).toHaveText('backup.zip');
  // The pill's label covers its radio.
  await page.locator(`input[name="local-import-mode"][value="${mode}"]`).check({ force: true });
  await page.locator('#s-local-import-btn').click();
}

/** Import a zip, wait out the reload that follows and open Backup again. Returns the success message. */
async function restore(
  /** @type {import('@playwright/test').Page} */ page,
  /** @type {Buffer} */ zip,
  /** @type {'merge' | 'replace'} */ mode,
) {
  // The reload takes the message away within a second, which a polling
  // assertion can miss on a loaded runner.
  const message = page.evaluate(() => new Promise(resolve => {
    const box = /** @type {HTMLElement} */ (document.getElementById('s-local-import-success'));
    new MutationObserver(() => { if (!box.hidden) resolve(box.textContent); })
      .observe(box, { attributes: true, childList: true, characterData: true, subtree: true });
  }));
  const reloaded = page.waitForEvent('load');
  await startImport(page, zip, mode);
  if (mode === 'replace') {
    await expect(dialog(page).locator('h2')).toHaveText('Replace all?');
    await dialog(page).getByRole('button', { name: 'Replace', exact: true }).click();
  }
  const shown = await message;
  await reloaded;
  await appReady(page);
  await openBackup(page);
  return shown;
}

test('"Replace all" takes the on-device map back to its backup', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await openLocalMap(page);
  await addPlace(page, 'Kept place æøå');
  await openBackup(page);
  const zip = await exportZip(page);
  expect(placesIn(zip)).toEqual(['Kept place æøå']);

  await page.reload();
  await appReady(page);
  await addPlace(page, 'Later place');
  await openBackup(page);

  // Closing the question leaves the map alone.
  await startImport(page, zip, 'replace');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  expect(placesIn(await exportZip(page))).toEqual(['Kept place æøå', 'Later place']);

  expect(await restore(page, zip, 'replace')).toBe('Imported 1 place. Reloading…');
  expect(mapIn(await exportZip(page))).toEqual(mapIn(zip));

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a restored route draws from its GPX', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await openLocalMap(page);
  await openBackup(page);
  expect(await restore(page, deflated({ 'gpx/Alps/Kept route.gpx': GPX }), 'merge')).toBe('Imported 1 route. Reloading…');
  expect(mapIn(await exportZip(page))['gpx/Alps/Kept route.gpx']).toBe(GPX);

  await page.reload();
  await appReady(page);
  if (isPhone(info)) {
    await page.locator('#bar-lists').click();
    await page.locator('.list-tab[href="#/routes"]').click();
  } else {
    await page.locator('#tab-routes').click();
  }
  await page.locator('.route-card').filter({ hasText: 'Kept route' }).click();
  await expect(page.locator('#elevation-container svg path.area')).toHaveAttribute('d', /\d/);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('merging a backup keeps what is already on the map', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await openLocalMap(page);
  await addPlace(page, 'First place');
  await openBackup(page);
  const zip = await exportZip(page);

  await page.reload();
  await appReady(page);
  await addPlace(page, 'Second place');
  await openBackup(page);
  // The first place is in both, and comes back once.
  expect(await restore(page, zip, 'merge')).toBe('Imported 1 place. Reloading…');
  expect(placesIn(await exportZip(page))).toEqual(['First place', 'Second place']);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a map moves from a server to the device and back unchanged', async ({ page, baseURL, playwright }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  // Accounts in request contexts of their own, so the page never holds a session.
  const account = async (/** @type {string} */ label) => {
    const ctx = await playwright.request.newContext({ baseURL });
    const username = `e2e-${info.project.name}-${label}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const res = await ctx.post('/api/register', { data: { username, password: PASSWORD } });
    expect(res.ok(), `register answered ${res.status()}`).toBe(true);
    return {
      ctx,
      load: async (/** @type {Buffer} */ zip) => {
        const sent = await ctx.post('/api/me/import?mode=replace', { data: zip, headers: { 'Content-Type': 'application/zip' } });
        expect(sent.ok(), `import answered ${sent.status()}: ${await sent.text()}`).toBe(true);
      },
      save: async () => (await ctx.get('/api/me/export')).body(),
    };
  };
  const before = await account('a');
  await before.load(deflated({
    'places.json': JSON.stringify([{ name: 'Server place æøå', lat: 46.47, lon: 9.82, note: 'A note', rating: 4, visited: true, category: 'viewpoint' }]),
    'areas.json': JSON.stringify([{ name: 'Server area', geometry: { type: 'Polygon', coordinates: [[[9, 46], [10, 46], [10, 47], [9, 46]]] } }]),
    'metadata.json': JSON.stringify({ 'Alps/Server route': { rating: 5, notes: 'Steep' } }),
    'category-labels.json': JSON.stringify({ viewpoint: { label: 'Lookout', color: 3, order: 1 } }),
    'visited-countries.json': JSON.stringify(['CH', 'NO']),
    'gpx/Alps/Server route.gpx': GPX,
  }));
  const fromServer = await before.save();

  await openLocalMap(page);
  await openBackup(page);
  expect(await restore(page, fromServer, 'replace')).toBe('Imported 1 place, 1 area, 1 route. Reloading…');
  const fromDevice = await exportZip(page);
  expect(mapIn(fromDevice)).toEqual(mapIn(fromServer));

  const after = await account('b');
  await after.load(fromDevice);
  expect(mapIn(await after.save())).toEqual(mapIn(fromServer));

  await before.ctx.dispose();
  await after.ctx.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a file that is not a zip is refused and the map is left alone', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await openLocalMap(page);
  await addPlace(page, 'Safe place');
  await openBackup(page);

  await page.locator('#s-local-import-btn').click();
  await expect(page.locator('#s-local-import-error')).toHaveText('Choose a zip file first.');

  await startImport(page, Buffer.from('This is a text file, long enough to hold an end record.'), 'replace');
  await dialog(page).getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(page.locator('#s-local-import-error')).toHaveText('Import failed: This is not a zip file.');
  await expect(page.locator('#s-local-import-btn')).toBeEnabled();
  expect(placesIn(await exportZip(page))).toEqual(['Safe place']);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a zip with no backup in it, or a damaged one, never replaces the map', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await openLocalMap(page);
  await addPlace(page, 'Safe place');
  await openBackup(page);
  const backup = await exportZip(page);
  // One letter of the stored place name, so the JSON still parses.
  const flipped = Buffer.from(backup);
  flipped[flipped.indexOf('Safe place')] ^= 1;
  // The first entry of the zip's directory, so none of its files are listed.
  const unlisted = Buffer.from(backup);
  unlisted[unlisted.indexOf('PK\x01\x02')] = 0;

  const noData = 'Import failed: This zip has no Ferd data.';
  const damaged = 'Import failed: The zip is damaged.';
  for (const [what, zip, message] of /** @type {[string, Buffer, string][]} */ ([
    ['unrelated', deflated({ 'holiday.txt': 'hi' }), noData],
    ['not JSON', deflated({ 'places.json': '[{"name": "Cut o', 'areas.json': '[]' }), damaged],
    ['wrong shape', deflated({ 'places.json': '{}' }), damaged],
    ['flipped bit', flipped, damaged],
    ['broken directory', unlisted, damaged],
  ])) {
    await test.step(what, async () => {
      await startImport(page, zip, 'replace');
      await dialog(page).getByRole('button', { name: 'Replace', exact: true }).click();
      await expect(page.locator('#s-local-import-error')).toHaveText(message);
      await expect(page.locator('#s-local-import-btn')).toBeEnabled();
      expect(mapIn(await exportZip(page))).toEqual(mapIn(backup));
    });
  }

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('the Android app gets the export through its save dialog', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  // Stands in for FerdBridge in MainActivity.kt, whose WebView drops blob downloads.
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.FerdAndroid = { appVersion: () => '0.0.0', exportFile: (/** @type {string[]} */ ...args) => { w.exported = args; } };
  });
  await openLocalMap(page);
  await addPlace(page, 'Phone place');
  await openBackup(page);
  await page.locator('#s-local-export').click();
  const [name, type, base64] = await (await page.waitForFunction(() => /** @type {any} */ (window).exported)).jsonValue();
  expect([name, type]).toEqual(['ferd-local-export.zip', 'application/zip']);
  expect(placesIn(Buffer.from(base64, 'base64'))).toEqual(['Phone place']);

  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
