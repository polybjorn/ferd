import { setActiveTab, setCrumb, state } from './core.js';
import { historyEnabled, listKinds, listsHash, placesEnabled, routesEnabled } from './prefs.js';
import { cleanupMap, homeMapMounted, renderUnifiedMap, showTrailDetail } from './map/index.js';
import { DIALOG_STYLES, LIST_STYLES, withStyles } from './lazy-open.js';
import { AppError, html, keptPageShown, mountPage, unmountPage } from './view.js';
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

/** @type {Record<string, () => Promise<any>>} */
const PAGES = {
  places: () => withStyles(import('./places/places-page.js'), LIST_STYLES, DIALOG_STYLES),
  routes: () => withStyles(import('./routes/routes-page.js'), LIST_STYLES, DIALOG_STYLES),
  areas: () => withStyles(import('./areas/areas-page.js'), LIST_STYLES, DIALOG_STYLES),
  history: () => withStyles(import('./history.js'), LIST_STYLES, DIALOG_STYLES),
  settings: () => withStyles(import('./settings/settings-page.js'), LIST_STYLES, DIALOG_STYLES),
};

const LISTS = ['places', 'routes', 'areas', 'history'];

// Whoever opened one list is a tap from the others, so their code is fetched
// while the first is read.
let listsFetched = false;
function fetchLists() {
  if (listsFetched) return;
  listsFetched = true;
  setTimeout(() => { for (const kind of listKinds()) PAGES[kind]().catch(() => {}); }, 300);
}

/**
 * Mounts a list page once its module is in, unless another navigation began meanwhile.
 * @param {string} name @param {number} seq
 * @param {(mod: any) => any} mount
 */
async function mountLazy(name, seq, mount) {
  const mod = await PAGES[name]();
  if (seq !== navSeq) return;
  document.getElementById('nav-actions')?.replaceChildren();
  mount(mod);
  if (LISTS.includes(name)) fetchLists();
}

export function router() {
  const seq = ++navSeq;
  const hash = location.hash || '#/';
  const base = hash.split('?')[0];
  // From one list to another, the first stays until the code of the next is in
  // and mountPage swaps them: taken out here, it would leave the screen blank
  // for as long as that takes.
  const shown = keptPageShown(), next = base.slice(2);
  if (shown === next || !LISTS.includes(shown) || !LISTS.includes(next)) {
    unmountPage();
    document.getElementById('nav-actions')?.replaceChildren();
  }
  const onMap = base === '#/' || base === '#' || base === '#/map';
  // A later sync may have brought the data since.
  if (state.dataMissing && synced()) state.dataMissing = false;
  if (state.dataMissing && !['#/settings', '#/you'].includes(base)) {
    dropListColumn();
    cleanupMap();
    setActiveTab(onMap ? 'map' : base.split('/')[1], 'error');
    setCrumb('');
    mountPage(html`<${AppError} msg=${t('app.loadFailed')} retry />`);
    return;
  }
  if (onMap && state._navByHash && listColumnOpen() && homeMapMounted() && !parseFocus(hash)) { closeListColumn(); return; }
  if (!LISTS.includes(next)) dropListColumn();
  if (base.startsWith('#/place/') || base.startsWith('#/route/')) return renderUnifiedMap(parseFocus(hash));
  if (onMap) return renderUnifiedMap(parseFocus(hash));
  // Replaced rather than pushed, so Back skips the step to the tab.
  if (base === '#/lists') { location.replace(listsHash()); return; }
  if (base === '#/places') {
    if (!placesEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('places', t('lists.places'));
    return mountLazy('places', seq, m => m.renderPlacesIndex());
  }
  if (base === '#/routes') {
    if (!routesEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('routes', t('lists.routes'));
    return mountLazy('routes', seq, m => m.renderTrailsIndex());
  }
  if (base.startsWith('#/routes/route/')) {
    if (!routesEnabled()) { location.hash = '#/'; return; }
    const key = decodeURIComponent(base.replace('#/routes/route/', ''));
    return showTrailDetail(key);
  }
  if (base === '#/areas') {
    if (!placesEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('areas', t('lists.areas'));
    return mountLazy('areas', seq, m => m.renderAreasIndex());
  }
  if (base === '#/settings') return mountLazy('settings', seq, m => m.renderSettingsPage());
  // An address from before Settings had its own page.
  if (base === '#/you') { location.replace('#/settings'); return; }
  if (base === '#/history') {
    if (!historyEnabled()) { location.hash = '#/'; return; }
    prepareListColumn('history', t('history.title'));
    return mountLazy('history', seq, m => m.renderHistoryIndex());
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
function leaveRoute() {
  if (inAppSteps) history.back(); else location.hash = '#/routes';
}
if (navBack) {
  navBack.addEventListener('click', leaveRoute);
  // The name beside the small arrow reads as part of it, so it goes back too.
  document.querySelector('.nav-brand')?.addEventListener('click', function() {
    if (navBack.getClientRects().length) leaveRoute();
  });
}
window.addEventListener('hashchange', function() {
  inAppSteps++;
  state._navByHash = true;
  try { wrappedRouter(); } finally { state._navByHash = false; }
});
