'use strict';
// The string table against the code that uses it: a key a view asks for must
// exist, and a key nothing mentions is dead weight.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '..', '..', 'app');
const files = fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.js') && !/^i18n(-\w+)?\.js$/.test(f));
const source = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');

const FORM = /\.(zero|one|two|few|many|other)$/;
const base = key => key.replace(FORM, '');
const load = () => import(path.join(dir, 'i18n.js'));

test('every key a view asks for is in the table', async () => {
  const { stringKeys } = await load();
  const known = new Set(stringKeys().map(base));
  const asked = [...source.matchAll(/\bt[x]?\('([\w.]+)'/g)].map(m => m[1]);
  assert.ok(asked.length > 100, 'found few t() calls: ' + asked.length);
  const missing = asked.filter(k => !known.has(k));
  assert.deepEqual(missing, []);
});

test('every key in the table is used by a view', async () => {
  const { stringKeys } = await load();
  const unused = [...new Set(stringKeys().map(base))].filter(k => !k.startsWith('err.') && !source.includes("'" + k + "'"));
  assert.deepEqual(unused, []);
});

// apiError() builds err.<code> keys at run time, so no view names them. The
// codes docs/api.md lists are the ones the server sends.
test('every API error code the docs list has an err.* key', async () => {
  const { stringKeys } = await load();
  const doc = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'api.md'), 'utf8');
  const line = doc.split('\n').find(l => l.startsWith('- Errors are'));
  const codes = [...line.matchAll(/`([a-z_]+(?:\.[a-z_]+)?)`/g)].map(m => m[1]).filter(c => c !== 'error' && c !== 'code');
  assert.ok(codes.length >= 8, 'found few codes: ' + codes);
  assert.deepEqual(codes.filter(c => !stringKeys().includes('err.' + c)), []);
});

test('t fills slots and picks the plural by count', async () => {
  const { t, tx } = await load();
  assert.equal(t('common.failed', { message: 'x' }), 'Failed: x');
  assert.equal(t('regions.clearWarning', { count: 1 }), '1 route will lose its region');
  assert.equal(t('regions.clearWarning', { count: 2 }), '2 routes will lose their region');
  assert.equal(t('areas.placesStat', { count: 1, done: 0 }), '1 place, 0 visited');
  assert.equal(t('areas.placesStat', { count: 14, done: 9 }), '14 places, 9 visited');
  assert.equal(t('areas.routesStat', { count: 1, done: 0 }), '1 route, 0 completed');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.deepEqual(tx('categories.slugPreview', { slug: 'S' }), ['Will be saved as slug ', 'S', '.']);
});

test('a language table falls back to English per key, and the browser tag picks the table', async () => {
  const { t, setLanguage, language, matchLanguage } = await load();
  try {
    await setLanguage('nb');
    assert.equal(language(), 'nb');
    assert.equal(t('settings.general.language'), 'Språk');
    assert.equal(t('categories.clearWarning', { count: 1 }), '1 sted mister kategorien sin');
    assert.equal(t('categories.clearWarning', { count: 2 }), '2 steder mister kategorien sin');
    assert.equal(t('no.such.key'), 'no.such.key');
    assert.equal(matchLanguage('nb-NO'), 'nb');
    assert.equal(matchLanguage('nn'), 'nb');
    assert.equal(matchLanguage('en-GB'), 'en');
    assert.equal(matchLanguage('de-DE'), 'en');
    assert.equal(matchLanguage(undefined), 'en');
    await setLanguage('fr');
    assert.equal(language(), 'en');
  } finally {
    await setLanguage('en');
  }
});

test('numbers and unit labels follow the active language', async () => {
  const i18n = await load();
  const app = require('./app-source');
  const fn = name => {
    const m = new RegExp(`^(function ${name}\\([^)]*\\) \\{[\\s\\S]*?^\\})$`, 'm').exec(app);
    assert.ok(m, name + ' not found in app/');
    return m[1];
  };
  const ctx = { language: i18n.language, t: i18n.t, isImperial: () => false };
  vm.createContext(ctx);
  vm.runInContext([fn('grpNum'), fn('formatDistance'), fn('formatElevation')].join('\n'), ctx);
  try {
    assert.equal(ctx.grpNum(7340.9, 1), '7,340.9');
    assert.equal(ctx.formatDistance(7340900), '7,340.9 km');
    await i18n.setLanguage('nb');
    assert.equal(ctx.grpNum(7340.9, 1), '7 340,9');
    assert.equal(ctx.formatElevation(1234), '1 234 m');
  } finally {
    await i18n.setLanguage('en');
  }
});

