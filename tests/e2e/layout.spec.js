// Layout: site-audit's rules on each screen and dialog, on a desktop and a
// phone, in each language. They find what scrolls sideways, is cut off, is
// drawn over something else, is too small to tap or stands in empty space,
// and an action row that needs scrolling to reach.
//
// The rules live in site-audit, which CI fetches at its pinned tag. Locally a
// checkout beside this one is used.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');
const { FIRST_LOAD_MS, fence, isPhone, openSettings, signIn } = require('./helpers');

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {(page: Page, phone: boolean) => Promise<void>} Scene */

test.describe.configure({ mode: 'parallel' });

const SITE_AUDIT = process.env.SITE_AUDIT || path.join(__dirname, '..', '..', '..', 'site-audit', 'site-audit.mjs');
const PROJECTS = ['chromium', 'iphone'];
const LOCALES = ['en-GB', 'nb-NO', 'sv-SE', 'da-DK', 'de-DE', 'es-ES', 'fr-FR', 'pt-BR'];
// Leaflet places markers and labels by coordinate, so they may meet.
const IGNORE = '.leaflet-map-pane, .leaflet-control-attribution';
const IN_VIEW = '.ui-dialog-actions button, #add-body [type=submit]';

/**
 * Findings that stand, with the reason. One that no longer occurs in a scene
 * it names fails the test, so the list cannot outlive what it excuses.
 * @type {{ scenes: string[], projects?: string[], locales?: string[], finding: RegExp, why: string }[]}
 */
const KNOWN = [
  {
    scenes: ['routes', 'areas'],
    projects: ['chromium'],
    finding: /^layout: section#list-column .* tall inside its padding/,
    why: 'the column runs the height of the map, however few entries it lists',
  },
];

const tap = (/** @type {Page} */ page, /** @type {string} */ selector) => page.locator(selector).first().click();

/** @returns {Scene} */
const view = (/** @type {string} */ name) => async page => {
  await page.evaluate(hash => { location.hash = hash; }, '#/' + name);
  await expect(page.locator({ settings: '.settings-index', history: '.history-card' }[name] ?? '.list-tab:visible, .ui-tab[aria-current]:visible').first()).toBeVisible();
};

/** @returns {Scene} */
const account = (/** @type {string} */ action = '') => async (page, phone) => {
  await view(phone ? 'settings' : 'places')(page, phone);
  if (!phone) await tap(page, '#auth-menu-btn');
  if (action) await tap(page, `${phone ? '.settings-nav' : '#auth-menu'} [data-action=${action}]`);
};

/** @param {string} name @param {...string} buttons pressed in turn @returns {Scene} */
const settings = (name, ...buttons) => async page => {
  await openSettings(page, name);
  for (const button of buttons) await tap(page, button);
};

/** @returns {Scene} */
const add = (/** @type {string} */ kind, catalogue = false) => async page => {
  await tap(page, '#map-add-btn:visible, #bar-add:visible');
  await tap(page, `#add-tabs [data-tab="${kind}"]`);
  if (!catalogue) return;
  await tap(page, '[data-view=catalog]:visible');
  await expect(page.locator('.catalog-list:visible > *').first()).toBeVisible();
};

/** @returns {Scene} */
const card = (/** @type {string} */ list, /** @type {string} */ selector, /** @type {string} */ then) => async (page, phone) => {
  await view(list)(page, phone);
  await tap(page, selector);
  await expect(page.locator(then).first()).toBeVisible();
};

/** @type {Record<string, Scene>} */
const SCENES = {
  'map': async () => {},
  'map menu': async page => page.locator('#map').click({ button: 'right', position: { x: 200, y: 300 } }),
  'map filters': async (page, phone) => {
    if (phone) return tap(page, '#map-filter-btn');
    await tap(page, '.panel-head[aria-controls="places-section"]');
    await tap(page, '.panel-head[aria-controls="routes-section"]');
  },
  'search': async (page, phone) => {
    if (phone) await tap(page, '#bar-search');
    await page.locator('input[type=search]:visible').first().fill('ca');
  },
  'place': card('places', '.place-card', '.leaflet-popup'),
  'edit place': async (page, phone) => {
    await SCENES.place(page, phone);
    await page.locator('.leaflet-popup').locator('.popup-edit').click();
  },
  'route': card('routes', '.route-card', '#route-edit-btn'),
  'edit route': async (page, phone) => {
    await SCENES.route(page, phone);
    await tap(page, '#route-edit-btn');
  },
  'places': view('places'),
  'areas': view('areas'),
  'routes': view('routes'),
  'history': view('history'),
  'settings page': view('settings'),
  'list filters': card('places', '#filter-btn', '#filter-btn'),
  'list view': card('places', '#view-btn', '#view-btn'),
  'account menu': account(),
  'settings': settings(''),
  'settings, general': settings('general'),
  'settings, appearance': settings('appearance'),
  'settings, map': settings('map'),
  'settings, lists': settings('lists'),
  'settings, account': settings('account'),
  'settings, security': settings('security'),
  'settings, backup': settings('backup'),
  'settings, server': settings('server'),
  'settings, users': settings('users'),
  'settings, new token': settings('security', '#s-token-open'),
  'categories': settings('lists', '#s-manage-cats'),
  'categories, open row': settings('lists', '#s-manage-cats', '.edit-row-open >> nth=0'),
  'categories, colors': settings('lists', '#s-manage-cats', '.edit-row-open >> nth=0', '.cat-color-btn'),
  'regions': settings('lists', '#s-manage-regions'),
  'regions, open row': settings('lists', '#s-manage-regions', '.edit-row-open >> nth=0'),
  'about': account('about'),
  'sign out': account('signout'),
  'add place': add('place'),
  'add route': add('route'),
  'add area': add('area'),
  'place catalogue': add('place', true),
  'route catalogue': add('route', true),
  'area catalogue': add('area', true),
};

