import { setActiveTab, setCrumb, state } from './core.js';
import { historyEnabled, listsHash, placesEnabled, routesEnabled } from './prefs.js';
import { cleanupMap, homeMapMounted, renderUnifiedMap, showTrailDetail } from './map/index.js';
import { DIALOG_STYLES, LIST_STYLES, withStyles } from './lazy-open.js';
import { AppError, html, mountPage, unmountPage } from './view.js';
import { synced } from './store.js';
import { closeListColumn, dropListColumn, listColumnOpen, prepareListColumn } from './list-column.js';
import { t } from './i18n.js';

/** @param {string} type @param {string} slug */
export function focusHash(type, slug) { return '#/' + type + '/' + slug; }

/** @param {string} hash */
export function parseFocus(hash) {
  const base = hash.split('?')[0];
  if (base.startsWith('#/place/')) {
    const slug = decodeURIComponent(base.slice('#/place/'.length));
    const place = (state.places || []).find(p => p._slug === slug || p.name === slug);
    return { type: 'place', name: place ? place.name : slug, slug: (place && place._slug) || slug };
  }
  if (base.startsWith('#/route/')) {
    const slug = decodeURIComponent(base.slice('#/route/'.length));
    if (state.manifest && state.manifest.regions) {
      for (const r of state.manifest.regions) {
        for (const route of r.routes) {
          if (route._slug === slug || route.key === slug) return { type: 'route', name: route.key };
        }
      }
    }
    return { type: 'route', name: slug };
  }
  // Legacy: #/?focus=type:id
  const q = hash.split('?')[1];
  if (q) {
    const params = new URLSearchParams(q);
    const focus = params.get('focus');
    if (focus) {
      const colon = focus.indexOf(':');
      if (colon !== -1) return { type: focus.slice(0, colon), name: decodeURIComponent(focus.slice(colon + 1)) };
    }
  }
  return null;
}

// Bumped on every navigation. A list page arrives through import(), so a
// second hash change can land before the first page's code does; without this
// the late page would mount over the one the user is on.
let navSeq = 0;

/**
 * Mounts a list page once its module is in, unless another navigation began meanwhile.
 * @param {() => Promise<any>} load @param {number} seq
 * @param {(mod: any) => any} mount
 */
async function mountLazy(load, seq, mount) {
  const mod = await load();
  if (seq !== navSeq) return;
  return mount(mod);
}

export function router() {
  const seq = ++navSeq;
  unmountPage();
  const navActions = document.getElementById('nav-actions');
  if (navActions) navActions.replaceChildren();
  const hash = location.hash || '#/';
  const base = hash.split('?')[0];
  const onMap = base === '#/' || base === '#' || base === '#/map';
  // A later sync may have brought the data since.
  if (state.dataMissing && synced()) state.dataMissing = false;
  if (state.dataMissing && !['#/settings', '#/you'].includes(base)) {
    dropListColumn();
    cleanupMap();
    setActiveTab(onMap ? 'map' : base.split('/')[1], 'error');
    setCrumb('');
    mountPage(html`<${AppError} msg=${t('app.loadFailed')} />`);
    return;
  }
  if (onMap && state._navByHash && listColumnOpen() && homeMapMounted() && !parseFocus(hash)) { closeListColumn(); return; }
  if (!['#/places', '#/routes', '#/areas', '#/history'].includes(base)) dropListColumn();
  if (base.startsWith('#/place/') || base.startsWith('#/route/')) return renderUnifiedMap(parseFocus(hash));
  if (onMap) return renderUnifiedMap(parseFocus(hash));
  // Replaced rather than pushed, so Back skips the step to the tab.
  if (base === '#/lists') { location.replace(listsHash()); return; }
  if (base === '#/places') {
    if (!placesEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('places', t('lists.places'));
    return mountLazy(() => withStyles(import('./places/places-page.js'), LIST_STYLES, DIALOG_STYLES), seq, m => m.renderPlacesIndex());
  }
  if (base === '#/routes') {
    if (!routesEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('routes', t('lists.routes'));
    return mountLazy(() => withStyles(import('./routes/routes-page.js'), LIST_STYLES, DIALOG_STYLES), seq, m => m.renderTrailsIndex());
  }
  if (base.startsWith('#/routes/route/')) {
    if (!routesEnabled()) { location.hash = '#/'; return; }
    const key = decodeURIComponent(base.replace('#/routes/route/', ''));
    return showTrailDetail(key);
  }
  if (base === '#/areas') {
    if (!placesEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('areas', t('lists.areas'));
    return mountLazy(() => withStyles(import('./areas/areas-page.js'), LIST_STYLES, DIALOG_STYLES), seq, m => m.renderAreasIndex());
  }
  if (base === '#/settings') return mountLazy(() => withStyles(import('./settings/settings-page.js'), LIST_STYLES, DIALOG_STYLES), seq, m => m.renderSettingsPage());
  // An address from before Settings had its own page.
  if (base === '#/you') { location.replace('#/settings'); return; }
  if (base === '#/history') {
    if (!historyEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('history', t('history.title'));
    return mountLazy(() => withStyles(import('./history.js'), LIST_STYLES, DIALOG_STYLES), seq, m => m.renderHistoryIndex());
  }
  renderUnifiedMap(null);
}

// Kept as a thin wrapper: callers use wrappedRouter() to re-render the
// current view. The map's Add action now lives in the nav (renderUnifiedMap
// populates #nav-actions), so there's no floating button to re-mount.
export function wrappedRouter() {
  const out = router();
  // A page whose code cannot be fetched (offline before its first visit) must not surface as an unhandled rejection.
  if (out && typeof out.catch === 'function') out.catch(err => console.error('Could not open page', err));
}
// Flag in-app hash navigations (clicks) vs the initial load (reload), so a
// place focus from a click centers the map on the pin, while a reload at a
// place URL keeps the user's prior/remembered view.
// Back returns to the page the route was opened from, or to the Routes list
// when the route was the first page loaded and has nothing in-app behind it.
let inAppSteps = 0;
const navBack = document.getElementById('nav-back');
if (navBack) navBack.addEventListener('click', function() {
  if (inAppSteps) history.back(); else location.hash = '#/routes';
});
window.addEventListener('hashchange', function() {
  inAppSteps++;
  state._navByHash = true;
  try { wrappedRouter(); } finally { state._navByHash = false; }
});
