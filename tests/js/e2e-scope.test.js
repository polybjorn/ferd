'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { decide, CATALOG_TESTS, SKIPPED_LOCALES } = require('../../scripts/e2e-scope.js');

const main = 'refs/heads/main';
const code = ['app/bar-motion.js', 'CHANGELOG.md'];

test('a merge skips a commit that passed on its pull request', () => {
  assert.equal(decide({ event: 'push', ref: main, changed: code, prState: 'success' }).run, false);
});

test('a merge runs when the pull request result is missing, failed or still pending', () => {
  for (const prState of [null, 'failure', 'pending', 'cancelled']) {
    assert.equal(decide({ event: 'push', ref: main, changed: code, prState }).run, true, String(prState));
  }
});

test('a change to Markdown alone skips, on a pull request or a push', () => {
  for (const event of ['pull_request', 'push']) {
    assert.equal(decide({ event, ref: main, changed: ['CHANGELOG.md', 'docs/pwa.md', 'changelog.d/498.fixed.md'], prState: null }).run, false);
  }
});

const pr = (/** @type {string[] | null} */ changed) => {
  const { run, grep, skip } = decide({ event: 'pull_request', ref: main, changed, prState: null });
  return { run, grep, skip };
};
const everything = { run: true, grep: undefined, skip: undefined };

test('unit tests alone skip', () => {
  assert.equal(pr(['tests/js/browse-match.test.js', 'tests/test_shipped_catalog.py']).run, false);
});

test('catalog data runs only the catalog tests', () => {
  const only = { run: true, grep: CATALOG_TESTS, skip: undefined };
  assert.deepEqual(pr(['catalog.json', 'catalog-areas.json', 'docs/catalog.md', 'tests/test_shipped_catalog.py']), only);
});

test('code runs every test, with the layout in two languages', () => {
  const two = { run: true, grep: undefined, skip: SKIPPED_LOCALES };
  assert.deepEqual(pr(code), two);
  assert.deepEqual(pr(['app/map/index.js', 'tools/ferd_api/gpx.py', 'catalog.json']), two);
});

test('anything else, an empty range or an unreadable one runs everything', () => {
  for (const file of ['app/app.css', 'app/i18n.js', 'app/i18n-de.js', 'app/languages.js', 'index.html', 'sw.js',
    'vendor/preact/preact.js', 'tests/e2e/layout.spec.js', 'tests/e2e/server.py', 'playwright.config.js',
    'package-lock.json', '.forgejo/workflows/ci.yml', 'catalog.json.bak']) {
    assert.deepEqual(pr(['app/core.js', 'catalog.json', file]), everything, file);
  }
  assert.deepEqual(pr([]), everything);
  assert.deepEqual(pr(null), everything);
});

test('the filters still name specs and languages that exist', () => {
  const dir = path.join(__dirname, '..', 'e2e');
  const specs = readdirSync(dir);
  for (const part of CATALOG_TESTS.split('|')) assert.ok(specs.some(f => f.includes(part)), part);
  const layout = readFileSync(path.join(dir, 'layout.spec.js'), 'utf8');
  for (const locale of SKIPPED_LOCALES.split('|')) assert.ok(layout.includes(`'${locale}'`), locale);
});

test('a tag always runs', () => {
  const ref = 'refs/tags/v2.0.0';
  for (const file of ['CHANGELOG.md', 'catalog.json', 'app/core.js']) {
    const { run, grep, skip } = decide({ event: 'push', ref, changed: [file], prState: 'success' });
    assert.deepEqual({ run, grep, skip }, everything, file);
  }
});
