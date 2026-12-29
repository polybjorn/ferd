import { state } from '../core.js';
import { dataLayer } from '../store.js';
import { fetchCatalog } from '../places-list.js';
import { t } from '../i18n.js';
import { html } from '../view.js';
import { BrowseCatalog } from './browse-catalog.js';

// The catalogue cache is a loose field on the shared state. Read at call
// time: this module loads inside an import cycle with core.js, before
// `state` is initialised.
const catalogState = () => /** @type {any} */ (state);

// How close a place that did not come from the catalog has to be to an entry
// for a shared name or source to mean the same site.
const NEAR_KM = 2;

/** @param {any} e */
const primarySource = e => (Array.isArray(e.sources) ? e.sources[0] : null);

// False when either has no position.
/** @param {any} a @param {any} b */
function near(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos((a.lat + b.lat) / 2 * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371 <= NEAR_KM;
}

// The entries one place on the map stands for: by Wikidata ID, else by name,
// else by primary source. The source comes last because one article can cover
// two sites, so a place already matched by name says nothing about the other.
// A place with no from_catalog (added by hand, or the admin's own that was
// promoted to the catalog) has to be near the entry too.
/** @param {any} place @param {any[]} entries */
function entriesFor(place, entries) {
  const byId = entries.filter(e => place.wikidata && e.wikidata === place.wikidata);
  if (byId.length) return byId;
  const byName = entries.filter(e => (place.from_catalog && e.name === place.from_catalog)
    || (e.name === place.name && near(place, e)));
  if (byName.length) return byName;
  const sources = Array.isArray(place.sources) ? place.sources : [];
  return entries.filter(e => sources.includes(primarySource(e))
    && !(place.wikidata && e.wikidata)
    && (place.from_catalog || near(place, e)));
}

// Leave out the entries the map already has.
/** @param {any[]} raw */
function notYetImported(raw) {
  const entries = (raw || []).filter(Boolean);
  const had = new Set((state.places || []).flatMap((/** @type {any} */ p) => (p ? entriesFor(p, entries) : [])));
  return entries.filter(e => !had.has(e));
}

const offered = () => ({ entries: notYetImported(catalogState()._catalogCache), importable: true });

async function load() {
  const entries = /** @type {any} */ (await fetchCatalog());
  catalogState()._catalogCache = Array.isArray(entries) ? entries : [];
  return offered();
}

// _source is a server-side UI tag; the place schema rejects it. from_catalog
// lets the catalogue leave the place out when it opens again, and tells a
// later "Update from catalog" where it came from.
/** @param {any} e */
function importPlace(e) {
  const { _source, ...rest } = e;
  return dataLayer.createPlace({ ...rest, from_catalog: e.name });
}

// The entries on offer already leave out what the map has.
const have = () => false;

/** @param {{ onForm: () => void }} props */
export function Browse({ onForm }) {
  // The catalogue is cached, so opening it again shows it at once. Admin
  // mutations drop `_catalogCache` in renderAdminCatalog / picker / mgr.
  const cached = Array.isArray(catalogState()._catalogCache) ? offered() : null;
  const strings = { empty: (catalogState()._catalogCache || []).length ? t('browse.allImported') : t('browse.empty') };
  return html`<${BrowseCatalog} kind="place" strings=${strings} cached=${cached} load=${load} have=${have} importEntry=${importPlace} onForm=${onForm} />`;
}
