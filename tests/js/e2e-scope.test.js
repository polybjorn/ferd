'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { decide, decideAudit, CATALOG_TESTS, RELEASE_TESTS, PUSH_BROWSERS, BETA_BROWSERS } = require('../../scripts/e2e-scope.js');

const main = 'refs/heads/main';
const code = ['app/bar-motion.js', 'CHANGELOG.md'];
const release = ['CHANGELOG.md', 'VERSION', 'changelog.d/x.added.md'];

/** @param {Partial<Parameters<typeof decide>[0]>} s */
const scope = s => {
  const { run, grep, skip, projects } = decide({ event: 'push', ref: main, changed: code, commit: code, prPassed: false, pushPassed: false, ...s });
  return run ? { grep, skip, projects } : null;
};
const nothing = null;
const everything = { grep: undefined, skip: undefined, projects: undefined };
const quick = { grep: undefined, skip: RELEASE_TESTS, projects: PUSH_BROWSERS };

test('a merge skips a commit that passed on its pull request, and only that', () => {
  assert.equal(scope({ prPassed: true }), nothing);
  assert.deepEqual(scope({ prPassed: false }), quick);
  assert.deepEqual(scope({ event: 'pull_request', prPassed: true }), quick);
});

test('Markdown and unit tests alone run nothing', () => {
  for (const event of ['pull_request', 'push']) {
    assert.equal(scope({ event, changed: ['CHANGELOG.md', 'docs/pwa.md', 'changelog.d/498.fixed.md'] }), nothing);
    assert.equal(scope({ event, changed: ['tests/js/browse-match.test.js', 'tests/test_shipped_catalog.py'] }), nothing);
  }
});

test('catalog data runs only the catalog tests', () => {
  const changed = ['catalog.json', 'catalog-areas.json', 'docs/catalog.md', 'tests/test_shipped_catalog.py'];
  assert.deepEqual(scope({ changed }), { ...quick, grep: CATALOG_TESTS });
});

test('code, styles and translations leave out the release tests and two browsers', () => {
  for (const file of ['app/app.css', 'app/i18n-de.js', 'index.html', 'sw.js', 'tools/ferd_api/gpx.py',
    'tests/e2e/places.spec.js', '.forgejo/workflows/ci.yml', 'catalog.json.bak']) {
    assert.deepEqual(scope({ changed: [file, 'catalog.json'] }), quick, file);
  }
});

test('a release commit, a change under every test, and an unknown range run everything', () => {
  assert.deepEqual(scope({ changed: release }), everything);
  for (const file of ['vendor/preact/preact.js', 'tests/e2e/layout.spec.js', 'tests/e2e/a11y.spec.js', 'tests/e2e/helpers.js',
    'tests/e2e/server.py', 'playwright.config.js', 'package-lock.json', 'scripts/e2e-scope.js']) {
    assert.deepEqual(scope({ changed: ['app/core.js', file] }), everything, file);
  }
  assert.deepEqual(scope({ changed: [] }), everything);
  assert.deepEqual(scope({ changed: null }), everything);
});

test('a stable tag runs everything unless its own commit already did on main', () => {
  const ref = 'refs/tags/v2.3.0';
  assert.equal(scope({ ref, commit: release, pushPassed: true }), nothing);
  assert.deepEqual(scope({ ref, commit: release }), everything);
  for (const commit of [code, ['CHANGELOG.md'], ['catalog.json'], [], null]) {
    // An empty or unreadable diff says nothing about what main ran.
    assert.deepEqual(scope({ ref, commit, pushPassed: true, prPassed: true }), everything, String(commit));
  }
});

test('a beta tag runs the browsers main left out, or all of them when main ran less', () => {
  const ref = 'refs/tags/v2.3.0-beta.1';
  const all = { grep: undefined, skip: RELEASE_TESTS, projects: undefined };
  assert.deepEqual(scope({ ref, pushPassed: true }), { ...all, projects: BETA_BROWSERS });
  assert.deepEqual(scope({ ref }), all);
  for (const commit of [['CHANGELOG.md'], ['catalog.json']]) {
    assert.deepEqual(scope({ ref, commit, pushPassed: true }), all, String(commit));
  }
  assert.equal(scope({ ref, commit: ['vendor/preact/preact.js'], pushPassed: true }), nothing);
});

test('the audit runs when a change can reach its pages', () => {
  const audit = (/** @type {object} */ s) => decideAudit({ event: 'push', ref: main, changed: code, commit: code, prPassed: false, pushPassed: false, ...s }).run;
  for (const event of ['pull_request', 'push']) {
    for (const file of ['index.html', 'app/app.css', 'tools/ferd_api/gpx.py', 'tests/e2e/server.py', 'site-audit.json',
      'scripts/lighthouse-gate.js', 'VERSION', '.forgejo/workflows/ci.yml']) {
      assert.equal(audit({ event, changed: ['docs/pwa.md', file] }), true, file);
    }
    for (const changed of [[], null]) assert.equal(audit({ event, changed }), true);
    assert.equal(audit({ event, changed: ['android/app/build.gradle.kts', 'tests/e2e/places.spec.js', 'catalog.json', 'README.md'] }), false);
  }
  assert.equal(audit({ prPassed: true }), false);
  assert.equal(audit({ event: 'pull_request', prPassed: true }), true);
  for (const ref of ['refs/tags/v2.3.0', 'refs/tags/v2.3.0-beta.1']) {
    assert.equal(audit({ ref, changed: null, pushPassed: true }), false);
    assert.equal(audit({ ref, changed: null }), true);
  }
});

test('the filters still name specs, tags and browsers that exist', () => {
  const dir = path.join(__dirname, '..', 'e2e');
  const specs = readdirSync(dir);
  for (const part of CATALOG_TESTS.split('|')) assert.ok(specs.some(f => f.includes(part)), part);
  for (const spec of ['layout.spec.js', 'a11y.spec.js']) assert.ok(readFileSync(path.join(dir, spec), 'utf8').includes(`'${RELEASE_TESTS}'`), spec);
  const config = readFileSync(path.join(__dirname, '..', '..', 'playwright.config.js'), 'utf8');
  const names = [...config.matchAll(/^\s*\{?\s*name: '([a-z]+)'/gm)].map(m => m[1]).sort();
  assert.deepEqual(`${PUSH_BROWSERS} ${BETA_BROWSERS}`.split(' ').sort(), names);
});
