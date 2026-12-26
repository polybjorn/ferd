// Admin: what the user list does to somebody else's account. The demo account
// is the server's only admin and every project shares it, so each test
// promotes an account of its own and acts only on a member it signed up. The
// instance-wide switches (registration, publishing) stay untouched: other
// tests are signing up while this one runs.
const { test, expect } = require('@playwright/test');
const { USER, PASSWORD, FIRST_LOAD_MS, fence, isPhone, signUp, dialog } = require('./helpers');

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

async function openAdmin(/** @type {Page} */ page, /** @type {boolean} */ phone) {
  await page.locator(phone ? '#bar-you' : '#auth-menu-btn').click();
  if (phone) await page.locator('#you-gear').click();
  await page.locator(phone ? '.account-sheet [data-action=admin]' : '#auth-menu [data-action=admin]').click();
  await expect(page.locator('#s-admin-users .user-row').first()).toBeVisible();
}

/** Press a row's action and confirm it in the dialog named `title`. */
async function act(/** @type {Page} */ page, /** @type {import('@playwright/test').Locator} */ row, /** @type {string} */ name, /** @type {string} */ title, /** @type {string} */ confirm) {
  await row.locator(`[data-act=${name}]`).click();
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

  await openAdmin(page, isPhone(info));
  // An admin cannot demote or delete themselves from the list.
  const self = page.locator(`.user-row[data-uname="${admin}"]`);
  await expect(self).toBeVisible();
  await expect(self.locator('[data-act=role], [data-act=delete]')).toHaveCount(0);
  await expect(page.locator('#s-admin-stats .stat-card')).toHaveCount(6);

  const row = page.locator(`.user-row[data-uname="${name}"]`);
  const group = (/** @type {string} */ title) => page.locator('.user-group').filter({ has: page.locator('.user-group-h', { hasText: title }) });
  await expect(group('Members').locator(row)).toBeVisible();

  // Backing out of the confirm changes nothing.
  await row.locator('[data-act=role]').click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page).locator('h2')).not.toHaveText(`Promote ${name}`);
  expect((await member.get('/api/admin/users')).status()).toBe(403);

  await act(page, row, 'role', `Promote ${name}`, 'Promote');
  await expect(group('Admins').locator(row)).toBeVisible();
  expect((await member.get('/api/admin/users')).status(), 'the promoted member reads the list').toBe(200);

  // Publishing is closed to members by default, so the map goes public while
  // its owner is an admin.
  expect((await member.post('/api/me/publish', { data: { published: true } })).ok()).toBe(true);
  await act(page, row, 'role', `Demote ${name}`, 'Demote');
  await expect(group('Members').locator(row)).toBeVisible();
  expect((await member.get('/api/admin/users')).status(), 'demoting takes it away again').toBe(403);

  await expect(row).toContainText('Public');
  const publicPlaces = `/api/u/${name}/places`;
  expect((await page.request.get(publicPlaces)).status()).toBe(200);
  await act(page, row, 'unpublish', `Force unpublish ${name}`, 'Unpublish');
  await expect(row.locator('[data-act=unpublish]')).toHaveCount(0);
  await expect(row).not.toContainText('Public');
  expect((await page.request.get(publicPlaces)).status(), 'the public map is gone').toBe(404);

  expect((await authState(member)).authenticated).toBe(true);
  await act(page, row, 'revoke', `Revoke sessions for ${name}`, 'Revoke');
  await expect(row.locator('[data-act=revoke]')).toHaveCount(0);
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

  await openAdmin(page, isPhone(info));
  const row = page.locator(`.user-row[data-uname="${admin}-d"]`);
  await act(page, row, 'delete', `Delete user ${admin}-d`, 'Delete user');
  await expect(row).toHaveCount(0);
  await expect(page.locator(`.user-row[data-uname="${admin}-k"]`)).toBeVisible();

  expect((await authState(doomed)).authenticated, 'its session is gone').toBe(false);
  const login = await doomed.post('/api/login', { data: { username: `${admin}-d`, password: PASSWORD } });
  expect(login.ok(), 'it cannot sign in again').toBe(false);
  expect((await authState(kept)).authenticated, 'the other member is untouched').toBe(true);

  await doomed.dispose();
  await kept.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