/** @type {Record<string, Scene>} */
const SIGNED_OUT = {
  'sign in': async () => {},
  'without an account': async page => {
    await tap(page, '#signin-local');
    await expect(page.locator('.leaflet-container').first()).toBeVisible({ timeout: FIRST_LOAD_MS });
  },
};

/** @type {((options: { ignore?: string, inView?: string }) => string) | undefined} */
let appScan;
test.beforeAll(async () => {
  if (!process.env.CI && !fs.existsSync(SITE_AUDIT)) return;
  ({ appScan } = await import(pathToFileURL(SITE_AUDIT).href));
});

/** Loaded, drawn and done moving, so the scan reads the screen as it stays. */
async function settled(/** @type {Page} */ page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
    const ends = document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.allSettled(ends.map(a => a.finished));
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

// A label too long in one language can wait for the release: a push and a beta
// run the English layout only (scripts/e2e-scope.js).
for (const locale of LOCALES) {
  test.describe(locale, { tag: locale === 'en-GB' ? [] : '@release' }, () => {
    test.use({ locale });
    test('no label in the bar or in Settings is cut short', async ({ page, baseURL }, info) => {
      test.skip(!isPhone(info), 'only a phone is narrow enough to cut one');
      await fence(page, /** @type {string} */ (baseURL));
      await signIn(page);
      await expect(page.locator('html')).toHaveAttribute('lang', locale.slice(0, 2));
      const cut = async (/** @type {string} */ where, /** @type {string} */ labels) => {
        await expect(page.locator(labels).first()).toBeVisible();
        for (const width of [320, 360, 390, 414]) {
          await page.setViewportSize({ width, height: 800 });
          const short = await page.locator(labels).evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent));
          expect.soft(short, `${where} at ${width}px`).toEqual([]);
        }
      };
      await cut('the bar', '#bottom-bar span:visible');
      await page.setViewportSize({ width: 320, height: 800 });
      expect.soft(await page.locator('#bottom-bar').evaluate(bar => bar.scrollWidth - bar.clientWidth), 'the bar runs past a 320px screen').toBeLessThanOrEqual(0);
      for (const name of ['general', 'appearance', 'map']) {
        await openSettings(page, name);
        await cut(name, '.settings-row-text > *:visible');
        await page.goto('/#/places');
        await page.reload();
      }
    });
    for (const [name, open] of [...Object.entries(SCENES), ...Object.entries(SIGNED_OUT)]) {
      test(`${name} is laid out cleanly`, async ({ page, baseURL }, info) => {
        test.skip(!PROJECTS.includes(info.project.name), 'one desktop and one phone project cover both layouts');
        test.skip(!appScan, `no site-audit at ${SITE_AUDIT}`);
        await fence(page, /** @type {string} */ (baseURL));
        if (name in SCENES) {
          await signIn(page);
          await expect(page.locator('.leaflet-container').first()).toBeVisible();
        } else {
          await page.goto('/');
          await expect(page.locator('#signin-local')).toBeVisible({ timeout: FIRST_LOAD_MS });
        }
        await open(page, isPhone(info));
        await settled(page);

        const script = /** @type {NonNullable<typeof appScan>} */ (appScan)({ ignore: IGNORE, inView: IN_VIEW });
        const findings = /** @type {string[]} */ (await page.evaluate(script));
        const known = KNOWN.filter(k => k.scenes.includes(name)
          && (k.projects ?? PROJECTS).includes(info.project.name) && (k.locales ?? LOCALES).includes(locale));
        expect.soft(findings.filter(f => !known.some(k => k.finding.test(f))), 'new findings').toEqual([]);
        expect(known.filter(k => !findings.some(f => k.finding.test(f))).map(k => k.why), 'known findings that are gone: drop them from KNOWN').toEqual([]);
      });
    }
  });
}
