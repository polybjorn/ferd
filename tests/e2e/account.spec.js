// Account: changing the password, revoking sessions, and creating and revoking
// API tokens. A second session is
// a separate API request context signed in as the same account, so the
// browser page stays the one the test drives and the server's view of the
// other session is what the assertions read. Each test signs up its own
// account, since a password change and a revoke act on every session of it.
const { test, expect } = require('@playwright/test');
const { PASSWORD, fence, isPhone, signUp, dialog } = require('./helpers');

const NEW_PASSWORD = 'a-different-password-2';

/** Open Settings on its Account group, from the menu or the You page's sheet. */
async function openAccount(/** @type {import('@playwright/test').Page} */ page, /** @type {boolean} */ phone) {
  if (phone) {
    await page.locator('#bar-you').click();
    await page.locator('#you-gear').click();
    await page.getByRole('button', { name: 'Account', exact: true }).click();
  } else {
    await page.locator('#auth-menu-btn').click();
    await page.getByRole('menuitem', { name: 'Account' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Password' })).toBeVisible();
}

/** Sign in as the account in a request context of its own, as another device. */
async function otherSession(
  /** @type {import('@playwright/test').PlaywrightWorker | any} */ playwright,
  /** @type {string} */ baseURL,
  /** @type {string} */ username,
  /** @type {string} */ password,
  /** @type {string} */ agent,
) {
  const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'User-Agent': agent } });
  const res = await ctx.post('/api/login', { data: { username, password } });
  expect(res.ok(), `second login answered ${res.status()}`).toBe(true);
  return ctx;
}

async function authenticated(/** @type {import('@playwright/test').APIRequestContext} */ ctx) {
  return (await (await ctx.get('/api/state')).json()).authenticated;
}

