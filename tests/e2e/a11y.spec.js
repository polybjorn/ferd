// Accessibility: axe-core on the map, Places, Routes, Settings and a place's
// edit form, in every theme and both modes. The target is no serious or
// critical violation (docs/architecture.md, Platform targets).
//
// The demo account only reads here, so the projects can share it. The theme
// is set on <html> with the view open: the account's synced theme would
// otherwise replace one set before load.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { fence, isPhone, signIn, dialog, openSettings } = require('./helpers');

// Independent read-only scans.
test.describe.configure({ mode: 'parallel' });

/** @typedef {import('@playwright/test').Page} Page */

const DEFAULT_THEME = 'nord';
const OTHER_THEMES = ['catppuccin', 'dracula', 'gruvbox', 'rose-pine', 'solarized', 'tokyo-night'];
const MODES = ['light', 'dark'];
// A theme changes nothing but colors, so past the default one only these can
// find something new.
const COLOR_RULES = ['color-contrast', 'link-in-text-block'];
// Axe reads contrast and roles from the DOM and computed styles, which the
// engines agree on; what differs is the layout. One desktop and one phone
// project cover both layouts at half the CPU of the theme scans in all four.
const SCAN_PROJECTS = ['chromium', 'iphone'];

const listTab = (/** @type {Page} */ page, /** @type {boolean} */ phone, /** @type {string} */ view) => (
  page.locator(phone ? `.list-tab[href="#/${view}"]` : `#tab-${view}`));

async function openList(/** @type {Page} */ page, /** @type {boolean} */ phone, /** @type {string} */ view) {
  if (phone) await page.locator('#bar-lists').click();
  const tab = listTab(page, phone, view);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-current', 'page');
  await expect(page.locator(view === 'places' ? '.place-card' : '.route-card').first()).toBeVisible();
  // Park the pointer off the tabs; the hovered views below cover them.
  await page.mouse.move(0, 0);
}

/**
 * The pointer stays on a tab after a click, and on a phone after a tap, so the
 * lists are scanned with it there too: a hover cue that dims the label fails
 * contrast. contrast marks the views where axe has to have judged some text;
 * it can tell none behind an open dialog.
 * @type {{ name: string, contrast?: boolean, open: (page: Page, phone: boolean) => Promise<void> }[]}
 */
const VIEWS = [
  { name: 'the map', contrast: true, open: async () => {} },
  { name: 'Places', contrast: true, open: (page, phone) => openList(page, phone, 'places') },
  { name: 'Edit place', open: async (page, phone) => {
    await openList(page, phone, 'places');
    await page.locator('.place-card').first().click();
    await page.locator('.leaflet-popup').getByRole('button', { name: 'Edit' }).click();
    await expect(dialog(page).locator('h2')).toHaveText('Edit place');
  } },
  { name: 'Routes', contrast: true, open: (page, phone) => openList(page, phone, 'routes') },
  { name: 'Settings', open: page => openSettings(page) },
  ...['places', 'routes'].flatMap(view => ['places', 'routes'].map(hovered => ({
    name: `the ${view} list with the ${hovered} tab hovered`,
    contrast: true,
    open: async (/** @type {Page} */ page, /** @type {boolean} */ phone) => {
      await openList(page, phone, view);
      await listTab(page, phone, hovered).hover();
    },
  }))),
];

/**
 * Scan the open view in each theme, both modes.
 * @param {Page} page @param {{ name: string, contrast?: boolean }} view
 * @param {string[]} themes @param {string[]} [rules] all of them when left out
 * @returns {Promise<string[]>} serious and critical violations, as "rule (n nodes)" lines
 */
async function scan(page, { name, contrast }, themes, rules) {
  const found = [];
  for (const theme of themes) {
    for (const mode of MODES) {
      const where = `${name} (${theme} ${mode})`;
      await page.evaluate(([t, m]) => {
        document.documentElement.dataset.theme = t;
        document.documentElement.dataset.mode = m;
      }, [theme, mode]);
      const axe = new AxeBuilder({ page });
      const result = await (rules ? axe.withRules(rules) : axe).analyze();
      found.push(...result.violations
        .filter(v => v.impact === 'serious' || v.impact === 'critical')
        .map(v => `${where}: ${v.id} [${v.impact}] on ${v.nodes.length} node(s), e.g. ${v.nodes[0].target.join(' ')} ${v.nodes[0].any[0]?.message ?? ''}`));
      // A rule that throws is reported as undecided, not as a violation.
      const judged = [...result.passes, ...result.violations].some(r => r.id === 'color-contrast' && r.nodes.length > 0);
      if (contrast && !judged) found.push(`${where}: axe judged the contrast of no text`);
    }
  }
  return found;
}

