'use strict';
// cleanMarkup is what the `ferd` Trusted Types policy hands back for markup,
// so it is the one gate between attribution strings and the DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const load = () => import(path.join(__dirname, '..', '..', 'app', 'trusted-types.js'));

test('the shipped map credits pass unchanged', async () => {
  const { cleanMarkup } = await load();
  for (const credit of [
    '&copy; <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
    '<a href="https://www.earthdata.nasa.gov/data/instruments/srtm">NASA SRTM</a>',
    '&copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)',
  ]) assert.equal(cleanMarkup(credit), credit);
});

test('script, handlers and script URLs do not survive', async () => {
  const { cleanMarkup } = await load();
  assert.equal(cleanMarkup('<script>alert(1)</script>x'), '&lt;script&gt;alert(1)&lt;/script&gt;x');
  assert.equal(cleanMarkup('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(cleanMarkup('<a href="https://x" onclick="alert(1)">x</a>'), '<a href="https://x">x</a>');
  assert.equal(cleanMarkup('<a href="javascript:alert(1)">x</a>'), '<a>x</a>');
  assert.equal(cleanMarkup('<a href=" &#106;avascript:alert(1)">x</a>'), '<a>x</a>');
  assert.equal(cleanMarkup('<a title=\'a"b\'>x</a>'), '<a title="a&quot;b">x</a>');
  assert.equal(cleanMarkup('<svg><g/onload=alert(1)>'), '&lt;svg&gt;&lt;g/onload=alert(1)&gt;');
  assert.equal(cleanMarkup('a < b & c'), 'a &lt; b &amp; c');
});

test('without Trusted Types the helpers hand back plain strings', async () => {
  const { trustedHtml, trustedScriptUrl } = await load();
  assert.equal(trustedHtml('<b onclick="x()">b</b>'), '<b>b</b>');
  assert.equal(trustedScriptUrl('/sw.js'), '/sw.js');
});
