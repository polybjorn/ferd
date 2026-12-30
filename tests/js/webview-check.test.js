const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../webview-check.js'), 'utf8');

function noticeHidden({ layers = true, supports }) {
  const notice = { hidden: true };
  const window = layers ? { CSSLayerBlockRule: function () {} } : {};
  const HTMLScriptElement = supports ? { supports } : {};
  vm.runInNewContext(SOURCE, { window, HTMLScriptElement, document: { getElementById: () => notice } });
  return notice.hidden;
}

test('a browser that can start the app sees no notice', () => {
  assert.equal(noticeHidden({ supports: (type) => type === 'importmap' }), true);
});

test('a browser without cascade layers sees the notice', () => {
  assert.equal(noticeHidden({ layers: false, supports: () => true }), false);
});

test('a browser without import maps sees the notice', () => {
  assert.equal(noticeHidden({ supports: (type) => type === 'module' }), false);
});

test('a browser that cannot say what it supports sees the notice', () => {
  assert.equal(noticeHidden({}), false);
});
