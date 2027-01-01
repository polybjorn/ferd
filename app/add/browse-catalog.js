import { displayCategory } from '../core.js';
import { fetchJson, hasServer } from '../server.js';
import { collectTags, tagsInclude } from '../tags.js';
import { wireFilterPopover } from '../map/index.js';
import { closeModal } from '../modal.js';
import { enhanceSelectsIn, openConfirmModal } from '../select.js';
import { t, compareNames } from '../i18n.js';
import { compareCountries, countryShown, useCountryNames } from '../countries.js';
import { ErrorBox, html, useEffect, useRef, useState } from '../view.js';

/**
 * An entry of catalog-routes.json or catalog-areas.json: an OpenStreetMap
 * relation and the metadata written for it. The geometry is not in the file.
 * @typedef {object} CatalogRelation
 * @property {string} name
 * @property {number} relation OSM relation ID
 * @property {string} country
 * @property {string} [local_name]
 * @property {string} [note]
 * @property {string} [image]
 * @property {string[]} [sources]
 */
/**
 * @typedef {object} RelationCatalog
 * @property {CatalogRelation[]} entries
 * @property {boolean} importable false when the server has no Overpass endpoint
 */
/**
 * What the catalogue view lists. `importable` false shows the entries without
 * a way to pick them.
 * @typedef {{ entries: any[], importable: boolean }} Catalog
 */

/**
 * The catalog from the server, or without one the bundled file listed with
 * nothing to pick, since nothing can fetch the geometry.
 * @param {string} file the bundled catalog, read when there is no server
 * @param {() => Promise<RelationCatalog>} get the server's list
 * @returns {Promise<RelationCatalog>}
 */
export function fetchCatalog(file, get) {
  if (!hasServer()) {
    return fetchJson(file, []).then(arr => ({ entries: Array.isArray(arr) ? arr : [], importable: false }));
  }
  return get();
}

// Above this many, adding asks first.
const CONFIRM_FROM = 10;
// Rows drawn at a time: a phone pays for each one.
const PAGE = 200;

/** @param {any} e */
const metaOf = e => [e.category && displayCategory(e.category), countryShown(e.country, e.country_code)].filter(Boolean).join(', ');
/** @param {any} e */
const sourceOf = e => (Array.isArray(e.sources) ? e.sources.find((/** @type {any} */ s) => typeof s === 'string' && s.trim()) : null);

/**
 * The filter dimensions the entries on offer have values for, so no list
 * holds a value without a row.
 * @param {any[]} entries
 */
function filterDimensions(entries) {
  const distinct = (/** @type {string} */ key) => /** @type {string[]} */ ([...new Set(entries.map(e => e[key]).filter(Boolean))]);
  const categories = distinct('category').sort((a, b) => compareNames(displayCategory(a), displayCategory(b)));
  const countries = distinct('country').sort(compareCountries);
  const tags = /** @type {string[]} */ (collectTags(entries));
  return [
    { key: 'category', label: t('form.category'), values: categories.length > 1 ? categories : [], show: displayCategory },
    { key: 'country', label: t('form.country'), values: countries.length > 1 ? countries : [], show: countryShown },
    { key: 'tag', label: t('browse.tag'), values: tags, show: (/** @type {string} */ x) => x },
  ].filter(d => d.values.length);
}

