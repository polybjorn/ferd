const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../webview-check.js'), 'utf8');

const AGENTS = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 Version/15.6 Mobile Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/15.4 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 9; SM-G950F) AppleWebKit/537.36 Chrome/88.0 Mobile Safari/537.36',
};

// The device whose steps show, or null when the notice stays hidden.
function shownFor({ layers = true, supports, userAgent = AGENTS.mac, maxTouchPoints = 0 }) {
  const notice = { hidden: true };
  let device = null;
  const window = layers ? { CSSLayerBlockRule: function () {} } : {};
  const HTMLScriptElement = supports ? { supports } : {};
  const document = {
    getElementById: () => notice,
    querySelector: (selector) => ({ set hidden(value) { if (!value) device = selector.match(/data-device="(\w+)"/)[1]; } }),
  };
  vm.runInNewContext(SOURCE, { window, HTMLScriptElement, document, navigator: { userAgent, maxTouchPoints } });
  return notice.hidden ? null : device;
}

test('a browser that can start the app sees no notice', () => {
  assert.equal(shownFor({ supports: (type) => type === 'importmap' }), null);
});

test('a browser without cascade layers sees the notice', () => {
  assert.equal(shownFor({ layers: false, supports: () => true }), 'other');
});

test('a browser without import maps sees the notice', () => {
  assert.equal(shownFor({ supports: (type) => type === 'module' }), 'other');
});

test('a browser that cannot say what it supports sees the notice', () => {
  assert.equal(shownFor({}), 'other');
});

test('the steps match the device', () => {
  assert.equal(shownFor({ userAgent: AGENTS.iphone }), 'ios');
  assert.equal(shownFor({ userAgent: AGENTS.mac, maxTouchPoints: 5 }), 'ios');
  assert.equal(shownFor({ userAgent: AGENTS.android }), 'android');
  assert.equal(shownFor({ userAgent: AGENTS.mac }), 'other');
});

test('the page has steps for every device', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  const devices = [...html.matchAll(/data-device="(\w+)" hidden/g)].map((m) => m[1]);
  assert.deepEqual(devices, ['ios', 'android', 'other']);
});