for (const view of VIEWS) {
  const open = async (/** @type {Page} */ page, /** @type {string | undefined} */ baseURL, /** @type {import('@playwright/test').TestInfo} */ info) => {
    test.skip(!SCAN_PROJECTS.includes(info.project.name), 'theme scans run in one desktop and one phone project');
    const fenced = await fence(page, /** @type {string} */ (baseURL));
    await signIn(page);
    // Color transitions would let axe read a half-way color as the contrast,
    // and axe's contrast rule throws on the plus-lighter blend Leaflet gives
    // its tiles. A constructed sheet, since style-src 'self' refuses a <style>.
    await page.evaluate(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; mix-blend-mode: normal !important; }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
    await expect(page.locator('.leaflet-container').first()).toBeVisible();
    await view.open(page, isPhone(info));
    return fenced;
  };

  test(`no serious or critical violations in ${view.name}`, async ({ page, baseURL }, info) => {
    const fenced = await open(page, baseURL, info);
    expect(await scan(page, view, [DEFAULT_THEME])).toEqual([]);
    expect(fenced.external).toEqual([]);
  });

  test(`no color too faint in any other theme in ${view.name}`, { tag: '@release' }, async ({ page, baseURL }, info) => {
    await open(page, baseURL, info);
    expect(await scan(page, view, OTHER_THEMES, COLOR_RULES)).toEqual([]);
  });
}

// The nav brand is the map's one h1. On your own map it repeats the app's
// name, so it is clipped out of view and left to screen readers.
test('the map names itself in one h1', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  if (isPhone(info)) await page.setViewportSize({ width: 320, height: 800 });
  await signIn(page);
  await expect(page.locator('.leaflet-container').first()).toBeVisible();
  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toHaveCount(1);
  await expect(h1).toHaveClass(/nav-brand/);
  await expect(page.locator('.nav-start')).toHaveCSS('clip-path', 'inset(50%)');
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

// The main element takes focus only from the skip link: focusable for good,
// it takes a clicked button's focus in Safari and closes an open menu.
test('the skip link focuses the main element, which lets go of focus after', async ({ page, baseURL }) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  await signIn(page, '#/places');
  await expect(page.locator('.place-card').first()).toBeVisible();
  const main = page.locator('#app');
  await expect(main).not.toHaveAttribute('tabindex');

  await page.locator('#skip-link').focus();
  await page.keyboard.press('Enter');
  await expect(main).toBeFocused();
  await expect(page).toHaveURL(/#\/places$/);
  await page.keyboard.press('Tab');
  await expect(main).not.toBeFocused();
  await expect(main).not.toHaveAttribute('tabindex');
  expect(fenced.errors).toEqual([]);
});

// site-audit's widths, split at the 600px phone breakpoint. The audit wants
// one visible h1 at each, and a phone hides the nav brand off the map and a
// route, so there each list names itself: the current Lists tab, or Settings.
const PHONE_WIDTHS = [320, 360, 390, 414, 600];
const WIDE_WIDTHS = [768, 900, 1024, 1280, 1440];
const PHONE_NAMES = /** @type {Record<string, RegExp>} */ ({
  places: /^Places$/, routes: /^Routes$/, areas: /^Areas$/, history: /^History$/, settings: /^Settings$/,
});

test('each view names itself in one visible h1 at every site-audit width', async ({ page, baseURL }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const phone = isPhone(info);
  await signIn(page);
  const views = ['map', 'places', 'routes', 'areas', 'history', 'settings'];
  const h1 = page.locator('h1:visible');
  for (const view of views) {
    await page.evaluate(v => { location.hash = v === 'map' ? '#/' : '#/' + v; }, view);
    for (const width of phone ? PHONE_WIDTHS : WIDE_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const at = `${view} at ${width}px`;
      if (!phone || view === 'map') {
        await expect(h1, at).toHaveClass(/nav-brand/);
      } else {
        await expect(h1, at).toHaveText(PHONE_NAMES[view]);
      }
      await expect(h1, at).toHaveCount(1);
    }
  }
  // Still on Settings: the h1 moves with the layout as the width crosses 600px.
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(h1).toHaveText(PHONE_NAMES.settings);
  await page.setViewportSize({ width: 768, height: 800 });
  // The count first: strict mode fails at once while Preact catches up.
  await expect(h1).toHaveCount(1);
  await expect(h1).toHaveClass(/nav-brand/);
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