const EXTERNAL = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`;

/** @param {{ onForm: () => void }} props */
const BackToForm = ({ onForm }) => html`<button type="button" class="ui-button ui-button-quiet catalog-back" data-view="form"
  title=${t('add.toForm')} aria-label=${t('add.toForm')} onClick=${onForm}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>`;

/**
 * @param {{ kind: string, entries: any[], importable: boolean,
 *   have: (e: any) => boolean, importEntry: (e: any) => Promise<any>,
 *   after?: () => () => void, onForm: () => void }} props
 */
function CatalogList({ kind, entries, importable, have, importEntry, after, onForm }) {
  const [f, setF] = useState(/** @type {Record<string, string>} */ ({ q: '', category: 'all', country: 'all', tag: 'all' }));
  const [checked, setChecked] = useState(/** @type {Set<number>} */ (new Set()));
  // Entries added from this view, so a second try after a partial failure
  // does not add them again.
  const [added, setAdded] = useState(/** @type {Set<number>} */ (new Set()));
  const [progress, setProgress] = useState(/** @type {{ n: number, total: number } | null} */ (null));
  const [error, setError] = useState('');
  const [shown, setShown] = useState(PAGE);
  const filters = useRef(/** @type {any} */ ({}));
  const tools = useRef(/** @type {HTMLDivElement | null} */ (null));
  const list = useRef(/** @type {HTMLDivElement | null} */ (null));
  useCountryNames();
  const dims = filterDimensions(entries);
  const id = (/** @type {string} */ part) => `browse-${kind}-${part}`;

  // Left scrolled down, a new result would open partway through.
  const toTop = () => { setShown(PAGE); if (list.current) list.current.scrollTop = 0; };

  // The loading view held the focused button, and it is gone once the list draws.
  useEffect(() => {
    if (document.activeElement !== document.body) return;
    /** @type {HTMLElement | null | undefined} */ (tools.current?.querySelector('[data-view]'))?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!dims.length || !tools.current) return;
    enhanceSelectsIn(tools.current);
    /** @param {string} part */
    const el = part => /** @type {HTMLElement | null} */ (document.getElementById(id(part)));
    wireFilterPopover({
      btn: el('filter-btn'),
      clear: el('clear'),
      sels: /** @type {import('../map/map-panel.js').ValueElement[]} */ (dims.map(d => el(d.key))),
      keyById: Object.fromEntries(dims.map(d => [id(d.key), d.key])),
      filters: filters.current, searchInput: el('filter'), searchKey: 'q',
      onApply: () => { toTop(); setF((/** @type {any} */ prev) => ({ ...prev, ...filters.current })); },
    });
  }, []);

  const rows = entries.map((e, i) => ({ e, i, had: added.has(i) || have(e) }));
  const q = f.q.trim().toLowerCase();
  const visible = rows.filter(({ e }) => {
    if (q && ![e.name || t('common.unnamed'), metaOf(e), (e.note || '').trim()].join(' ').toLowerCase().includes(q)) return false;
    if (f.category !== 'all' && e.category !== f.category) return false;
    if (f.country !== 'all' && e.country !== f.country) return false;
    return f.tag === 'all' || tagsInclude(e.tags, f.tag);
  });
  const blocked = importable ? '' : t(hasServer() ? 'browse.cannotAdd' : 'browse.needsServer');
  const lastDrawn = visible.length > shown ? visible[shown - 1].i : -1;
  useEffect(() => {
    const last = list.current && list.current.lastElementChild;
    if (lastDrawn < 0 || !last) return undefined;
    // Two list heights ahead, so the rows are there before the scroll is.
    const near = new IntersectionObserver(seen => {
      if (seen[seen.length - 1].isIntersecting) setShown(shown + PAGE);
    }, { root: list.current, rootMargin: '0px 0px 200% 0px' });
    near.observe(last);
    return () => near.disconnect();
  }, [shown, lastDrawn]);
  const pickable = visible.filter(r => !r.had);
  const allPicked = pickable.length > 0 && pickable.every(({ i }) => checked.has(i));

  /** @param {number[]} idxs @param {boolean} on */
  const pick = (idxs, on) => setChecked((/** @type {Set<number>} */ prev) => {
    const next = new Set(prev);
    idxs.forEach(i => { if (on) next.add(i); else next.delete(i); });
    return next;
  });

  const runImport = async () => {
    const picked = [...checked].sort((a, b) => a - b);
    if (!picked.length) return;
    if (picked.length >= CONFIRM_FROM
      && !await openConfirmModal({ title: t('browse.confirmTitle', { count: picked.length }), confirmLabel: t('common.add') })) return;
    setError('');
    const finish = after ? after() : null;
    const errors = /** @type {string[]} */ ([]);
    const landed = /** @type {number[]} */ ([]);
    for (const [n, i] of picked.entries()) {
      setProgress({ n: n + 1, total: picked.length });
      try {
        await importEntry(entries[i]);
        landed.push(i);
      } catch (err) {
        errors.push((entries[i].name || '?') + ': ' + /** @type {Error} */ (err).message);
      }
    }
    setProgress(null);
    pick(landed, false);
    setAdded((/** @type {Set<number>} */ prev) => new Set([...prev, ...landed]));
    if (errors.length) { setError(t('browse.someFailed', { failed: errors.length, total: picked.length, errors: errors.join('; ') })); return; }
    // Adding takes a while. A dialog closed meanwhile has nothing left to
    // close, and one showing another form may hold typed text.
    if (!tools.current || !tools.current.isConnected || tools.current.closest('[hidden]')) return;
    closeModal();
    if (finish) finish();
  };

  /** @param {Event} e */
  const onSearch = e => { const text = /** @type {HTMLInputElement} */ (e.currentTarget).value; toTop(); setF((/** @type {any} */ prev) => ({ ...prev, q: text })); };

  return html`<div class="ui-dialog-body">
      <div class="catalog-tools" ref=${tools}>
        <${BackToForm} onForm=${onForm} />
        <div class="ui-field"><input type="text" id=${id('filter')} aria-label=${t('common.filter')} placeholder=${t('common.filter')} onInput=${dims.length ? undefined : onSearch} /></div>
        ${dims.length > 0 && html`<div class="filter-dropdown ui-menu-anchor">
          <button type="button" class="filter-btn" id=${id('filter-btn')} aria-expanded="false" aria-controls=${id('filter-popover')}>${t('browse.filters')}</button>
          <div class="filter-popover ui-popover ui-menu-end" id=${id('filter-popover')} role="group" aria-label=${t('browse.filters')} hidden>
            ${dims.map(d => html`<div class="ui-field" key=${d.key}><select id=${id(d.key)}><option value="all" data-list-label=${t('mapFilter.all')}>${d.label}</option>
              ${d.values.map(v => html`<option key=${v} value=${v}>${d.show(v)}</option>`)}</select></div>`)}
            <button type="button" class="filter-clear" id=${id('clear')}>${t('browse.clearFilters')}</button>
          </div>
        </div>`}
      </div>
      <div id=${`browse-${kind}s-list`} ref=${list} class="catalog-list">
        ${blocked && html`<div class="catalog-blocked" key="blocked"><p class="ui-hint">${blocked}</p></div>`}
        ${visible.slice(0, shown).map(({ e, i, had }) => {
          const name = e.name || t('common.unnamed');
          const note = (e.note || '').trim();
          const src = sourceOf(e);
          const meta = metaOf(e);
          return html`<label class="catalog-row" key=${i} data-relation=${e.relation}>
            ${importable && html`<input type="checkbox" class="ui-check" aria-label=${[name, meta].filter(Boolean).join(', ')} checked=${had || checked.has(i)} disabled=${had || !!progress}
              onChange=${(/** @type {Event} */ ev) => pick([i], /** @type {HTMLInputElement} */ (ev.currentTarget).checked)} />`}
            <span class="catalog-text">
              <span class="catalog-name" title=${name}>${name}</span>
              ${(meta || note) && html`<span class="catalog-note">${[meta, note].filter(Boolean).join('. ')}</span>`}
            </span>
            ${had && html`<span class="catalog-meta">${t('browseCatalog.imported')}</span>`}
            ${src && html`<a href=${src} target="_blank" rel="noopener" class="row-src" title=${t('browse.source')} aria-label=${`${t('browse.source')}: ${name}`} onClick=${(/** @type {Event} */ ev) => ev.stopPropagation()}>${EXTERNAL}</a>`}
          </label>`;
        })}
      </div>
      <${ErrorBox} id=${id('error')} msg=${error} />
    </div>
    ${importable && html`<div class="ui-dialog-actions">
      <button type="button" class="ui-button" disabled=${!pickable.length || !!progress}
        onClick=${() => pick(pickable.map(r => r.i), !allPicked)}>${allPicked ? t('browse.clearSelection') : t('browse.selectAll')}</button>
      <span class="action-spacer"></span>
      <button type="button" class="ui-button ui-button-primary" id=${id('add')} disabled=${!checked.size || !!progress} onClick=${runImport}>${
        progress ? t('browse.adding', progress) : checked.size ? t('browse.addCount', { count: checked.size }) : t('browse.addSelected')}</button>
    </div>`}`;
}

/**
 * The catalogue view of the Add dialog for one kind.
 * @param {{ kind: 'place' | 'route' | 'area',
 *   strings: { empty: string },
 *   cached?: Catalog | null,
 *   load: () => Promise<Catalog>,
 *   have: (e: any) => boolean,
 *   importEntry: (e: any) => Promise<any>,
 *   after?: () => () => void,
 *   onForm: () => void }} props `after` runs before the import and returns the
 *   step to take once it has landed and the dialog closed. `cached` shows at
 *   once, without the loading line.
 */
export function BrowseCatalog({ kind, strings, cached, load, have, importEntry, after, onForm }) {
  const [res, setRes] = useState(/** @type {{ cat?: Catalog, error?: string }} */ (cached ? { cat: cached } : {}));
  useEffect(() => {
    if (res.cat) return;
    load()
      .then(cat => setRes({ cat }))
      .catch((/** @type {Error} */ err) => setRes({ error: err.message }));
  }, []);
  if (res.cat && res.cat.entries.length) {
    return html`<${CatalogList} kind=${kind} entries=${res.cat.entries} importable=${res.cat.importable}
      have=${have} importEntry=${importEntry} after=${after} onForm=${onForm} />`;
  }
  return html`<div class="ui-dialog-body">
      <div class="catalog-tools"><${BackToForm} onForm=${onForm} /></div>
      ${res.error ? html`<${ErrorBox} id=${`browse-${kind}-error`} msg=${res.error} />`
        : html`<p class="ui-hint">${res.cat ? strings.empty : t('browse.loading')}</p>`}
    </div>`;
}
