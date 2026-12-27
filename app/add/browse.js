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

// Hide entries the user has already imported. Tracked by from_catalog name
// and by primary source URL, so a catalog entry that was renamed since
// import (name changed, source stable) isn't offered again as a duplicate.
/** @param {any[]} raw */
function notYetImported(raw) {
  const names = new Set();
  const sources = new Set();
  (state.places || []).forEach((/** @type {any} */ p) => {
    if (!p || !p.from_catalog) return;
    names.add(p.from_catalog);
    (Array.isArray(p.sources) ? p.sources : []).forEach((/** @type {any} */ s) => {
      if (typeof s === 'string' && s.trim()) sources.add(s);
    });
  });
  return (raw || []).filter(e => {
    if (!e) return false;
    if (names.has(e.name)) return false;
    const primary = Array.isArray(e.sources) && e.sources[0];
    return !(primary && sources.has(primary));
  });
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