test('changing the password signs out other sessions and keeps this one', async ({ page, baseURL, playwright }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const phone = isPhone(info);
  const username = await signUp(page, info);
  const other = await otherSession(playwright, /** @type {string} */ (baseURL), username, PASSWORD, 'E2E-other-device');
  expect(await authenticated(other)).toBe(true);

  await openAccount(page, phone);
  const current = page.getByLabel('Current password');
  const next = page.getByLabel('New password');
  const submit = page.getByRole('button', { name: 'Change password' });

  // A wrong current password is refused and nothing is signed out.
  await current.fill('not-the-password-1');
  await next.fill(NEW_PASSWORD);
  await submit.click();
  // The error first, so the server has answered before the note's absence counts.
  await expect(page.locator('.form-error.visible .ui-hint-error')).not.toBeEmpty();
  await expect(page.getByText('Password changed')).toBeHidden();
  expect(await authenticated(other), 'a refused change signs nobody out').toBe(true);

  await current.fill(PASSWORD);
  await next.fill(NEW_PASSWORD);
  await submit.click();
  await expect(page.getByText(/Password changed\. Other sessions on this account have been signed out/)).toBeVisible();
  await expect(current).toHaveValue('');
  await expect(next).toHaveValue('');

  expect(await authenticated(other), 'the other session is signed out').toBe(false);
  expect(await authenticated(page.request), 'this session stays signed in').toBe(true);

  // The old password no longer opens a session; the new one does.
  const old = await page.request.post('/api/login', { data: { username, password: PASSWORD } });
  expect(old.ok()).toBe(false);
  const fresh = await playwright.request.newContext({ baseURL });
  const login = await fresh.post('/api/login', { data: { username, password: NEW_PASSWORD } });
  expect(login.ok(), `login with the new password answered ${login.status()}`).toBe(true);

  await other.dispose();
  await fresh.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('revoking one session signs that device out and drops its row', async ({ page, baseURL, playwright }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const phone = isPhone(info);
  const username = await signUp(page, info);
  const other = await otherSession(playwright, /** @type {string} */ (baseURL), username, PASSWORD, 'E2E-other-device');

  await openAccount(page, phone);
  await page.getByRole('button', { name: 'Security' }).click();
  await expect(page.getByRole('heading', { name: 'Active sessions' })).toBeVisible();
  const rows = page.locator('.session-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'This device' })).toHaveCount(1);
  // The current session offers no Revoke button, so one button is the other device's.
  const revoke = page.getByRole('button', { name: 'Revoke', exact: true });
  await expect(revoke).toHaveCount(1);

  await revoke.click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('This device');
  expect(await authenticated(other), 'the revoked device is signed out').toBe(false);
  expect(await authenticated(page.request), 'this device is not').toBe(true);

  await other.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('signing out others keeps this session after a confirmation', async ({ page, baseURL, playwright }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const phone = isPhone(info);
  const username = await signUp(page, info);
  const first = await otherSession(playwright, /** @type {string} */ (baseURL), username, PASSWORD, 'E2E-first-device');
  const second = await otherSession(playwright, /** @type {string} */ (baseURL), username, PASSWORD, 'E2E-second-device');

  await openAccount(page, phone);
  await page.getByRole('button', { name: 'Security' }).click();
  await expect(page.locator('.session-row')).toHaveCount(3);

  await page.getByRole('button', { name: 'Sign out others' }).click();
  const confirm = dialog(page);
  await expect(confirm.locator('h2')).toHaveText('Sign out other sessions?');
  // Cancelling leaves every session in place.
  await confirm.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.ui-dialog[open]').filter({ hasText: 'Sign out other sessions?' })).toHaveCount(0);
  expect(await authenticated(first)).toBe(true);

  await page.getByRole('button', { name: 'Sign out others' }).click();
  await dialog(page).getByRole('button', { name: 'Sign out others' }).click();
  await expect(page.locator('.session-row')).toHaveCount(1);
  expect(await authenticated(first)).toBe(false);
  expect(await authenticated(second)).toBe(false);
  expect(await authenticated(page.request)).toBe(true);

  await first.dispose();
  await second.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});

test('a read-only token reads, a full one writes, and a revoked one does neither', async ({ page, baseURL, playwright }, info) => {
  const fenced = await fence(page, /** @type {string} */ (baseURL));
  const phone = isPhone(info);
  await signUp(page, info);
  await openAccount(page, phone);
  await page.getByRole('button', { name: 'Security' }).click();
  await expect(page.locator('#s-tokens')).toHaveText('No tokens.');

  /** Create a token through the form and return a client that uses only it. */
  const create = async (/** @type {string} */ name, /** @type {string} */ scope, /** @type {string} */ expiry) => {
    const value = page.locator('#s-token-value');
    const before = await value.count() ? await value.inputValue() : '';
    await page.locator('#s-token-name').fill(name);
    await page.locator('#s-token-form').getByText(scope, { exact: true }).click();
    await page.locator('#s-token-form').getByText(expiry, { exact: true }).click();
    await page.locator('#s-token-create').click();
    await expect(value).not.toHaveValue(before);
    return playwright.request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${await value.inputValue()}` } });
  };
  const write = (/** @type {import('@playwright/test').APIRequestContext} */ ctx, /** @type {string} */ id) => ctx.post('/api/sync/batch', {
    data: { changes: [{ kind: 'place', id, op: 'put', data: { name: `Place ${id}`, lat: 59.43, lon: 5.11 } }] },
  });
  const places = async () => (await (await page.request.get('/api/places')).json()).map((/** @type {{ id: string }} */ p) => p.id);

  const reader = await create('E2E reader', 'Read-only', 'Never');
  const row = (/** @type {string} */ name) => page.locator('#s-tokens .session-row').filter({ hasText: name });
  await expect(row('E2E reader')).toContainText('Read-only');
  await expect(row('E2E reader')).toContainText('no expiry');
  const writer = await create('E2E writer', 'Full access', '30 days');
  await expect(row('E2E writer')).toContainText('Full access');
  await expect(row('E2E writer')).toContainText(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));

  expect((await reader.get('/api/places')).status()).toBe(200);
  expect((await write(reader, 'a0000001')).status(), 'a read-only token cannot write').toBe(403);
  expect(await places()).toEqual([]);
  expect((await write(writer, 'a0000002')).status()).toBe(200);
  expect(await places()).toEqual(['a0000002']);

  // Cancelling keeps the token working.
  await row('E2E writer').getByRole('button', { name: 'Revoke' }).click();
  await expect(dialog(page).locator('h2')).toHaveText('Revoke token');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.ui-dialog[open]').filter({ hasText: 'stops working immediately' })).toHaveCount(0);
  expect((await writer.get('/api/places')).status()).toBe(200);

  await row('E2E writer').getByRole('button', { name: 'Revoke' }).click();
  await dialog(page).getByRole('button', { name: 'Revoke', exact: true }).click();
  await expect(row('E2E writer')).toHaveCount(0);
  await expect(row('E2E reader')).toBeVisible();
  expect((await writer.get('/api/places')).status(), 'the revoked token is refused').toBe(401);
  expect((await write(writer, 'a0000003')).status()).toBe(401);
  expect((await reader.get('/api/places')).status(), 'the other token still works').toBe(200);

  await reader.dispose();
  await writer.dispose();
  expect(fenced.external).toEqual([]);
  expect(fenced.errors).toEqual([]);
});
