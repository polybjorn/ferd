// Admin: what the user list does to somebody else's account. The demo account
// is the server's only admin and every project shares it, so each test
// promotes an account of its own and acts only on a member it signed up. The
// instance-wide switches (registration, publishing) stay untouched: other
// tests are signing up while this one runs.
const { test, expect } = require('@playwright/test');
const { USER, PASSWORD, FIRST_LOAD_MS, fence, signUp, dialog, openSettings } = require('./helpers');

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').APIRequestContext} Api */

/** Sign up as an account the demo admin then promotes. */
async function signUpAdmin(/** @type {Page} */ page, /** @type {import('@playwright/test').TestInfo} */ info, /** @type {any} */ playwright) {
  const username = await signUp(page, info);
  const demo = await playwright.request.newContext({ baseURL: info.project.use.baseURL || new URL(page.url()).origin });
  const login = await demo.post('/api/login', { data: { username: USER, password: PASSWORD } });
  expect(login.ok(), `demo login answered ${login.status()}`).toBe(true);
  const { users } = await (await demo.get('/api/admin/users')).json();
  const own = users.find((/** @type {{ username: string }} */ u) => u.username === username);
  const role = await demo.post(`/api/admin/users/${own.id}/role`, { data: { is_admin: true } });
  expect(role.ok(), `promote answered ${role.status()}`).toBe(true);
  await demo.dispose();
  await page.reload();
  await expect(page.locator('#auth-menu-btn:visible, #bar-add:visible')).toBeVisible({ timeout: FIRST_LOAD_MS });
  return username;
}

/** A member signed in on a device of its own. */
async function newMember(/** @type {any} */ playwright, /** @type {Page} */ page, /** @type {string} */ username) {
  const ctx = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  const res = await ctx.post('/api/register', { data: { username, password: PASSWORD } });
  expect(res.ok(), `register answered ${res.status()}`).toBe(true);
  return /** @type {Api} */ (ctx);
}

async function openUsers(/** @type {Page} */ page) {
  await openSettings(page, 'users');
  await expect(page.locator('#s-admin-users .account-row').first()).toBeVisible();
}

/** Open a row's menu and return its items. */
async function openMenu(/** @type {Page} */ page, /** @type {import('@playwright/test').Locator} */ row) {
  // A scroll closes an open menu, and the event for one the click itself
  // caused can arrive after the menu opened.
  await row.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await row.locator('.settings-dots').click();
  const items = page.locator('.context-menu').getByRole('menuitem');
  await expect(items.first()).toBeVisible();
  return items;
}

/** Close the row menu and leave Settings open. */
async function closeMenu(/** @type {Page} */ page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('.context-menu')).toHaveCount(0);
  await expect(page.locator('#s-admin-users')).toBeVisible();
}

/** Pick an action from a row's menu and confirm it in the dialog named `title`. */
async function act(/** @type {Page} */ page, /** @type {import('@playwright/test').Locator} */ row, /** @type {string} */ name, /** @type {string} */ title, /** @type {string} */ confirm) {
  await (await openMenu(page, row)).filter({ hasText: name }).click();
  await expect(dialog(page).locator('h2')).toHaveText(title);
  await dialog(page).getByRole('button', { name: confirm, exact: true }).click();
}

const authState = async (/** @type {Api} */ ctx) => (await ctx.get('/api/state')).json();

test('an admin changes a role, unpublishes a map and signs a member out', async ({ page, baseURL, playwright }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const admin = await signUpAdmin(page, info, playwright);
  const name = `${admin}-m`;
  const member = await newMember(playwright, page, name);
  expect((await member.get('/api/admin/users')).status(), 'a member is refused the user list').toBe(403);

  await openUsers(page);
  // An admin cannot demote or delete themselves from the list.
  const self = page.locator(`.account-row[data-uname="${admin}"]`);
  await expect(self).toBeVisible();
  await expect(self).toContainText('Admin');
  await expect(await openMenu(page, self)).toHaveText(['Sign out everywhere']);
  await closeMenu(page);

  const row = page.locator(`.account-row[data-uname="${name}"]`);
  await expect(row).toBeVisible();
  await expect(row).not.toContainText('Admin');

  // Backing out of the confirm changes nothing.
  await (await openMenu(page, row)).filter({ hasText: 'Promote' }).click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page).locator('h2')).not.toHaveText(`Promote ${name}`);
  expect((await member.get('/api/admin/users')).status()).toBe(403);

  await act(page, row, 'Promote', `Promote ${name}`, 'Promote');
  await expect(row).toContainText('Admin');
  expect((await member.get('/api/admin/users')).status(), 'the promoted member reads the list').toBe(200);

  // Publishing is closed to members by default, so the map goes public while
  // its owner is an admin.
  expect((await member.post('/api/me/publish', { data: { published: true } })).ok()).toBe(true);
  await act(page, row, 'Demote', `Demote ${name}`, 'Demote');
  await expect(row).not.toContainText('Admin');
  expect((await member.get('/api/admin/users')).status(), 'demoting takes it away again').toBe(403);

  await expect(row).toContainText('Public map');
  const publicPlaces = `/api/u/${name}/places`;
  expect((await page.request.get(publicPlaces)).status()).toBe(200);
  await act(page, row, 'Unpublish', `Force unpublish ${name}`, 'Unpublish');
  await expect(row).not.toContainText('Public map');
  expect((await page.request.get(publicPlaces)).status(), 'the public map is gone').toBe(404);

  expect((await authState(member)).authenticated).toBe(true);
  await act(page, row, 'Sign out everywhere', `Sign out ${name} everywhere`, 'Sign out everywhere');
  await expect(row).not.toContainText('session');
  await expect(await openMenu(page, row)).toHaveText(['Promote', 'Delete']);
  await closeMenu(page);
  expect((await authState(member)).authenticated, 'the member is signed out').toBe(false);
  expect((await authState(page.request)).authenticated, 'the admin is not').toBe(true);

  await member.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('deleting a member removes that account and no other', async ({ page, baseURL, playwright }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const admin = await signUpAdmin(page, info, playwright);
  const doomed = await newMember(playwright, page, `${admin}-d`);
  const kept = await newMember(playwright, page, `${admin}-k`);

  await openUsers(page);
  const row = page.locator(`.account-row[data-uname="${admin}-d"]`);
  await act(page, row, 'Delete', `Delete user ${admin}-d`, 'Delete user');
  await expect(row).toHaveCount(0);
  await expect(page.locator(`.account-row[data-uname="${admin}-k"]`)).toBeVisible();

  expect((await authState(doomed)).authenticated, 'its session is gone').toBe(false);
  const login = await doomed.post('/api/login', { data: { username: `${admin}-d`, password: PASSWORD } });
  expect(login.ok(), 'it cannot sign in again').toBe(false);
  expect((await authState(kept)).authenticated, 'the other member is untouched').toBe(true);

  await doomed.dispose();
  await kept.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
