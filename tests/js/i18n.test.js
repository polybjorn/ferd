'use strict';
// The string table against the code that uses it: a key a view asks for must
// exist, and a key nothing mentions is dead weight.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '..', '..', 'app');
const files = fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.js') && !/^(i18n(-[\w-]+)?|languages)\.js$/.test(f));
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
  assert.equal(t('catalog.pickerLoadFailed', { message: 'x' }), 'Could not load catalog: x');
  assert.equal(t('regions.clearWarning', { count: 1 }), '1 route will lose its region');
  assert.equal(t('regions.clearWarning', { count: 2 }), '2 routes will lose their region');
  assert.equal(t('popup.areaPlaces', { count: 1, done: 0 }), '1 place, 0 visited');
  assert.equal(t('popup.areaPlaces', { count: 14, done: 9 }), '14 places, 9 visited');
  assert.equal(t('popup.areaRoutes', { count: 1, done: 0 }), '1 route, 0 completed');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.deepEqual(tx('categories.slugPreview', { slug: 'S' }), ['Will be saved as slug ', 'S', '.']);
});

test('a language table falls back to English per key, and the browser tag picks the table', async () => {
  const { t, setLanguage, language, matchLanguage } = await load();
  try {
    await setLanguage('nb');
    assert.equal(language(), 'nb');
    assert.equal(t('settings.general.language'), 'Språk');
    assert.equal(t('categories.clearWarning', { count: 1 }), '1 element mister kategorien sin');
    assert.equal(t('categories.clearWarning', { count: 2 }), '2 elementer mister kategorien sin');
    assert.equal(t('no.such.key'), 'no.such.key');
    assert.equal(matchLanguage('nb-NO'), 'nb');
    assert.equal(matchLanguage('nn'), 'nb');
    assert.equal(matchLanguage('en-GB'), 'en');
    assert.equal(matchLanguage('tlh'), 'en');
    assert.equal(matchLanguage(undefined), 'en');
    await setLanguage('tlh');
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

// A table against English: no key English lacks, the same {slot} names on the
// keys it has, and for each plural the forms its own language needs (Polish
// has few and many, which English lacks). Returns the problems; `complete`
// adds the keys it lacks.
const slots = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
function problems(code, table, en, complete) {
  const out = [];
  const keys = Object.keys(table);
  const enBases = new Set(Object.keys(en).filter(k => FORM.test(k)).map(base));
  const needed = new Set(new Intl.PluralRules(code).resolvedOptions().pluralCategories.concat('other'));
  // The English text a key's slots are held to: a plural form reads English's `other`.
  const model = k => en[k] ?? (FORM.test(k) && enBases.has(base(k)) ? en[base(k) + '.other'] : undefined);
  out.push(...keys.filter(k => model(k) === undefined).map(k => 'unknown key ' + k));
  out.push(...keys.filter(k => model(k) !== undefined && slots(table[k]) !== slots(model(k))).map(k => 'wrong slots in ' + k));
  const plurals = new Set(keys.filter(k => FORM.test(k)).map(base));
  for (const b of plurals) {
    const have = keys.filter(k => base(k) === b && k !== b).map(k => k.slice(b.length + 1));
    if (have.length !== needed.size || !have.every(f => needed.has(f))) out.push('wrong plural forms for ' + b);
  }
  if (complete) {
    out.push(...Object.keys(en).filter(k => !FORM.test(k) && !(k in table)).map(k => 'lacks ' + k));
    out.push(...[...enBases].filter(b => !plurals.has(b)).map(b => 'lacks ' + b));
  }
  return out;
}

// Norwegian is complete. Another table may lack keys, which read English.
test('every language table matches the English keys, slots and plurals', async () => {
  const { stringKeys, stringTable, LANGUAGES } = await load();
  const en = await stringTable('en');
  const codes = LANGUAGES.map(([code]) => code).filter(code => code !== 'en');
  assert.ok(codes.includes('nb'));
  assert.deepEqual(Object.keys(en), stringKeys());
  for (const code of codes) {
    assert.deepEqual(problems(code, await stringTable(code), en, code === 'nb'), [], code);
  }
});

test('the table check flags what it must', async () => {
  const { stringTable } = await load();
  const en = await stringTable('en');
  const one = { 'common.close': 'x' };
  assert.deepEqual(problems('pl', one, en, false), []);
  assert.ok(problems('pl', one, en, true).length > 100);
  assert.deepEqual(problems('pl', { nope: 'x' }, en, false), ['unknown key nope']);
  assert.deepEqual(problems('pl', { 'catalog.pickerLoadFailed': 'x' }, en, false), ['wrong slots in catalog.pickerLoadFailed']);
  assert.deepEqual(problems('pl', { 'regions.clearWarning.one': '{count} a', 'regions.clearWarning.other': '{count} b' }, en, false),
    ['wrong plural forms for regions.clearWarning']);
});

// The registry is generated from the app/i18n-<tag>.js files.
test('app/languages.js is current and names every table file', () => {
  const gen = require('../../scripts/gen-languages.js');
  assert.equal(fs.readFileSync(gen.OUT, 'utf8'), gen.render(), 'run node scripts/gen-languages.js');
  const tags = fs.readdirSync(dir).map(f => /^i18n-([\w-]+)\.js$/.exec(f)).filter(Boolean).map(m => m[1]);
  assert.ok(tags.includes('nb'));
  for (const tag of tags) assert.ok(gen.render().includes(`'${tag}':`), tag);
});

test('a table file names itself and exports its table', async () => {
  for (const f of fs.readdirSync(dir).filter(f => /^i18n-[\w-]+\.js$/.test(f))) {
    const mod = await import(path.join(dir, f));
    assert.equal(typeof mod.NAME, 'string', f);
    assert.ok(mod.NAME.length > 0, f);
    assert.equal(typeof mod.TABLE, 'object', f);
  }
});

test('a tag matches exactly, then by primary language, going through the browser list in order', async () => {
  const i18n = await load();
  i18n.registerTable('pt-BR', {});
  i18n.registerTable('pt', {});
  i18n.registerTable('zz-AA', {});
  try {
    assert.equal(i18n.matchLanguage('pt-BR'), 'pt-BR');
    assert.equal(i18n.matchLanguage('pt-br'), 'pt-BR');
    assert.equal(i18n.matchLanguage('pt_BR'), 'pt-BR');
    assert.equal(i18n.matchLanguage('pt-PT'), 'pt');
    assert.equal(i18n.matchLanguage('zz-AA'), 'zz-AA');
    assert.equal(i18n.matchLanguage('zz'), 'en');
    assert.equal(i18n.matchLanguage('constructor'), 'en');
    assert.equal(i18n.findLanguage('tlh'), null);
    assert.equal(i18n.pickLanguage(['tlh-US', 'pt-PT', 'nb']), 'pt');
    assert.equal(i18n.pickLanguage(['tlh', 'nn', 'pt']), 'nb');
    assert.equal(i18n.pickLanguage(['en-GB', 'nb']), 'en');
    assert.equal(i18n.pickLanguage(['tlh', 'vo']), 'en');
    assert.equal(i18n.pickLanguage([]), 'en');
    assert.equal(i18n.pickLanguage(undefined), 'en');
  } finally {
    await i18n.setLanguage('en');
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

test('a saved language wins, and without one the whole browser list is read', async () => {
  const { matchLanguage, pickLanguage } = await load();
  const m = /^(function getLanguage\(\) \{[\s\S]*?^\})$/m.exec(require('./app-source'));
  assert.ok(m, 'getLanguage not found in app/');
  let saved = '';
  // `language` names another table than the list, so reading only it shows.
  const ctx = { getPref: (_key, def) => saved || def, matchLanguage, pickLanguage, navigator: { language: 'en', languages: ['de', 'nb'] } };
  vm.createContext(ctx);
  vm.runInContext(m[1], ctx);
  assert.equal(ctx.getLanguage(), 'de');
  saved = 'fr';
  assert.equal(ctx.getLanguage(), 'fr');
});