// Every table but English against English: the same keys, no extras, the same
// {slot} names per key, and a .one/.other pair wherever English has one.
test('every language table matches the English keys, slots and plurals', async () => {
  const { stringKeys, stringTable, LANGUAGES } = await load();
  const en = await stringTable('en');
  const slots = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
  const codes = LANGUAGES.map(([code]) => code).filter(code => code !== 'en');
  assert.ok(codes.includes('nb'));
  assert.deepEqual(Object.keys(en), stringKeys());
  for (const code of codes) {
    const table = await stringTable(code);
    const missing = stringKeys().filter(k => !(k in table));
    const extra = Object.keys(table).filter(k => !(k in en));
    assert.deepEqual(missing, [], code + ' lacks keys');
    assert.deepEqual(extra, [], code + ' has keys English lacks');
    const mismatched = stringKeys().filter(k => slots(table[k]) !== slots(en[k]));
    assert.deepEqual(mismatched, [], code + ' slot names differ');
    const pairs = t => new Set(Object.keys(t).filter(k => FORM.test(k)).map(base));
    // Each plural key carries the forms its own language needs, plus .other.
    const needed = new Set(new Intl.PluralRules(code).resolvedOptions().pluralCategories.concat('other'));
    const wrong = [...pairs(table)].filter(b => {
      const have = Object.keys(table).filter(k => base(k) === b && k !== b).map(k => k.slice(b.length + 1));
      return have.length !== needed.size || !have.every(f => needed.has(f));
    });
    assert.deepEqual(wrong, [], code + ' has a plural without the forms it needs');
    assert.deepEqual([...pairs(table)].sort(), [...pairs(en)].sort());
  }
});

test('a language with more plural forms picks each one', async () => {
  const i18n = await load();
  i18n.registerTable('pl', {
    'x.one': '{count} plik',
    'x.few': '{count} pliki',
    'x.many': '{count} plików',
    'x.other': '{count} pliku',
  });
  try {
    await i18n.setLanguage('pl');
    assert.equal(i18n.t('x', { count: 1 }), '1 plik');
    assert.equal(i18n.t('x', { count: 2 }), '2 pliki');
    assert.equal(i18n.t('x', { count: 5 }), '5 plików');
    assert.equal(i18n.t('x', { count: 22 }), '22 pliki');
    assert.equal(i18n.t('x', { count: 1.5 }), '1.5 pliku');
    // A key the table lacks reads English, by English rules.
    assert.equal(i18n.t('account.importedRoutes', { count: 22 }), '22 routes');
    assert.equal(i18n.t('account.importedRoutes', { count: 1 }), '1 route');
  } finally {
    await i18n.setLanguage('en');
  }
});

test('imported counts read right with one place and one route', async () => {
  const { t, setLanguage } = await load();
  const list = (p, r) => [t('account.importedPlaces', { count: p }), t('account.importedRoutes', { count: r })].join(', ');
  assert.equal(list(1, 1), '1 place, 1 route');
  await setLanguage('nb');
  try { assert.equal(list(1, 1), '1 sted, 1 rute'); } finally { await setLanguage('en'); }
});

test('the import log line takes a pre-pluralised list', async () => {
  const { t, setLanguage } = await load();
  assert.equal(t('logs.imported', { actor: 'ann', list: '1 place, 2 routes' }), 'ann imported 1 place, 2 routes');
  await setLanguage('nb');
  try { assert.equal(t('logs.imported', { actor: 'ann', list: '1 sted, 2 ruter' }), 'ann importerte 1 sted, 2 ruter'); } finally { await setLanguage('en'); }
});
