// A tile server that takes connections and never answers. Chrome holds
// low-priority requests back while ten or more others are under way, the
// worker's tile requests outlive the page that asked for them, and ui.js runs
// before the app's modules: if ui.js is one of those held back, Ferd does not
// start until the tiles time out, also offline with every file on the device.
const net = require('node:net');
const { test, expect } = require('@playwright/test');
const { signUp } = require('./helpers');

// One port per test worker, known before the browser starts with it.
const PORT = 20000 + (process.pid % 20000);
let connections = 0;
const sockets = /** @type {Set<import('node:net').Socket>} */ (new Set());
const stalled = net.createServer(socket => {
  connections++;
  sockets.add(socket);
  socket.on('error', () => { /* the browser gave up on it */ });
});

test.use({
  serviceWorkers: 'allow',
  launchOptions: { args: [`--host-resolver-rules=MAP * 127.0.0.1:${PORT} , EXCLUDE 127.0.0.1`] },
});
test.skip(({ browserName }) => browserName !== 'chromium', 'the resolver rule and the hold-back are Chromium\'s');

test.beforeAll(() => new Promise((resolve, reject) => {
  stalled.once('error', reject);
  stalled.listen(PORT, '127.0.0.1', () => resolve(undefined));
}));
test.afterAll(() => {
  for (const socket of sockets) socket.destroy();
  stalled.close();
});

test('Ferd starts while the tile server hangs, online and offline', async ({ page, context }, info) => {
  await signUp(page, info);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The load event waits for the tiles; the app must not.
  const reload = () => page.reload({ waitUntil: 'commit' });
  const started = () => expect(page.locator('#map-add-btn:visible, #bar-add:visible')).toBeVisible();
  await reload();
  await started();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(() => connections).toBeGreaterThanOrEqual(10);

  await reload();
  await started();

  await context.setOffline(true);
  await reload();
  await started();
});
